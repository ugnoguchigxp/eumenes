import { codexModels } from "../adapters/codex-models";
import type { CodexHost } from "../adapters/codex-host";
import { workersModels } from "./workers-ai-models";
import Anthropic from "@anthropic-ai/sdk";
import type { EffortCapability } from "@anthropic-ai/sdk/resources/models";
import { query } from "@anthropic-ai/claude-agent-sdk";
import type { SqliteStore } from "../../../infrastructure/sqlite";
import type { SettingsService } from "../../settings";
import {
	googleCloudTts,
	type AgentAuth,
	type Connection,
} from "../../settings/contracts";
import {
	anthropicBase,
	anthropicFetch,
	claudeAgentEnv,
	safeAgentError,
	startGatedQuery,
	withClaudeDirs,
} from "../adapters/cloud-agents";
import type { ConnectionModels } from "../contracts";
import { learnedContextWindows } from "./agent-session";
import { googleCloudTtsModels } from "../adapters/google-cloud-tts";

type ConnectionSettings = Pick<SettingsService, "credential"> & {
	get(): { connections: readonly Connection[] };
};

export type ConnectionModelsService = {
	/** Runtime models of a saved connection; null if it has no supported catalog. */
	list(
		connectionId: string,
		signal: AbortSignal,
		refresh?: boolean,
	): Promise<ConnectionModels | null>;
	/**
	 * The last list of the connection as it is saved now, however old (the models a call is already running on do not
	 * change by the minute); null when none was read since the connection last changed.
	 */
	known?(connectionId: string): ConnectionModels | null;
};

const ttlMs = 60_000;
const maxModels = 500;
const maxEntries = 32;

/** The levels an API-key model accepts: the supported ones among the capability's flags, lowest first. */
function apiKeyReasoning(
	effort: EffortCapability,
): NonNullable<ConnectionModels["models"][number]["reasoning"]> {
	const levels = [
		["low", effort.low],
		["medium", effort.medium],
		["high", effort.high],
		["xhigh", effort.xhigh],
		["max", effort.max],
	] as const;
	return {
		efforts: effort.supported
			? levels.filter(([, flag]) => flag?.supported).map(([name]) => name)
			: [],
		// The API names no level a model runs at when none is given.
		default: null,
	};
}

async function apiKeyModels(
	connection: Connection,
	credential: string,
	send: typeof fetch,
	signal: AbortSignal,
): Promise<ConnectionModels> {
	const client = new Anthropic({
		apiKey: credential,
		authToken: null,
		baseURL: anthropicBase(connection.baseUrl),
		fetch: anthropicFetch(send),
		maxRetries: 1,
	});
	const models: ConnectionModels["models"] = [];
	// The page iterator follows `has_more`; the cap bounds a misbehaving endpoint.
	for await (const model of client.models.list({ limit: 100 }, { signal })) {
		models.push({
			id: model.id,
			displayName: model.display_name || model.id,
			...(model.capabilities?.image_input
				? {
						inputModalities: model.capabilities.image_input.supported
							? ["text", "image"]
							: ["text"],
					}
				: {}),
			contextWindow:
				Number.isSafeInteger(model.max_input_tokens) &&
				model.max_input_tokens! > 0
					? model.max_input_tokens
					: null,
			...(model.capabilities?.effort
				? { reasoning: apiKeyReasoning(model.capabilities.effort) }
				: {}),
		});
		if (models.length >= maxModels) break;
	}
	return {
		models,
		account: { auth: "api-key", subscriptionType: null },
	};
}

async function subscriptionModels(
	environment: Readonly<Record<string, string | undefined>>,
	connection: Connection,
	credential: string,
	startQuery: typeof query,
	signal: AbortSignal,
): Promise<ConnectionModels> {
	const abortController = new AbortController();
	const onAbort = () => abortController.abort();
	signal.addEventListener("abort", onAbort, { once: true });
	try {
		return await withClaudeDirs(async ({ cwd, configDir }) => {
			// No prompt is ever sent: the query only reports its account and model list, then closes.
			const gated = await startGatedQuery(
				startQuery,
				"subscription",
				null,
				{
					abortController,
					cwd,
					env: claudeAgentEnv(environment, {
						auth: "subscription",
						credential,
						baseUrl: connection.baseUrl,
						configDir,
					}),
					tools: [],
					mcpServers: {},
					strictMcpConfig: true,
					settingSources: [],
					persistSession: false,
					permissionMode: "dontAsk",
				},
				connection.id,
			);
			try {
				const models = await gated.q.supportedModels();
				return {
					models: models.map((m) => ({
						id: m.value,
						displayName: m.displayName || m.value,
						contextWindow: null,
						// `supportsEffort: false` leaves nothing to choose; levels are listed only when the SDK lists them.
						...(m.supportsEffort === false
							? { reasoning: { efforts: [], default: null } }
							: m.supportedEffortLevels
								? {
										reasoning: {
											efforts: m.supportedEffortLevels,
											default: null,
										},
									}
								: {}),
					})),
					account: {
						auth: "subscription" as const,
						subscriptionType: gated.account.subscriptionType ?? null,
					},
				};
			} finally {
				gated.close();
			}
		});
	} finally {
		signal.removeEventListener("abort", onAbort);
	}
}

/**
 * Model lists of saved Claude Agent SDK and Workers AI connections, read at run time. Doubles as the connection
 * test: an unreachable endpoint, a rejected credential or a route mismatch fails the call.
 * Results are cached for a short time per connection, credential generation, route and endpoint. With the ledger
 * (`store`), a model whose provider reports no context window gets the one a past call learned.
 */
export function createConnectionModels(
	settings: ConnectionSettings,
	environment: Readonly<Record<string, string | undefined>>,
	options: {
		fetch?: typeof fetch;
		claudeQuery?: typeof query;
		now?: () => number;
		codexHost?: CodexHost;
		store?: Pick<SqliteStore, "read">;
	} = {},
): ConnectionModelsService {
	const listed = createListing(settings, environment, options);
	return {
		known: (connectionId) => listed.known?.(connectionId) ?? null,
		async list(connectionId, signal, refresh) {
			const value = await listed.list(connectionId, signal, refresh);
			const auth = settings
				.get()
				.connections.find((c) => c.id === connectionId)?.auth;
			if (!value || !options.store || !auth) return value;
			const learned = learnedContextWindows(options.store, connectionId, auth);
			return {
				...value,
				models: value.models.map((model) => ({
					...model,
					contextWindow: model.contextWindow ?? learned.get(model.id) ?? null,
				})),
			};
		},
	};
}

function createListing(
	settings: ConnectionSettings,
	environment: Readonly<Record<string, string | undefined>>,
	options: {
		fetch?: typeof fetch;
		claudeQuery?: typeof query;
		now?: () => number;
		codexHost?: CodexHost;
	},
): ConnectionModelsService {
	const now = options.now ?? Date.now;
	const cache = new Map<string, { at: number; value: ConnectionModels }>();
	// The last list of each connection, kept past the cache's time limit while the connection stays as it was.
	const last = new Map<string, { key: string; value: ConnectionModels }>();
	const keyOf = (connection: Connection) =>
		JSON.stringify([
			connection.id,
			connection.epoch,
			connection.auth ?? "api-key",
			connection.baseUrl,
			connection.accountId,
			connection.kind,
		]);
	return {
		known(connectionId) {
			const connection = settings
				.get()
				.connections.find((c) => c.id === connectionId);
			const entry = last.get(connectionId);
			return connection && entry?.key === keyOf(connection)
				? entry.value
				: null;
		},
		async list(connectionId, signal, refresh = false) {
			const connection = settings
				.get()
				.connections.find((c) => c.id === connectionId);
			if (
				!connection ||
				!connection.enabled ||
				(connection.kind !== "codex-sdk" &&
					connection.kind !== "cloudflare-workers-ai" &&
					connection.kind !== googleCloudTts.kind &&
					(connection.kind !== "claude-agent-sdk" || !connection.auth))
			)
				return null;
			const auth: AgentAuth = connection.auth ?? "api-key";
			const credential = settings.credential(connection);
			if (!credential && connection.kind !== "codex-sdk")
				throw new Error("cloud_credential_unavailable");
			const key = keyOf(connection);
			const hit = cache.get(key);
			if (!refresh && hit && now() - hit.at < ttlMs) {
				signal.throwIfAborted();
				return hit.value;
			}
			const assertCurrent = () => {
				signal.throwIfAborted();
				const current = settings
					.get()
					.connections.find((c) => c.id === connection.id);
				if (
					!current ||
					!current.enabled ||
					current.epoch !== connection.epoch ||
					current.kind !== connection.kind ||
					current.auth !== connection.auth ||
					current.envRef !== connection.envRef ||
					current.accountId !== connection.accountId ||
					current.baseUrl !== connection.baseUrl
				)
					throw new Error("stale_connection_settings");
			};
			let value: ConnectionModels;
			const send = options.fetch ?? fetch;
			switch (connection.kind) {
				case "codex-sdk":
					value = await codexModels(
						options.codexHost,
						connection,
						credential,
						signal,
					);
					break;
				case "cloudflare-workers-ai":
					value = await workersModels(connection, credential!, send, signal);
					break;
				case googleCloudTts.kind:
					value = await googleCloudTtsModels(send, credential!, signal);
					break;
				default:
					try {
						value =
							auth === "api-key"
								? await apiKeyModels(connection, credential!, send, signal)
								: await subscriptionModels(
										environment,
										connection,
										credential!,
										options.claudeQuery ?? query,
										signal,
									);
					} catch (error) {
						signal.throwIfAborted();
						throw safeAgentError(error);
					}
			}
			assertCurrent();
			for (const [k, entry] of cache)
				if (now() - entry.at >= ttlMs) cache.delete(k);
			if (cache.size >= maxEntries) cache.delete(cache.keys().next().value!);
			cache.set(key, { at: now(), value });
			last.set(connection.id, { key, value });
			return value;
		},
	};
}

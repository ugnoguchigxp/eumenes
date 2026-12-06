import { createHash } from "node:crypto";
import { z } from "zod";
import { readBounded } from "../../../infrastructure/bounded-read";
import {
	vectorizationLimits,
	vectorizationOptions,
	vectorizationProtocol,
	vectorizationResponse,
	type VectorizationResponse,
} from "../contracts/image-vectorization";
import { createControl } from "./control";
import { localEndpoint, providerEndpoint } from "./guards";
import { post } from "./playground-http";
import { withAgentConnection } from "./provider-connection";
import { isStaticSvg } from "./static-svg";

const selector = "imageVectorization";
const provider = "vectorization";
const capability = "image.vectorize";
const path = "/v1/images/vectorize";
const apiStyle = "larm-image-vectorization";
const workerPorts = new Set(["8104", "18104"]);

const advertised = z.object({
	name: z.literal(provider),
	protocol: z.literal(vectorizationProtocol),
	capability: z.literal(capability),
	model: z.string().min(1).max(128),
});
const catalogSchema = z.object({
	contractVersion: z.literal("agent-connection.v3"),
	requestedProfile: z.literal(selector),
	catalogRevision: z.string().min(1).max(160),
	profiles: z.tuple([
		z.object({
			id: z.string().min(1).max(160),
			providers: z
				.array(advertised.extend({ endpoint: z.literal(path) }))
				.length(1),
		}),
	]),
});
const claimSchema = z.object({
	id: z.string(),
	status: z.literal("ready"),
	audience: z.string(),
	expiresAt: z.iso.datetime(),
	providers: z.tuple([
		advertised.extend({
			apiStyle: z.literal(apiStyle),
			endpoint: z.url(),
			baseUrl: z.url(),
			credential: z.object({
				type: z.literal("bearer"),
				token: z.string().min(1).max(4096),
				expiresAt: z.iso.datetime(),
			}),
			configuration: z.object({
				kind: z.literal("larm-image-vectorization-provider-v1"),
				fields: z.object({ daemonURL: z.url(), model: z.string() }),
			}),
		}),
	]),
});
const errorSchema = z.object({ error: z.object({ code: z.string() }) });

async function read(
	response: Response,
	signal: AbortSignal,
	limit = 128 * 1024,
) {
	const body = await readBounded(response.body, {
		limit,
		signal,
		missing: "vectorization_invalid_response",
		tooLarge: "vectorization_invalid_response",
	});
	try {
		return JSON.parse(
			new TextDecoder("utf-8", { fatal: true }).decode(body),
		) as unknown;
	} catch {
		throw new Error("vectorization_invalid_response");
	}
}

async function rejection(response: Response, signal: AbortSignal) {
	const value = errorSchema.safeParse(
		await read(response, signal, 16 * 1024).catch(() => null),
	);
	signal.throwIfAborted();
	switch (response.status) {
		case 400:
			return "vectorization_invalid_image";
		case 413:
			return "vectorization_input_limit";
		case 422:
			return "vectorization_truncated";
		case 429:
			return "provider_busy";
		case 401:
			return "vectorization_credential_expired";
		case 409:
			return value.data?.error.code === "connection_idle_released"
				? "connection_idle_released"
				: "vectorization_connection_rejected";
		case 504:
			return "generation_timeout";
		case 502:
			return "vectorization_invalid_response";
		default:
			return "vectorization_provider_unavailable";
	}
}

export function createImageVectorizationClient(options: {
	baseUrl: string;
	token: string;
	audience: "saaa-desktop" | "same-host";
	providerHosts?: readonly string[];
	fetch?: typeof fetch;
	pollMs?: number;
}) {
	const { audience, token } = options;
	const base = localEndpoint(options.baseUrl, [
		new URL(options.baseUrl).hostname,
	]);
	if (workerPorts.has(base.port))
		throw new Error("vectorization_invalid_control");
	const request = options.fetch ?? fetch;
	const rawControl = createControl({
		base,
		token,
		request,
		lifetime: new AbortController().signal,
	});
	async function control(
		pathname: string,
		signal: AbortSignal,
		init?: RequestInit,
		accepted = [200],
	) {
		const response = await rawControl(pathname, { ...init, signal }, null);
		if (!accepted.includes(response.status))
			throw new Error(await rejection(response, signal));
		return response;
	}
	async function discover(signal: AbortSignal) {
		const response = await control(
			`/v3/agent-profiles?profile=${selector}`,
			signal,
			{},
			[200, 404],
		);
		if (response.status === 404) {
			await response.body?.cancel().catch(() => {});
			throw new Error("vectorization_unsupported");
		}
		const catalog = catalogSchema.safeParse(await read(response, signal));
		if (!catalog.success) throw new Error("vectorization_unsupported");
		const [profile] = catalog.data.profiles;
		return {
			...profile.providers[0]!,
			selector,
			profile: profile.id,
			mode: "provider" as const,
			revision: catalog.data.catalogRevision,
		};
	}
	async function claim(id: string, signal: AbortSignal) {
		const response = await control(
			`/v1/agent-connections/${id}/claim`,
			signal,
			post({ format: "openai-provider-v1", providers: [provider] }),
		);
		const checked = claimSchema.safeParse(await read(response, signal));
		if (
			!checked.success ||
			checked.data.id !== id ||
			checked.data.audience !== audience
		)
			throw new Error("vectorization_invalid_claim");
		const [info] = checked.data.providers;
		if (
			Math.min(
				Date.parse(checked.data.expiresAt),
				Date.parse(info.credential.expiresAt),
			) <= Date.now()
		)
			throw new Error("vectorization_credential_expired");
		const endpoint = providerEndpoint(
			info.endpoint,
			base,
			options.providerHosts ?? [],
		);
		const providerBase = providerEndpoint(
			info.baseUrl,
			base,
			options.providerHosts ?? [],
		);
		if (
			endpoint.pathname !== path ||
			workerPorts.has(endpoint.port) ||
			providerBase.pathname !== "/v1" ||
			providerBase.origin !== endpoint.origin ||
			info.configuration.fields.daemonURL !== info.baseUrl ||
			info.configuration.fields.model !== info.model ||
			info.credential.token === token
		)
			throw new Error("vectorization_invalid_claim");
		return { endpoint, model: info.model, token: info.credential.token };
	}
	async function infer(
		info: Awaited<ReturnType<typeof claim>>,
		image: string,
		options: z.output<typeof vectorizationOptions>,
		caller: AbortSignal,
	) {
		const timeout = AbortSignal.timeout(305_000);
		const signal = AbortSignal.any([caller, timeout]);
		const response = await request(info.endpoint, {
			...post({ model: info.model, image, ...options }),
			headers: {
				Authorization: `Bearer ${info.token}`,
				"Content-Type": "application/json",
				Accept: "application/json",
			},
			redirect: "manual",
			signal,
		}).catch(() => {
			caller.throwIfAborted();
			throw new Error(
				timeout.aborted
					? "generation_timeout"
					: "vectorization_outcome_unknown",
			);
		});
		if (!response.ok) throw new Error(await rejection(response, signal));
		const value = await read(response, signal, 8 * 1024 * 1024).catch(
			(error: unknown) => {
				caller.throwIfAborted();
				if (timeout.aborted) throw new Error("generation_timeout");
				if (error instanceof TypeError)
					throw new Error("vectorization_outcome_unknown");
				throw error;
			},
		);
		const result = vectorizationResponse.safeParse(value);
		if ((value as { truncated?: boolean } | null)?.truncated === true)
			throw new Error("vectorization_truncated");
		if (
			response.headers
				.get("content-type")
				?.split(";")[0]
				?.trim()
				.toLowerCase() !== "application/json" ||
			!result.success ||
			result.data.model !== info.model ||
			result.data.usage.outputTokens > options.maxNewTokens ||
			result.data.image.width * result.data.image.height >
				vectorizationLimits.inputPixels ||
			!isStaticSvg(result.data.svg)
		)
			throw new Error("vectorization_invalid_response");
		return result.data;
	}
	return {
		binding: createHash("sha256")
			.update(JSON.stringify([base.href, audience]))
			.digest("hex"),
		discover,
		async vectorize(
			image: string,
			parameters: z.output<typeof vectorizationOptions>,
			signal: AbortSignal,
			hooks: {
				onConverting(): Promise<void>;
				save(result: VectorizationResponse): Promise<void>;
				onRelease(confirmed: boolean): void;
			},
		) {
			const target = await discover(signal);
			await withAgentConnection(
				{
					control,
					base,
					publicUrl: (value) => new URL(value, base),
					audience,
					pollMs: options.pollMs,
					readyMs: 120_000,
					ttlSeconds: 600,
					onRelease: async (confirmed) => hooks.onRelease(confirmed),
				},
				target,
				signal,
				async (id, _binding, readySignal) => {
					const info = await claim(id, readySignal);
					await hooks.onConverting();
					const result = await infer(info, image, parameters, signal);
					signal.throwIfAborted();
					await hooks.save(result);
				},
			);
		},
	};
}
export type ImageVectorizationClient = ReturnType<
	typeof createImageVectorizationClient
>;

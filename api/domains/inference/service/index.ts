import { createRequestOperations } from "./request-operations";
import { connectionAccess } from "./connection-access";
import { createProbes } from "./probes";
import { createRequestValidity } from "./request-validity";
import { createUsageReader } from "./usage";
import { createVoiceAccess } from "./voice-access";
import type { Database } from "bun:sqlite";
import type { SqliteStore } from "../../../infrastructure/sqlite";
import { getLogger } from "../../../infrastructure/logger";
import type { LarmPort } from "../../larm";
import { createGenerationLanes } from "../../larm";
import {
	createConfiguredLarm,
	curationLarmSettings,
	sharesLarmClient,
	stableLarmClient,
} from "./configured-larm";
import { createScreenPresence, screenOperations } from "./screen-presence";
import type { SettingsService, Settings } from "../../settings";
import {
	StaleAnswerInput,
	type AgentAttemptRevocation,
	type InferencePort,
} from "../contracts";
import { insertInferenceError } from "../repository";
import { createContextWindows, snapshotPort } from "./snapshot-port";
import type {
	CollectionAdoption,
	Env,
	InferenceOptions,
	Running,
} from "./execute-types";
import { createAgentSweeper } from "./agent-sweep";
import { releaseTaskSessions } from "./agent-session";
import { revokeAgentAttempts } from "./agent-revoke";
import { createInferenceMemoryLedger, toInferenceError } from "./memory-ledger";
import { createSpeechLane } from "./speech-lane";

const log = getLogger("inference");

/** Subjects of requests that do not serve the user right now (World extraction, background controls, probes). */
const BACKGROUND_SUBJECT = /^(world-extract|background|probe):/;

function taskSessionRelease(store: SqliteStore, ports: Map<string, LarmPort>) {
	return async (taskId: string) => {
		await Promise.all([
			releaseTaskSessions(store, taskId),
			...[...ports.values()].map((p) => p.releaseTaskSession?.(taskId)),
		]);
	};
}

type ExternalCodexAttemptInput = {
	subject: string;
	model: string | null;
	started: number;
	ended: number;
	status: "succeeded" | "failed";
	reason: string | null;
	usage: {
		input: number;
		cachedInput: number;
		output: number;
		reasoning: number;
	} | null;
};

async function recordExternalCodex(
	deps: {
		store: SqliteStore;
		ledger: ReturnType<typeof createInferenceMemoryLedger>;
		settings: SettingsService;
		isClosed: () => boolean;
	},
	input: ExternalCodexAttemptInput,
) {
	const recorded = deps.ledger.recordExternalAttempt({
		...input,
		snapshot: deps.settings.get(),
	});
	const durationMs = Math.max(0, input.ended - input.started);
	if (input.status === "succeeded") {
		log.info("inference.external_codex_succeeded", {
			subjectId: input.subject,
			purpose: "llm",
			source: "cloud",
			durationMs,
			...(input.usage
				? {
						providerPromptTokens: input.usage.input,
						providerCachedTokens: input.usage.cachedInput,
						providerOutputTokens: input.usage.output,
					}
				: {}),
		});
		return;
	}
	log.warn("inference.external_codex_failed", {
		subjectId: input.subject,
		purpose: "llm",
		source: "cloud",
		reason: input.reason ?? "failed",
		durationMs,
	});
	if (!deps.isClosed() && input.reason !== "cancelled") {
		await deps.store.write((db) =>
			insertInferenceError(
				db,
				toInferenceError(recorded.request, recorded.attempt),
			),
		);
	}
}

export function createInference(
	store: SqliteStore,
	settings: SettingsService,
	options: InferenceOptions = {},
) {
	const ports = new Map<string, LarmPort>();
	const larmLanes = createGenerationLanes();
	const collectionAdoptions = new Map<string, CollectionAdoption>();
	const listeners = new Set<() => void>();
	/** Told when a request starts or ends running (see foregroundBusy). */
	const activityListeners = new Set<() => void>();
	let pendingInputs = 0;
	function notifyActivity() {
		for (const listener of activityListeners) {
			try {
				listener();
			} catch {
				// a listener never disturbs a request
			}
		}
	}
	const statusSubscriptions = new Map<string, () => void>();
	const active = new Map<string, Running>();
	const cooldown = new Map<string, number>();
	const closingPorts = new Set<Promise<void>>();
	let commitGeneration = 0;

	const ledger = createInferenceMemoryLedger(store, {
		activeIds: () => new Set(active.keys()),
		onCommitted(revoked) {
			commitGeneration++;
			if (options.attitudeDataset) {
				for (const [attemptId, entry] of collectionAdoptions) {
					const request = ledger.getRequestCommitted(entry.requestId);
					const attempt = ledger.getAttempt(null, attemptId);
					if (attempt?.accepted === 1) {
						collectionAdoptions.delete(attemptId);
						options.attitudeDataset.adopt(
							entry.identity,
							entry.delivery,
							entry.voice,
						);
					} else if (
						!request ||
						request.completedAt !== null ||
						attempt?.status !== "succeeded"
					)
						collectionAdoptions.delete(attemptId);
				}
			}
			for (const requestId of revoked) {
				if (!ledger.hasRevokedAttempt(requestId)) continue;
				const running = active.get(requestId);
				// A call that keeps its request is told its input is stale: the host prepares the answer again.
				running?.controller.abort(
					running.retained ? new StaleAnswerInput() : undefined,
				);
			}
		},
	});

	const screen = createScreenPresence(
		() => port(settings.get()),
		(changed) => settings.onChange(changed),
		() => listeners.forEach((listener) => listener()),
	);
	function prune() {
		const saved = settings.get();
		const curation = curationLarmSettings(saved);
		const keep = new Set([
			JSON.stringify(saved.larm),
			...(curation ? [JSON.stringify(curation)] : []),
			...[...active.values()].map((a) => JSON.stringify(a.row.snapshot.larm)),
		]);
		for (const [name, p] of ports)
			if (!keep.has(name)) {
				ports.delete(name);
				statusSubscriptions.get(name)?.();
				statusSubscriptions.delete(name);
				// Ports differing only in voice settings share one connection (one client): it stays for the others.
				const shared =
					options.keepLarmConnection &&
					sharesLarmClient(settings.derivedKey("larm.client"), name, [
						saved.larm,
						...[...ports.keys()].map((o) => JSON.parse(o) as Settings["larm"]),
					]);
				const done = p.close(shared ? { keepConnection: true } : undefined);
				closingPorts.add(done);
				void done.finally(() => closingPorts.delete(done)).catch(() => {});
			}
	}
	let closed = false;
	function port(s: Settings) {
		const key = JSON.stringify(s.larm);
		let p = ports.get(key);
		if (!p) {
			p =
				options.larmFactory?.(s) ??
				createConfiguredLarm(
					s,
					options,
					stableLarmClient(settings.derivedKey("larm.client"), s.larm),
					larmLanes,
				);
			ports.set(key, p);
			const unsubscribeStatus = p.onChange?.(() => {
				if (key !== JSON.stringify(settings.get().larm)) return;
				for (const listener of listeners) listener();
			});
			if (unsubscribeStatus) statusSubscriptions.set(key, unsubscribeStatus);
		}
		return p;
	}
	const { resolve, allowed, valid, usable } = createRequestValidity({
		ledger,
		settings,
		active,
	});
	const unsubscribe = settings.onChange(() => {
		prune();
		for (const a of active.values())
			if (!store.read((db) => allowed(db, a.row, a.connection)))
				a.controller.abort();
	});
	const sweeper = createAgentSweeper(store);
	const contextWindows = createContextWindows();
	const env: Env = {
		store,
		ledger,
		settings,
		options,
		active,
		cooldown,
		speechLane: createSpeechLane(),
		asrLane: createSpeechLane(),
		collectionAdoptions,
		contextWindows,
		port,
		resolve,
		allowed,
		prune,
		isClosed: () => closed,
		commitGeneration: () => commitGeneration,
		touch: notifyActivity,
	};
	const {
		captureDirect,
		executeRequest,
		acceptDirect,
		standaloneReceipt,
		operations,
		flushAnswerEnds,
	} = createRequestOperations(env, { valid, usable });
	const stopCommits = store.onCommit(() => {
		commitGeneration++;
		flushAnswerEnds();
	});
	const probes = createProbes({
		store,
		settings,
		port,
		captureDirect,
		executeRequest,
		acceptDirect,
	});
	const service = {
		...operations,
		...snapshotPort(ledger, settings, port, contextWindows),
		revokeAgentAttemptsInTransaction(
			db: Database,
			input: AgentAttemptRevocation,
		) {
			revokeAgentAttempts(db, ledger, input, () =>
				options.cloudAgents?.forget?.(),
			);
		},
		releaseTaskSession: taskSessionRelease(store, ports),
		recordExternalCodexAttempt: (input: ExternalCodexAttemptInput) =>
			recordExternalCodex(
				{ store, ledger, settings, isClosed: () => closed },
				input,
			),
		...connectionAccess(settings, port, options.connectionModels),
		async embed(
			...args: Parameters<NonNullable<ReturnType<typeof port>["embed"]>>
		) {
			if (closed) throw new Error("larm_closed");
			const embed = port(settings.get()).embed;
			if (!embed) throw new Error("embedding_unavailable");
			return embed(...args);
		},
		...screenOperations(screen),
		onChange(listener: () => void) {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},
		// A valid submission already needs the foreground while it waits for
		// the writer and its queue claim, before it has an inference request.
		beginUserInput() {
			pendingInputs++;
			notifyActivity();
			let ended = false;
			return () => {
				if (ended) return;
				ended = true;
				pendingInputs--;
				notifyActivity();
			};
		},
		/**
		 * True during intake or while a request that serves the user right now is running:
		 * conversation answers, ASR and TTS. Background work (World extraction,
		 * background controls) and probes never count. Read-only, in memory.
		 */
		foregroundBusy: () =>
			pendingInputs > 0 ||
			[...active.values()].some((a) => !BACKGROUND_SUBJECT.test(a.row.subject)),
		/** Told after a request started or ended running. Returns the unsubscribe function. */
		onActivity(listener: () => void) {
			activityListeners.add(listener);
			return () => {
				activityListeners.delete(listener);
			};
		},
		inspect: () =>
			port(settings.get()).inspect?.() ?? {
				profile: settings.get().larm.profile ?? "",
				providers: [],
			},
		larmProfiles: async (signal: AbortSignal, purpose?: "curation") =>
			(await port(settings.get()).conversationProfiles?.(signal, purpose)) ??
			[],
		async checkCurationProfile(signal: AbortSignal) {
			const saved = settings.get();
			const larm = curationLarmSettings(saved);
			if (!larm) throw new Error("larm_profile_missing");
			const curation = port({ ...saved, larm });
			if (!curation.checkLlmProfile) throw new Error("larm_connection_failed");
			return curation.checkLlmProfile(signal);
		},
		...createVoiceAccess({ settings, port, standaloneReceipt }),
		...createUsageReader(store, ledger),
		...probes,
		async recover() {
			ledger.recoverInMemory(Date.now());
			const hasRunningProbes = store.read(
				(db) =>
					db
						.query(
							"SELECT 1 FROM inference_probes WHERE status IN ('running','cancelling') LIMIT 1",
						)
						.get() !== null,
			);
			if (hasRunningProbes) {
				await store.write((db) => {
					db.query(
						"UPDATE inference_probes SET status='interrupted' WHERE status IN ('running','cancelling')",
					).run();
				});
			}
			// Task sessions nobody released, expired inference_errors, and temp dirs, now and then hourly.
			await sweeper.start();
		},
		async close() {
			screen.close();
			collectionAdoptions.clear();
			closed = true;
			unsubscribe();
			stopCommits();
			ledger.close();
			sweeper.stop();
			for (const stop of statusSubscriptions.values()) stop();
			statusSubscriptions.clear();
			listeners.clear();
			const pending = [...active.values()];
			for (const a of pending) a.controller.abort();
			probes.abortAll();
			await Promise.all(pending.map((a) => a.done));
			await probes.settled();
			// A restarted host gets its connections back with their input cache (see `keepLarmConnection`).
			await Promise.all(
				[...ports.values()].map((p) =>
					p.close(
						options.keepLarmConnection ? { keepConnection: true } : undefined,
					),
				),
			);
			await Promise.allSettled(closingPorts);
			await options.cloudAgents?.close?.();
		},
	} satisfies InferencePort & Record<string, unknown>;
	return service;
}
export type InferenceService = ReturnType<typeof createInference>;

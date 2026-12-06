import type { Database } from "bun:sqlite";
import { z } from "zod";
import { getLogger } from "../../../infrastructure/logger";
import type { SqliteStore } from "../../../infrastructure/sqlite";
import type { ImageVectorizationClient } from "../../larm";
import { openStates } from "../../queue/contracts";
import type { QueueService } from "../../queue";
import { parseResourceUri } from "../../resources";
import { convertInput, type ConversionSource } from "../contracts";
import {
	byRequest,
	complete,
	content,
	insert,
	latest,
	markConverting,
	markReleaseUnconfirmed,
	recent,
	row,
	stage,
	svgName,
	terminate,
	toView,
	type ConversionRow,
} from "../repository";
import { checkedImage } from "./input";

const scope = "image-vectorization";
const kind = "image.vectorize";
const timeoutMs = 480_000;
const log = getLogger(scope);
const knownRemoteErrors = new Set([
	"vectorization_invalid_image",
	"vectorization_input_limit",
	"vectorization_truncated",
	"vectorization_image_unavailable",
	"vectorization_invalid_response",
	"vectorization_invalid_claim",
	"vectorization_connection_rejected",
	"vectorization_credential_expired",
	"vectorization_outcome_unknown",
	"vectorization_unconfigured",
	"vectorization_unsupported",
	"vectorization_provider_unavailable",
	"vectorization_source_changed",
	"execution_changed",
	"provider_busy",
	"generation_timeout",
	"connection_idle_released",
]);
function safeFailure(error: unknown) {
	const code = error instanceof Error ? error.message : "";
	if (knownRemoteErrors.has(code)) return code;
	if (code === "deadline_exceeded" || (error as Error)?.name === "TimeoutError")
		return "vectorization_start_timeout";
	return "vectorization_provider_unavailable";
}

/** Passive discovery for the Artifact. Each conversion still reads the catalog before acquiring LARM. */
function cachedAvailability(portOf: () => ImageVectorizationClient | null) {
	let support:
		| {
				port: ImageVectorizationClient;
				until: number;
				value: Promise<"available" | "unsupported" | "unreachable">;
		  }
		| undefined;
	return async () => {
		const port = portOf();
		if (!port) return "unconfigured" as const;
		if (support?.port !== port || support.until <= Date.now()) {
			const value = port.discover(AbortSignal.timeout(5000)).then(
				() => "available" as const,
				(error: unknown) =>
					safeFailure(error) === "vectorization_unsupported"
						? ("unsupported" as const)
						: ("unreachable" as const),
			);
			support = { port, value, until: Date.now() + 60_000 };
		}
		return support.value;
	};
}

export function createImageVectorization<Authorization>(deps: {
	store: SqliteStore;
	queue: QueueService;
	port: () => ImageVectorizationClient | null;
	inputs: {
		describe(
			db: Database,
			conversationId: string,
			ref: string,
		): ConversionSource | null;
		attachments(conversationId: string): ConversionSource[];
		load(
			conversationId: string,
			ref: string,
			signal: AbortSignal,
		): Promise<{ bytes: Uint8Array; mime: string }>;
	};
	authorize(db: Database, authorization: Authorization): boolean;
}) {
	const { store, queue, inputs } = deps;
	const availability = cachedAvailability(deps.port);
	const valid = (db: Database, r: ConversionRow) =>
		!r.authorization_json ||
		deps.authorize(db, JSON.parse(r.authorization_json) as Authorization);
	const busy = (db: Database) => {
		const job = latest(db);
		const state = job && queue.getInTransaction(db, job.queue_id)?.state;
		return !!state && openStates.includes(state);
	};
	const view = (db: Database, r: ConversionRow) => {
		const state =
			r.state === "cancelled"
				? queue.getInTransaction(db, r.queue_id)?.state
				: null;
		const job = toView(r, state === "cancel_requested");
		return state === "outcome_unknown"
			? { ...job, releaseUnconfirmed: true }
			: job;
	};
	const owned = (db: Database, conversationId: string, id: string) => {
		const r = row(db, id);
		if (!r || r.conversation_id !== conversationId)
			throw new Error("vectorization_not_found");
		return r;
	};
	const assertCurrent = (
		db: Database,
		input: ConversionRow,
		signal: AbortSignal,
	) => {
		signal.throwIfAborted();
		const r = row(db, input.id);
		const job = queue.getInTransaction(db, input.queue_id);
		if (
			!r ||
			job?.state !== "running" ||
			job.attempt !== 1 ||
			!valid(db, r) ||
			(job.deadlineAtMs !== null && job.deadlineAtMs <= Date.now())
		)
			throw new Error("execution_changed");
		if (deps.port()?.binding !== r.binding)
			throw new Error("vectorization_source_changed");
		return r;
	};
	queue.registerHandler({
		kind,
		payloadVersions: [1],
		schema: z.strictObject({ id: z.uuid() }),
		recovery: "interrupt",
		prepareInTransaction(db, claim) {
			const r = row(db, claim.payload.id);
			return r && r.state === "starting" && r.queue_id === claim.jobId
				? { status: "ready", input: r }
				: { status: "stale", reason: "vectorization_not_found" };
		},
		async execute(input: ConversionRow, { signal }) {
			const { imageRef, ...options } = convertInput.parse(
				JSON.parse(input.input_json),
			);
			const port = deps.port();
			let releaseUnconfirmed = false;
			try {
				store.read((db) => assertCurrent(db, input, signal));
				if (!port) throw new Error("vectorization_unconfigured");
				const raster = await checkedImage(
					await inputs.load(
						input.conversation_id,
						imageRef,
						AbortSignal.any([signal, AbortSignal.timeout(30_000)]),
					),
					signal,
				);
				await port.vectorize(raster.dataUri, options, signal, {
					onConverting: () =>
						store.write((db) => {
							assertCurrent(db, input, signal);
							markConverting(db, input.id);
						}),
					save: ({ svg, truncated: _truncated, ...metadata }) =>
						store.write((db) => {
							assertCurrent(db, input, signal);
							stage(db, input.id, {
								source: raster.bytes,
								sourceMime: raster.mime,
								svg: new TextEncoder().encode(svg),
								metadata,
							});
						}),
					onRelease: (confirmed) => {
						releaseUnconfirmed = !confirmed;
					},
				});
			} catch (error) {
				signal.throwIfAborted();
				throw new Error(safeFailure(error));
			} finally {
				if (releaseUnconfirmed) {
					log.warn("image_vectorization.release_unconfirmed");
					await store.write((db) => markReleaseUnconfirmed(db, input.id), {
						reserved: true,
					});
				}
			}
		},
		settleInTransaction(db, claim, _input, outcome) {
			const r = row(db, claim.payload.id);
			if (!r || r.queue_id !== claim.jobId) return "stale";
			if (
				outcome.type === "success" &&
				r.metadata_json &&
				valid(db, r) &&
				deps.port()?.binding === r.binding
			) {
				complete(db, r.id);
			} else {
				const code =
					outcome.type === "success"
						? "execution_changed"
						: outcome.type === "expired"
							? "generation_timeout"
							: outcome.errorCode;
				terminate(db, r.id, "failed", code);
				if (outcome.type === "success")
					return { status: "failed", errorCode: code };
			}
			return "applied";
		},
		cancelInTransaction(db, job) {
			terminate(db, job.payload.id, "cancelled", "cancel_requested");
		},
	});

	function cancel(db: Database, conversationId: string, id: string) {
		queue.cancelInTransaction(
			db,
			owned(db, conversationId, id).queue_id,
			"cancel_requested",
		);
		return view(db, owned(db, conversationId, id));
	}
	return {
		available: () => deps.port() !== null,
		attachments: inputs.attachments,
		startInTransaction(
			db: Database,
			request: {
				requestId: string;
				conversationId: string;
				input: unknown;
				authorization?: Authorization;
				deadline?: number;
			},
		) {
			const input = convertInput.parse(request.input);
			input.imageRef = parseResourceUri(input.imageRef)!.uri;
			const saved = byRequest(db, request.requestId);
			const inputJson = JSON.stringify(input);
			if (saved) {
				if (
					saved.input_json !== inputJson ||
					saved.conversation_id !== request.conversationId
				)
					throw new Error("request_conflict");
				return { job: view(db, saved), replay: true };
			}
			const port = deps.port();
			if (!port) throw new Error("vectorization_unconfigured");
			if (busy(db)) throw new Error("vectorization_busy");
			const source = inputs.describe(
				db,
				request.conversationId,
				input.imageRef,
			);
			if (!source) throw new Error("vectorization_image_unavailable");
			const id = crypto.randomUUID();
			const now = Date.now();
			const { job } = queue.enqueueInTransaction(db, {
				kind,
				scope,
				dedupeKey: id,
				payload: { id },
				subjectRef: id,
				lane: "interactive",
				concurrencyKey: kind,
				maxAttempts: 1,
				deadlineAtMs: Math.min(now + timeoutMs, request.deadline ?? Infinity),
			});
			insert(db, {
				id,
				queue_id: job.id,
				request_id: request.requestId,
				conversation_id: request.conversationId,
				input_json: inputJson,
				binding: port.binding,
				source_name: source.name,
				created_at: now,
				authorization_json: request.authorization
					? JSON.stringify(request.authorization)
					: null,
			});
			return { job: toView(row(db, id)!), replay: false };
		},
		readInTransaction(db: Database, requestId: string) {
			const r = byRequest(db, requestId);
			return r ? view(db, r) : null;
		},
		hasJobInTransaction: (db: Database, id: string) => !!row(db, id),
		cancelInTransaction: cancel,
		cancelRequestInTransaction(db: Database, requestId: string) {
			const r = byRequest(db, requestId);
			if (r) cancel(db, r.conversation_id, r.id);
		},
		afterCommit() {
			const last = store.read(latest);
			if (last) queue.flushCancellations([last.queue_id]);
		},
		async stop(requestId: string) {
			const r = store.read((db) => byRequest(db, requestId));
			if (!r) return false;
			queue.flushCancellations([r.queue_id]);
			const until = Date.now() + 16_000;
			while (Date.now() < until) {
				const state = queue.get(r.queue_id)?.state;
				if (!state || !openStates.includes(state))
					return (
						state !== "outcome_unknown" &&
						!store.read((db) => row(db, r.id)?.release_unconfirmed)
					);
				await Bun.sleep(50);
			}
			return false;
		},
		snapshotInTransaction(
			db: Database,
			conversationId: string,
			focus?: string,
		) {
			const jobs = recent(db, conversationId);
			if (focus && !jobs.some((job) => job.id === focus)) {
				const focused = row(db, focus);
				if (focused?.conversation_id === conversationId) jobs.push(focused);
			}
			return {
				busy: busy(db),
				jobs: jobs.map((r) => view(db, r)),
				attachments: inputs.attachments(conversationId),
			};
		},
		async workspace(conversationId: string, focus?: string) {
			return {
				availability: await availability(),
				...store.read((db) =>
					this.snapshotInTransaction(db, conversationId, focus),
				),
			};
		},
		content(conversationId: string, id: string, source: boolean) {
			const artifact = store.read((db) =>
				content(db, id, conversationId, source),
			);
			if (!artifact) throw new Error("vectorization_not_found");
			return {
				...artifact,
				name: source ? artifact.source_name : svgName(artifact.source_name),
			};
		},
	};
}

export type ImageVectorizationService<Authorization> = ReturnType<
	typeof createImageVectorization<Authorization>
>;

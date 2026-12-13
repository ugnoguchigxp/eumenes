import { z } from "zod";
import type { SqliteStore } from "../../../infrastructure/sqlite";
import { sha256Hex } from "../../../infrastructure/digest";
import { getLogger } from "../../../infrastructure/logger";
import { ImageImportError, type LarmImageGateway } from "../../larm";
import type { ImageImportView } from "../contracts";
import { findImport, saveImportMetadata } from "../repository/imports";
import { imageUploadLimits, prepareImageUpload } from "./prepare-upload";

const log = getLogger("image");
const MEMORY_BYTES_LIMIT = 64 * 1024 * 1024;
const MEMORY_ENTRY_LIMIT = 256;
const PENDING_SETTLE_BUDGET_MS = 120_000;

type Options = {
	store: SqliteStore;
	gateway: () => Pick<LarmImageGateway, "imageImports">;
	principal?: string;
	now?: () => number;
};

type MemoryImport = {
	connection: string;
	originalDigest: string;
	bytes: Uint8Array | null;
	attempted: boolean;
	view: ImageImportView;
	persisted: boolean;
};

type KeepFn = (
	id: string,
	entry: MemoryImport,
	view: ImageImportView,
	opts: { attempted?: boolean; persist: boolean },
) => Promise<ImageImportView>;

const isTerminal = (status: ImageImportView["status"]) =>
	["succeeded", "deleted", "failed", "expired"].includes(status);

function pruneImportMemory(memory: Map<string, MemoryImport>, at: number) {
	for (const entry of memory.values()) {
		if (entry.view.expiresAt <= at) entry.bytes = null;
	}
	while (memory.size > MEMORY_ENTRY_LIMIT) {
		const oldest = memory.keys().next().value;
		if (!oldest) break;
		memory.delete(oldest);
	}
}

function ensureImportMemoryCapacity(
	memory: Map<string, MemoryImport>,
	incomingBytes: number,
	at: number,
) {
	pruneImportMemory(memory, at);
	let total = 0;
	for (const entry of memory.values()) total += entry.bytes?.length ?? 0;
	if (total + incomingBytes > MEMORY_BYTES_LIMIT)
		throw new Error("image_import_capacity");
}

async function advanceImageImport(
	ctx: {
		gateway: Options["gateway"];
		now: () => number;
		load: (id: string) => MemoryImport;
		keep: KeepFn;
		schedulePendingSettle: (id: string) => void;
	},
	id: string,
	maySend: boolean,
	signal: AbortSignal,
	persist: boolean,
): Promise<ImageImportView> {
	const entry = ctx.load(id);
	const view = entry.view;
	if (view.status === "expired") return view;
	if (view.expiresAt <= ctx.now())
		return ctx.keep(
			id,
			entry,
			{
				...view,
				status: "expired",
				errorCode: "image_import_receipt_expired",
				httpStatus: 410,
			},
			{ persist },
		);
	if (view.status === "failed") return view;
	const client = ctx.gateway().imageImports;
	if (!client || client.identity !== entry.connection)
		return ctx.keep(
			id,
			entry,
			{
				...view,
				status: "blocked",
				errorCode: "image_import_connection_changed",
				httpStatus: 409,
			},
			{ persist },
		);
	let send = !entry.attempted && maySend;
	try {
		let result: Awaited<ReturnType<typeof client.read>> | undefined;
		if (!send) {
			try {
				result = await client.read(id, signal);
			} catch (error) {
				if (!(error instanceof ImageImportError) || error.status !== 404)
					throw error;
				if (maySend && entry.bytes) send = true;
				else
					return ctx.keep(
						id,
						entry,
						{
							...view,
							status: "ready",
							errorCode: "image_import_not_admitted",
							retryAfterMs: 1000,
						},
						{ persist },
					);
			}
		}
		if (send) {
			if (!entry.bytes) throw new Error("image_import_bytes_unavailable");
			await ctx.keep(
				id,
				entry,
				{ ...view, status: "pending", errorCode: undefined },
				{ attempted: true, persist: false },
			);
			result = await client.send(id, entry.bytes, signal);
		}
		if (ctx.gateway().imageImports.identity !== entry.connection)
			return ctx.keep(
				id,
				entry,
				{
					...view,
					status: "blocked",
					errorCode: "image_import_connection_changed",
					httpStatus: 409,
				},
				{ persist },
			);
		if (!result) throw new Error("image_import_unconfirmed");
		const { receipt, retryAfterMs } = result;
		const common = {
			requestId: id,
			createdAt: Date.parse(receipt.createdAt),
			expiresAt: Date.parse(receipt.expiresAt),
			retryAfterMs,
		};
		if (receipt.status === "failed")
			return ctx.keep(
				id,
				entry,
				{
					...common,
					status: "failed",
					errorCode: receipt.error.code,
					httpStatus: result.httpStatus,
				},
				{ persist },
			);
		if (receipt.status === "succeeded")
			return ctx.keep(
				id,
				entry,
				receipt.deleted
					? {
							...common,
							status: "deleted",
							errorCode: "image_import_artifact_deleted",
						}
					: { ...common, status: "succeeded", artifact: receipt.artifact },
				{ persist },
			);
		const pendingView = await ctx.keep(
			id,
			entry,
			{ ...common, status: "pending" },
			{ persist: false },
		);
		if (persist) ctx.schedulePendingSettle(id);
		return pendingView;
	} catch (error) {
		if (ctx.gateway().imageImports?.identity !== entry.connection)
			return ctx.keep(
				id,
				entry,
				{
					...view,
					status: "blocked",
					errorCode: "image_import_connection_changed",
					httpStatus: 409,
				},
				{ persist },
			);
		if (error instanceof ImageImportError) {
			const status =
				error.status === 410
					? "expired"
					: [400, 413, 415].includes(error.status)
						? "failed"
						: [401, 403, 409].includes(error.status)
							? "blocked"
							: "unknown";
			return ctx.keep(
				id,
				entry,
				{
					...view,
					status,
					errorCode: error.code,
					httpStatus: error.status,
					retryAfterMs: error.retryAfterMs,
				},
				{ persist },
			);
		}
		return ctx.keep(
			id,
			entry,
			{
				...view,
				status: "unknown",
				errorCode: "image_import_unconfirmed",
				retryAfterMs: 1000,
			},
			{ persist },
		);
	}
}

export function createImageUpload(options: Options) {
	const { store } = options;
	const principal = options.principal ?? "local";
	const now = options.now ?? Date.now;
	const jobs = new Map<string, Promise<ImageImportView>>();
	const memory = new Map<string, MemoryImport>();
	const settling = new Set<string>();

	function load(id: string): MemoryImport {
		const cached = memory.get(id);
		if (cached) return cached;
		const row = store.read((db) => findImport(db, id, principal));
		if (!row) throw new Error("image_import_not_found");
		const loaded: MemoryImport = {
			connection: row.connection,
			originalDigest: row.original_digest,
			bytes: row.bytes,
			attempted: !!row.attempted,
			view: JSON.parse(row.view_json) as ImageImportView,
			persisted: true,
		};
		memory.set(id, loaded);
		return loaded;
	}

	const keep: KeepFn = async (id, entry, view, opts) => {
		if (opts.attempted) entry.attempted = true;
		entry.view = view;
		if (isTerminal(view.status)) entry.bytes = null;
		if (
			opts.persist &&
			(view.status === "succeeded" ||
				(view.status === "deleted" && entry.persisted))
		) {
			await store.write((db) =>
				saveImportMetadata(db, {
					id,
					principal,
					connection: entry.connection,
					digest: entry.originalDigest,
					view,
				}),
			);
			entry.persisted = true;
		} else if (
			view.status === "failed" ||
			view.status === "blocked" ||
			view.status === "unknown"
		) {
			log.warn("image.import_status", {
				subjectId: id,
				status: view.status,
				...(view.errorCode ? { reason: view.errorCode } : {}),
			});
		}
		return view;
	};

	function serial(id: string, operation: () => Promise<ImageImportView>) {
		const previous = jobs.get(id) ?? Promise.resolve();
		const job = previous.catch(() => {}).then(operation);
		jobs.set(id, job);
		void job
			.finally(() => {
				if (jobs.get(id) === job) jobs.delete(id);
			})
			.catch(() => {});
		return job;
	}

	function schedulePendingSettle(id: string) {
		if (settling.has(id)) return;
		settling.add(id);
		void (async () => {
			const deadline = now() + PENDING_SETTLE_BUDGET_MS;
			try {
				while (now() < deadline) {
					const entry = memory.get(id);
					if (!entry || entry.view.status !== "pending") return;
					const waitMs = Math.max(
						250,
						Math.min(5_000, entry.view.retryAfterMs),
					);
					await new Promise<void>((resolve) => {
						const t = setTimeout(resolve, waitMs);
						(t as { unref?: () => void }).unref?.();
					});
					const next = await serial(id, () =>
						advance(id, false, AbortSignal.timeout(15_000), true),
					);
					if (next.status !== "pending") return;
				}
			} catch {
				// Best-effort background completion for a POST that returned pending.
			} finally {
				settling.delete(id);
			}
		})();
	}

	const advance = (
		id: string,
		maySend: boolean,
		signal: AbortSignal,
		persist: boolean,
	) =>
		advanceImageImport(
			{ gateway: options.gateway, now, load, keep, schedulePendingSettle },
			id,
			maySend,
			signal,
			persist,
		);

	return {
		async upload(
			id: string,
			file: File,
			signal: AbortSignal,
			expectedConnection?: string,
		) {
			id = z.uuid().parse(id).toLowerCase();
			if (file.size > imageUploadLimits.maxInputBytes)
				throw new Error("image_too_large");
			const raw = new Uint8Array(await file.arrayBuffer());
			const digest = sha256Hex(raw);
			return serial(id, async () => {
				let prior: MemoryImport | undefined;
				try {
					prior = load(id);
				} catch {
					prior = undefined;
				}
				if (prior) {
					if (expectedConnection && prior.connection !== expectedConnection)
						throw new Error("image_import_connection_changed");
					if (prior.originalDigest !== digest)
						throw new Error("idempotency_conflict");
					return advance(id, true, signal, true);
				}
				const client = options.gateway().imageImports;
				if (expectedConnection && client.identity !== expectedConnection)
					throw new Error("image_import_connection_changed");
				const encoded = await prepareImageUpload(raw, file.type, signal);
				if (encoded.bytes.length > 16 * 1024 * 1024)
					throw new Error("image_too_large");
				if (options.gateway().imageImports.identity !== client.identity)
					throw new Error("image_import_connection_changed");
				ensureImportMemoryCapacity(memory, encoded.bytes.length, now());
				memory.set(id, {
					connection: client.identity,
					originalDigest: digest,
					bytes: encoded.bytes,
					attempted: false,
					persisted: false,
					view: {
						requestId: id,
						createdAt: now(),
						expiresAt: now() + 7 * 86400_000,
						retryAfterMs: 1000,
						status: "ready",
					},
				});
				return advance(id, true, signal, true);
			});
		},
		/** Read-only status check (`GET /api/images/imports/:id`): never writes to SQLite. */
		read: (id: string, signal: AbortSignal) =>
			serial(z.uuid().parse(id).toLowerCase(), () =>
				advance(id.toLowerCase(), false, signal, false),
			),
		resume: (id: string, signal: AbortSignal) =>
			serial(z.uuid().parse(id).toLowerCase(), () =>
				advance(id.toLowerCase(), true, signal, true),
			),
	};
}

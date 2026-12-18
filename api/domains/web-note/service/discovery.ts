import type { Database } from "bun:sqlite";
import { hash } from "../../capabilities";
import { isStandardExecutionSource } from "../../tool-runtime";
import type { HostState } from "../contracts";
import {
	discoveryHandles,
	publicEntry,
	type DiscoveryHandles,
	type DiscoverySource,
	type PublicEntry,
	type PublicGrant,
} from "../contracts/discovery";
import { active, rowOf, stateOf } from "../repository";
import { ADAPTER, type Context } from "./context";

export function conversationSource(s: HostState["source"]) {
	return s.origin !== "discovery" && isStandardExecutionSource(s);
}

/** Keep the queue's UUID contract. The full operation must match on every lookup too. */
function workId(operationId: string) {
	if (!discoveryHandles.shape.operationId.safeParse(operationId).success)
		throw Error("web_note_invalid_discovery");
	const key = hash(["web-note/curiosity", operationId]);
	return [
		key.slice(0, 8),
		key.slice(8, 12),
		"8" + key.slice(13, 16),
		"a" + key.slice(17, 20),
		key.slice(20, 32),
	].join("-");
}
function entries(ctx: Context, db: Database): PublicEntry[] {
	const catalog = ctx.publicResearch?.entriesInTransaction(db) ?? [];
	if (!catalog.length) return [];
	const valid = catalog.map((raw) => publicEntry.parse(raw));
	if (new Set(valid.map((e) => e.publicRef)).size !== valid.length) return [];
	return valid.filter((entry) => {
		if (
			entry.validUntil <= ctx.now() ||
			!entry.toolchainRevisionId.startsWith("toolchain:web.note@")
		)
			return false;
		const binding = ctx.capabilities.toolchainBindingInTransaction(
			db,
			entry.toolchainRevisionId,
		)?.binding;
		return (
			binding?.revisionId === entry.bindingRevisionId &&
			binding.document.adapterRef === ADAPTER &&
			binding.document.execution === "task" &&
			binding.document.timeLimits.runMs >= entry.durationMs
		);
	});
}
function resolve(ctx: Context, db: Database, h: DiscoveryHandles) {
	const entry = entries(ctx, db).find(
		(e) => e.publicRef === h.publicRef && hash(e) === h.version,
	);
	return entry && ctx.publicResearch?.authorizeInTransaction(db, h) === true
		? entry
		: null;
}
export function validDiscovery(
	ctx: Context,
	db: Database,
	source: DiscoverySource,
	state: Pick<
		HostState,
		"request" | "toolchainRevisionId" | "bindingRevisionId"
	>,
	completedAt?: number,
) {
	if (
		!discoveryHandles.safeParse(source.handles).success ||
		source.deadline <= (completedAt ?? ctx.now()) ||
		source.runId !== workId(source.handles.operationId)
	)
		return false;
	const entry = resolve(ctx, db, source.handles);
	return (
		!!entry &&
		hash(entry) === source.entryHash &&
		entry.request === state.request &&
		source.maxCost === entry.cost &&
		source.deadline <= entry.validUntil &&
		state.bindingRevisionId === entry.bindingRevisionId &&
		state.toolchainRevisionId === entry.toolchainRevisionId
	);
}
function owned(db: Database, op: string) {
	const row = rowOf(db, workId(op));
	if (row && (row.owner_kind !== "discovery" || row.owner_key !== op))
		throw Error("web_note_discovery_conflict");
	return row;
}
export function createDiscoveryPort(
	ctx: Context,
	available: () => boolean,
	forget: (ctx: Context, db: Database, id: string) => void,
	start: (db: Database, source: DiscoverySource, entry: PublicEntry) => string,
) {
	function lookupInTransaction(db: Database, op: string) {
		const row = owned(db, op);
		if (!row) return null;
		const base = { receiptId: row.id, observedAt: row.updated_at };
		const state = row.data_json ? stateOf(row) : null;
		if (!state) return { ...base, status: "complete" as const, note: null };
		const source = state.source;
		if (
			source.origin !== "discovery" ||
			source.handles.operationId !== op ||
			source.runId !== row.id
		)
			throw Error("web_note_discovery_conflict");
		if (active(row)) return { ...base, status: "pending" as const };
		const valid =
			available() && validDiscovery(ctx, db, source, state, row.updated_at);
		// Only attest to the text of a cited note. The note's claims are not
		// converted into verified world facts or answers about a person.
		const result = state.result;
		const urls =
			result?.sources?.flatMap((source) => {
				try {
					const url = new URL(source.url);
					return (url.protocol === "https:" || url.protocol === "http:") &&
						!url.username &&
						!url.password
						? [url.href]
						: [];
				} catch {
					return [];
				}
			}) ?? [];
		const note =
			valid &&
			result?.status === "completed" &&
			result.summary.trim() &&
			result.summary.length <= 480 &&
			urls.length
				? { summary: result.summary, urls }
				: null;
		return { ...base, status: "complete" as const, note };
	}
	return {
		grantsInTransaction(db: Database): PublicGrant[] {
			return available()
				? entries(ctx, db).map((entry) => {
						const {
							request: _request,
							toolchainRevisionId: _tool,
							bindingRevisionId: _binding,
							...safe
						} = entry;
						// A reused catalog version must not authorize changed terms.
						return { ...safe, version: hash(entry) };
					})
				: [];
		},
		startInTransaction(
			db: Database,
			input: DiscoveryHandles,
			limit: { maxCost: number; expires: number },
		) {
			const h = discoveryHandles.parse(input);
			const entry = available() && resolve(ctx, db, h);
			if (
				!entry ||
				!Number.isSafeInteger(limit.expires) ||
				limit.expires <= ctx.now() ||
				limit.maxCost !== entry.cost
			)
				throw Error("web_note_discovery_denied");
			const runId = workId(h.operationId);
			const source: DiscoverySource = {
				origin: "discovery",
				runId,
				handles: h,
				entryHash: hash(entry),
				maxCost: entry.cost,
				deadline: Math.min(
					entry.validUntil,
					limit.expires,
					ctx.now() + entry.durationMs,
				),
			};
			const old = owned(db, h.operationId);
			if (old) {
				const prior = old.data_json && stateOf(old).source;
				if (
					!prior ||
					prior.origin !== "discovery" ||
					hash(prior.handles) !== hash(h) ||
					prior.entryHash !== source.entryHash ||
					prior.deadline > limit.expires
				)
					throw Error("web_note_start_conflict");
			} else start(db, source, entry);
			return lookupInTransaction(db, h.operationId)!;
		},
		lookupInTransaction,
		cancelInTransaction(db: Database, op: string) {
			const row = owned(db, op);
			if (!row) {
				// Same writer as admission. Fence an in-flight request which
				// has not reached this owner yet; it cannot arrive after cancel.
				const at = ctx.now();
				db.query(
					"INSERT INTO web_note_runs(id,owner_kind,owner_key,state,revision,deadline,created_at,updated_at) VALUES (?,'discovery',?,'cancelled',0,?,?,?)",
				).run(workId(op), op, at, at, at);
				return true;
			}
			if (row.data_json) forget(ctx, db, row.id);
			return true;
		},
	};
}

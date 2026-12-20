import { CONTRACT_VERSIONS } from "eumenes-memory";
import { getForgetReceipt } from "eumenes-memory/sqlite";
import type { Database } from "bun:sqlite";
import { sha256Hex } from "../../../infrastructure/digest";
import { PRINCIPAL, PROFILE_SCOPE, FORGET_MAX_ITEMS } from "../contracts";
import { readSettings } from "../repository";
import {
	deleteResultRows,
	unmodifiedResults,
} from "../repository/retired-results";
import type { MemoryService } from "./index";
import type { ObservedSources } from "./observed-result";
import {
	candidatesOfFacts,
	excludedCandidateIds,
	factKey,
} from "./candidate-closure";

function selection(db: Database, sources: ObservedSources) {
	const rows = unmodifiedResults(db, [...sources.keys()]).filter(
		(r) => sha256Hex(r.text) === r.digest,
	);
	const bySource: Record<string, number> = {};
	for (const row of rows)
		bySource[row.source] = (bySource[row.source] ?? 0) + 1;
	const digest = sha256Hex(
		JSON.stringify(rows.map((r) => [r.itemId, r.semanticKey, r.digest])),
	);
	return { rows, preview: { count: rows.length, bySource, digest } };
}

export function previewResultRemoval(db: Database, sources: ObservedSources) {
	return selection(db, sources).preview;
}

function accessForRemoval(db: Database) {
	return {
		principal: PRINCIPAL,
		scopeKeys: [PROFILE_SCOPE],
		purpose: "memory.forget",
		policyRevision: String(readSettings(db).revision),
	};
}

/** Called after the registered consumers have released their references. The receipt and
 * each tombstone must belong to this very operation, even across a restart. */
export function finishRemovedResults(
	db: Database,
	pending: { forgetId: string; itemIds: readonly string[] },
) {
	if (
		!db.inTransaction ||
		!pending.itemIds.length ||
		pending.itemIds.length > FORGET_MAX_ITEMS
	)
		throw new Error("invalid_removal_scope");
	const receipt = getForgetReceipt(db, {
		contractVersion: CONTRACT_VERSIONS.lifecycle,
		access: accessForRemoval(db),
		forgetId: pending.forgetId,
	});
	if (receipt.status !== "found" || !receipt.receipt.completed)
		throw new Error("result_references_pending");
	deleteResultRows(db, pending.itemIds, pending.forgetId);
	return pending.itemIds.length;
}

/** Offline maintenance only. Recompute the entire selection before the first durable journal write. */
export function removeResults(
	db: Database,
	memory: MemoryService,
	sources: ObservedSources,
	expected: ReturnType<typeof previewResultRemoval>,
) {
	const { rows, preview } = selection(db, sources);
	if (preview.digest !== expected.digest || rows.length !== expected.count)
		throw new Error("result_selection_changed");
	if (!rows.length) return 0;
	if (!db.inTransaction || rows.length > FORGET_MAX_ITEMS)
		throw new Error("invalid_removal_scope");
	const itemIds = rows.map((r) => r.itemId);
	const access = accessForRemoval(db);
	const facts = new Set(
		rows.map((r) =>
			factKey({
				subject: "self",
				kind: "personal_fact",
				semanticKey: r.semanticKey,
			}),
		),
	);
	if (
		excludedCandidateIds(db, access).length ||
		candidatesOfFacts(db, access, facts, new Set(itemIds)).length
	)
		throw new Error("linked_candidates");
	const result = memory.forgetInTransaction(db, {
		conversationId: "main",
		itemIds,
		messageIds: [],
	});
	if (
		result.blockedMessageIds.length ||
		result.forgottenItemIds.length !== itemIds.length ||
		result.forgottenItemIds.some((id) => !itemIds.includes(id))
	)
		throw new Error("unexpected_forget_scope");
	const pending = { itemIds, forgetId: result.forgetId };
	return result.completed ? finishRemovedResults(db, pending) : pending;
}

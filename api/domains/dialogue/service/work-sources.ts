import type { Database } from "bun:sqlite";
import type { DialogueDeps } from "./context";
import type { WorkSource } from "../repository/work-intake";

export function source(
	deps: DialogueDeps,
	db: Database,
	conversationId: string,
	id: string,
) {
	const found = deps.conversation.sourceInTransaction(db, id);
	if (
		found.state !== "available" ||
		found.message.conversationId !== conversationId ||
		deps.memory?.isSourceRevokedInTransaction(db, id)
	)
		return null;
	const memory = deps.memory;
	if (memory && found.message.role === "assistant" && found.message.runId) {
		const refs = memory.referenceInputs.readRunInTransaction(
			db,
			found.message.runId,
		);
		if (refs && !memory.argumentSourcesCurrentInTransaction(db, refs.sources))
			return null;
	}
	return found;
}

export function currentWorkSources(
	deps: DialogueDeps,
	db: Database,
	conversationId: string,
	sources: readonly WorkSource[],
) {
	return sources.every(
		(ref) =>
			source(deps, db, conversationId, ref.id)?.revision === ref.revision,
	);
}

export function featureEvidenceInTransaction(
	deps: DialogueDeps,
	db: Database,
	conversationId: string,
	sources: readonly WorkSource[],
) {
	return sources.flatMap((ref) => {
		const found = source(deps, db, conversationId, ref.id);
		return found?.revision === ref.revision
			? [
					{
						speaker: found.message.role,
						text: found.message.text.slice(0, 1600),
					},
				]
			: [];
	});
}

function parseInstantRequest(
	request: string | null | undefined,
): Record<string, unknown> | undefined {
	if (!request) return undefined;
	try {
		const inputs: unknown = JSON.parse(request);
		if (inputs && typeof inputs === "object" && !Array.isArray(inputs))
			return inputs as Record<string, unknown>;
	} catch {
		// A request that was shortened in storage cannot supply exact previous conditions.
	}
	return undefined;
}

/** Reuse the recorded inputs of the completed calculation the current request refers to. */
export function previousInstantInputsInTransaction(
	deps: DialogueDeps,
	db: Database,
	conversationId: string,
	sources: readonly WorkSource[],
	toolchainId: string,
): Record<string, unknown> | undefined {
	const runs = new Set(
		sources.flatMap((ref) => {
			const saved = source(deps, db, conversationId, ref.id);
			return saved?.revision === ref.revision && saved.message.runId
				? [saved.message.runId]
				: [];
		}),
	);
	const requests = [...runs].flatMap((runId) => {
		const chosen = deps.toolchains?.usageOfRunInTransaction?.(db, runId);
		return chosen?.toolchainId === toolchainId &&
			chosen.outcome === "completed" &&
			chosen.request
			? [chosen.request]
			: [];
	});
	return requests.length === 1 ? parseInstantRequest(requests[0]) : undefined;
}

/** Return the most recent completed instant call's inputs recorded in the given conversation message IDs. */
export function latestInstantInputsInTransaction(
	deps: DialogueDeps,
	db: Database,
	conversationId: string,
	messageIds: readonly string[],
	toolchainId: string,
): Record<string, unknown> | undefined {
	const revokedRuns = new Set<string>();
	for (const id of messageIds) {
		const raw = deps.conversation.sourceInTransaction(db, id);
		if (
			raw.state === "available" &&
			raw.message.runId &&
			!source(deps, db, conversationId, id)
		)
			revokedRuns.add(raw.message.runId);
	}
	const seenRuns = new Set<string>();
	for (let i = messageIds.length - 1; i >= 0; i--) {
		const saved = source(deps, db, conversationId, messageIds[i]!);
		const runId = saved?.message.runId;
		if (!runId || seenRuns.has(runId) || revokedRuns.has(runId)) continue;
		seenRuns.add(runId);
		const chosen = deps.toolchains?.usageOfRunInTransaction?.(db, runId);
		if (chosen?.toolchainId === toolchainId && chosen.outcome === "completed") {
			const parsed = parseInstantRequest(chosen.request);
			if (parsed) return parsed;
		}
	}
	return undefined;
}

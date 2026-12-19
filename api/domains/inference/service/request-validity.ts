import type { Database } from "bun:sqlite";
import type { Connection, SettingsService } from "../../settings";
import type { AnswerAuthority } from "../contracts";
import type { RequestRow } from "../repository";
import type { Running } from "./execute-types";
import type { InferenceMemoryLedger } from "./memory-ledger";

/** Whether a request may still run or be adopted under the settings and parents it was captured with. */
export function createRequestValidity({
	ledger,
	settings,
	active,
}: {
	ledger: InferenceMemoryLedger;
	settings: SettingsService;
	/** Requests running now: a TTS request lives while its parent answer is still arriving. */
	active: Map<string, Running>;
}) {
	function resolve(row: RequestRow) {
		const id = row.snapshot.routes[row.purpose].fallbackId;
		const resource = row.snapshot.resources.find((r) => r.id === id);
		const connection = row.snapshot.connections.find(
			(c) => c.id === resource?.connectionId,
		);
		return resource && connection ? { resource, connection } : null;
	}
	function currentBackgroundPolicy(db: Database, row: RequestRow) {
		if (!row.subject.startsWith("background:")) return true;
		const current = settings.inTransaction(db);
		if (ledger.getRequest(db, row.id)?.curationRoute)
			return (
				(current.curationLarmEpoch ?? 0) ===
				(row.snapshot.curationLarmEpoch ?? 0)
			);
		return current.revision === row.snapshot.revision;
	}
	function allowed(db: Database, row: RequestRow, connection?: Connection) {
		return (
			ledger.getRequest(db, row.id)?.status === "pending" &&
			(!row.answerAuthority || row.answerAuthority(db) === "running") &&
			currentBackgroundPolicy(db, row) &&
			row.deadline > Date.now() &&
			settings.valid(db, row.snapshot, row.purpose, connection) &&
			row.parents.every((id) =>
				row.purpose === "tts" ? usable(db, id) : valid(db, id),
			)
		);
	}

	function valid(db: Database, id: string) {
		const row = ledger.getRequest(db, id);
		return !!row && validAdopted(db, row, row.answerAuthority?.(db));
	}

	function validAdopted(
		db: Database,
		row: RequestRow,
		state: ReturnType<AnswerAuthority> | undefined,
	) {
		const adoption = typeof state === "object" ? state : null;
		if (
			(row.answerAuthority
				? adoption?.requestId !== row.id
				: row.status !== "accepted") ||
			!currentBackgroundPolicy(db, row) ||
			!row.parents.every((parent) =>
				row.purpose === "tts" ? usable(db, parent) : valid(db, parent),
			)
		)
			return false;
		const connection = adoption
			? row.snapshot.connections.find((c) => c.id === adoption.connectionId)
			: ledger.hasAcceptedCloudAttempt(db, row.id)
				? resolve(row)?.connection
				: undefined;
		if (adoption?.connectionId && !connection) return false;
		return settings.valid(db, row.snapshot, row.purpose, connection);
	}

	// TTS is provisional while its parent answer is still arriving. It cannot
	// outlive cancellation/revocation or authorize a non-TTS dependent request.
	function usable(db: Database, id: string): boolean {
		const row = ledger.getRequest(db, id);
		if (!row) return false;
		const state = row.answerAuthority?.(db);
		if (state === null || state === "ended") return false;
		if (typeof state === "object" || row.status === "accepted")
			return validAdopted(db, row, state);
		if (
			row.status !== "pending" ||
			row.purpose !== "llm" ||
			row.deadline <= Date.now() ||
			!row.parents.every((parent) => valid(db, parent))
		)
			return false;
		const running = active.get(id);
		const completed = ledger.latestSucceededAttempt(db, id);
		if ((!running || running.controller.signal.aborted) && !completed) {
			// A request no call has tried yet stands as it was captured: the host's own words before the run's first
			// model call (the router decides by LARM's context judgment, not by a call of this request) are spoken under
			// its settings and parents. One whose call failed or was stopped does not.
			if (running) return false;
			const tried = ledger.hasAnyAttempt(db, id);
			return !tried && settings.valid(db, row.snapshot, row.purpose);
		}
		const connection =
			running?.connection ??
			(completed?.source === "cloud"
				? row.snapshot.connections.find((c) => c.id === completed.connectionId)
				: undefined);
		return settings.valid(db, row.snapshot, row.purpose, connection);
	}

	return { resolve, allowed, valid, usable };
}

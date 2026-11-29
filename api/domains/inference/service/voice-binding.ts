import type { Database } from "bun:sqlite";
import type { RequestRow } from "../repository";
import type { InferenceMemoryLedger } from "./memory-ledger";

export function createVoiceBinding(
	ledger: InferenceMemoryLedger,
	valid: (db: Database, id: string) => boolean,
	allowed: (db: Database, row: RequestRow) => boolean,
) {
	return function bindInTransaction(
		db: Database,
		voiceSubject: string,
		runSubject: string,
		deadline?: number,
		transcriptions: string[] = [],
	) {
		const transcription = ledger.findRequest(db, voiceSubject, "asr");
		if (transcription && !valid(db, transcription.id))
			throw new Error("permission_revoked");
		const policy = ledger.findRequest(db, voiceSubject, "llm");
		if (!policy || policy.status !== "pending")
			throw new Error("invalid_voice_inference");
		if (!allowed(db, policy)) throw new Error("permission_revoked");
		if (
			transcriptions.length > 32 ||
			new Set(transcriptions).size !== transcriptions.length
		)
			throw new Error("invalid_voice_inference");
		for (const id of transcriptions) {
			const r = ledger.getRequest(db, id);
			if (
				!r ||
				r.purpose !== "asr" ||
				r.status !== "accepted" ||
				!valid(db, id)
			)
				throw new Error("permission_revoked");
		}
		const parents = [
			...new Set([
				...(transcription ? [transcription.id] : []),
				...transcriptions,
			]),
		];
		if (parents.length) {
			ledger.updateRequest(db, policy.id, { parents });
			const tts = ledger.findRequest(db, voiceSubject, "tts");
			if (tts)
				ledger.updateRequest(db, tts.id, { parents: [...parents, policy.id] });
		}
		const current = ledger.getRequest(db, policy.id);
		const nextDeadline = Math.min(
			current?.deadline ?? policy.deadline,
			deadline ?? Number.MAX_SAFE_INTEGER,
		);
		ledger.updateRequest(db, policy.id, {
			subject: runSubject,
			deadline: nextDeadline,
		});
	};
}

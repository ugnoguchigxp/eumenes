import type {
	AnswerInference,
	DialogueInference,
	Receipt,
	VoiceInferenceSource,
} from "../../inference";
import { defaults } from "../../settings";
/** Synthetic authority fixture; real inference policy is tested separately. */
export function withVoiceAuthority(
	port: AnswerInference &
		Pick<VoiceInferenceSource, "transcribe" | "speak" | "prepareVoice">,
): VoiceInferenceSource & DialogueInference {
	const requests = new Map<
		string,
		{ subject: string; purpose: string; accepted: boolean }
	>();
	const snapshot = defaults({});
	const capture = (subject: string, purpose: string) => {
		const id = crypto.randomUUID();
		requests.set(id, { subject, purpose, accepted: false });
		return id;
	};
	const receipt = (requestId: string, value: Receipt["value"]): Receipt => ({
		requestId,
		attemptId: crypto.randomUUID(),
		value,
	});
	return {
		...port,
		captureInTransaction: (_db, subject, purpose) => capture(subject, purpose),
		snapshotFor: () => snapshot,
		requestFor: (_db, subject, purpose) =>
			[...requests].find(
				([, r]) => r.subject === subject && r.purpose === purpose,
			)?.[0] ?? null,
		executeRequest: async (id, input, signal) => {
			const purpose = requests.get(id)?.purpose;
			if (purpose === "asr" && input instanceof Uint8Array)
				return receipt(id, await port.transcribe(input, signal));
			if (purpose === "tts" && typeof input === "string")
				return receipt(id, await port.speak(input, signal));
			if (purpose === "llm" && Array.isArray(input))
				return receipt(id, await port.answer(input, signal));
			throw new Error("unexpected_voice_request");
		},
		bindInTransaction: (_db, _voice, run) => {
			capture(run, "llm");
		},
		acceptInTransaction: (_db, r) => {
			const request = requests.get(r.requestId);
			if (!request) return false;
			request.accepted = true;
			return true;
		},
		validRequest: (id) => requests.has(id),
		validInTransaction: (_db, id) => requests.has(id),
		cancelRequestsInTransaction: (_db, ids) => {
			for (const id of ids)
				if (!requests.get(id)?.accepted) requests.delete(id);
		},
	};
}

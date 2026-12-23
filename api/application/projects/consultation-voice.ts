import type { DialogueService } from "../../domains/dialogue";
import type { InferenceService } from "../../domains/inference";
import type { createConsultationDialogue } from "./consultation-dialogue";
type Host = ReturnType<typeof createConsultationDialogue>;
export function consultationVoice(
	service: DialogueService,
	host: Host,
	turns: Pick<
		InferenceService,
		| "bindInTransaction"
		| "requestFor"
		| "validInTransaction"
		| "acceptHostAnswerInTransaction"
	>,
): DialogueService {
	return {
		...service,
		submitVoice(input, subject, ids, link, signal) {
			if (!input.viewing?.screen && !host.conversationEnabled())
				return service.submitVoice(input, subject, ids, link, signal);
			if (
				input.conversationId !== "main" ||
				!input.utteranceId ||
				subject !== input.utteranceId ||
				subject !== input.requestId
			)
				throw new Error("voice_turn_inactive");
			const { utteranceId, ...sent } = input;
			return host.submit(
				sent,
				(_input, before, after) =>
					service.submitVoice(
						input,
						subject,
						ids,
						(db, run) => {
							before?.(db);
							link(db, run);
							after?.(db, run);
						},
						signal,
					),
				{
					utteranceId,
					signal,
					valid(db) {
						if (
							!ids.length ||
							!ids.every((id) => turns.validInTransaction(db, id))
						)
							throw new Error("permission_revoked");
					},
					link(db, run) {
						turns.bindInTransaction(db, utteranceId, run.id, undefined, ids);
						link(db, run);
					},
					acceptAnswer(db, run) {
						link(db, run);
						const requestId = turns.requestFor(db, run.id, "llm");
						if (
							!requestId ||
							!turns.acceptHostAnswerInTransaction(db, requestId)
						)
							throw new Error("permission_revoked");
					},
				},
			);
		},
		get: (id) => host.get(id) ?? service.get(id),
		answerText: (id) =>
			host.get(id) ? host.answer(id) : service.answerText(id),
		answerContext: (id) =>
			host.get(id)
				? { answer: host.answer(id) ?? "", turns: [] }
				: service.answerContext(id),
		subscribeProgress: (id, fn) =>
			host.get(id) ? host.subscribe(id, fn) : service.subscribeProgress(id, fn),
		subscribeAnswerStream: (id, fn) =>
			host.get(id) ? () => {} : service.subscribeAnswerStream(id, fn),
		stopReply: (id) =>
			host.get(id) ? host.stopReply(id) : service.stopReply(id),
		recordHeardInTransaction(db, id, heard, text, playback) {
			if (!host.heard(db, id, heard === "full"))
				service.recordHeardInTransaction(db, id, heard, text, playback);
		},
		async waitForTerminal(id, options = {}) {
			const run = host.get(id);
			if (!run) return service.waitForTerminal(id, options);
			if (
				options.signal?.aborted ||
				!["queued", "running"].includes(run.status)
			)
				return run;
			return new Promise((resolve) => {
				const end = () => {
					stop();
					clearTimeout(timer);
					options.signal?.removeEventListener("abort", end);
					resolve(host.get(id));
				};
				const timer = setTimeout(end, options.timeoutMs ?? 300000);
				const stop = host.subscribe(id, (p) => {
					if (!["queued", "running"].includes(p.status)) queueMicrotask(end);
				});
				options.signal?.addEventListener("abort", end, { once: true });
			});
		},
	};
}

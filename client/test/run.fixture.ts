import type { Run } from "../../api/domains/dialogue/contracts";

export const queuedRun: Run = {
	id: "r1",
	requestId: "q1",
	conversationId: "c1",
	utteranceId: null,
	status: "queued",
	revision: 1,
	inputMessageId: "m1",
	answerMessageId: null,
	error: null,
	jobId: null,
	deadlineAt: null,
	sourceKind: "manual",
	scheduleId: null,
	occurrenceId: null,
	specialistSessionId: null,
	createdAt: "2026-10-10T00:00:00.000Z",
	updatedAt: "2026-10-10T00:00:00.000Z",
};

import type { Database } from "bun:sqlite";
import type { DiagnosticsPort, DiagnosticScope } from "../../domains/dialogue";
import type { QueueService } from "../../domains/queue";
import type { SchedulerService } from "../../domains/scheduler";
import type { ScheduleDto } from "../../domains/scheduler/contracts";

const PROMPT = "dialogue.prompt";
const SCHEDULES = 5;
const OCCURRENCES = 3;

const reason = (value: string | null | undefined) =>
	value && /^[a-z][a-z0-9_]{0,79}(?: \(\+\d+ earlier\))?$/u.test(value)
		? value
		: value
			? "detail_unavailable"
			: null;

export function createSchedulerDiagnostics(deps: {
	scheduler: SchedulerService;
	queue: QueueService;
}): DiagnosticsPort {
	const { scheduler, queue } = deps;
	function job(db: Database, id: string | null) {
		if (!id) return null;
		const saved = queue.getInTransaction(db, id);
		return {
			id,
			state: saved?.state ?? "unavailable",
			reason: reason(saved?.errorCode),
		};
	}
	function conversationResult(
		scope: DiagnosticScope,
		scheduleId: string,
		occurrenceId: string,
		id: string,
	) {
		const run = scope.run(id);
		if (
			!run ||
			run.scheduleId !== scheduleId ||
			run.occurrenceId !== occurrenceId
		)
			return null;
		return {
			id: run.id,
			state: run.status,
			reason: reason(run.error),
			answerSaved: scope.answerSaved(run),
			jobId: run.jobId,
		};
	}
	return {
		readInTransaction(db, scope, target) {
			const promptTarget = {
				kind: PROMPT,
				key: "conversationId",
				value: scope.conversationId,
			};
			const requested = target.id
				? scheduler.getInTransaction(db, target.id)
				: null;
			const candidates = target.id
				? requested
					? [requested]
					: []
				: scheduler.schedulesForTargetInTransaction(
						db,
						promptTarget,
						SCHEDULES + 1,
					);
			function readable(row: ScheduleDto) {
				const payload = row.targetPayload as { conversationId?: string } | null;
				if (
					row.targetKind !== PROMPT ||
					payload?.conversationId !== scope.conversationId
				)
					return false;
				// Conversation registration uses the user run ID as its request ID. If that source still exists,
				// the dialogue port checks its current authority before the reservation is shown.
				return scope.registrationVisible(row.requestId);
			}
			const visible = candidates.filter(readable);
			const limited =
				visible.length > SCHEDULES || candidates.length > SCHEDULES;
			const items = visible.slice(0, SCHEDULES).map((row) => {
				const history = scheduler.occurrencesInTransaction(
					db,
					row.id,
					OCCURRENCES + 1,
					target.at,
				);
				return {
					id: row.id,
					kind: "conversation_reply",
					state: row.state,
					anchorAt: row.anchorAt,
					intervalMs: row.intervalMs,
					nextDueAt: row.state === "active" ? row.nextDueAt : null,
					deferReason: reason(row.deferReason),
					historyLimited: history.length > OCCURRENCES,
					occurrences: history.slice(0, OCCURRENCES).map((o) => {
						const result = o.subjectRef
							? conversationResult(scope, row.id, o.id, o.subjectRef)
							: null;
						return {
							id: o.id,
							scheduledAt: o.scheduledAt,
							state: o.state,
							reason: reason(o.reason),
							job: job(db, o.jobId),
							result,
							...(result?.jobId && result.jobId !== o.jobId
								? { laterJob: job(db, result.jobId) }
								: {}),
						};
					}),
				};
			});
			return {
				coverage:
					limited || items.some((item) => item.historyLimited)
						? "partial"
						: "complete",
				scope: {
					conversation: "current_conversation",
					conversationSchedules: limited ? "limited" : "retained_records_only",
					...(target.at ? { scheduledAt: target.at } : {}),
					...(limited ? { scheduleLimit: String(SCHEDULES) } : {}),
					history: "retained_records_only",
				},
				items,
			};
		},
	};
}

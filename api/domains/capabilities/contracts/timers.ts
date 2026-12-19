import { z } from "zod";
import { dateTimeWithOffset } from "../../../infrastructure/iso-date-time";

const label = z.string().trim().min(1).max(80);
// Frozen inputs of timers.manage@1 keep their persisted schema hashes.
const timerStates = ["active", "elapsed", "cancelled"] as const;
const timerResultStates = [...timerStates, "paused"] as const;

export const timerStart = z
	.object({
		durationSeconds: z.number().int().min(1).max(86400),
		label: label.optional(),
	})
	.strict();
export const timerList = z
	.object({
		timerId: z.uuid().optional(),
		state: z.enum(timerStates).optional(),
	})
	.strict();
export const timerCancel = z
	.object({
		timerId: z.uuid(),
		expectedRevision: z.number().int().min(0),
	})
	.strict();
export const timerCommand = z.discriminatedUnion("operation", [
	timerStart.extend({ operation: z.literal("start") }),
	timerList.extend({ operation: z.literal("list") }),
	timerCancel.extend({ operation: z.literal("cancel") }),
]);

/**
 * Answers to the questions of a timer command, and the raw h/m/s of the timer form.
 * `timerDurationAnswer` is referenced only by the frozen binding@1-3 / artifact@1-2; newer
 * revisions ask no duration.
 */
export const timerDurationAnswer = z.strictObject({
	durationSeconds: z.number().int().min(1).max(86400),
});
export const timerTargetAnswer = z.strictObject({ timerId: z.uuid() });
const clockDigits = z.string().regex(/^\d{1,5}$/);
export const timerHms = z.strictObject({
	hours: clockDigits,
	minutes: clockDigits,
	seconds: clockDigits,
});

export const timerResultContext = z
	.object({
		version: z.literal(1),
		kind: z.literal("timer_action"),
		action: z.enum([
			"started",
			"listed",
			"cancelled",
			"dismissed",
			"unchanged",
			"failed",
		]),
		observedAt: dateTimeWithOffset,
		items: z
			.array(
				z
					.object({
						id: z.uuid(),
						revision: z.number().int().nonnegative(),
						label: z.string().max(80),
						state: z.enum(timerResultStates),
						durationSeconds: z.number().int().min(1).max(86400),
						remainingSeconds: z.number().int().min(0).max(86400),
						dueAt: dateTimeWithOffset,
					})
					.strict(),
			)
			.max(50),
		complete: z.boolean(),
		errorCode: z
			.string()
			.regex(/^[a-z_]{1,80}$/)
			.nullable(),
	})
	.strict();
export type TimerResultContext = z.infer<typeof timerResultContext>;

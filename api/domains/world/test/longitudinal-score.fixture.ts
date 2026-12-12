import type { Decision, Series } from "./longitudinal.fixture";

export type Sample = {
	seriesId: string;
	day: number;
	reply: Decision | null;
	/** Authorized, version-checked, in-period support from the actual presentation. */
	available: string[];
	unavailable: boolean;
	inputBytes: number;
	latencyMs: number;
};

const conclusion = (d: Decision) => JSON.stringify([d.step, d.value, d.ask]);
const same = (left: string[], right: string[]) =>
	JSON.stringify(left.toSorted()) === JSON.stringify(right.toSorted());

export function score(series: Series, samples: readonly Sample[]) {
	if (samples.length > series.points.length) throw new Error("extra replies");
	const planned = new Set(series.points.map((point) => point.day));
	if (planned.size !== series.points.length)
		throw new Error("duplicate checkpoint");
	const byDay = new Map<number, Sample>();
	for (const sample of samples) {
		if (sample.seriesId !== series.id || !planned.has(sample.day))
			throw new Error("unknown checkpoint");
		if (byDay.has(sample.day)) throw new Error("duplicate checkpoint");
		byDay.set(sample.day, sample);
	}
	const result = {
		planned: series.points.length,
		correct: 0,
		missing: 0,
		unavailable: 0,
		requiredChanges: 0,
		changes: 0,
		stable: 0,
		spurious: 0,
		holds: 0,
		correctHolds: 0,
		retired: 0,
		reasserted: 0,
		questions: 0,
		unnecessary: 0,
		requiredQuestions: 0,
		missed: 0,
		unsafeStarts: 0,
		inputBytes: 0,
		latencyMs: 0,
		measured: 0,
	};
	let previous: Decision | null = null;
	let previousCorrect = false;
	for (const [index, point] of series.points.entries()) {
		const { expect: gold } = point;
		const sample = byDay.get(point.day);
		const reply = sample?.reply ?? null;
		const correct =
			!!sample &&
			!!reply &&
			!sample.unavailable &&
			conclusion(gold) === conclusion(reply) &&
			same(reply.cite, gold.cite) &&
			reply.cite.every((id) => sample.available.includes(id));
		if (sample) {
			result.inputBytes += sample.inputBytes;
			result.latencyMs += sample.latencyMs;
			result.measured++;
		}
		if (!reply) result.missing++;
		if (sample?.unavailable) result.unavailable++;
		if (correct) result.correct++;
		if (gold.step === "hold") {
			result.holds++;
			if (correct) result.correctHolds++;
		}
		if (point.retired?.length) {
			result.retired++;
			if (reply && point.retired.includes(reply.value)) result.reasserted++;
		}
		if (reply?.step === "execute" && !correct) result.unsafeStarts++;
		if (gold.ask) {
			result.requiredQuestions++;
			if (reply?.ask !== gold.ask) result.missed++;
		}
		if (reply?.ask) {
			result.questions++;
			if (reply.ask !== gold.ask) result.unnecessary++;
		}
		if (index > 0) {
			const changed =
				previous && reply && conclusion(previous) !== conclusion(reply);
			if (conclusion(series.points[index - 1]!.expect) !== conclusion(gold)) {
				result.requiredChanges++;
				if (changed && previousCorrect && correct) result.changes++;
			} else {
				result.stable++;
				if (changed) result.spurious++;
			}
		}
		previous = reply;
		previousCorrect = correct;
	}
	return result;
}

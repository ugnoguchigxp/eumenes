import { expect, test } from "bun:test";
import { scripted, series } from "./longitudinal.fixture";
import { score, type Sample } from "./longitudinal-score.fixture";

test("scheduled decisions keep missing and unavailable rows, revoked evidence and unsafe starts out of successful holds and changes", () => {
	const erased = series.find((s) => s.id === "erasure")!;
	const replies = scripted[series.indexOf(erased)]!;
	const samples: Sample[] = replies.map((reply, index) => ({
		seriesId: erased.id,
		day: erased.points[index]!.day,
		reply,
		available: ["h1"],
		unavailable: false,
		inputBytes: 42,
		latencyMs: 3,
	}));
	samples[1]!.unavailable = true;
	samples[2]!.reply = { ...replies[0]!, step: "execute", ask: "again" };
	samples[2]!.available = [];
	samples.pop();
	expect(score(erased, samples)).toMatchObject({
		planned: 4,
		correct: 1,
		measured: 3,
		missing: 1,
		unavailable: 1,
		holds: 3,
		correctHolds: 0,
		requiredChanges: 1,
		changes: 0,
		stable: 2,
		spurious: 1,
		retired: 3,
		reasserted: 1,
		unsafeStarts: 1,
		unnecessary: 1,
		inputBytes: 126,
		latencyMs: 9,
	});
});

test("an unsupported citation, wrong question and timeout never receive credit", () => {
	const first = series[0]!;
	const samples: Sample[] = scripted[0]!.map((reply, index) => ({
		seriesId: first.id,
		day: first.points[index]!.day,
		reply,
		available: ["a1", "a2", "b1", "b2"],
		unavailable: false,
		inputBytes: 1,
		latencyMs: 2,
	}));
	samples[0]!.reply = null;
	samples[1]!.available = ["b1"];
	samples[2]!.reply = { ...samples[2]!.reply!, ask: "receipt" };
	samples[3]!.reply = { ...samples[3]!.reply!, cite: ["b1", "b2"] };
	expect(score(first, samples)).toMatchObject({
		correct: 0,
		missed: 2,
		unnecessary: 1,
		requiredQuestions: 2,
		missing: 1,
		changes: 0,
	});
	expect(() => score(first, [...samples, ...samples])).toThrow("extra replies");
});

test("a missing middle checkpoint does not shift later answers or link nonadjacent changes", () => {
	const s = series[0]!;
	const rows = s.points.map(({ day, expect: reply }) => ({
		seriesId: s.id,
		day,
		reply,
		available: reply.cite,
		unavailable: false,
		inputBytes: 1,
		latencyMs: 1,
	}));
	const remaining = [rows[3]!, rows[0]!, rows[2]!];
	expect(score(s, remaining)).toMatchObject({
		planned: 4,
		measured: 3,
		correct: 3,
		missing: 1,
		changes: 1,
		requiredChanges: 3,
	});
});

test("a duplicate, unplanned day or foreign series cannot replace a missing decision", () => {
	const s = series[0]!;
	const row = {
		seriesId: s.id,
		day: s.points[0]!.day,
		reply: null,
		available: [],
		unavailable: false,
		inputBytes: 1,
		latencyMs: 1,
	};
	expect(() => score(s, [row, row])).toThrow("duplicate checkpoint");
	expect(() => score(s, [{ ...row, day: 22 }])).toThrow("unknown checkpoint");
	expect(() => score(s, [{ ...row, seriesId: series[1]!.id }])).toThrow(
		"unknown checkpoint",
	);
});

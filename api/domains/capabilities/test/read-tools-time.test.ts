import { expect, test } from "bun:test";
import {
	historyRange,
	historyTimeMs,
	readToolInputs,
} from "../contracts/read-tools";

const now = Date.parse("2026-11-28T23:50:00+09:00");

test("a history read takes the time as the conversation's input shows it, or as ISO 8601 with an offset", () => {
	// The form of a summary's range and of `今:` (no year): the latest such moment not after now, Japan time.
	expect(historyTimeMs("11-28 23:43", now)).toBe(
		Date.parse("2026-11-28T23:43:00+09:00"),
	);
	expect(historyTimeMs("11-28（土）23:43", now)).toBe(
		Date.parse("2026-11-28T23:43:00+09:00"),
	);
	// The minute the newest word was said in is not the future.
	expect(historyTimeMs("11-28 23:50", now)).toBe(
		Date.parse("2026-11-28T23:50:00+09:00"),
	);
	// A date later in the year than now is last year's.
	expect(historyTimeMs("12-31 10:00", now)).toBe(
		Date.parse("2025-12-31T10:00:00+09:00"),
	);
	expect(historyTimeMs("2026-10-30T00:00:00+09:00", now)).toBe(
		Date.parse("2026-10-30T00:00:00+09:00"),
	);
	for (const bad of [
		"昨日",
		"2026-10-30",
		"2026-10-30T00:00:00",
		"13-40 99:99",
		"",
	])
		expect(historyTimeMs(bad, now)).toBeNull();
});

test("the read's arguments accept both forms and refuse a range that ends before it starts", () => {
	const parse = (value: unknown) =>
		readToolInputs.read_history.safeParse(value);
	expect(parse({ from: "11-28 23:43", until: "11-28 23:44" }).success).toBe(
		true,
	);
	expect(
		parse({ from: "2026-11-28T23:43:00+09:00", query: "紅葉" }).success,
	).toBe(true);
	expect(parse({ from: "きのう" }).success).toBe(false);
	expect(parse({ from: "11-28 23:44", until: "11-28 23:43" }).success).toBe(
		false,
	);
	// A summary's range said within one minute: `until` names the minute and covers the whole of it.
	expect(parse({ from: "11-28 23:43", until: "11-28 23:43" }).success).toBe(
		true,
	);
	expect(
		historyRange({ from: "11-28 23:43", until: "11-28 23:43" }, now),
	).toEqual({
		from: "2026-11-28T14:43:00.000Z",
		until: "2026-11-28T14:44:00.000Z",
	});
	// An exact time is the bound itself.
	expect(historyRange({ until: "2026-11-28T23:43:00+09:00" }, now)).toEqual({
		until: "2026-11-28T14:43:00.000Z",
	});
});

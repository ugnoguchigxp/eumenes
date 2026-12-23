import { expect, test } from "bun:test";
import { createSceneryClock } from "../src/parts/climate/clock";
import { atmosphere, inputsOf } from "../src/parts/climate/atmosphere";
import { defaultSceneryChoice } from "../src/parts/climate/choice";

test("saved scenery is immediate, changes ease for six seconds and can be redirected", () => {
	const clock = createSceneryClock();
	const night = { time: "night", season: "winter", weather: "rain" } as const;
	clock.environment(night);
	expect(clock.frame(0, 0, false, false)).toMatchObject({ night: 1, rain: 1 });
	const day = { ...night, time: "day", weather: "snow" } as const;
	clock.environment(day);
	expect(clock.frame(1, 1, false, true).rain).toBe(1);
	clock.environment({ ...day });
	const mid = clock.frame(4, 3, false, true);
	expect(mid).toMatchObject({ rain: 0.5, snow: 0.5 });
	clock.environment(night);
	expect(clock.frame(4, 0, false, true)).toEqual(mid);
	expect(clock.frame(10, 6, false, true)).toMatchObject({
		night: 1,
		rain: 1,
		snow: 0,
	});
	clock.environment(day);
	expect(clock.frame(11, 1, true, true)).toMatchObject({
		night: 0,
		rain: 0,
		snow: 1,
	});
});

test("automatic time, season and weather follow the shared calendar independently", () => {
	const now = new Date(2026, 0, 15, 0);
	const clock = createSceneryClock(() => now);
	const choice = { ...defaultSceneryChoice, weather: "auto" } as const;
	clock.environment(choice);
	expect(clock.frame(0, 0, false, false)).toEqual(
		atmosphere(inputsOf(now, choice)),
	);
	now.setHours(12);
	expect(clock.frame(19, 19, false, true).night).toBe(1);
	expect(clock.frame(20, 1, false, true)).toEqual(
		atmosphere(inputsOf(now, choice)),
	);
});

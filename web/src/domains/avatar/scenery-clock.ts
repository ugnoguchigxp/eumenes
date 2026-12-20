import { defaultSceneryChoice, type SceneryChoice } from "./train/environment";
import { atmosphere, inputsOf, lerpInputs } from "./train/sky";

/** Each scene keeps its own clock. Time, season and weather change together over six seconds. */
export function createSceneryClock(now: () => Date = () => new Date()) {
	let choice = defaultSceneryChoice;
	let target = inputsOf(now(), choice);
	let shown = target;
	let from = shown;
	let started: number | undefined;
	let elapsed = 0;
	let changed = false;
	return {
		get current() {
			return atmosphere(shown);
		},
		environment(next: SceneryChoice) {
			const { time, season, weather } = next;
			if (
				choice.time === time &&
				choice.season === season &&
				choice.weather === weather
			)
				return;
			choice = { time, season, weather };
			changed = true;
		},
		/** A saved choice or a still image takes effect immediately. Retarget from the visible sky. */
		frame(seconds: number, step: number, still: boolean, drawn: boolean) {
			elapsed += step;
			if (elapsed >= 20 || still || changed) {
				elapsed = 0;
				target = inputsOf(now(), choice);
				if (changed && !still && drawn) {
					from = shown;
					started = seconds;
				}
				changed = false;
			}
			const t =
				started === undefined || still
					? 1
					: Math.min(1, (seconds - started) / 6);
			if (t >= 1) started = undefined;
			shown = t >= 1 ? target : lerpInputs(from, target, t * t * (3 - 2 * t));
			return atmosphere(shown);
		},
	};
}

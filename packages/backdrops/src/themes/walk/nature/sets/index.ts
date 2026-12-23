import type { SceneName } from "../kinds";
import type { Land } from "../land";
import type { Visit } from "../route";
import { emptyStage, type Setting, type Stage } from "../stage";
import { flowers, ridge, silverGrass } from "./open";
import { pass } from "./pass";
import { cutting, rockPath } from "./rock";
import { cliff, shore } from "./sea";
import { brook, pond, waterfall } from "./water";
import { woods } from "./woods";

const settings: Record<SceneName, Setting> = {
	woods,
	stream: brook,
	waterfall,
	cutting,
	cliff,
	shore,
	flowers,
	silverGrass,
	pond,
	rockPath,
	ridge,
	pass,
};

/** Puts up the scene `visit`, bit by bit; `stage` is whole once `steps` is done. */
export function putUp(
	land: Land,
	visit: Visit,
): { stage: Stage; steps: Generator<void> } {
	const stage = emptyStage(land, land.plan(visit));
	return { stage, steps: settings[visit.scene](stage) };
}

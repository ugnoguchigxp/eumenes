import { Vector3, type WebGLRenderer } from "three";
import { createSunShadows, type ShadowMap } from "../../parts/sun-shadows";
import type { TreeKit } from "../../parts/trees/kit";
import type { Atmosphere } from "../../parts/climate/atmosphere";

/** The near town and woods outside the window, a texel to 7.6 cm. */
export const trainShadowMap: ShadowMap = {
	size: 2048,
	half: 78,
	away: 140,
	far: 300,
	soft: 0.16,
	lift: 0.06,
	bias: 0.03,
};
/** From the window straight out to the middle of the map. */
const OUT = -68;

/**
 * The sun's shadows on the land outside the window (../../parts/sun-shadows.ts), cast by the near trees and
 * by whatever is put into `casters`.
 */
export function createTrainShadows(
	renderer: WebGLRenderer,
	shared: Record<string, { value: unknown }>,
	trees: TreeKit["draws"],
) {
	const shadows = createSunShadows(renderer, shared, trainShadowMap);
	const { casters } = shadows;
	for (const { caster } of trees) casters.add(caster);
	const focus = new Vector3(0, 0, OUT);
	const origin = new Vector3();
	return {
		casters,
		/** `distance`: how far along the line the window is, from which the places are counted. */
		update(distance: number, light: Atmosphere) {
			if (!shadows.aim(light, focus, origin.set(distance, 0, 0))) return;
			for (const { mesh, caster } of trees) caster.position.copy(mesh.position);
			shadows.draw();
		},
		dispose: shadows.dispose,
	};
}
export type TrainShadows = ReturnType<typeof createTrainShadows>;

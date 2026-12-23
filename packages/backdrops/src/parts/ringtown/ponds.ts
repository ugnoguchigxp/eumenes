import {
	ShaderMaterial,
	Vector2,
	Vector3,
	type BufferGeometry,
	type IUniform,
	type WebGLRenderer,
} from "three";
import type { Company } from "../megacity/town";
import { REPEAT } from "../waters/kinds";
import { createSceneWaters } from "../waters/three";
import { createGathered } from "./gathered";
import { AREA, type District, type RingRoad } from "./kinds";
import type { RingBlock } from "./planting";
import { basin, pondFragment } from "./pond-glsl";
import { ringVertex } from "./wall-glsl";

/** The lakes of the water works. `uniforms`: the town's. */
export function createPonds(
	renderer: WebGLRenderer,
	uniforms: Record<string, IUniform>,
	unit: BufferGeometry,
	first: RingRoad,
): Company<District> & { look(here: number, clock: number): void } {
	let road = first;
	const waters = createSceneWaters(renderer);
	const own = {
		uTime: { value: 0 },
		uCam: { value: new Vector3() },
		uNoiseTile: { value: new Vector2() },
	};
	const lakes = createGathered(
		"ponds",
		unit,
		new ShaderMaterial({
			uniforms: { ...uniforms, ...waters.uniforms(basin), ...own },
			vertexShader: ringVertex,
			fragmentShader: pondFragment,
		}),
	);
	const wet = (s: number) => road.at(Math.max(s, 0)).district === "water";
	return {
		objects: [lakes.mesh],
		along(next) {
			road = next as RingRoad;
		},
		put: (blocks, seen) => lakes.put(blocks as RingBlock[], seen),
		/** Before each picture: `here` metres along the way. */
		look(here, clock) {
			// (Past the next bulkhead one sees none of it but by the door.)
			if (![-8, 0, AREA].some((off) => wet(here + off))) return;
			own.uTime.value = clock % 1e5;
			own.uNoiseTile.value.set(Math.floor(here / REPEAT), 0);
			own.uCam.value.set(((here % REPEAT) + REPEAT) % REPEAT, 1.6, 0);
			waters.move(basin, clock);
		},
		dispose() {
			lakes.dispose();
			waters.dispose();
		},
	};
}

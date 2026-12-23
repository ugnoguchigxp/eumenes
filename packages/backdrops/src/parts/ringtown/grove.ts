import {
	PerspectiveCamera,
	Scene,
	ShaderMaterial,
	type IUniform,
	type Mesh,
	type Vector3,
	type WebGLRenderer,
} from "three";
import type { Atmosphere } from "../climate/atmosphere";
import { createClimateUniforms } from "../climate/three";
import type { SceneSky } from "../sky/three";
import type { Company, Seen } from "../megacity/town";
import { createTreeKit } from "../trees/kit";
import { species } from "../trees/species";
import type { TreeStock } from "../trees/stock";
import { treeVertex } from "./bend";
import { indoors } from "./hours";
import type { District } from "./kinds";
import { growing, type RingBlock } from "./planting";

/** Metres behind the eye and before it within which trees are drawn; further off a bulkhead hides them. */
const BEHIND = 12;
const AHEAD = 140;
/** The eye goes no further than this before they are listed again (../megacity/town.ts). */
const LISTED = 7;

/** The trees that every land has (../trees), growing in the ring: under its lamps, and on its floor as it is bent. */
export function createGrove(
	renderer: WebGLRenderer,
	heaven: SceneSky,
	stock: TreeStock,
	uRing: IUniform<Vector3>,
	/** 0 to 1: how much of the sun comes in there. */
	sunny: { readonly value: number },
): Company<District> & { look(place: Vector3, forward: Vector3): void } {
	const climate = createClimateUniforms();
	// (Kept apart from the town's: its own light is another.)
	const grove = new Scene();
	const kit = createTreeKit(
		grove,
		renderer,
		{ ...heaven.map, ...climate.uniforms, uRing },
		stock,
	);
	const bent = new Set<unknown>();
	grove.traverse((node) => {
		const { material } = node as Mesh;
		if (!(material instanceof ShaderMaterial) || bent.has(material)) return;
		bent.add(material);
		material.vertexShader = treeVertex(material.vertexShader);
	});
	/** Sees all that the walker's own camera may see close by, however wide the picture is. */
	const wide = new PerspectiveCamera(80, 2.6, 0.05, 40);
	let grown = Number.NaN;
	return {
		objects: [grove],
		put(blocks: readonly RingBlock[], { eye, base }: Seen) {
			const listed: number[] = [];
			for (const { origin, trees } of blocks)
				for (const { species: kind, tall, at, turn, seed, shade } of trees) {
					const off = origin[0] + at[0] - eye[0];
					if (off < -BEHIND || off > AHEAD) continue;
					const model = species.indexOf(kind);
					listed.push(
						model,
						origin[0] + at[0] - base[0],
						at[1],
						origin[1] + at[2] - base[1],
						tall / kit.heightOf(model),
						turn,
						seed,
						shade,
					);
				}
			kit.plant(listed, eye[0] - base[0], eye[1] - base[1], { about: LISTED });
		},
		light(light: Atmosphere, clock: number) {
			climate.set(indoors.grove(light, sunny.value), clock);
			const season = growing(light.season);
			if (season === grown) return;
			grown = season;
			kit.season(season);
		},
		/** Before each picture: from where, and which way. Both are in the scene. */
		look(place, forward) {
			wide.position.copy(place);
			wide.lookAt(place.clone().add(forward));
			wide.updateMatrixWorld();
			kit.closeUp(wide);
		},
		dispose: () => kit.dispose(),
	};
}

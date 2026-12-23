/** What every town has about it besides its blocks (./town.ts, `Company`). */
import {
	Mesh,
	PlaneGeometry,
	type BufferGeometry,
	type IUniform,
	type Material,
} from "three";
import { createFeet, type Standing } from "./feet";
import type { Block, Road } from "./kinds";
import type { createSceneProps } from "./props";
import { createSteam } from "./steam";
import { instanced, rowsOf, type Company, type Layer, type Seen } from "./town";

/** What is far off is chosen anew after so many metres. */
const FAR_EVERY = 60;

/** The props near by, the dark at their feet and the steam over the vents. */
export function besideTheWay(
	props: Pick<
		ReturnType<typeof createSceneProps>,
		"meshes" | "casters" | "put" | "dispose"
	>,
	uniforms: Record<string, IUniform>,
	/** How the props stand on the ground (./feet.ts); the city's own if not said. */
	standing?: Readonly<Record<string, Standing | undefined>>,
	/** The block with only those of its props that are put out, seen from `here`. */
	shown: (block: Block, here: number) => Block = (block) => block,
) {
	const feet = createFeet(uniforms, standing);
	const steam = createSteam(uniforms);
	return {
		objects: [...props.meshes, feet.mesh, steam.mesh],
		casters: props.casters,
		put(blocks: readonly Block[], { here, eye, base }: Seen) {
			props.put(
				blocks.map((block) => shown(block, here)),
				here,
				base,
			);
			feet.put(blocks, eye, base);
			steam.put(blocks, eye, base);
		},
		dispose() {
			props.dispose();
			feet.dispose();
			steam.dispose();
		},
	};
}

/** The town beyond the street. `from` says what is seen from a place along a road: a list for each of the `layers`. */
export function farOff<D extends string>(
	first: Road<D>,
	from: (road: Road<D>) => (here: number) => {
		origin: readonly [x: number, z: number];
		lists: readonly (readonly number[])[];
	},
	layers: readonly Pick<Layer, "unit" | "look">[],
): Company<D> {
	let seenFrom = from(first);
	let chosen = Number.NEGATIVE_INFINITY;
	let origin: readonly [number, number] = [0, 0];
	const meshes = layers.map(({ look }) => {
		const mesh = new Mesh<BufferGeometry>(undefined, look);
		mesh.frustumCulled = false;
		return mesh;
	});
	return {
		objects: meshes,
		along(road) {
			seenFrom = from(road);
			chosen = Number.NEGATIVE_INFINITY;
		},
		light(_, __, { here, base }) {
			if (Math.abs(here - chosen) > FAR_EVERY) {
				const found = seenFrom(here);
				chosen = here;
				origin = found.origin;
				meshes.forEach((mesh, i) => {
					mesh.geometry.dispose();
					mesh.geometry = instanced(layers[i]!.unit, rowsOf(found.lists[i]!));
				});
			}
			for (const mesh of meshes)
				mesh.position.set(origin[0] - base[0], 0, origin[1] - base[1]);
		},
		dispose() {
			for (const mesh of meshes) mesh.geometry.dispose();
		},
	};
}

/** The air of a town over the open sky behind it. `look` is disposed of with it. */
export function airOver(look: Material) {
	const quad = new PlaneGeometry(2, 2);
	const mesh = new Mesh(quad, look);
	mesh.frustumCulled = false;
	mesh.renderOrder = 12;
	return {
		mesh,
		objects: [mesh],
		dispose() {
			quad.dispose();
			look.dispose();
		},
	};
}

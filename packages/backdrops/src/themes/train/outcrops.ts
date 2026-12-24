import type { IUniform, Mesh, Scene } from "three";
import { common, groundNoise, landLight } from "../../parts/climate/glsl";
import { weatheringGlsl } from "../../parts/crags/glsl";
import { crag, type Crag, stack, wall, whole } from "../../parts/crags/shape";
import { createSceneCrags } from "../../parts/crags/three";
import { shadowGlsl } from "../../parts/sun-shadows";
import { faceAt } from "./cuttings";
import type { Land } from "./land";
import { createPinned } from "./pinned";
import { mix, type Route } from "./route";
import { lighthouses, skerry } from "./seamarks";
import { trainShadowMap } from "./shadows";

/** Metres ahead of the window that a rock is begun, and behind it that it is given back. */
const AHEAD = 520;
const BEHIND = 230;

/** How rock looks out in the weather (../../parts/crags/glsl.ts), so much duller than one that lies in the sun. */
const light = (
	own: Parameters<typeof weatheringGlsl>[0],
	grey: number,
	dull: number,
) => /* glsl */ `
uniform vec2 uBase;
${common}
${groundNoise}
${shadowGlsl(trainShadowMap, 5)}
${landLight}
#define lit weatheredRock
${weatheringGlsl(own)}
#undef lit
vec3 lit(Rock rock, vec3 world, vec3 grown) {
	vec3 colour = weatheredRock(rock, world, grown);
	return mix(colour, vec3(dot(colour, vec3(0.3, 0.59, 0.11))) * vec3(0.98, 1.0, 0.96), ${grey.toFixed(2)}) * ${dull.toFixed(2)};
}
`;

type Asked = {
	at: number;
	kind: "cut" | "sea";
	make: (out: Crag) => Generator<void> | null;
};
/** All bare rock whose middle lies between these: faces before tunnels, and rocks with lighthouses. */
function asked(route: Route, land: Land, from: number, to: number): Asked[] {
	const found: Asked[] = [];
	for (const event of route.between(from, to)) {
		if (event.kind !== "tunnel") continue;
		for (const end of ["start", "end"] as const) {
			const at = event[end];
			found.push({
				at,
				kind: "cut",
				make(out) {
					const feet = faceAt(land, event, end);
					const seed = mix(route.seed, Math.round(at)) % 9973;
					return feet.length
						? wall(
								out,
								feet,
								{ block: [3.4, 1.7], push: 0.9, step: 0.42, seed, lean: 0 },
								true,
							)
						: null;
				},
			});
		}
	}
	for (const own of lighthouses(land, from, to))
		found.push({ at: own.x, kind: "sea", make: (out) => skerry(out, own) });
	return found.filter(({ at }) => at >= from && at <= to);
}

/** The bare rock along the line, made a little at a time as the train comes to it. */
export function createOutcrops(scene: Scene, shared: Record<string, IUniform>) {
	const kinds = {
		// (Damp, and out of the sun much of the day.)
		cut: createPinned(shared, (uniforms) =>
			createSceneCrags({
				uniforms,
				kind: "granite",
				soft: 0.6,
				light: light({ moss: 0.3, turf: 0, tide: 0 }, 0.5, 0.7),
			}),
		),
		sea: createPinned(shared, (uniforms) =>
			createSceneCrags({
				uniforms,
				kind: "limestone",
				soft: 0.62,
				light: light({ moss: 0.1, turf: 0.2, tide: 1.6 }, 0.5, 0.86),
			}),
		),
	};
	type Rock = {
		kind: keyof typeof kinds;
		shape: Crag;
		steps: Generator<void> | null;
		mesh?: Mesh;
	};
	const rocks = new Map<number, Rock>();
	const drop = (at: number) => {
		const mesh = rocks.get(at)?.mesh;
		if (mesh) {
			scene.remove(mesh);
			mesh.geometry.dispose();
		}
		rocks.delete(at);
	};
	const clear = () => {
		for (const at of rocks.keys()) drop(at);
	};
	return {
		/** Before each picture: what is near `distance` stands there; with `still` all of it is made now. */
		update(route: Route, land: Land, distance: number, still: boolean) {
			const [from, to] = [distance - BEHIND, distance + AHEAD];
			for (const at of rocks.keys()) if (at < from || at > to) drop(at);
			for (const { at, kind, make } of asked(route, land, from, to)) {
				if (rocks.has(at)) continue;
				const shape = crag();
				rocks.set(at, { kind, shape, steps: make(shape) });
			}
			let working = false;
			for (const [at, rock] of rocks) {
				const { steps } = rock;
				if (steps && (still || !working)) {
					working = true;
					if (still) whole(steps);
					if (still || steps.next().done) {
						rock.steps = null;
						rock.mesh = kinds[rock.kind].build(rock.shape, at);
						rock.shape = crag();
						scene.add(rock.mesh);
					}
				}
				if (rock.mesh) rock.mesh.position.x = at - distance;
			}
		},
		clear,
		/** A little of each rock, far under the land, for the card to make ready. */
		samples: () =>
			Object.values(kinds).map((kind) => {
				const shape = crag();
				const own = { x: 0, z: 0, low: -500, high: 1, wide: 1 };
				const breaks = { block: [1, 1], push: 0.1, step: 1, seed: 1 } as const;
				whole(stack(shape, own, breaks));
				return kind.build(shape, 0);
			}),
		dispose() {
			clear();
			for (const kind of Object.values(kinds)) kind.dispose();
		},
	};
}

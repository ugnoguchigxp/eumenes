import {
	BufferAttribute,
	InstancedBufferAttribute,
	InstancedBufferGeometry,
	Mesh,
	ShaderMaterial,
	Vector3,
	Vector4,
	type Scene,
} from "three";
import { SAMPLE, STEP, type Dive, type Leg } from "./dive";
import { floorAt } from "./ground";
import { mixSeed, random } from "./noise";
import type { Lit } from "./scene-layers";
import { bubbleShaders, SPRINGS } from "./shaders/bubbles";
import type { Source } from "./sights";

/** A place on the floor that bubbles rise from: how wide its mouths lie apart, and how strongly. */
export type Spring = {
	at: [number, number, number];
	spread: number;
	strong: number;
};

/** Metres along the way from one spring to the next, and out to its side. */
const APART = [55, 85] as const;
const ASIDE = [3, 11] as const;
/** The dive's first and last this many metres have none: none comes or goes in sight where two dives meet. */
const CLEAR = 62;
/** Those about in the water, and those of each spring. */
const ABOUT = 2600;
const EACH = 420;
/** How many of those about in the water keep together. */
const STRING = 8;

const smooth = (a: number, b: number, x: number) => {
	const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
	return t * t * (3 - 2 * t);
};

/** Where bubbles rise off the floor along the way of a dive, wherever it goes over one. */
export function springsOf(dive: Dive): Spring[] {
	const next = random(mixSeed(dive.seed, 7703));
	const springs: Spring[] = [];
	const count = dive.path.length / SAMPLE;
	const pick = ([least, most]: readonly [number, number]) =>
		least + (most - least) * next();
	let left = CLEAR + pick(APART) * 0.5;
	let whole = 0;
	for (let i = 1; i < count; i++)
		whole += Math.hypot(
			dive.path[i * SAMPLE]! - dive.path[(i - 1) * SAMPLE]!,
			dive.path[i * SAMPLE + 2]! - dive.path[(i - 1) * SAMPLE + 2]!,
		);
	let gone = 0;
	for (let i = 1; i < count; i++) {
		const p = i * SAMPLE;
		const [x, y, z] = [dive.path[p]!, dive.path[p + 1]!, dive.path[p + 2]!];
		const step = Math.hypot(
			x - dive.path[p - SAMPLE]!,
			z - dive.path[p - SAMPLE + 2]!,
		);
		gone += step;
		left -= step;
		if (left > 0) continue;
		if (dive.start + i * STEP > dive.breach || gone > whole - CLEAR * 0.3)
			break;
		const heading = dive.path[p + 3]!;
		const side = (next() < 0.5 ? -1 : 1) * pick(ASIDE);
		const at = [x - Math.sin(heading) * side, z + Math.cos(heading) * side];
		const floor = floorAt(dive.floor, at[0]!, at[1]!);
		left = pick(APART);
		// Out over the deep nothing is seen of the floor.
		if (y - floor > 40) {
			left = 5;
			continue;
		}
		springs.push({
			at: [at[0]!, floor, at[1]!],
			spread: 0.4 + next() * 1.6,
			strong: 0.45 + next() * 0.55,
		});
	}
	return springs;
}

/**
 * How many bubbles are about, 0 to 1: always some, more near the surface, and many as the craft
 * goes under, starts up, comes out, or (`burst`) breaks through a shoal.
 */
export function bubblesAbout(
	depth: number,
	leg: Leg,
	time: number,
	burst: number,
) {
	const since = time - leg.start;
	const blown =
		leg.stage === "breach" || leg.stage === "submerge"
			? 1
			: leg.stage === "ascent"
				? 1 - smooth(5, 16, since)
				: leg.stage === "shallow"
					? 1 - smooth(3, 14, since)
					: 0;
	return Math.min(
		1,
		Math.max(blown, burst, 0.5 + 0.3 * smooth(2, 14, 16 - depth)),
	);
}

/** The bubbles in the water, one draw. */
export function bubbleLayer(scene: Scene, shared: Lit, seed: number) {
	const next = random(mixSeed(seed, 90_017));
	const total = ABOUT + SPRINGS * EACH;
	const seeds = new Float32Array(total * 4);
	const springs = new Float32Array(total);
	let [x, y, z] = [0, 0, 0];
	for (let i = 0; i < total; i++) {
		if (i >= ABOUT) {
			seeds.set([next(), next(), next(), next()], i * 4);
			springs[i] = Math.floor((i - ABOUT) / EACH);
			continue;
		}
		// Those about in the water come in strings: a handful near one another, one over the other.
		if (i % STRING === 0) [x, y, z] = [next(), next(), next()];
		seeds.set(
			[
				(x + (next() - 0.5) * 0.035 + 1) % 1,
				(y + (next() - 0.5) * 0.16 + 1) % 1,
				(z + (next() - 0.5) * 0.035 + 1) % 1,
				next(),
			],
			i * 4,
		);
		springs[i] = -1;
	}
	const geometry = new InstancedBufferGeometry();
	geometry.setAttribute(
		"position",
		new BufferAttribute(
			new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]),
			3,
		),
	);
	geometry.setIndex([0, 1, 2, 0, 2, 3]);
	geometry.instanceCount = total;
	geometry.setAttribute("aSeed", new InstancedBufferAttribute(seeds, 4));
	geometry.setAttribute("aSpring", new InstancedBufferAttribute(springs, 1));
	const uniforms = {
		...shared,
		uAnchor: { value: new Vector3() },
		uScale: { value: 400 },
		uAround: { value: 0 },
		uSprings: {
			value: Array.from({ length: SPRINGS }, () => new Vector4()),
		},
		uSpreads: { value: Array.from({ length: SPRINGS }, () => 0) },
	};
	const mesh = new Mesh(
		geometry,
		new ShaderMaterial({
			uniforms,
			vertexShader: bubbleShaders.vertex,
			fragmentShader: bubbleShaders.fragment,
			transparent: true,
			depthWrite: false,
		}),
	);
	mesh.frustumCulled = false;
	mesh.renderOrder = 4;
	scene.add(mesh);
	let known: { dive: Dive; springs: Spring[] } | undefined;
	return {
		mesh,
		uniforms,
		update(
			dive: Dive,
			sources: readonly Source[],
			eye: Vector3,
			about: number,
			near: boolean,
		) {
			if (known?.dive !== dive)
				known = {
					dive,
					springs: [
						...sources
							.filter(({ kind }) => kind === "bubbles")
							.map(({ at, spread }) => ({ at, spread, strong: 1 })),
						...springsOf(dive),
					],
				};
			uniforms.uAround.value = about;
			// (Taken from the eye beforehand, so that a place far out still tells centimetres.)
			uniforms.uAnchor.value.set(eye.x % 26, eye.y % 14, eye.z % 26);
			for (const slot of uniforms.uSprings.value) slot.w = 0;
			if (!near) return;
			known.springs.forEach(({ at, spread, strong }, i) => {
				if (Math.hypot(at[0] - eye.x, at[2] - eye.z) > 62) return;
				uniforms.uSprings.value[i % SPRINGS]!.set(at[0], at[1], at[2], strong);
				uniforms.uSpreads.value[i % SPRINGS] = spread;
			});
		},
		dispose() {
			geometry.dispose();
			mesh.material.dispose();
		},
	};
}

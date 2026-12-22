import {
	DoubleSide,
	DynamicDrawUsage,
	InstancedBufferGeometry,
	InstancedInterleavedBuffer,
	InterleavedBufferAttribute,
	Mesh,
	ShaderMaterial,
	Vector3,
	type Scene,
} from "three";
import type { Dive } from "../dive";
import { poseAt } from "../journey";
import type { Lit } from "../scene-layers";
import { shoalShaders } from "../shaders/shoal";
import type { Haunt } from "../sight-kit";
import { LIFE_STRIDE, type Herd } from "../herd";
import { finned, shoalBody, type Finned } from "./body";
import {
	floorUnder,
	MOST,
	shoalsAt,
	shoalsMet,
	THERE,
	type Passing,
} from "./plan";
import {
	createShoal,
	FISH_STRIDE,
	shoalFish,
	type Craft,
	type ShoalPlan,
} from "./rules";
import type { Shown, Tide } from "./shoal-worker";

/** The most fish of each kind that are there at once: the open water's, and those that live close by. */
export const ROOM: Record<Finned, number> = {
	sardine: MOST + 300,
	lantern: MOST + 200,
	reef: 800,
	bream: 400,
	rattail: 96,
	tuna: 64,
};
const openWorker = () =>
	new Worker(new URL("./shoal-worker.ts", import.meta.url), { type: "module" });

/** The shoals, moved on a thread of their own: the page takes each picture's fish as they come. */
export function createShoals(scene: Scene, shared: Lit) {
	const meshes = finned.map((fish) => {
		const body = shoalBody(fish);
		const geometry = new InstancedBufferGeometry();
		geometry.setIndex(body.index);
		for (const name of ["position", "normal", "aBody"])
			geometry.setAttribute(name, body.getAttribute(name));
		const buffer = new InstancedInterleavedBuffer(
			new Float32Array(ROOM[fish] * FISH_STRIDE),
			FISH_STRIDE,
		);
		buffer.setUsage(DynamicDrawUsage);
		["aAt", "aWay", "aSwim"].forEach((name, k) =>
			geometry.setAttribute(
				name,
				new InterleavedBufferAttribute(buffer, 4, k * 4),
			),
		);
		geometry.instanceCount = 0;
		const mesh = new Mesh(
			geometry,
			new ShaderMaterial({
				uniforms: shared,
				// (By name, for its own skin and stroke.)
				defines: { [fish.toUpperCase()]: "" },
				vertexShader: shoalShaders.vertex,
				fragmentShader: shoalShaders.fragment,
				side: DoubleSide,
			}),
		);
		mesh.frustumCulled = false;
		mesh.visible = false;
		scene.add(mesh);
		return { mesh, geometry, buffer };
	});
	const fill = (i: number, data: Float32Array, count: number) => {
		const { geometry, buffer, mesh } = meshes[i]!;
		(buffer.array as Float32Array).set(data.subarray(0, count * FISH_STRIDE));
		buffer.clearUpdateRanges();
		buffer.addUpdateRange(0, count * FISH_STRIDE);
		buffer.needsUpdate = true;
		geometry.instanceCount = count;
		mesh.visible = count > 0;
	};
	const swimmers = new Float32Array(ROOM.tuna * FISH_STRIDE);
	/** Draws the tuna; gives the place of each. */
	function hunt({ data, count }: Herd) {
		const places = new Float32Array(count * 3);
		for (let i = 0; i < count; i++) {
			const [x, y, z, size, vx, vy, vz, phase] = data.subarray(
				i * LIFE_STRIDE,
				i * LIFE_STRIDE + 8,
			) as unknown as [
				number,
				number,
				number,
				number,
				number,
				number,
				number,
				number,
			];
			const l = Math.hypot(vx, vy, vz) || 1;
			places.set([x, y, z], i * 3);
			swimmers.set(
				[x, y, z, size, vx / l, vy / l, vz / l, phase, 0, 0, 1, (i * 0.37) % 1],
				i * FISH_STRIDE,
			);
		}
		fill(finned.indexOf("tuna"), swimmers, count);
		return places;
	}
	let worker: Worker | undefined;
	/** Memory the thread is not using. */
	let spare: Float32Array[] | undefined = shoalFish.map(
		(fish) => new Float32Array(ROOM[fish] * FISH_STRIDE),
	);
	/** The keys of those the thread has. */
	let given = new Set<string>();
	/** Seconds gone since the thread was last asked. */
	let waiting = 0;
	let known: { dive: Dive; met: Passing[]; homes: ShoalPlan[] } | undefined;
	/** Asked for while the shoals of another place were still being worked out: not to be shown. */
	let stale = false;
	const ask = () => {
		if (worker) return worker;
		try {
			worker = openWorker();
		} catch {
			return;
		}
		worker.onmessage = ({ data }: MessageEvent<Shown>) => {
			spare = data.into;
			if (stale) {
				stale = false;
				return;
			}
			data.into.forEach((into, i) => fill(i, into, data.counts[i]!));
		};
		// Without its thread the sea goes on without shoals.
		worker.onerror = () => {
			spare = undefined;
			for (const { mesh } of meshes) mesh.visible = false;
		};
		return worker;
	};
	const speed = new Vector3();
	return {
		/**
		 * For one picture, `step` seconds after the last (0: a still one). `near`: the sight's own
		 * fish may be in view; `tuna`: the fish that hunt them.
		 */
		update(at: {
			dive: Dive;
			haunts: readonly Haunt[];
			eye: Vector3;
			time: number;
			step: number;
			near: boolean;
			tuna: Herd;
		}) {
			const { dive, eye, time, step } = at;
			const hunters = hunt(at.tuna);
			if (known?.dive !== dive)
				known = {
					dive,
					met: shoalsMet(dive),
					homes: shoalsAt(dive, at.haunts),
				};
			const away = ({ at: [x, , z] }: ShoalPlan) =>
				Math.hypot(x - eye.x, z - eye.z);
			const here = [
				...known.met.map(({ plan }) => plan),
				...(at.near ? known.homes : []),
			].filter((plan) => away(plan) < THERE);
			const keys = here.map(({ key }) => key);
			if (step <= 0) {
				// A picture that stays still shows them as they are first laid out.
				given = new Set();
				stale = !spare;
				shoalFish.forEach((fish, i) => {
					const data = new Float32Array(ROOM[fish] * FISH_STRIDE);
					let count = 0;
					for (const plan of here) {
						if (plan.fish !== fish) continue;
						const shoal = createShoal(plan, floorUnder(dive, plan));
						shoal.part(eye.x, eye.y, eye.z);
						count += shoal.write(data, count * FISH_STRIDE);
					}
					fill(i, data, count);
				});
				return;
			}
			waiting += step;
			if (!spare) return;
			if (!keys.length && !given.size) {
				waiting = 0;
				return;
			}
			const next = poseAt(dive, time + 0.25);
			const before = poseAt(dive, time - 0.25);
			speed.set(next.x - before.x, next.y - before.y, next.z - before.z);
			speed.multiplyScalar(2);
			const craft: Craft = {
				// Where it will be when these are shown.
				x: eye.x + speed.x * step,
				y: eye.y + speed.y * step,
				z: eye.z + speed.z * step,
				vx: speed.x,
				vy: speed.y,
				vz: speed.z,
			};
			const thread = ask();
			const into = spare;
			spare = undefined;
			if (!thread) return;
			const tide: Tide = {
				come: here
					.filter(({ key }) => !given.has(key))
					.map((plan) => ({ plan, floor: floorUnder(dive, plan) })),
				here: keys,
				time,
				step: waiting,
				craft,
				hunters,
				into,
			};
			given = new Set(keys);
			waiting = 0;
			thread.postMessage(
				tide,
				into.map(({ buffer }) => buffer),
			);
		},
		/** Out of the water none is seen. */
		hide() {
			for (const { mesh } of meshes) mesh.visible = false;
		},
		/** How far into a shoal the craft is, 0 to 1. */
		within(time: number) {
			let most = 0;
			for (const { level, through } of known?.met ?? [])
				if (through) most = Math.max(most, 1 - Math.abs(time - level) / 4.5);
			return Math.min(1, most * 1.6);
		},
		/** How many fish are drawn. */
		get fish() {
			return meshes.reduce(
				(sum, { mesh, geometry }) =>
					sum + (mesh.visible ? geometry.instanceCount : 0),
				0,
			);
		},
		dispose() {
			worker?.terminate();
			for (const { mesh, geometry } of meshes) {
				geometry.dispose();
				mesh.material.dispose();
			}
		},
	};
}

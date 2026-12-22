import {
	DoubleSide,
	DynamicDrawUsage,
	Float32BufferAttribute,
	InstancedBufferGeometry,
	InstancedInterleavedBuffer,
	InterleavedBufferAttribute,
	Mesh,
	ShaderMaterial,
	type IUniform,
} from "three";
import { shoalBody } from "./body";
import type { Craft, ShoalFloor, ShoalPlan } from "./flock";
import { shoalFragment, shoalVertex, type ShoalLight } from "./glsl";
import { finned, shoalFish, type Finned } from "./kinds";
import { createShoal, FISH_STRIDE } from "./rules";
import type { Shown, Tide } from "./shoal-worker";

const openWorker = () =>
	new Worker(new URL("./shoal-worker.ts", import.meta.url), { type: "module" });

/**
 * Shoals of fish for a three.js scene, moved on a thread of their own: the page takes each picture's
 * fish as they come. The scene takes `meshes`, one for each kind.
 */
export function createSceneShoals({
	uniforms,
	light,
	room,
}: {
	/** What `light` reads. */
	uniforms: Record<string, IUniform>;
	light: ShoalLight;
	/** The most fish of each kind that are there at once. */
	room: Readonly<Record<Finned, number>>;
}) {
	const clock = { value: 0 };
	const vertexShader = shoalVertex(light.vertex);
	const fragmentShader = shoalFragment(light.fragment);
	const drawn = finned.map((fish) => {
		const body = shoalBody(fish);
		const geometry = new InstancedBufferGeometry();
		geometry.setIndex(body.index);
		for (const [name, values] of [
			["position", body.positions],
			["normal", body.normals],
			["aBody", body.marks],
		] as const)
			geometry.setAttribute(name, new Float32BufferAttribute(values, 3));
		const buffer = new InstancedInterleavedBuffer(
			new Float32Array(room[fish] * FISH_STRIDE),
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
				uniforms: { ...uniforms, uFishClock: clock },
				// (By name, for its own skin and stroke.)
				defines: { [fish.toUpperCase()]: "" },
				vertexShader,
				fragmentShader,
				side: DoubleSide,
			}),
		);
		mesh.frustumCulled = false;
		mesh.visible = false;
		return { mesh, geometry, buffer };
	});
	/** Draws `many` fish of one kind, FISH_STRIDE numbers each (./rules.ts), wherever they come from: as many as there is room for. */
	function put(fish: Finned, data: Float32Array, many: number) {
		const count = Math.min(many, room[fish]);
		const { geometry, buffer, mesh } = drawn[finned.indexOf(fish)]!;
		(buffer.array as Float32Array).set(data.subarray(0, count * FISH_STRIDE));
		buffer.clearUpdateRanges();
		buffer.addUpdateRange(0, count * FISH_STRIDE);
		buffer.needsUpdate = true;
		geometry.instanceCount = count;
		mesh.visible = count > 0;
	}
	const hide = () => {
		for (const { mesh } of drawn) mesh.visible = false;
	};
	let worker: Worker | undefined;
	/** Memory the thread is not using. */
	let spare: Float32Array[] | undefined = shoalFish.map(
		(fish) => new Float32Array(room[fish] * FISH_STRIDE),
	);
	/** The keys of those the thread has. */
	let given = new Set<string>();
	/** Seconds gone since the thread was last asked. */
	let waiting = 0;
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
			data.into.forEach((into, i) => put(shoalFish[i]!, into, data.counts[i]!));
		};
		// Without its thread the scene goes on without shoals.
		worker.onerror = () => {
			spare = undefined;
			hide();
		};
		return worker;
	};
	return {
		meshes: drawn.map(({ mesh }) => mesh),
		put,
		/**
		 * For one picture, `step` seconds after the last (0: a still one): the shoals that are `here`
		 * now, each with the floor under it when it comes. They make way for the craft, which is where
		 * it will be when these are shown, and flee the `hunters` (x, y, z of each).
		 */
		update(at: {
			here: readonly ShoalPlan[];
			floorUnder(plan: ShoalPlan): ShoalFloor | undefined;
			craft: Craft;
			hunters: Float32Array;
			time: number;
			step: number;
		}) {
			const { here, floorUnder, craft, hunters, time, step } = at;
			clock.value = time;
			const keys = here.map(({ key }) => key);
			if (step <= 0) {
				// A picture that stays still shows them as they are first laid out.
				given = new Set();
				stale = !spare;
				for (const fish of shoalFish) {
					const data = new Float32Array(room[fish] * FISH_STRIDE);
					let count = 0;
					for (const plan of here) {
						if (plan.fish !== fish) continue;
						const shoal = createShoal(plan, floorUnder(plan));
						shoal.part(craft.x, craft.y, craft.z);
						count += shoal.write(data, count * FISH_STRIDE);
					}
					put(fish, data, count);
				}
				return;
			}
			waiting += step;
			if (!spare) return;
			if (!keys.length && !given.size) {
				waiting = 0;
				return;
			}
			const thread = ask();
			const into = spare;
			spare = undefined;
			if (!thread) return;
			const tide: Tide = {
				come: here
					.filter(({ key }) => !given.has(key))
					.map((plan) => ({ plan, floor: floorUnder(plan) })),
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
		/** None is seen until the next `update`. */
		hide,
		/** How many fish are drawn. */
		get fish() {
			return drawn.reduce(
				(sum, { mesh, geometry }) =>
					sum + (mesh.visible ? geometry.instanceCount : 0),
				0,
			);
		},
		dispose() {
			worker?.terminate();
			for (const { mesh, geometry } of drawn) {
				geometry.dispose();
				mesh.material.dispose();
			}
		},
	};
}
export type SceneShoals = ReturnType<typeof createSceneShoals>;

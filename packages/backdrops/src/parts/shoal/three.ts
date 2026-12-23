import {
	DoubleSide,
	DynamicDrawUsage,
	Group,
	InstancedBufferGeometry,
	InstancedInterleavedBuffer,
	InterleavedBufferAttribute,
	Matrix4,
	Mesh,
	ShaderMaterial,
	type BufferGeometry,
	type IUniform,
} from "three";
import { tryCreature, type Creature, type Rig } from "../creatures/load";
import { createPoses } from "../creatures/poses";
import type { Craft, ShoalFloor, ShoalPlan } from "./flock";
import { shoalFragment, shoalVertex, type ShoalLight } from "./glsl";
import { finned, looks, shoalFish, type Finned } from "./kinds";
import { createShoal, FISH_STRIDE } from "./rules";
import type { Shown, Tide } from "./shoal-worker";
import { sortFish, type View } from "./sort";

const openWorker = () =>
	new Worker(new URL("./shoal-worker.ts", import.meta.url), { type: "module" });

/** What a corner of the body is unpacked by while no bone has moved: the same for every bone. */
const straight = ({ skeleton: { bones, boneInverses } }: Rig) =>
	new Matrix4().multiplyMatrices(bones[0]!.matrixWorld, boneInverses[0]!);

/** One shape of a fish, drawn as many times as there are of them. */
function createDraw(
	shape: BufferGeometry,
	material: ShaderMaterial,
	room: number,
) {
	const geometry = new InstancedBufferGeometry();
	geometry.setIndex(shape.getIndex());
	for (const name of ["position", "normal", "uv", "skinIndex", "skinWeight"])
		geometry.setAttribute(name, shape.getAttribute(name));
	const numbers = new Float32Array(room * FISH_STRIDE);
	const buffer = new InstancedInterleavedBuffer(numbers, FISH_STRIDE);
	buffer.setUsage(DynamicDrawUsage);
	["aAt", "aWay", "aSwim"].forEach((name, k) =>
		geometry.setAttribute(
			name,
			new InterleavedBufferAttribute(buffer, 4, k * 4),
		),
	);
	geometry.instanceCount = 0;
	const mesh = new Mesh(geometry, material);
	mesh.frustumCulled = false;
	mesh.visible = false;
	return {
		mesh,
		numbers,
		/** Shows the first `count` of its numbers. */
		show(count: number) {
			buffer.clearUpdateRanges();
			buffer.addUpdateRange(0, count * FISH_STRIDE);
			buffer.needsUpdate = true;
			geometry.instanceCount = count;
			mesh.visible = count > 0;
		},
		dispose: () => geometry.dispose(),
	};
}

/**
 * Shoals of fish for a three.js scene, moved on a thread of their own: the page takes each picture's
 * fish as they come. The scene takes `group`, which is empty until `load` has read the fishes' files.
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
	/** The fish of one file, near and far off. */
	function draws(fish: Finned, creature: Creature) {
		const rig = creature.rig!;
		const { silver, tone = 1, pale = 0 } = looks[fish];
		const rest = straight(rig);
		const poses = createPoses(rig, ["swim"]);
		const material = new ShaderMaterial({
			uniforms: {
				...uniforms,
				...poses.uniforms,
				uFishClock: clock,
				uStraight: { value: rest },
				uSkin: { value: creature.colours },
				uShine: { value: creature.shine },
				uSilver: { value: silver },
				uTone: { value: tone },
				uPale: { value: pale },
			},
			defines: { INFLUENCES: 2, ...(creature.shine && { SHINES: "" }) },
			vertexShader,
			fragmentShader,
			// (The fins are thin sheets.)
			side: DoubleSide,
		});
		const near = createDraw(creature.near, material, room[fish]);
		const far = createDraw(creature.far!, material, room[fish]);
		group.add(near.mesh, far.mesh);
		return {
			near,
			far,
			room: { near: near.numbers, far: far.numbers },
			dispose() {
				near.dispose();
				far.dispose();
				material.dispose();
				poses.dispose();
				creature.dispose();
			},
		};
	}
	const group = new Group();
	/** What is drawn of each kind, one for each of its files that could be read. */
	const drawn = Object.fromEntries(
		finned.map((fish) => [fish, looks[fish].files.map(() => undefined)]),
	) as Record<Finned, (ReturnType<typeof draws> | undefined)[]>;
	const all = () => finned.flatMap((fish) => drawn[fish]);
	let disposed = false;
	let view: View | undefined;
	/** Draws `many` fish of one kind, FISH_STRIDE numbers each (./rules.ts), wherever they come from: as many as there is room for. */
	function put(fish: Finned, data: Float32Array, many: number) {
		const files = drawn[fish];
		const counts = sortFish(
			data,
			Math.min(many, room[fish]),
			files.map((file) => file?.room),
			view,
		);
		files.forEach((file, i) => {
			file?.near.show(counts[i]!.near);
			file?.far.show(counts[i]!.far);
		});
	}
	const hide = () => {
		for (const mesh of group.children) mesh.visible = false;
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
		group,
		/** Reads the files of the kinds there is room for. One that cannot be read is left out. */
		async load() {
			await Promise.all(
				finned
					.filter((fish) => room[fish])
					.flatMap((fish) =>
						looks[fish].files.map(async (id, i) => {
							const made = await tryCreature(id, (creature) =>
								draws(fish, creature),
							);
							if (disposed) made?.dispose();
							else if (made) drawn[fish][i] = made;
						}),
					),
			);
		},
		put,
		/**
		 * For one picture, `step` seconds after the last (0: a still one): the shoals that are `here`
		 * now, each with the floor under it when it comes. They make way for the craft, which is where
		 * it will be when these are shown, and flee the `hunters` (x, y, z of each). From the `view`
		 * the nearest are drawn in a finer shape.
		 */
		update(at: {
			here: readonly ShoalPlan[];
			floorUnder(plan: ShoalPlan): ShoalFloor | undefined;
			craft: Craft;
			hunters: Float32Array;
			view: View;
			time: number;
			step: number;
		}) {
			const { here, floorUnder, craft, hunters, time, step } = at;
			clock.value = time;
			view = at.view;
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
			return all().reduce(
				(sum, file) =>
					[file?.near, file?.far].reduce(
						(sum, draw) =>
							sum + (draw?.mesh.visible ? draw.mesh.geometry.instanceCount : 0),
						sum,
					),
				0,
			);
		},
		dispose() {
			disposed = true;
			worker?.terminate();
			for (const file of all()) file?.dispose();
		},
	};
}
export type SceneShoals = ReturnType<typeof createSceneShoals>;

import { Vector3, type Scene, type Vector2 } from "three";
import type { ShoalPlan } from "../../../parts/shoal/flock";
import type { Finned } from "../../../parts/shoal/kinds";
import { FISH_STRIDE } from "../../../parts/shoal/rules";
import { createSceneShoals } from "../../../parts/shoal/three";
import type { Dive } from "../dive";
import { LIFE_STRIDE, type Herd } from "../herd";
import { FOV, goesOn, poseAt } from "../journey";
import type { Lit } from "../scene-layers";
import { shoalLight } from "../shaders/shoal";
import type { Build } from "../sight-kit";
import { companiesOf } from "./company";
import {
	floorUnder,
	MOST,
	shoalsAt,
	shoalsMet,
	isThere,
	type Passing,
} from "./plan";

/** The most fish of each kind that are there at once: the open water's, and those that live close by. */
export const ROOM: Record<Finned, number> = {
	sardine: MOST + 300,
	lantern: MOST + 200,
	reef: 800,
	bream: 400,
	rattail: 96,
	tuna: 64,
};

/** The shoals of the dives (../../../parts/shoal draws and moves them), and the tuna that hunt them. */
export function createShoals(scene: Scene, shared: Lit) {
	const shoals = createSceneShoals({
		uniforms: shared,
		light: shoalLight,
		room: ROOM,
	});
	scene.add(shoals.group);
	const picture = shared.uPicture!.value as Vector2;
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
		shoals.put("tuna", swimmers, count);
		return places;
	}
	let known:
		| {
				dive: Dive;
				met: Passing[];
				homes: ShoalPlan[];
				/** Those of the open water, and the small companies as they are worked out. */
				plans: ShoalPlan[];
				coming: ReturnType<typeof companiesOf>;
		  }
		| undefined;
	/** Those that live where the dive before went by: still about while they are near. */
	let left: ShoalPlan[] = [];
	const speed = new Vector3();
	return {
		/** Reads the fishes' files: before the first picture. */
		load: shoals.load,
		/**
		 * For one picture, `step` seconds after the last (0: a still one). `near`: the sight's own
		 * fish may be in view; `tuna`: the fish that hunt them.
		 */
		update(at: {
			dive: Dive;
			build: Pick<Build, "haunts" | "parts">;
			eye: Vector3;
			time: number;
			step: number;
			near: boolean;
			tuna: Herd;
		}) {
			const { dive, build, eye, time, step } = at;
			const hunters = hunt(at.tuna);
			if (known?.dive !== dive) {
				left = known && goesOn(known.dive, dive) ? known.homes : [];
				const met = shoalsMet(dive);
				const homes = shoalsAt(dive, build.haunts);
				const open = met.map(({ plan }) => plan);
				const coming = companiesOf(dive, [...open, ...homes], build.parts);
				known = { dive, met, homes, plans: open, coming };
			}
			// One company a picture, all of them for a still one.
			do {
				const { value } = known.coming.next();
				if (!value) break;
				known.plans.push(value);
			} while (step <= 0);
			const here = [
				...known.plans,
				...(at.near ? [...known.homes, ...left] : []),
			].filter((plan) => isThere(plan, eye));
			const next = poseAt(dive, time + 0.25);
			const before = poseAt(dive, time - 0.25);
			speed.set(next.x - before.x, next.y - before.y, next.z - before.z);
			speed.multiplyScalar(2);
			shoals.update({
				here,
				floorUnder: (plan) => floorUnder(dive, plan),
				craft: {
					// Where it will be when these are shown.
					x: eye.x + speed.x * step,
					y: eye.y + speed.y * step,
					z: eye.z + speed.z * step,
					vx: speed.x,
					vy: speed.y,
					vz: speed.z,
				},
				hunters,
				view: {
					x: eye.x,
					y: eye.y,
					z: eye.z,
					wide: (Math.tan((FOV * Math.PI) / 360) * picture.x) / picture.y,
				},
				time,
				step,
			});
		},
		/** Out of the water none is seen. */
		hide: shoals.hide,
		/** How far into a shoal the craft is, 0 to 1. */
		within(time: number) {
			let most = 0;
			for (const { level, through } of known?.met ?? [])
				if (through) most = Math.max(most, 1 - Math.abs(time - level) / 4.5);
			return Math.min(1, most * 1.6);
		},
		/** How many fish are drawn. */
		get fish() {
			return shoals.fish;
		},
		dispose: shoals.dispose,
	};
}

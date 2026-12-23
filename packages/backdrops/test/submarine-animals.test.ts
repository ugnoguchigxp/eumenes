import { Quaternion, Vector3 } from "three";
import { beforeAll, expect, test, vi } from "bun:test";
import { creatures } from "../src/parts/creatures/kinds";
import { tryCreature } from "../src/parts/creatures/load";
import { bakePoses, ROWS } from "../src/parts/creatures/poses";
import {
	animalKinds,
	animals,
	beating,
	stillness,
	type Animal,
} from "../src/themes/submarine/animals/kinds";
import { PLAINER, sortHerd } from "../src/themes/submarine/animals/layer";
import { companyOf, roundAt } from "../src/themes/submarine/animals/ways";
import type { Dive } from "../src/themes/submarine/dive";
import { encounter } from "../src/themes/submarine/encounters";
import { LIFE_STRIDE, write, type Herd } from "../src/themes/submarine/herd";
import { FOV, poseAt } from "../src/themes/submarine/journey";
import {
	encounterKinds,
	type Encounter,
} from "../src/themes/submarine/meetings";
import { bytesOf, creatureOf } from "./creature-files";
import { dives, raiseSea } from "./submarine-voyage";

beforeAll(raiseSea);

const herds = Object.fromEntries(
	animals.map((kind) => [
		kind,
		{
			data: new Float32Array(LIFE_STRIDE * animalKinds[kind].room),
			count: 0,
		},
	]),
) as Record<Animal, Herd>;
/** Fills the herds as they are at `time`. */
function fill(dive: Dive, e: Encounter, time: number) {
	const pose = poseAt(dive, time);
	for (const herd of Object.values(herds)) herd.count = 0;
	encounter(
		herds,
		e,
		{
			...pose,
			yaw: pose.heading + pose.look,
			depth: -pose.y,
			visibility: 30,
			time,
		},
		dive,
	);
	return pose;
}
/** Every number there is of those met at `time`. */
const numbers = () =>
	animals.flatMap((kind) => [
		...herds[kind].data.subarray(0, herds[kind].count * LIFE_STRIDE),
	]);
const met = (seeds: readonly number[]) =>
	seeds.flatMap((seed) =>
		dives(seed, 14).flatMap((dive) =>
			dive.encounters.map((e) => ({ dive, e })),
		),
	);

test("the motions take as long as the files say", async () => {
	for (const name of animals) {
		const { rig } = await creatureOf(name);
		const { seconds } = animalKinds[name];
		const { swim, idle } = rig!.clips;
		// (Kept to a twelfth of a second or finer.)
		expect(swim!.duration, name).toBeCloseTo(seconds[0], 1);
		expect(idle?.duration ?? 0, name).toBeCloseTo(seconds[1] ?? 0, 1);
	}
}, 20_000);

test("an animal beats faster when it hurries, never too fast to be seen, and hangs still when it hardly moves", () => {
	for (const name of animals) {
		const kind = animalKinds[name];
		expect(beating(kind, kind.cruise)).toBeCloseTo(1 / kind.seconds[0], 5);
		expect(beating(kind, kind.cruise * 2)).toBeGreaterThan(
			beating(kind, kind.cruise),
		);
		expect(beating(kind, 100)).toBeLessThanOrEqual(5);
		expect(stillness(kind, kind.cruise)).toBe(0);
		expect(stillness(kind, 0)).toBe(kind.seconds[1] ? 1 : 0);
	}
});

test("at the same moment everything is the same, and no motion jumps between two pictures", () => {
	for (const { dive, e } of met([7])) {
		const at = (e.start + e.end) / 2;
		fill(dive, e, at);
		const once = numbers();
		fill(dive, e, e.start + 1);
		fill(dive, e, at);
		expect(numbers()).toEqual(once);
		for (const one of companyOf(e).swimmers)
			for (let t = 0; t < e.end - e.start; t += 0.05) {
				const on = roundAt(one, t + 0.05) - roundAt(one, t);
				expect(on).toBeGreaterThan(0);
				expect(on).toBeLessThanOrEqual(5 * 1.1 * 0.05 + 1e-4);
			}
	}
});

test("no two of a company are the same animal", () => {
	for (const { e } of met([7, 11])) {
		const { swimmers } = companyOf(e);
		for (const [i, a] of swimmers.entries())
			for (const b of swimmers.slice(i + 1)) {
				expect(a.size).not.toBeCloseTo(b.size, 5);
				expect(a.tint).not.toEqual(b.tint);
				expect(a.rounds[0]).not.toBeCloseTo(b.rounds[0]!, 5);
			}
		if (swimmers.length > 6)
			expect(new Set(swimmers.map(({ build }) => build)).size).toBeGreaterThan(
				1,
			);
	}
});

test("what is small in the picture is drawn from its plainer shape, all else from the finer one", () => {
	const herd = { data: new Float32Array(LIFE_STRIDE * 8), count: 0 };
	const wide = 2 * Math.tan((FOV * Math.PI) / 360) * (16 / 9);
	/** So far off, two metres long, it is so large a share of the picture. */
	const off = (share: number) => 2 / (wide * share);
	for (const share of [0.5, PLAINER * 0.99, PLAINER * 1.01, 0.01])
		write(herd, {
			at: [off(share), 0, 0],
			size: 2,
			way: [0, 0, 1],
			phase: share,
			tint: [1, 1, 1],
		});
	const [near, far] = [new Float32Array(128), new Float32Array(128)];
	const eye = { x: 0, y: 0, z: 0 };
	expect(sortHerd(herd, eye, wide, near, far)).toEqual([2, 2]);
	const phases = (data: Float32Array) =>
		[7, 7 + LIFE_STRIDE].map((i) => expect.closeTo(data[i]!, 5));
	expect([0.5, PLAINER * 1.01]).toEqual(phases(near));
	expect([PLAINER * 0.99, 0.01]).toEqual(phases(far));
});

/** Half the height above and below, and half the width, of a body one long. */
const bodies: Partial<Record<Animal, readonly [number, number, number]>> = {
	manta: [0.07, 0.14, 0.65],
	turtle: [0.31, 0.08, 0.62],
	sunfish: [0.7, 0.67, 0.15],
	jelly: [0.23, 0.25, 0.26],
};
const halfHigh = Math.tan((FOV * Math.PI) / 360);
const halfWide = (halfHigh * 16) / 9;
/** The part of a wide picture from left to right that those met cover, and the part of its height. */
function covered(pose: ReturnType<typeof poseAt>) {
	const eye = new Vector3(pose.x, pose.y, pose.z);
	const yaw = pose.heading + pose.look;
	const ahead = new Vector3(
		Math.cos(yaw) * Math.cos(pose.pitch),
		Math.sin(pose.pitch),
		Math.sin(yaw) * Math.cos(pose.pitch),
	);
	const right = new Vector3(-Math.sin(yaw), 0, Math.cos(yaw));
	const above = new Vector3().crossVectors(right, ahead);
	const box = { left: 1, right: -1, low: 1, high: -1 };
	let nearest = Infinity;
	for (const kind of animals) {
		const [up, down, side] = bodies[kind] ?? [0.16, 0.12, 0.15];
		const { data, count } = herds[kind];
		for (let i = 0; i < count; i++) {
			const [x, y, z, size, fx, fy, fz] = data.subarray(
				i * LIFE_STRIDE,
			) as unknown as [number, number, number, number, number, number, number];
			const at = new Vector3(x, y, z).sub(eye);
			nearest = Math.min(nearest, at.length());
			if (at.length() > 45) continue;
			const f = new Vector3(fx, fy, fz);
			const r = f
				.clone()
				.cross(
					new Vector3(
						0,
						animalKinds[kind].stands ? 0 : 1,
						animalKinds[kind].stands ? 1 : 0,
					),
				)
				.normalize();
			const u = r.clone().cross(f);
			for (let s = -0.5; s <= 0.5; s += 0.125)
				for (const [a, b] of [
					[up, 0],
					[-down, 0],
					[0, side],
					[0, -side],
				] as const) {
					const p = at
						.clone()
						.addScaledVector(f, s * size)
						.addScaledVector(u, a * size)
						.addScaledVector(r, b * size);
					const far = p.dot(ahead);
					const [h, v] = [
						p.dot(right) / far / halfWide,
						p.dot(above) / far / halfHigh,
					];
					if (far < 0.3 || Math.abs(h) > 1 || Math.abs(v) > 1) continue;
					box.left = Math.min(box.left, h);
					box.right = Math.max(box.right, h);
					box.low = Math.min(box.low, v);
					box.high = Math.max(box.high, v);
				}
		}
	}
	return {
		wide: Math.max(0, box.right - box.left) / 2,
		high: Math.max(0, box.high - box.low) / 2,
		nearest,
	};
}

/** How much of the picture's width each kind takes up as it goes by, alone or together (spec/avatar-undersea-rebuild-2026-12-22.md). */
const shares: Record<Encounter["kind"], number> = {
	whale: 0.7,
	whaleshark: 0.55,
	manta: 0.35,
	sunfish: 0.35,
	giantsquid: 0.35,
	turtle: 0.25,
	dolphins: 0.6,
	hammerheads: 0.6,
	squid: 0.6,
	jellies: 0.6,
	siphonophore: 0.35,
	deepfish: 0.15,
	// (Upright: of the height.)
	oarfish: 0.5,
};

test("every animal met comes to be as large as it should, stays in view, and none runs into the boat", () => {
	const sizes = new Map<Encounter["kind"], number[]>();
	for (const { dive, e } of met([4, 5, 7, 11])) {
		let most = 0;
		let seconds = 0;
		for (let t = e.start; t < e.end; t += 0.25) {
			const { wide, high, nearest } = covered(fill(dive, e, t));
			most = Math.max(most, e.kind === "oarfish" ? high : wide);
			if (wide > 0) seconds += 0.25;
			// (Small in the haze as they come in and go: those are nothing yet.)
			expect(nearest, `${e.kind} ${t}`).toBeGreaterThan(1.7);
		}
		expect(most, `${e.kind} ${e.seed}`).toBeGreaterThan(shares[e.kind] * 0.6);
		expect(seconds, `${e.kind} ${e.seed}`).toBeGreaterThan(7);
		sizes.set(e.kind, [...(sizes.get(e.kind) ?? []), most]);
	}
	expect(new Set(sizes.keys())).toEqual(new Set(encounterKinds));
	// (Where the boat turns just then, part of a company stays out of view.)
	for (const [kind, all] of sizes)
		expect(
			all.toSorted((a, b) => a - b)[all.length >> 1],
			kind,
		).toBeGreaterThan(shares[kind] * 0.7);
});

test("an animal bends the way it turns", () => {
	let bent = 0;
	for (const { dive, e } of met([7])) {
		if (e.kind !== "manta" && e.kind !== "dolphins") continue;
		for (let t = e.start + 2; t < e.end - 2; t += 0.5) {
			fill(dive, e, t);
			const kind = e.kind === "manta" ? "manta" : "dolphin";
			const now = herds[kind].data.slice(0, LIFE_STRIDE);
			fill(dive, e, t + 0.1);
			const soon = herds[kind].data.slice(0, LIFE_STRIDE);
			const turn = new Quaternion().setFromUnitVectors(
				new Vector3(now[4], 0, now[6]).normalize(),
				new Vector3(soon[4], 0, soon[6]).normalize(),
			);
			// (Down is a turn to the right.)
			const right = -2 * turn.y;
			if (Math.abs(right) < 0.01) continue;
			expect(Math.sign(now[12]!)).toBe(Math.sign(right));
			bent++;
		}
	}
	expect(bent).toBeGreaterThan(5);
});

test("every build bends, stretches and swells bones that are there", async () => {
	for (const name of animals) {
		const { rig } = await creatureOf(name);
		const { builds } = animalKinds[name];
		const { data } = bakePoses(rig!, creatures[name].clips, builds);
		expect(data.length, name).toBe(
			rig!.skeleton.bones.length *
				3 *
				4 *
				ROWS *
				creatures[name].clips.length *
				builds.length,
		);
	}
}, 20_000);

test("a file that cannot be read, or that nothing can be made of, is said once, and nothing of that kind is there", async () => {
	const said = vi.spyOn(console, "warn").mockImplementation(() => {});
	const answer = vi.fn(async () => new Response(null, { status: 404 }));
	vi.stubGlobal("fetch", answer);
	const make = vi.fn(() => {
		throw new Error("creature_bone: tail9");
	});
	expect(await tryCreature("manta", make)).toBeUndefined();
	expect(make).not.toHaveBeenCalled();
	// (One without pictures: no image ever loads here.)
	answer.mockImplementation(async () => new Response(bytesOf("starfish")));
	expect(await tryCreature("starfish", make)).toBeUndefined();
	expect(said.mock.calls).toEqual([
		["creature_missing: manta: 404"],
		["creature_bone: tail9"],
	]);
	vi.unstubAllGlobals();
	said.mockRestore();
});

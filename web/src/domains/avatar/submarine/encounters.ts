import { animalKinds, stillness, type Animal } from "./animals/kinds";
import {
	companyOf,
	LEVEL,
	roundAt,
	type Company,
	type Local,
	type Swimmer,
} from "./animals/ways";
import type { Dive } from "./dive";
import { floorAt } from "./ground";
import { write, type Herd } from "./herd";
import { poseAt } from "./journey";
import type { Eye } from "./life";
import { large, type Encounter } from "./meetings";

/** The animals the boat meets on its way down and up, put into the sea: ./animals/ways.ts says how each swims. */

/** In and out over the first and last three seconds of a meeting `length` long, at `t` into it. */
const fade = (t: number, length: number) =>
	Math.max(0, Math.min(1, t / 3, (length - t) / 3));

/** Where the company's places are told from at `time`, and which way is ahead there. */
function frameOf(
	dive: Pick<Dive, "path" | "start">,
	e: Encounter,
	{ along }: Company,
	time: number,
) {
	const { x, z, heading } = poseAt(
		dive,
		along ? time : e.start + (e.end - e.start) * LEVEL,
	);
	return { x, z, ax: Math.cos(heading), az: Math.sin(heading) };
}
type Frame = ReturnType<typeof frameOf>;
/** The way of (out, ahead) from there. */
const turned = (
	{ ax, az }: Frame,
	beside: number,
	[out, ahead]: Local,
): [number, number] => [
	ax * ahead - az * out * beside,
	az * ahead + ax * out * beside,
];

const clamp = (value: number, most: number) =>
	Math.max(-most, Math.min(most, value));
const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));
/** Seconds before and after now that tell how it goes and turns. */
const H = 0.2;
/** It noses up and down with the boat's own climbing as far as this, metres to a metre. */
const NOSING = 0.3;

/** Everyone met in `e` where they are now: each follows a set way through the meeting. */
export function encounter(
	herds: Record<Animal, Herd>,
	e: Encounter,
	eye: Eye,
	dive: Dive,
) {
	const company = companyOf(e);
	const now = eye.time - e.start;
	const length = e.end - e.start;
	// Far off in the haze at the start and the end of a meeting: there it fades in and out.
	const faded = company.along ? 1 : fade(now, length);
	const climb =
		(poseAt(dive, eye.time + 0.5).y - poseAt(dive, eye.time - 0.5).y) / 1;
	const frames = [-H, 0, H].map((by) =>
		frameOf(dive, e, company, eye.time + by),
	);
	const great = large.has(e.kind);
	for (const one of company.swimmers) {
		const kind = animalKinds[one.kind];
		const [was, is, soon] = frames.map((frame, i) => {
			const local = one.at(now + (i - 1) * H);
			const [x, z] = turned(frame, company.beside, local);
			return { x: frame.x + x, y: local[2], z: frame.z + z };
		}) as [Place, Place, Place];
		const size = one.size * faded;
		const at = [
			is.x,
			lifted(
				eye.y + is.y,
				great ? risen(dive, e, company, one, now) : clearOf(dive, is, size) + 1,
				size,
			),
			is.z,
		] as const;
		if (one.points) {
			write(
				herds[one.kind],
				standing(one, frames[1]!, company.beside, at, size, now),
			);
			continue;
		}
		const [dx, dy, dz] = [
			(soon.x - was.x) / (2 * H),
			(soon.y - was.y) / (2 * H),
			(soon.z - was.z) / (2 * H),
		];
		const flat = Math.max(0.05, Math.hypot(dx, dz));
		const speed = Math.hypot(flat, dy);
		const turning =
			wrap(
				Math.atan2(soon.z - is.z, soon.x - is.x) -
					Math.atan2(is.z - was.z, is.x - was.x),
			) / H;
		const nosing = (soon.y - 2 * is.y + was.y) / (H * H) / flat;
		write(herds[one.kind], {
			at,
			size,
			way: [dx, dy + clamp(climb * 0.5, NOSING * flat), dz],
			phase: roundAt(one, now),
			tint: one.tint,
			build: one.build,
			bend: [
				clamp((turning * one.size) / speed, kind.bend),
				clamp((nosing * one.size) / speed, kind.bend),
			],
			still: stillness(kind, speed),
			lean: clamp(turning * 0.25, (kind.bank * Math.PI) / 180),
		});
	}
}
type Place = { x: number; y: number; z: number };

/** The lowest it may be there: clear of the floor about it. */
function clearOf(dive: Dive, { x, z }: Pick<Place, "x" | "z">, size: number) {
	let floor = floorAt(dive.floor, x, z);
	for (const [i, k] of [
		[5, 0],
		[-5, 0],
		[0, 5],
		[0, -5],
	] as const)
		floor = Math.max(floor, floorAt(dive.floor, x + i, z + k));
	return floor + Math.min(1.5, size * 0.1);
}

/** A great one is seen all along, so it rises before it comes to a slope: so fast, in metres a second, and so long before. */
const RISING = 3;
const BEFORE = 14;
const lows = new WeakMap<Swimmer, Map<number, number>>();
/** The lowest a great one may be at `now`, seconds into the meeting, with what comes in the seconds about it. */
function risen(
	dive: Dive,
	e: Encounter,
	company: Company,
	one: Swimmer,
	now: number,
) {
	let known = lows.get(one);
	if (!known) lows.set(one, (known = new Map()));
	let low = -Infinity;
	// (By whole half seconds of the meeting, so that it goes on evenly between two pictures.)
	const last = Math.min(now + BEFORE, e.end - e.start) * 2;
	for (let k = Math.max(0, Math.ceil((now - BEFORE) * 2)); k <= last; k++) {
		let there = known.get(k);
		if (there === undefined) {
			const frame = frameOf(dive, e, company, e.start + k / 2);
			const [x, z] = turned(frame, company.beside, one.at(k / 2));
			there = clearOf(dive, { x: frame.x + x, z: frame.z + z }, one.size) + 2.5;
			known.set(k, there);
		}
		low = Math.max(low, there - RISING * Math.abs(now - k / 2));
	}
	return low;
}

/** Its height in the water: no lower than `low`, and under the surface with its back. */
const lifted = (y: number, low: number, size: number) =>
	Math.min(-Math.max(0.8, Math.min(2.4, size * 0.16)), Math.max(y, low));

/** One that does not point the way it goes: it hangs in the water. */
function standing(
	one: Swimmer,
	frame: Frame,
	beside: number,
	at: readonly [number, number, number],
	size: number,
	now: number,
) {
	const points = one.points!;
	const [x, z] = turned(frame, beside, points);
	let lean = 0;
	if (one.turned === "broadside") {
		// (Upright, its side faces along x: turned from there to face out from the boat's way.)
		const [ox, oz] = turned(frame, beside, [1, 0, 0]);
		lean = Math.atan2(-oz, ox) + 0.25 * Math.sin(now * 0.2);
	} else if (one.turned !== undefined) lean = one.turned;
	return {
		at,
		size,
		way: [x, points[2], z] as const,
		phase: roundAt(one, now),
		tint: one.tint,
		build: one.build,
		lean,
	};
}

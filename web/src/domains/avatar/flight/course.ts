import type { FlightCountry } from "./environment";
import { TILE, clouds, heightAt, ocean, unseen } from "./ground";

/**
 * How each country is flown: metres a second, the height kept over the ground ahead, the lowest
 * height flown, how far down the eye looks (radians), the steepest descent as a share of the speed
 * and how many seconds the descent takes to settle.
 */
export const flying: Record<
	FlightCountry,
	{
		speed: number;
		clearance: number;
		floor: number;
		look: number;
		sink: number;
		settle: number;
	}
> = {
	clouds: {
		speed: 90,
		clearance: 220,
		floor: -2000,
		look: -0.07,
		sink: 0.4,
		settle: 5,
	},
	ocean: {
		speed: 60,
		clearance: 3,
		floor: 15,
		look: -0.075,
		sink: 0.2,
		settle: 8,
	},
	desert: {
		speed: 70,
		clearance: 75,
		floor: 90,
		look: -0.11,
		sink: 0.2,
		settle: 10,
	},
	glacier: {
		speed: 70,
		clearance: 70,
		floor: 110,
		look: -0.05,
		sink: 0.2,
		settle: 10,
	},
};

/**
 * Over the sea of clouds the flight skims the deck's top, and every minute and a half goes down
 * into its upper part, among the sunlit tops, for a quarter of a minute and comes out again, the first time half a minute after it sets off: metres
 * above the deck's top at time t.
 */
export function overDeck(t: number, phase = 0) {
	const ph = ((((t + 63) % 90) + 90) % 90) / 90;
	const smooth = (a: number, b: number, x: number) => {
		const u = Math.min(1, Math.max(0, (x - a) / (b - a)));
		return u * u * (3 - 2 * u);
	};
	const down = smooth(0.05, 0.15, ph) * (1 - smooth(0.3, 0.42, ph));
	return 70 + 60 * Math.sin(t / 27 + phase) - 260 * down;
}

/**
 * Over the sea the flight skims the waves, a dozen to twenty metres above them, and every two
 * minutes or so climbs to about sixty for a while, then comes down again, the first time a
 * quarter of a minute after it sets off: metres above the sea at time t. Never so high that the
 * waves' reach (./ocean.ts `seaReach`) shows as a line on the sea.
 */
export function overSea(t: number, phase = 0) {
	const ph = ((((t + 95) % 110) + 110) % 110) / 110;
	const smooth = (a: number, b: number, x: number) => {
		const u = Math.min(1, Math.max(0, (x - a) / (b - a)));
		return u * u * (3 - 2 * u);
	};
	const up = smooth(0.0, 0.18, ph) * (1 - smooth(0.36, 0.52, ph));
	return 16 + 4 * Math.sin(t / 11 + phase) + 44 * up;
}

/** The most the heading turns, radians a second; banking leans into a turn by this share of a real one. */
const turnMost = 0.05;
const bankShare = 0.35;
const bankMost = 0.19;
/** Seconds ahead the flight looks for rising ground, and metres between its looks. */
const lookAhead = 22;
const lookStep = 40;
/** The steepest climb, as a share of the speed. */
const climbMost = 0.45;
/** Metres to either side of the way ahead that the flight also keeps clear of. */
const aside = 90;
/** Radians a second at most of the lean toward lower ground, and how far it may take the heading. */
const steerMost = 0.04;
const offMost = 0.7;

/** Where the eye is and which way it looks. Positions are metres into the tile `tile`. */
export type FlightPose = {
	tile: [number, number];
	x: number;
	y: number;
	z: number;
	/** Radians: 0 looks along -z, more turns to the right (+x). */
	yaw: number;
	/** The heading the wander swings about, radians as yaw: the sun is set by it. */
	centre: number;
	/** Radians, down below 0. */
	pitch: number;
	/** Radians, right wing down above 0. */
	roll: number;
	/** How far the clouds have drifted with the wind, metres. */
	drift: [number, number];
};

/**
 * The flight's way through one country: on and on ahead, the heading wandering a little left and
 * right (two slow swings that never quite repeat), banking into each turn, and rising over high
 * ground ahead in good time. The same seed flies the same way.
 */
export function createCourse(land: FlightCountry, seed: number) {
	const { speed, clearance, floor, look, sink, settle } = flying[land];
	const phase = [
		(seed % 997) * 0.731,
		(seed % 541) * 1.37,
		(seed % 313) * 2.11,
	] as const;
	// Absolute metres, kept in float64; split into a tile and a place in it for drawing.
	let x = ((seed * 7919) % 200) * TILE + TILE / 2;
	let z = ((seed * 104729) % 200) * TILE + TILE / 2;
	let yaw = (((seed % 1000) / 1000) * 2 - 1) * 0.5;
	let time = 0;
	let flown = 0;
	// The heading is the slow wander plus a lean toward the lower ground ahead (round an island
	// at sea), which is held to a little either side of the wander so the flight never circles.
	let wander = yaw;
	let off = 0;
	let steer = 0;
	// The wander swings about this heading: the integral of turnAt from 0, less its swing.
	const centre =
		yaw +
		turnMost *
			(0.62 * 31 * Math.cos(phase[0]) + 0.38 * 13.3 * Math.cos(phase[1]));
	const drift: [number, number] = [0, 0];
	const ground = (px: number, pz: number) => {
		const tx = Math.floor(px / TILE);
		const tz = Math.floor(pz / TILE);
		return heightAt(land, px - tx * TILE, pz - tz * TILE, tx, tz);
	};
	/**
	 * The height to keep: clear of the highest ground along the way the flight will turn, and a
	 * little to either side of it, so neither a ridge on the turn nor a cliff beside it comes late.
	 */
	const wanted = () => {
		let high = -Infinity;
		let px = x;
		let pz = z;
		let heading = yaw;
		const dt = lookStep / speed;
		for (let d = 0; d <= lookAhead * speed; d += lookStep) {
			const sx = Math.cos(heading) * aside;
			const sz = Math.sin(heading) * aside;
			high = Math.max(
				high,
				ground(px, pz),
				ground(px + sx, pz + sz),
				ground(px - sx, pz - sz),
			);
			heading += (turnAt(time + d / speed) + steer) * dt;
			px += Math.sin(heading) * lookStep;
			pz -= Math.cos(heading) * lookStep;
		}
		// Over the sea the flight skims the waves; over an island it keeps as far above the
		// ground as elsewhere.
		const ashore =
			land === "ocean"
				? 20 * Math.min(1, Math.max(0, (high - ocean.surface) / 4.5))
				: 0;
		const over = high + unseen[land] + clearance + ashore;
		return Math.max(
			floor,
			over,
			land === "clouds" ? clouds.top + overDeck(time, phase[2]) : -Infinity,
			land === "ocean" ? overSea(time, phase[2]) : -Infinity,
		);
	};
	function turnAt(t: number) {
		return (
			turnMost *
			(0.62 * Math.sin(t / 31 + phase[0]) +
				0.38 * Math.sin(t / 13.3 + phase[1]))
		);
	}
	let y = wanted();
	/** Metres a second, up above 0. */
	let rise = 0;
	return {
		land,
		get flown() {
			return flown;
		},
		/** Flies `step` seconds on. */
		step(step: number) {
			time += step;
			wander += turnAt(time) * step;
			{
				const side = (a: number) =>
					ground(x + Math.sin(yaw + a) * 700, z - Math.cos(yaw + a) * 700) +
					ground(x + Math.sin(yaw + a) * 1400, z - Math.cos(yaw + a) * 1400);
				const lean = Math.max(
					-1,
					Math.min(1, (side(-0.35) - side(0.35)) / 600),
				);
				const toward = steerMost * lean - 0.06 * off;
				steer += (toward - steer) * (1 - Math.exp(-step * 0.8));
				off = Math.max(-offMost, Math.min(offMost, off + steer * step));
			}
			yaw = wander + off;
			x += Math.sin(yaw) * speed * step;
			z -= Math.cos(yaw) * speed * step;
			flown += speed * step;
			drift[0] += clouds.wind[0] * step;
			drift[1] += clouds.wind[1] * step;
			const target = wanted();
			// Up in good time, down slowly, and never steeper than an aircraft would: the climb
			// itself eases in and out.
			const toward = Math.min(
				climbMost * speed,
				Math.max(-sink * speed, (target - y) / (target > y ? 3 : settle)),
			);
			rise += (toward - rise) * (1 - Math.exp(-step * 1.5));
			y += rise * step;
			// Never near the ground right below: up quickly, not in a jump, and never under a
			// quarter of the clearance.
			const least = ground(x, z) + unseen[land] + clearance * 0.45;
			if (y < least) {
				y += (least - y) * (1 - Math.exp(-step * 3));
				rise = Math.max(rise, 0);
			}
			y = Math.max(y, least - clearance * 0.2);
		},
		pose(): FlightPose {
			const tx = Math.floor(x / TILE);
			const tz = Math.floor(z / TILE);
			const turn = turnAt(time) + steer;
			return {
				tile: [tx, tz],
				x: x - tx * TILE,
				y: y + 4 * Math.sin(time / 9 + phase[2]),
				z: z - tz * TILE,
				yaw,
				centre,
				// The nose a little up in a climb and down going down.
				pitch:
					look +
					0.015 * Math.sin(time / 7.3 + phase[1]) +
					0.5 * Math.atan(rise / speed),
				// Never past a gentle bank, however the wander and the lean add up.
				roll:
					bankMost *
					Math.tanh((Math.atan((speed * turn) / 9.81) * bankShare) / bankMost),
				drift: [drift[0], drift[1]],
			};
		},
	};
}
export type Course = ReturnType<typeof createCourse>;

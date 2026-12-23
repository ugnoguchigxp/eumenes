import type { FlightCountry } from "./environment";
import { TILE } from "../../parts/noise";
import { cloudWind } from "../../parts/clouds/volume";
import { molten, type Vent } from "../../parts/volcano";
import {
	clouds,
	cratersNear,
	desertOasis,
	footing,
	heightAt,
	isles,
	ocean,
	unseen,
} from "./ground";
import { greatIsles } from "./isles";
import { OASIS_CELL } from "./oasis";
import { smooth } from "../../parts/vector";

/**
 * How each country is flown: metres a second, the height kept over the ground ahead, the lowest
 * height flown, how far down the eye looks (radians), the steepest climb toward a mountain far above
 * and the steepest descent as a share of the speed
 * and how many seconds the descent takes to settle; how many seconds ahead it looks for rising
 * ground; and how it leans toward lower ground: how far it may go from its heading, how fast
 * (radians, and a second), how far ahead it compares the two sides, and how much higher one must
 * be for that (metres). Among mountains it
 * looks farther and leans harder, so it goes by a peak rather than over every one.
 */
const gentle = { most: 0.7, rate: 0.04, sides: [700, 1400], per: 600 };
const amongPeaks = {
	most: 0.9,
	rate: 0.075,
	sides: [800, 1600, 2600],
	per: 600,
};
/** (Round the great islands, and rather by the low ones than over them.) */
const roundIsles = {
	most: 0.9,
	rate: 0.055,
	sides: [600, 1200, 1900, 2700, 3500],
	per: 160,
};
/** (Between the ice-cut peaks it follows the valleys instead, see `ways`; only how far it may turn counts.) */
const amongHorns = { ...amongPeaks, most: 1.15 };
export const flying: Record<
	FlightCountry,
	{
		speed: number;
		clearance: number;
		floor: number;
		look: number;
		climb: number;
		sink: number;
		settle: number;
		ahead: number;
		lean: {
			most: number;
			rate: number;
			sides: readonly number[];
			per: number;
		};
	}
> = {
	clouds: {
		speed: 90,
		clearance: 220,
		floor: -2000,
		look: -0.07,
		climb: 0.47,
		sink: 0.4,
		settle: 5,
		ahead: 42,
		lean: amongPeaks,
	},
	ocean: {
		speed: 60,
		clearance: 3,
		floor: 15,
		look: -0.075,
		climb: 0.47,
		sink: 0.2,
		settle: 8,
		ahead: 22,
		lean: roundIsles,
	},
	desert: {
		speed: 48,
		clearance: 16,
		floor: 0,
		look: -0.09,
		climb: 0.47,
		sink: 0.2,
		settle: 5,
		ahead: 8,
		lean: gentle,
	},
	glacier: {
		speed: 70,
		clearance: 45,
		floor: 110,
		look: -0.05,
		climb: 0.56,
		sink: 0.36,
		settle: 6,
		ahead: 60,
		lean: amongHorns,
	},
	volcano: {
		speed: 75,
		clearance: 130,
		floor: 150,
		look: -0.07,
		climb: 0.47,
		sink: 0.35,
		settle: 6,
		ahead: 42,
		lean: amongPeaks,
	},
};

/**
 * Over the sea of clouds the flight skims the deck's top, and every minute and a half goes down
 * into its upper part, among the sunlit tops, for a quarter of a minute and comes out again, the first time half a minute after it sets off: metres
 * above the deck's top at time t.
 */
export function overDeck(t: number, phase = 0) {
	const ph = ((((t + 63) % 90) + 90) % 90) / 90;
	const down = smooth(0.05, 0.15, ph) * (1 - smooth(0.3, 0.42, ph));
	return 70 + 60 * Math.sin(t / 27 + phase) - 260 * down;
}

/**
 * Over the sea the flight skims the waves, a dozen to twenty metres above them, and every two
 * minutes or so climbs to about sixty for a while, then comes down again, the first time a
 * quarter of a minute after it sets off: metres above the sea at time t. Never so high that the
 * waves' reach (../../parts/waters/kinds.ts) shows as a line on the sea.
 */
export function overSea(t: number, phase = 0) {
	const ph = ((((t + 95) % 110) + 110) % 110) / 110;
	const up = smooth(0.0, 0.18, ph) * (1 - smooth(0.36, 0.52, ph));
	return 16 + 4 * Math.sin(t / 11 + phase) + 44 * up;
}

/**
 * Through the fjords the flight keeps low between the mountains, and every two minutes or so climbs
 * for a look over them, then dives back between: metres above the water at time t.
 */
export function overFjord(t: number, phase = 0) {
	const ph = ((((t + 60) % 130) + 130) % 130) / 130;
	const up = smooth(0.0, 0.16, ph) * (1 - smooth(0.24, 0.42, ph));
	return 60 + 15 * Math.sin(t / 17 + phase) + 560 * up;
}
/**
 * The ways it compares to find the valley: first one of these angles off its heading (radians) for
 * `firstLeg` metres, then one of the second ones off that for `secondLeg`, looked at every `legStep`;
 * and how often it chooses anew, seconds. It takes the way whose ground lies lowest.
 */
const ways = [-1, -0.7, -0.45, -0.2, 0, 0.2, 0.45, 0.7, 1];
const onward = [-0.8, -0.4, 0, 0.4, 0.8];
const firstLeg = 1500;
const secondLeg = 2400;
const legStep = 300;
const chooseEvery = 0.5;
/** The fastest it turns into a valley, radians a second; and how much of the slow wander is left there. */
const valleyTurn = 0.1;
const valleyWander = 0.3;
/** How much the highest ground along a way counts against the mean of it. */
const ridgeCounts = 0.8;
/** Metres to either side where the walls close by are looked for, and radians to either side farther off. */
const wallAside = 45;
const fan = [-0.4, -0.2, 0.2, 0.4];
/** Of the steepest climb, how much it counts on gaining on the way to a ridge, along the way foreseen. */
const counted = 0.5;

/** The most the heading turns, radians a second; banking leans into a turn by this share of a real one. */
const turnMost = 0.05;
const bankShare = 0.35;
const bankMost = 0.19;
/**
 * An oasis is a rare sight, so the flight goes a little out of its way to pass one: metres from
 * which it turns for it, metres to the side of its middle it passes, the farthest to the side
 * it goes for (metres, and more for each metre still ahead), the most it turns for it, and
 * from how far off it rises to look over the dunes round it, down to the water.
 */
const forOasis = {
	from: 6500,
	beside: 480,
	reach: [600, 0.3],
	rate: 0.055,
	rises: 2600,
};
/**
 * A great island is passed too, not flown over: metres from which the flight turns aside for one
 * it would come too near, how far off its middle it passes (of its square's side, and metres
 * more), the most it turns for it, and how many cells of the islands round it that takes in.
 */
const forIsles = { from: 6500, beside: [0.34, 420], rate: 0.055, cells: 2 };
/**
 * From one volcano it goes on to the next: metres from which the flight turns for a crater, how far
 * off its middle and over what fills it the flight goes by, the farthest to the side it goes for
 * (metres, and more for each metre still ahead), the most it turns for it, and from how far off it
 * climbs to look into it. A crater counts as gone by once it lies behind, no farther off than `near`.
 * How fast it takes up a turn for one, a second: a sudden one would throw it over on its side.
 */
const forVents = {
	from: 9000,
	beside: 850,
	over: 330,
	reach: [900, 1.6],
	rate: 0.06,
	climbs: 3000,
	near: 1500,
	cells: 2,
	eases: 1.5,
};
/** Radians short of the farthest it turns from the general heading at which it has stopped turning. */
const edge = 0.06;
/**
 * The turn `toward`, less and less as `off`, how far it is from the general heading, comes to the
 * `most` it may be: leaning over with no turn left looks wrong.
 */
const easedOff = (toward: number, off: number, most: number) =>
	Math.max(
		(edge - most - off) * 0.4,
		Math.min((most - edge - off) * 0.4, toward),
	);
/** Where a place lies: metres on along the heading, and to its right. */
const from = (
	x: number,
	z: number,
	yaw: number,
	to: { x: number; z: number },
) => {
	const dx = to.x - x;
	const dz = to.z - z;
	return {
		on: dx * Math.sin(yaw) - dz * Math.cos(yaw),
		side: dx * Math.cos(yaw) + dz * Math.sin(yaw),
	};
};
/** The turn, at most `rate`, that takes the flight by a place `beside` metres off, on the side it already lies, or with it to the `right` or not. */
const turnBy = (
	on: number,
	side: number,
	beside: number,
	rate: number,
	right = side >= 0,
) =>
	Math.max(
		-rate,
		Math.min(
			rate,
			0.3 * Math.atan2(side - (right ? beside : -beside), Math.max(on, 900)),
		),
	);
/**
 * What the flight goes by on its way, if anything: the turn for it, how much that counts against
 * the lean toward lower ground (more the nearer it is, until it is passed), how far the
 * flight has risen for it (0 to 1), and the height it is to be passed at, if at any.
 */
type Passing =
	| {
			turn: number;
			share: number;
			near: number;
			height?: number;
			craters?: Craters;
	  }
	| undefined;
/** The crater gone by last, the one it is on its way to, and whether that is to lie to its right. */
type Craters = { last?: Vent; next?: Vent; right?: boolean };
function pastOasis(x: number, z: number, yaw: number) {
	const i0 = Math.round(x / OASIS_CELL) - 1;
	const j0 = Math.round(z / OASIS_CELL) - 1;
	let best: Passing;
	for (let n = 0; n < 4; n++) {
		const oasis = desertOasis(i0 + (n & 1), j0 + (n >> 1));
		if (!oasis) continue;
		const { on, side } = from(x, z, yaw, oasis);
		const [close, wider] = forOasis.reach as [number, number];
		if (on < 0 || on > forOasis.from || Math.abs(side) > close + wider * on)
			continue;
		const share = Math.min(1, (forOasis.from - on) / 1500);
		if (best && best.share >= share) continue;
		best = {
			turn: turnBy(on, side, forOasis.beside, forOasis.rate),
			share,
			near: Math.min(1, Math.max(0, (forOasis.rises - on) / 800)),
		};
	}
	return best;
}
function pastIsle(x: number, z: number, yaw: number) {
	let best: Passing;
	for (const isle of greatIsles(isles, x, z, forIsles.cells)) {
		const { on, side } = from(x, z, yaw, isle);
		const [wide, more] = forIsles.beside as [number, number];
		const beside = wide * isle.across + more;
		if (on < 0 || on > forIsles.from || Math.abs(side) > beside) continue;
		const share = Math.min(1, (forIsles.from - on) / 1500);
		if (best && best.share >= share) continue;
		best = { turn: turnBy(on, side, beside, forIsles.rate), share, near: 0 };
	}
	return best;
}
const isHot = ({ stage }: Vent) => molten.includes(stage);
/**
 * The next crater ahead that lies within its reach of the general heading `middle`, farther
 * off which the flight never turns: rather one at another stage than the one gone by last, and
 * after one without lava one that has some. Once chosen it is kept to until it is passed, and so
 * is the side: two as far on as each other would else take turns, picture by picture.
 */
function pastVent(
	x: number,
	z: number,
	yaw: number,
	{ last: before, next: chosen, right: chosenRight }: Craters,
	middle: number,
): Passing {
	const vents = cratersNear(x, z, forVents.cells);
	const [nearest] = vents;
	const last =
		nearest && nearest.off < forVents.near && from(x, z, yaw, nearest).on < 0
			? nearest
			: before;
	const [close, wider] = forVents.reach as [number, number];
	const ahead = vents
		.map((vent) => ({ vent, ...from(x, z, yaw, vent) }))
		.filter(
			({ on, side }) =>
				on >= 0 && on <= forVents.from && Math.abs(side) <= close + wider * on,
		)
		.sort((a, b) => a.on - b.on);
	const kept =
		last?.key === before?.key
			? ahead.find(({ vent }) => vent.key === chosen?.key)
			: undefined;
	const open = ahead.filter(
		({ on, side }) =>
			Math.abs(yaw + Math.atan2(side, on) - middle) < flying.volcano.lean.most,
	);
	const best =
		kept ??
		open.find(
			({ vent }) =>
				vent.stage !== last?.stage && (!last || isHot(last) || isHot(vent)),
		) ??
		open[0];
	if (!best) return { turn: 0, share: 0, near: 0, craters: { last } };
	const { vent, on, side } = best;
	// With the crater nearly ahead, by its side that the smoke does not come to.
	const smokeGoesRight =
		cloudWind[0] * Math.cos(yaw) + cloudWind[1] * Math.sin(yaw) > 0;
	const right =
		(kept && chosenRight) ?? (Math.abs(side) < 500 ? smokeGoesRight : side > 0);
	return {
		turn: turnBy(on, side, forVents.beside, forVents.rate, right),
		share: Math.min(1, (forVents.from - on) / 1500),
		near: 0,
		height: on < forVents.climbs ? vent.y + forVents.over : undefined,
		craters: { last, next: vent, right },
	};
}
/** What each country has to go by. */
const past: Partial<
	Record<
		FlightCountry,
		(
			x: number,
			z: number,
			yaw: number,
			craters: Craters,
			middle: number,
		) => Passing
	>
> = { desert: pastOasis, ocean: pastIsle, volcano: pastVent };
/** Metres between its looks at the ground ahead. */
const lookStep = 40;
/** The steepest climb, as a share of the speed. Far below the height wanted it may be the country's `climb`. */
const climbMost = 0.45;
/**
 * The hardest push up or down, metres a second each second: about four tenths of a g; six tenths
 * far below the height it wants; and near the ground about one.
 */
const liftMost = 4;
const liftFar = 6;
const liftLow = 9;
/** Metres to either side of the way ahead that the flight also keeps clear of. */
const aside = 90;
/** (Low over the dunes, less: one beside the way may stand as high as the flight.) */
const asideDunes = 45;
/** Metres higher than elsewhere that the flight goes by an oasis. */
const overOasis = 55;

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
	const {
		speed,
		clearance,
		floor,
		look,
		climb,
		sink,
		settle,
		ahead,
		lean: leaning,
	} = flying[land];
	/** The most the slow wander turns it. */
	const wanders = turnMost * (land === "glacier" ? valleyWander : 1);
	const phase = [
		(seed % 997) * 0.731,
		(seed % 541) * 1.37,
		(seed % 313) * 2.11,
	] as const;
	// Absolute metres, kept in float64; split into a tile and a place in it for drawing.
	let x = ((seed * 7919) % 200) * TILE + TILE / 2;
	let z = ((seed * 104729) % 200) * TILE + TILE / 2;
	// How far the wander swings from its middle at the start.
	const swung =
		wanders *
		(0.62 * 31 * Math.cos(phase[0]) + 0.38 * 13.3 * Math.cos(phase[1]));
	// Over the desert the middle is always the same way, aslant to the wind and with the sun to the
	// side (./sun.ts): the dunes are seen by their light and shade.
	let yaw = land === "desert" ? -swung : (((seed % 1000) / 1000) * 2 - 1) * 0.5;
	let time = 0;
	/** The wander's own time, which stands still while the flight goes by an oasis or a great island; how far it is held. */
	let swing = 0;
	let held = 0;
	/** How far it has risen for that oasis. */
	let risen = 0;
	/** The height it goes by a crater at; and the one it went by last and the next. */
	let crest = -Infinity;
	let craters: Craters = {};
	let flown = 0;
	// The heading is the slow wander plus a lean toward the lower ground ahead (round an island
	// at sea), which is held to a little either side of the wander so the flight never circles.
	let wander = yaw;
	let off = 0;
	let steer = 0;
	/** What it steers toward: among the craters it comes to that little by little. */
	let pull = 0;
	// The wander swings about this heading: the integral of turnAt from 0, less its swing.
	const centre = yaw + swung;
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
		for (let d = 0; d <= ahead * speed; d += lookStep) {
			const wide = land === "desert" ? asideDunes : aside;
			const sx = Math.cos(heading) * wide;
			const sz = Math.sin(heading) * wide;
			// In the fjords a far ridge counts only for what the climb does not gain on the way to it,
			// so the flight stays down in the valley until it must rise.
			const gained =
				land === "glacier" ? Math.max(0, d - 320) * climb * counted : 0;
			high = Math.max(
				high,
				Math.max(
					ground(px, pz),
					ground(px + sx, pz + sz),
					ground(px - sx, pz - sz),
				) - gained,
			);
			heading += (turnAt(swing + d / speed) * (1 - held) + steer) * dt;
			px += Math.sin(heading) * lookStep;
			pz -= Math.cos(heading) * lookStep;
		}
		// Between the mountains it may yet bend another way than foreseen: the ground to either side
		// counts too, less what the climb gains on the way.
		if (land === "glacier")
			for (const a of fan)
				for (let d = 120; d <= ahead * speed; d += 120)
					high = Math.max(
						high,
						ground(x + Math.sin(yaw + a) * d, z - Math.cos(yaw + a) * d) -
							Math.max(0, d - 320) * climb,
					);
		// Over the sea the flight skims the waves; over an island it keeps as far above the
		// ground as elsewhere.
		const ashore =
			land === "ocean"
				? 20 * Math.min(1, Math.max(0, (high - ocean.surface) / 4.5))
				: 0;
		const over = high + unseen[land] + clearance + ashore + overOasis * risen;
		return Math.max(
			floor,
			over,
			crest,
			land === "clouds" ? clouds.top + overDeck(time, phase[2]) : -Infinity,
			land === "ocean" ? overSea(time, phase[2]) : -Infinity,
			land === "glacier"
				? footing.glacier.water + overFjord(time, phase[2])
				: -Infinity,
		);
	};
	/** The heading off the present one toward the lowest valley ahead, chosen every little while. */
	let aim = 0;
	let chosen = -Infinity;
	const intoValley = () => {
		if (time - chosen < chooseEvery) return aim - yaw;
		chosen = time;
		/** Along one leg: how high the ground lies, summed, and at its highest. */
		const leg = (fx: number, fz: number, a: number, length: number) => {
			let sum = 0;
			let top = 0;
			for (let d = legStep; d <= length; d += legStep) {
				const h =
					ground(fx + Math.sin(a) * d, fz - Math.cos(a) * d) -
					footing.glacier.water;
				sum += h;
				top = Math.max(top, h);
			}
			return { sum: (sum * legStep) / length, top };
		};
		const most = leaning.most;
		let least = Infinity;
		let best = Math.max(-most, Math.min(most, off)) + wander;
		for (const a of ways) {
			if (a !== 0 && Math.abs(off + a) > most) continue;
			const first = leg(x, z, yaw + a, firstLeg);
			const nx = x + Math.sin(yaw + a) * firstLeg;
			const nz = z - Math.cos(yaw + a) * firstLeg;
			for (const b of onward) {
				if (b !== 0 && Math.abs(off + a + b) > most + 0.2) continue;
				const second = leg(nx, nz, yaw + a + b, secondLeg);
				const cost =
					first.sum +
					0.7 * second.sum +
					ridgeCounts * Math.max(first.top, second.top) +
					// Rather straight on, about the general heading, and as chosen before.
					60 * a * a +
					25 * b * b +
					40 * (off + a) ** 2 +
					60 * Math.min(1, Math.abs(yaw + a - aim));
				if (cost < least) {
					least = cost;
					best = yaw + a;
				}
			}
		}
		aim = best;
		return aim - yaw;
	};
	function turnAt(t: number) {
		return (
			wanders *
			(0.62 * Math.sin(t / 31 + phase[0]) +
				0.38 * Math.sin(t / 13.3 + phase[1]))
		);
	}
	let y = wanted();
	/** Metres a second, up above 0; and how fast that changes (metres a second, each second). */
	let rise = 0;
	let lift = 0;
	return {
		land,
		get flown() {
			return flown;
		},
		/** Flies `step` seconds on. */
		step(step: number) {
			time += step;
			swing += step * (1 - held);
			wander += turnAt(swing) * step * (1 - held);
			{
				const side = (a: number) =>
					leaning.sides.reduce(
						(sum, d) =>
							sum +
							ground(x + Math.sin(yaw + a) * d, z - Math.cos(yaw + a) * d),
						0,
					);
				const lean = () =>
					Math.max(-1, Math.min(1, (side(-0.35) - side(0.35)) / leaning.per));
				let toward =
					land === "glacier"
						? Math.max(-valleyTurn, Math.min(valleyTurn, intoValley() * 0.3))
						: leaning.rate * lean() - 0.06 * off;
				const passing = past[land]?.(x, z, yaw, craters, wander);
				craters = passing?.craters ?? craters;
				crest = passing?.height ?? -Infinity;
				if (passing) toward += (passing.turn - toward) * passing.share;
				if (land === "volcano") toward = easedOff(toward, off, leaning.most);
				held += ((passing?.share ?? 0) - held) * (1 - Math.exp(-step * 0.6));
				risen += ((passing?.near ?? 0) - risen) * (1 - Math.exp(-step * 0.25));
				pull +=
					(toward - pull) *
					(land === "volcano" ? 1 - Math.exp(-step * forVents.eases) : 1);
				steer += (pull - steer) * (1 - Math.exp(-step * 0.8));
				off = Math.max(
					-leaning.most,
					Math.min(leaning.most, off + steer * step),
				);
			}
			yaw = wander + off;
			x += Math.sin(yaw) * speed * step;
			z -= Math.cos(yaw) * speed * step;
			flown += speed * step;
			drift[0] += clouds.wind[0] * step;
			drift[1] += clouds.wind[1] * step;
			const target = wanted();
			// The rate it would take: up in good time, down slowly, and never steeper than an
			// aircraft would; and never faster than the gentle push can bring to rest by the time it
			// is there, so it comes to the height it wants without going past it.
			const gap = target - y;
			const rest = Math.sqrt(2 * liftMost * 0.7 * Math.abs(gap));
			// (Far below it, before a mountain that rises steeply, the climb may be steeper.)
			const far = gap > 2 * clearance;
			let toward = Math.min(
				(far ? climb : climbMost) * speed,
				Math.max(
					-sink * speed,
					Math.sign(gap) *
						Math.min(Math.abs(gap) / (gap > 0 ? 3 : settle), rest),
				),
			);
			// Near the ground below or within four seconds ahead (looked at every 35 m, so a narrow
			// crag is not stepped over): up at once.
			// `must`: the same, less what the climb still gains on the way there.
			let near = ground(x, z);
			let must = near;
			for (let d = 35; d <= speed * 4; d += 35) {
				const px = x + Math.sin(yaw) * d;
				const pz = z - Math.cos(yaw) * d;
				let there = ground(px, pz);
				// Between the mountains, the walls close by on either side as well.
				if (land === "glacier")
					for (const w of [-wallAside, wallAside])
						there = Math.max(
							there,
							ground(px + Math.cos(yaw) * w, pz + Math.sin(yaw) * w),
						);
				near = Math.max(near, there);
				must = Math.max(must, there - d * climbMost * 0.8);
			}
			const least = near + unseen[land] + clearance * 0.45;
			const low = y < least;
			if (low)
				toward = Math.max(toward, Math.min(climb * speed, (least - y) * 1.5));
			// The rate changes only with a gentle push up or down, which itself eases in and out: the
			// height never jerks, and nor does the nose, which follows the rate. Far below the height
			// it wants (high ground coming), and near the ground, the push may be harder.
			const most = low ? liftLow : far ? liftFar : liftMost;
			const want = Math.max(-most, Math.min(most, (toward - rise) * 1.2));
			lift += (want - lift) * (1 - Math.exp(-step * 2.5));
			rise += lift * step;
			y += rise * step;
			// A crag too steep to climb over in time (seldom), below or just ahead: the rate itself
			// raised to clear it in half a second, so the height and the nose rise together, not the
			// height alone in a jump.
			const floorNow = must + unseen[land] + clearance * 0.3;
			if (y < floorNow) {
				lift = Math.max(lift, liftLow);
				rise = Math.max(rise, Math.min(speed, (floorNow - y) / 0.5));
			}
		},
		pose(): FlightPose {
			const tx = Math.floor(x / TILE);
			const tz = Math.floor(z / TILE);
			const turn = turnAt(swing) * (1 - held) + steer;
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

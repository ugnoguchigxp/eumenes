import { createRandom } from "../backdrop-gl";
import {
	across,
	add,
	anyway,
	clamp,
	cross,
	dot,
	leaning,
	length,
	mix,
	scale,
	sub,
	unit,
	type V,
} from "../vector";

/**
 * How a kind of tree grows, in a few numbers. One algorithm (`grow`) serves every kind, from a
 * cedar's spire to a clump of bamboo; only these differ. Lengths are in metres, angles in degrees,
 * and shares run from 0 (the ground, the crown's foot) to 1 (the top).
 */
export type Habit = {
	height: number;
	/** Stems from one root: how many, how far apart at the ground and how far they lean out. */
	stems: { count: number; apart: number; lean: number };
	/** The space the crown may fill. */
	crown: {
		/** Where it begins, as a share of the height: bare trunk below. */
		base: number;
		/** Its half-width as a share of the height, and its outline from foot to top. */
		wide: number;
		outline: readonly number[];
		/** 0: free space all through; 1: mostly near the outside, where the light is. */
		skin: number;
		/** Free space in flat layers one over another (pines' clouds, a maple's tiers): how many, and how thick, as a share. */
		tiers?: { count: number; thick: number };
	};
	/** The trunk: the share of the height at which it stops leading and forks, into how many and how wide; how it wanders. */
	leader: { until: number; forks: number; spread: number; wander: number };
	/** Between two nodes; where along a stem they are longest and by how much more (a bamboo's middle). */
	internode: { long: number; middle?: number };
	/** Apical control, 0 to 1: above a half the main axis takes more than its share (a spire), below it the side shoots do (a bush). */
	apical: number;
	/** What a unit of light lets grow, and the most nodes one bud puts on in a season. */
	vigour: number;
	shoot: number;
	/** Side buds: how many at a node, the turn from one node to the next, how many sprout at all. */
	buds: { per: number; turn: number; sprout: number };
	/** Branches by order, the first those on the trunk; the last serves all finer ones. No finer ones than these are grown. */
	limbs: readonly {
		/** Away from the parent: at the crown's top and at its foot. */
		angle: readonly [number, number];
		/** Turning up (or, less than 0, down) with every node; how far it keeps level; how it follows the light; how it wanders. */
		rise: number;
		level: number;
		light: number;
		wander: number;
		/** Side shoots stay in a level plane rather than all round. */
		flat?: boolean;
	}[];
	/** The trunk's radius at the ground as a share of the height, and a twig's in metres. */
	girth: number;
	tip: number;
};

/** The grown tree: its nodes, each after its parent. */
export type Skeleton = {
	at: V[];
	parent: number[];
	/** The node that carries this one's axis on, or -1 at its end. */
	next: number[];
	/** 0 the trunk, 1 its limbs, and so on. */
	order: number[];
	radius: number[];
	/** Along its own axis: metres, and nodes. */
	along: number[];
	count: number[];
	/** The pipe model's exponent that this trunk and these twigs come to. */
	exponent: number;
	height: number;
};

type Bud = {
	node: number;
	dir: V;
	order: number;
	/** The end of its axis, not a side bud. */
	leading: boolean;
	/** Which way its axis set out. */
	set: V;
	/** Light: how much free space it sees, and which way. */
	light: number;
	toward: V;
};

const DEGREES = Math.PI / 180;
/** Free space a bud sees: within this many internodes, and this far off its direction (cosine). */
const SIGHT = 4.5;
const CONE = Math.cos(50 * DEGREES);
/** Space within this many internodes of a node is taken. */
const TAKEN = 1.9;
/** Points of free space to a cube of one internode. */
const DENSITY = 0.55;
/** The share of a branch's step that may lead back towards the trunk. */
const BACK = 0.3;
/** How far a branch may turn from the way it set out (cosine). */
const CURL = 0.4;
/** Full light: this many points in sight. */
const FULL = 5;
const MOST_NODES = 1500;
const SEASONS = 90;

/** The outline's half-width at share `t` of the crown. */
export function outlineAt(outline: readonly number[], t: number) {
	const at = clamp(t) * (outline.length - 1);
	const i = Math.min(outline.length - 2, Math.floor(at));
	const f = at - i;
	return mix(outline[i]!, outline[i + 1]!, f * f * (3 - 2 * f));
}

/** Points spread through the crown's free space. */
function freeSpace(habit: Habit, random: () => number) {
	const { height, crown, internode } = habit;
	const foot = crown.base * height;
	const tall = height - foot;
	const wide = crown.wide * height;
	const most = Math.max(...crown.outline);
	const box = (2 * wide * most) ** 2 * tall;
	const tries = Math.min(
		24000,
		Math.round((box / internode.long ** 3) * DENSITY),
	);
	const points: V[] = [];
	for (let i = 0; i < tries; i++) {
		const x = (random() * 2 - 1) * wide * most;
		const z = (random() * 2 - 1) * wide * most;
		const t = random();
		const reach = wide * outlineAt(crown.outline, t);
		const off = Math.hypot(x, z) / (reach || 1);
		if (off > 1) continue;
		// The light comes from outside: fewer points in the crown's heart, though its top is outside too.
		const deep = Math.max(off, t ** 3);
		if (random() < crown.skin * (1 - deep * deep)) continue;
		if (crown.tiers) {
			const { count, thick } = crown.tiers;
			// The layers dome a little, their edges lower than their middles.
			const layer = (t + 0.05 * off * off) * count + 0.5 * thick;
			if (layer - Math.floor(layer) > thick) continue;
		}
		points.push([x, foot + t * tall, z]);
	}
	return points;
}

/**
 * Grows a tree season by season: buds see the free space ahead of them, the light they find is
 * summed down to the root and shared out again upwards with the kind's apical control
 * (Borchert-Honda, as in Pałubicki et al. 2009), and each bud given enough puts on a shoot towards
 * the free space, bending as its order does. Space is taken as branches come near it (Runions et
 * al. 2007). Radii follow from the twigs down by the pipe model.
 */
export function grow(habit: Habit, seed: number): Skeleton {
	const random = createRandom(seed);
	const { height, crown, internode, leader, buds: siting } = habit;
	const foot = crown.base * height;
	let space = freeSpace(habit, random);

	const at: V[] = [];
	const parent: number[] = [];
	const next: number[] = [];
	const order: number[] = [];
	const along: number[] = [];
	const count: number[] = [];
	const dirs: V[] = [];
	/** Which way the first side bud at a node looks, turning from node to node. */
	const phase: number[] = [];
	/** Where on the trunk the limb that bears a node left it. */
	const sprung: V[] = [];
	const put = (p: V, from: number, onward: boolean, rank: number, dir: V) => {
		const node = at.length;
		at.push(p);
		parent.push(from);
		next.push(-1);
		order.push(rank);
		dirs.push(dir);
		sprung.push(rank === 0 || from < 0 ? p : sprung[from]!);
		const step = from < 0 ? 0 : length(sub(p, at[from]!));
		along.push(onward && from >= 0 ? along[from]! + step : step);
		count.push(onward && from >= 0 ? count[from]! + 1 : from < 0 ? 0 : 1);
		phase.push(
			onward && from >= 0
				? phase[from]! + siting.turn * DEGREES
				: random() * Math.PI * 2,
		);
		if (onward && from >= 0) next[from] = node;
		return node;
	};

	let buds: Bud[] = [];
	const bud = (
		node: number,
		dir: V,
		rank: number,
		leading: boolean,
		set = dir,
	): Bud => ({
		node,
		dir,
		order: rank,
		leading,
		set,
		light: 0,
		toward: dir,
	});
	const roots: number[] = [];
	for (let s = 0; s < habit.stems.count; s++) {
		const turn = ((s + random() * 0.7) / habit.stems.count) * Math.PI * 2;
		const out: V = [Math.cos(turn), 0, Math.sin(turn)];
		const alone = habit.stems.count === 1;
		const lean = habit.stems.lean * DEGREES * (0.6 + 0.8 * random());
		const dir = leaning([0, 1, 0], out, [0, 0, 0], lean, 0);
		const apart = alone ? 0 : habit.stems.apart * (0.5 + 0.7 * random());
		const root = put(scale(out, apart), -1, false, 0, dir);
		roots.push(root);
		buds.push(bud(root, dir, 0, true));
	}
	/** Each stem's own height: those of a clump differ. */
	const tops = roots.map((_, s) =>
		s === 0 ? height : height * (0.72 + 0.26 * random()),
	);
	const stemOf: number[] = roots.map((_, s) => s);

	const limbOf = (rank: number) =>
		habit.limbs[Math.min(rank, habit.limbs.length) - 1]!;
	const stepAt = (p: V, rank: number, top: number) => {
		if (rank > 0 || !internode.middle) return internode.long;
		// Short at the foot and the tip, longest near the middle (Tan et al. 2024).
		const t = clamp(p[1] / top);
		return (
			internode.long * (0.45 + internode.middle * Math.sin(Math.PI * t ** 0.8))
		);
	};

	/** The side buds at a new node. */
	function side(node: number) {
		const rank = order[node]! + 1;
		if (rank > habit.limbs.length) return;
		const p = at[node]!;
		if (p[1] < foot - 0.02) return;
		const dir = dirs[node]!;
		const [a, b] = across(dir);
		const share = clamp((p[1] - foot) / (height - foot));
		const limb = limbOf(rank);
		const angle = mix(limb.angle[1], limb.angle[0], share) * DEGREES;
		const flat = rank > 1 && limbOf(rank - 1).flat;
		for (let k = 0; k < siting.per; k++) {
			if (random() > siting.sprout) continue;
			const leans = angle * (0.85 + 0.3 * random());
			let way: V;
			if (flat) {
				// To the left and to the right of the branch, level.
				const right = unit(cross(dir, [0, 1, 0]));
				const hand = (count[node]! + k) % 2 ? 1 : -1;
				way = leaning(dir, right, [0, 1, 0], leans, hand > 0 ? 0 : Math.PI);
			} else {
				const turn =
					phase[node]! +
					(k / siting.per) * Math.PI * 2 +
					(random() - 0.5) * 0.5;
				way = leaning(dir, a, b, leans, turn);
			}
			buds.push(bud(node, way, rank, false));
		}
	}

	/** Puts `nodes` on from bud `b`; returns the bud at the new end, unless it has come to its end. */
	function shoot(b: Bud, nodes: number): Bud | undefined {
		let { node, dir } = b;
		const stem = stemOf[node]!;
		const top = tops[stem]!;
		const trunk = b.order === 0;
		const limb = trunk ? undefined : limbOf(b.order);
		for (let i = 0; i < nodes; i++) {
			const from = at[node]!;
			const stray = anyway(random);
			if (limb) {
				dir = add(dir, b.toward, limb.light);
				dir = add(dir, stray, limb.wander);
				dir = unit([dir[0], dir[1] * (1 - limb.level) + limb.rise, dir[2]]);
				// A branch that turned back over its own crown would grow into its shade: it stops.
				const out = sub(from, sprung[node]!);
				const off = Math.hypot(out[0], out[2]);
				const back = dir[0] * out[0] + dir[2] * out[2] < -BACK * off;
				if (back && off > 0.3 * crown.wide * height) return;
				// Nor does it curl round on itself.
				if (dot(dir, b.set) < CURL) return;
			} else {
				// The trunk holds itself up, wandering; a stem of a clump keeps its lean.
				const lift = habit.stems.count > 1 ? 0.02 : 0.12;
				dir = add(dir, stray, leader.wander);
				// Long thin stems arch over under their own weight, more towards the tip.
				const arch = (internode.middle ? 0.09 : 0) * (from[1] / top) ** 2;
				const out: V = [from[0], 0, from[2]];
				dir = unit(add(add(dir, [0, lift, 0]), unit(out), arch));
			}
			const step = stepAt(from, b.order, top);
			const p = add(from, dir, step);
			if (p[1] < 0.4 && !trunk) return;
			node = put(p, node, i > 0 || b.leading, b.order, dir);
			stemOf[node] = stem;
			if (trunk && p[1] >= leader.until * top) {
				fork(node, dir);
				return;
			}
			side(node);
		}
		return bud(node, dir, b.order, true, b.set);
	}

	/** The trunk gives way to a few limbs of one strength. */
	function fork(node: number, dir: V) {
		if (leader.forks < 2) return;
		const [a, b] = across(dir);
		const first = random() * Math.PI * 2;
		for (let k = 0; k < leader.forks; k++) {
			const turn = first + ((k + 0.35 * random()) / leader.forks) * Math.PI * 2;
			const angle = leader.spread * DEGREES * (0.7 + 0.5 * random());
			buds.push(bud(node, leaning(dir, a, b, angle, turn), 1, true));
		}
	}

	const sight = SIGHT * internode.long;
	const taken = (TAKEN * internode.long) ** 2;
	const clear = (from: number) => {
		space = space.filter((s) => {
			for (let n = from; n < at.length; n++) {
				const d = sub(s, at[n]!);
				if (dot(d, d) < taken) return false;
			}
			return true;
		});
	};

	for (let season = 0; season < SEASONS && at.length < MOST_NODES; season++) {
		look(buds, space, at, sight);
		// Free space only ever goes: a side bud that sees none will never grow.
		buds = buds.filter((b) => b.order === 0 || b.light > 0);
		if (!buds.length) break;
		const given = share(habit, buds, at.length, parent, next, roots);
		const from = at.length;
		const now = buds;
		buds = [];
		now.forEach((b, i) => {
			const nodes = Math.min(
				b.order === 0 ? Math.max(habit.shoot, 1) : habit.shoot,
				b.order === 0
					? Math.max(1, Math.floor(given[i]!))
					: Math.floor(given[i]!),
			);
			if (nodes < 1) {
				buds.push(b);
				return;
			}
			const end = shoot(b, nodes);
			if (end) buds.push(end);
		});
		if (at.length === from) {
			// Nobody had enough for a whole node: give those in the best light one each.
			const best = Math.max(...buds.map((b) => b.light));
			const waiting = buds;
			buds = [];
			for (const b of waiting) {
				const end = b.light >= best ? shoot(b, 1) : b;
				if (end) buds.push(end);
			}
		}
		clear(from);
	}

	const { radius, exponent } = pipes(habit, parent, at.length);
	return { at, parent, next, order, radius, along, count, exponent, height };
}

/** Gives each point of free space to the nearest bud that sees it. */
function look(buds: Bud[], space: readonly V[], at: V[], sight: number) {
	for (const b of buds) {
		b.light = b.order === 0 ? 1 : 0;
		b.toward = [0, 0, 0];
	}
	for (const s of space) {
		let best: Bud | undefined;
		let near = sight * sight;
		let way: V = [0, 0, 0];
		for (const b of buds) {
			const p = at[b.node]!;
			const dx = s[0] - p[0];
			const dy = s[1] - p[1];
			const dz = s[2] - p[2];
			const far = dx * dx + dy * dy + dz * dz;
			if (far >= near) continue;
			const off = Math.sqrt(far) || 1;
			const { dir } = b;
			if (dx * dir[0] + dy * dir[1] + dz * dir[2] < CONE * off) continue;
			near = far;
			best = b;
			way = [dx / off, dy / off, dz / off];
		}
		if (!best) continue;
		if (best.order > 0) best.light = Math.min(1, best.light + 1 / FULL);
		best.toward = add(best.toward, way);
	}
	for (const b of buds)
		b.toward = length(b.toward) > 0 ? unit(b.toward) : b.dir;
}

/** What each bud is given to grow with: the light summed to the root, and shared out again on the way up. */
function share(
	habit: Habit,
	buds: readonly Bud[],
	nodes: number,
	parent: readonly number[],
	next: readonly number[],
	roots: readonly number[],
) {
	const { apical } = habit;
	const light = new Float64Array(nodes);
	/** At each node: the light of its side shoots, and of the bud that ends its axis. */
	const sides = new Float64Array(nodes);
	const ends = new Float64Array(nodes);
	for (const b of buds)
		if (b.leading && next[b.node]! < 0) ends[b.node]! += b.light;
		else sides[b.node]! += b.light;
	for (let n = nodes - 1; n >= 0; n--) {
		light[n]! += sides[n]! + ends[n]!;
		const p = parent[n]!;
		if (p < 0) continue;
		light[p]! += light[n]!;
	}
	const flow = new Float64Array(nodes);
	for (const root of roots) flow[root] = habit.vigour * light[root]!;
	/** For a unit of light: what the side shoots of a node get, and what its own axis gets. */
	const toSide = new Float64Array(nodes);
	const toMain = new Float64Array(nodes);
	for (let n = 0; n < nodes; n++) {
		const p = parent[n]!;
		if (p >= 0) flow[n] = light[n]! * (next[p] === n ? toMain[p]! : toSide[p]!);
		const main = next[n]! >= 0 ? light[next[n]!]! : ends[n]!;
		const rest = light[n]! - main;
		const whole = apical * main + (1 - apical) * rest;
		if (whole <= 0) continue;
		toMain[n] = (flow[n]! * apical) / whole;
		toSide[n] = (flow[n]! * (1 - apical)) / whole;
	}
	return buds.map(
		(b) =>
			b.light *
			(b.leading && next[b.node]! < 0 ? toMain[b.node]! : toSide[b.node]!),
	);
}

/**
 * Radii from the twigs down: a branch to the power n is the sum of what it bears to the power n,
 * each node adding a twig's worth for the shoots it once had. The n is the one that brings these
 * twigs to this trunk; in real trees it lies between about 1.8 and 2.3 (Eloy 2011).
 */
function pipes(habit: Habit, parent: readonly number[], nodes: number) {
	const borne = new Float64Array(nodes).fill(1);
	let most = 1;
	for (let n = nodes - 1; n >= 0; n--) {
		most = Math.max(most, borne[n]!);
		if (parent[n]! >= 0) borne[parent[n]!]! += borne[n]!;
	}
	const base = habit.girth * habit.height;
	const exponent = Math.log(most) / Math.log(base / habit.tip);
	return {
		exponent,
		radius: Array.from(borne, (b) => habit.tip * b ** (1 / exponent)),
	};
}

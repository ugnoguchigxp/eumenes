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
	/** Which order-1 limb bears this node (-1 for the trunk). */
	limb: number[];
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
	/** Light: how much free space it sees (attenuated by shadow), and which way. */
	light: number;
	toward: V;
	/** Remaining progressive sympodial forks on a trunk leader (-1 while not yet forking). */
	forksLeft: number;
	/** Azimuthal turn counter for progressive forks. */
	forkTurn: number;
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
const MOST_NODES = 1750;
const SEASONS = 90;
/** Shadow pyramid depth during growth (Pałubicki et al. 2009). */
const SHADOW_DEEP = 5;
const SHADOW_DECAY = 0.62;
const SHADOW_K = 0.09;

/** The outline's half-width at share `t` of the crown. */
export function outlineAt(outline: readonly number[], t: number) {
	const at = clamp(t) * (outline.length - 1);
	const i = Math.min(outline.length - 2, Math.floor(at));
	const f = at - i;
	return mix(outline[i]!, outline[i + 1]!, f * f * (3 - 2 * f));
}

/** 3D integer key for spatial hashing within reasonable bounds (-256..255). */
function cellKey(ix: number, iy: number, iz: number) {
	return (
		((ix + 256) & 511) * 262144 + ((iy + 256) & 511) * 512 + ((iz + 256) & 511)
	);
}

/** Points spread through the crown's free space, indexed in a 3D hash grid. */
function makeSpaceGrid(habit: Habit, cellSize: number, random: () => number) {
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
	const cells = new Map<number, number[]>();
	for (let i = 0; i < tries; i++) {
		const x = (random() * 2 - 1) * wide * most;
		const z = (random() * 2 - 1) * wide * most;
		const t = random();
		const reach = wide * outlineAt(crown.outline, t);
		const off = Math.hypot(x, z) / (reach || 1);
		if (off > 1) continue;
		const deep = Math.max(off, t ** 3);
		if (random() < crown.skin * (1 - deep * deep)) continue;
		if (crown.tiers) {
			const { count, thick } = crown.tiers;
			const layer = (t + 0.05 * off * off) * count + 0.5 * thick;
			const frac = layer - Math.floor(layer);
			if (frac > thick) {
				// Soft edge falloff avoids razor-flat layer cuts.
				const edge = Math.min(frac - thick, 1 - frac);
				if (edge > 0.14 || random() > (1 - edge / 0.14) ** 2 * 0.25) continue;
			}
		}
		const p: V = [x, foot + t * tall, z];
		const id = points.length;
		points.push(p);
		const key = cellKey(
			Math.floor(p[0] / cellSize),
			Math.floor(p[1] / cellSize),
			Math.floor(p[2] / cellSize),
		);
		let bucket = cells.get(key);
		if (!bucket) {
			bucket = [];
			cells.set(key, bucket);
		}
		bucket.push(id);
	}
	const alive = new Uint8Array(points.length).fill(1);
	return { points, cells, alive, cellSize };
}
type SpaceGrid = ReturnType<typeof makeSpaceGrid>;

/** Incremental voxel shadow map used during growth (Pałubicki 2009). */
function makeShadowGrid(cellSize: number) {
	const map = new Map<number, number>();
	return {
		add(p: V) {
			const ix = Math.floor(p[0] / cellSize);
			const iy = Math.floor(p[1] / cellSize);
			const iz = Math.floor(p[2] / cellSize);
			for (let q = 0; q <= SHADOW_DEEP; q++) {
				const amount = SHADOW_DECAY ** q;
				const r = Math.min(q, 3);
				for (let a = -r; a <= r; a++)
					for (let b = -r; b <= r; b++) {
						const k = cellKey(ix + a, iy - q, iz + b);
						map.set(k, (map.get(k) ?? 0) + amount);
					}
			}
		},
		transmit(p: V) {
			const s =
				map.get(
					cellKey(
						Math.floor(p[0] / cellSize),
						Math.floor(p[1] / cellSize),
						Math.floor(p[2] / cellSize),
					),
				) ?? 0;
			return Math.exp(-SHADOW_K * Math.max(0, s - 1));
		},
	};
}
type ShadowGrid = ReturnType<typeof makeShadowGrid>;

/** Gives each live point of free space to the nearest bud that sees it via 3x3x3 cell search. */
function look(
	buds: Bud[],
	grid: SpaceGrid,
	shadow: ShadowGrid,
	at: V[],
	sight: number,
) {
	const { points, cells, alive, cellSize } = grid;
	const sight2 = sight * sight;
	const bestDist = new Float32Array(points.length).fill(sight2);
	const bestBud = new Int32Array(points.length).fill(-1);
	const touched: number[] = [];

	for (let bi = 0; bi < buds.length; bi++) {
		const b = buds[bi]!;
		b.light = b.order === 0 ? 1 : 0;
		b.toward = [0, 0, 0];
		const p = at[b.node]!;
		const { dir } = b;
		const cx = Math.floor(p[0] / cellSize);
		const cy = Math.floor(p[1] / cellSize);
		const cz = Math.floor(p[2] / cellSize);
		for (let dx = -1; dx <= 1; dx++)
			for (let dy = -1; dy <= 1; dy++)
				for (let dz = -1; dz <= 1; dz++) {
					const bucket = cells.get(cellKey(cx + dx, cy + dy, cz + dz));
					if (!bucket) continue;
					for (let j = 0; j < bucket.length; j++) {
						const si = bucket[j]!;
						if (!alive[si]) continue;
						const s = points[si]!;
						const vx = s[0] - p[0];
						const vy = s[1] - p[1];
						const vz = s[2] - p[2];
						const far = vx * vx + vy * vy + vz * vz;
						if (far >= bestDist[si]!) continue;
						const off = Math.sqrt(far) || 1;
						if (vx * dir[0] + vy * dir[1] + vz * dir[2] < CONE * off) continue;
						if (bestBud[si] === -1) touched.push(si);
						bestDist[si] = far;
						bestBud[si] = bi;
					}
				}
	}

	const tx = new Float64Array(buds.length);
	const ty = new Float64Array(buds.length);
	const tz = new Float64Array(buds.length);
	for (let j = 0; j < touched.length; j++) {
		const si = touched[j]!;
		const bi = bestBud[si]!;
		const b = buds[bi]!;
		const p = at[b.node]!;
		const s = points[si]!;
		const off = Math.sqrt(bestDist[si]!) || 1;
		if (b.order > 0) b.light = Math.min(1, b.light + 1 / FULL);
		tx[bi]! += (s[0] - p[0]) / off;
		ty[bi]! += (s[1] - p[1]) / off;
		tz[bi]! += (s[2] - p[2]) / off;
	}
	for (let bi = 0; bi < buds.length; bi++) {
		const b = buds[bi]!;
		const len = Math.hypot(tx[bi]!, ty[bi]!, tz[bi]!);
		b.toward = len > 0 ? [tx[bi]! / len, ty[bi]! / len, tz[bi]! / len] : b.dir;
		if (b.order > 0 && b.light > 0) {
			b.light *= mix(0.66, 1, shadow.transmit(at[b.node]!));
		}
	}
}

/** Clears space points within `taken2` of nodes `[from, at.length)`. */
function clearSpace(
	grid: SpaceGrid,
	at: readonly V[],
	from: number,
	taken2: number,
) {
	const { points, cells, alive, cellSize } = grid;
	for (let n = from; n < at.length; n++) {
		const p = at[n]!;
		const cx = Math.floor(p[0] / cellSize);
		const cy = Math.floor(p[1] / cellSize);
		const cz = Math.floor(p[2] / cellSize);
		for (let dx = -1; dx <= 1; dx++)
			for (let dy = -1; dy <= 1; dy++)
				for (let dz = -1; dz <= 1; dz++) {
					const bucket = cells.get(cellKey(cx + dx, cy + dy, cz + dz));
					if (!bucket) continue;
					for (let j = 0; j < bucket.length; j++) {
						const si = bucket[j]!;
						if (!alive[si]) continue;
						const s = points[si]!;
						const vx = s[0] - p[0];
						const vy = s[1] - p[1];
						const vz = s[2] - p[2];
						if (vx * vx + vy * vy + vz * vz < taken2) alive[si] = 0;
					}
				}
	}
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

/** Light Laplacian smoothing of interior branch nodes (never moves roots, forks, tips, or bamboo). */
function smoothBranches(
	at: V[],
	parent: readonly number[],
	next: readonly number[],
	culm: boolean,
) {
	if (culm) return;
	const children = new Int32Array(at.length);
	for (let n = 0; n < at.length; n++) {
		const p = parent[n]!;
		if (p >= 0) children[p] = children[p]! + 1;
	}
	const copy = at.slice();
	for (let n = 0; n < at.length; n++) {
		const p = parent[n]!;
		const nx = next[n]!;
		if (p < 0 || nx < 0 || children[n]! > 1) continue;
		const prev = copy[p]!;
		const cur = copy[n]!;
		const aft = copy[nx]!;
		at[n] = [
			cur[0] * 0.74 + (prev[0] + aft[0]) * 0.13,
			cur[1] * 0.74 + (prev[1] + aft[1]) * 0.13,
			cur[2] * 0.74 + (prev[2] + aft[2]) * 0.13,
		];
	}
}

/**
 * Self-prunes short, heavily shaded order >= 2 twigs (Pałubicki 2009 branch shedding), then compacts
 * arrays so parent[n] < n always holds.
 */
function pruneShaded(
	at: V[],
	parent: number[],
	next: number[],
	order: number[],
	along: number[],
	count: number[],
	shadow: ShadowGrid,
	culm: boolean,
) {
	if (culm) return;
	const nodes = at.length;
	const keep = new Uint8Array(nodes).fill(1);
	const tips = new Float32Array(nodes);
	const shadeSum = new Float32Array(nodes);
	const size = new Int32Array(nodes).fill(1);
	const hasChild = new Uint8Array(nodes);
	for (let n = 0; n < nodes; n++) {
		const p = parent[n]!;
		if (p >= 0) hasChild[p] = 1;
	}
	for (let n = nodes - 1; n >= 0; n--) {
		if (!hasChild[n]) {
			tips[n] = 1;
			shadeSum[n] = shadow.transmit(at[n]!);
		}
		const p = parent[n]!;
		if (p >= 0) {
			tips[p] = tips[p]! + tips[n]!;
			shadeSum[p] = shadeSum[p]! + shadeSum[n]!;
			size[p] = size[p]! + size[n]!;
		}
	}
	for (let n = 0; n < nodes; n++) {
		if (!keep[n] || order[n]! < 2) continue;
		const p = parent[n]!;
		if (p < 0 || order[p]! === order[n]!) continue;
		const avg = shadeSum[n]! / Math.max(1, tips[n]!);
		if (size[n]! <= 2 && avg < 0.18) {
			keep[n] = 0;
		}
	}
	// Propagate deletion to descendants.
	for (let n = 0; n < nodes; n++) {
		const p = parent[n]!;
		if (p >= 0 && !keep[p]) keep[n] = 0;
	}
	const remap = new Int32Array(nodes).fill(-1);
	const nAt: V[] = [];
	const nParent: number[] = [];
	const nNext: number[] = [];
	const nOrder: number[] = [];
	const nAlong: number[] = [];
	const nCount: number[] = [];
	for (let n = 0; n < nodes; n++) {
		if (!keep[n]) continue;
		remap[n] = nAt.length;
		nAt.push(at[n]!);
		nParent.push(parent[n]! < 0 ? -1 : remap[parent[n]!]!);
		nNext.push(-1);
		nOrder.push(order[n]!);
		nAlong.push(along[n]!);
		nCount.push(count[n]!);
	}
	for (let n = 0; n < nodes; n++) {
		if (!keep[n] || next[n]! < 0 || !keep[next[n]!]) continue;
		nNext[remap[n]!] = remap[next[n]!]!;
	}
	at.splice(0, at.length, ...nAt);
	parent.splice(0, parent.length, ...nParent);
	next.splice(0, next.length, ...nNext);
	order.splice(0, order.length, ...nOrder);
	along.splice(0, along.length, ...nAlong);
	count.splice(0, count.length, ...nCount);
}

/**
 * Radii from the twigs down (pipe model, Eloy 2011): tips carry 1 unit, leaf-bearing side nodes
 * carry 0.15, bare trunk/limb interiors carry 0. The exponent is derived so twigs reach `girth`.
 */
function pipes(
	habit: Habit,
	parent: readonly number[],
	order: readonly number[],
	nodes: number,
) {
	const hasChild = new Uint8Array(nodes);
	for (let n = 0; n < nodes; n++) {
		const p = parent[n]!;
		if (p >= 0) hasChild[p] = 1;
	}
	const borne = new Float64Array(nodes);
	const lastOrder = habit.limbs.length;
	for (let n = 0; n < nodes; n++) {
		if (!hasChild[n]) borne[n] = 1;
		else if (order[n]! >= lastOrder - 1 && order[n]! > 0) borne[n] = 0.95;
		else borne[n] = 0;
	}
	let most = 1;
	for (let n = nodes - 1; n >= 0; n--) {
		most = Math.max(most, borne[n]!);
		const p = parent[n]!;
		if (p >= 0) borne[p]! += borne[n]!;
	}
	const base = habit.girth * habit.height;
	const exponent = Math.log(most) / Math.log(base / habit.tip);
	return {
		exponent,
		radius: Array.from(
			borne,
			(b) => habit.tip * Math.max(1, b) ** (1 / exponent),
		),
	};
}

/**
 * Grows a tree season by season with spatial-hashed free space, incremental shadow propagation,
 * progressive sympodial forking, shaded-twig shedding, and tip-based pipe radii.
 */
export function grow(habit: Habit, seed: number): Skeleton {
	const random = createRandom(seed);
	const { height, crown, internode, leader, buds: siting } = habit;
	const foot = crown.base * height;
	const culm = internode.middle !== undefined;
	const sight = SIGHT * internode.long;
	const taken = (TAKEN * internode.long) ** 2;
	const grid = makeSpaceGrid(habit, sight, random);
	const shadow = makeShadowGrid(Math.max(0.45, internode.long * 1.4));

	const at: V[] = [];
	const parent: number[] = [];
	const next: number[] = [];
	const order: number[] = [];
	const along: number[] = [];
	const count: number[] = [];
	const dirs: V[] = [];
	const phase: number[] = [];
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
		if (!culm && p[1] >= foot * 0.95) shadow.add(p);
		return node;
	};

	let buds: Bud[] = [];
	const bud = (
		node: number,
		dir: V,
		rank: number,
		leading: boolean,
		set = dir,
		forksLeft = -1,
		forkTurn = 0,
	): Bud => ({
		node,
		dir,
		order: rank,
		leading,
		set,
		light: 0,
		toward: dir,
		forksLeft,
		forkTurn,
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
	const tops = roots.map((_, s) =>
		s === 0 ? height : height * (0.72 + 0.26 * random()),
	);
	const stemOf: number[] = roots.map((_, s) => s);

	const limbOf = (rank: number) =>
		habit.limbs[Math.min(rank, habit.limbs.length) - 1]!;
	const stepAt = (p: V, rank: number, top: number) => {
		if (rank > 0 || !internode.middle) return internode.long;
		const t = clamp(p[1] / top);
		return (
			internode.long * (0.45 + internode.middle * Math.sin(Math.PI * t ** 0.8))
		);
	};

	function side(node: number) {
		const rank = order[node]! + 1;
		if (rank > habit.limbs.length) return;
		const p = at[node]!;
		if (p[1] < foot - 0.02) return;
		const dir = dirs[node]!;
		const [a, b] = across(dir);
		const shareY = clamp((p[1] - foot) / (height - foot));
		const limb = limbOf(rank);
		const angle = mix(limb.angle[1], limb.angle[0], shareY) * DEGREES;
		const flat = rank > 1 && limbOf(rank - 1).flat;
		for (let k = 0; k < siting.per; k++) {
			if (random() > siting.sprout) continue;
			const leans = angle * (0.85 + 0.3 * random());
			let way: V;
			if (flat) {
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

	function sendLimb(node: number, dir: V, turn: number, spreadScale = 1) {
		const [a, b] = across(dir);
		const angle =
			leader.spread * DEGREES * spreadScale * (0.78 + 0.44 * random());
		buds.push(bud(node, leaning(dir, a, b, angle, turn), 1, true));
	}

	function shoot(b: Bud, nodes: number): Bud | undefined {
		let { node, dir, forksLeft, forkTurn } = b;
		const stem = stemOf[node]!;
		const top = tops[stem]!;
		const trunk = b.order === 0;
		const limb = trunk ? undefined : limbOf(b.order);
		for (let i = 0; i < nodes; i++) {
			const from = at[node]!;
			const stray = anyway(random);
			if (limb) {
				// Decay `toward` pull on later nodes in the same season to avoid overshooting.
				const pull = limb.light * 0.65 ** i;
				dir = add(dir, b.toward, pull);
				dir = add(dir, stray, limb.wander);
				dir = unit([dir[0], dir[1] * (1 - limb.level) + limb.rise, dir[2]]);
				const out = sub(from, sprung[node]!);
				const off = Math.hypot(out[0], out[2]);
				const back = dir[0] * out[0] + dir[2] * out[2] < -BACK * off;
				if (back && off > 0.3 * crown.wide * height) return;
				if (dot(dir, b.set) < CURL) return;
			} else {
				const lift = habit.stems.count > 1 ? 0.02 : 0.12;
				dir = add(dir, stray, leader.wander);
				const arch = (internode.middle ? 0.09 : 0) * (from[1] / top) ** 2;
				const out: V = [from[0], 0, from[2]];
				dir = unit(add(add(dir, [0, lift, 0]), unit(out), arch));
			}
			const step = stepAt(from, b.order, top);
			const p = add(from, dir, step);
			if (p[1] < 0.4 && !trunk) return;
			node = put(p, node, i > 0 || b.leading, b.order, dir);
			stemOf[node] = stem;

			// Stop monopodial leaders (cedar, hinoki, ginkgo, larch, bamboo) at target height.
			if (trunk && leader.forks < 2 && p[1] >= leader.until * top) return;
			// Progressive sympodial forking: stagger order-1 limbs over 1-3 short steps, ending in a Y-fork.
			if (trunk && leader.forks >= 2) {
				if (forksLeft < 0 && p[1] >= leader.until * top) {
					forksLeft = leader.forks - 1;
					forkTurn = random() * Math.PI * 2;
				}
				if (forksLeft > 0) {
					const stepTurn = (Math.PI * 2) / leader.forks;
					const turn = forkTurn + (random() - 0.5) * 0.45;
					sendLimb(node, dir, turn, forksLeft === 1 ? 0.95 : 1.05);
					if (forksLeft === 1) {
						sendLimb(node, dir, turn + Math.PI + (random() - 0.5) * 0.4, 0.85);
						return;
					}
					// Slightly counter-lean the continuing trunk for natural zigzag sympodial flow.
					const [a, c] = across(dir);
					dir = leaning(dir, a, c, 9 * DEGREES, turn + Math.PI);
					forkTurn += stepTurn;
					forksLeft--;
					continue;
				}
			}
			side(node);
		}
		return bud(node, dir, b.order, true, b.set, forksLeft, forkTurn);
	}

	for (let season = 0; season < SEASONS && at.length < MOST_NODES; season++) {
		look(buds, grid, shadow, at, sight);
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
			const best = Math.max(...buds.map((b) => b.light));
			const waiting = buds;
			buds = [];
			for (const b of waiting) {
				const end = b.light >= best ? shoot(b, 1) : b;
				if (end) buds.push(end);
			}
		}
		clearSpace(grid, at, from, taken);
	}

	pruneShaded(at, parent, next, order, along, count, shadow, culm);
	smoothBranches(at, parent, next, culm);

	const limb: number[] = [];
	for (let n = 0; n < at.length; n++) {
		if (order[n] === 0 || parent[n]! < 0) limb.push(-1);
		else if (order[n] === 1 && order[parent[n]!] === 0) limb.push(n);
		else limb.push(limb[parent[n]!]!);
	}

	const { radius, exponent } = pipes(habit, parent, order, at.length);
	return {
		at,
		parent,
		next,
		order,
		limb,
		radius,
		along,
		count,
		exponent,
		height,
	};
}

/** Numbers in their places: the random numbers of the city, and what writes a block's lists. */
import {
	BLOCK,
	DECK,
	Kind,
	LAP,
	inks,
	type Block,
	type District,
	type PropName,
	type PropPlace,
	type Road,
	type RoadPoint,
	type Side,
	type Tint,
} from "./kinds";

/** A number drawn from a list of numbers: what a thing is picked by is what it is, not its turn. */
export function hash(...keys: number[]) {
	let h = 0x9e3779b9;
	for (const key of keys) {
		h = Math.imul(h ^ (key | 0), 0x85ebca6b);
		h ^= h >>> 13;
		h = Math.imul(h, 0xc2b2ae35);
		h ^= h >>> 16;
	}
	return h >>> 0;
}
/** A run of numbers from 0 to 1 that the keys alone decide. */
export function randomOf(...keys: number[]) {
	let a = hash(...keys);
	return () => {
		a = (a + 0x6d2b79f5) | 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

export function scale(tint: Tint, by: number): Tint {
	return [tint[0] * by, tint[1] * by, tint[2] * by];
}
/**
 * A board's colour: the whole board shines in it (`Look.flag`), or a dark board carries marks of it.
 * `mean` is what its light comes to.
 */
export type Tone = { colour: Tint; flag: number; mean: Tint };
export function toneOf(roll: number, solid: number): Tone {
	const [colour, often] =
		roll < 0.22
			? ([inks.violet, 0.1] as const)
			: roll < 0.4
				? ([inks.magenta, 0.3] as const)
				: roll < 0.74
					? ([inks.amber, 0.45] as const)
					: roll < 0.87
						? ([inks.red, 0.55] as const)
						: ([inks.teal, 0.12] as const);
	const lit = solid < often ? 1 : 0;
	return { colour, flag: lit, mean: scale(colour, lit ? 0.9 : 0.42) };
}

/** `s` less whole laps, as it is written into the numbers. */
function lapped(s: number) {
	return s - Math.floor(s / LAP) * LAP;
}

/** Which way a thing faces that stands on `side` with its front to the road's middle. */
export function facing(heading: number, side: Side) {
	return side > 0 ? Math.PI - heading : -heading;
}

type Size = readonly [width: number, height: number, depth: number];
export type Look = {
	/** How much it rises per metre of its width. */
	shear?: number;
	/** Which `Sign`. */
	sign?: number;
	/** The road's bend that it is bent along. */
	bend?: number;
	/**
	 * Of a board, 1 or 2: all of it shines; over a shop, twentieths besides say its trade's pictogram
	 * (1 for the first, ./shop-front.ts). Of what lies in a lane between houses, the metres from
	 * their front to its other end. Of a wall, `BARE`: it has no windows.
	 */
	flag?: number;
	/** A turn of its own on top of the heading; it is then not bent. */
	yaw?: number;
	/** Set out straight from the road at this `s`, not along the road. */
	from?: number;
	/** What its stains and lamps are drawn by, for what moves: else its place says. */
	seed?: number;
};
type PropLook = {
	size?: Size;
	tint?: Tint;
	/** On top of facing the road. */
	turn?: number;
	/** Not set down quite true: up to 0.1 m along and 4 degrees round, so that no row looks ruled. */
	loose?: boolean;
	/** What stands there when the block has no prop left for it; the highest are the first to go. */
	spare?: () => void;
};

/** Which of a town's kinds of boxes are boards, in a list of their own, and what of it is still built far off. */
export type Sorts = {
	board(kind: number): boolean;
	far(kind: number): boolean;
	farRound(kind: number): boolean;
};
const citySorts: Sorts = {
	board: (kind) => kind === Kind.sign || kind === Kind.paint,
	far: (kind) =>
		kind === Kind.wall ||
		kind === Kind.pod ||
		kind === Kind.sign ||
		kind === Kind.tunnel ||
		kind === Kind.glass,
	farRound: () => false,
};

/** Props one block may put out. */
const PROPS = 120;

/** A block being written. Far off (`coarse`) only shops are kept, and what `sorts` says: of the city walls, boards and rooms. */
export function createDraft<
	D extends string,
	/** What it may put out: the city its own things, another town what it has. */
	N extends string = District extends D ? PropName : string,
>(road: Road<D>, index: number, coarse: boolean, sorts = citySorts) {
	const start = road.at(index * BLOCK);
	const block: Block = {
		index,
		coarse,
		origin: [start.x, start.z],
		boxes: [],
		rounds: [],
		signs: [],
		shops: [],
		glows: [],
		props: [],
		feet: [],
		vents: [],
		covers: [],
		fronts: [],
	};
	const spares: { place: PropPlace; h: number; spare: () => void }[] = [];
	/** Where `s`, `u` lie, from the block's origin, on the road or straight on from its point `from`. */
	const spot = (s: number, u: number, from = s) => {
		const p: RoadPoint<D> = road.at(from);
		const [c, t] = [Math.cos(p.heading), Math.sin(p.heading)];
		const on = s - from;
		return {
			x: p.x + c * on - t * u - start.x,
			y: p.y - (Math.abs(u) > DECK ? (p.lift ?? 0) : 0),
			z: p.z + t * on + c * u - start.z,
			heading: p.heading,
		};
	};
	/** From which `s` to which, and from which `u`, something straight on the ground reaches. */
	const extent = (s: number, u: number, wide: number, deep: number) => {
		// (A bend may begin or end under it.)
		const bends = [s - wide / 2, s + wide / 2].map(
			(at) => road.at(Math.max(0, at)).bend,
		);
		// The road bends away under it.
		const most = Math.max(...bends.map(Math.abs));
		const across = deep / 2 + 0.02 + (most * wide * wide) / 8;
		const [near, far] = [u - across, u + across];
		// It takes the most of the road where it is nearest to the middle of the bend.
		const turned = bends.flatMap((bend) => [bend * near, bend * far]);
		const tight = Math.max(0.2, 1 - Math.max(...turned));
		const half = (wide / 2 + 0.03) / tight;
		return [s - half, s + half, near, far] as const;
	};
	/** What is set down on the ground. */
	const taken: ReturnType<typeof extent>[] = [];
	const free = (s: number, u: number, wide: number, deep: number) => {
		const [from, to, near, far] = extent(s, u, wide, deep);
		return !taken.some(
			(t) => from < t[1] && to > t[0] && near < t[3] && far > t[2],
		);
	};
	const write = (
		list: number[],
		s: number,
		u: number,
		h: number,
		size: Size,
		kind: number,
		tint: Tint,
		look: Look,
	) => {
		const at = spot(s, u, look.from);
		list.push(
			at.x,
			at.y + h,
			at.z,
			at.heading,
			size[0],
			size[1],
			size[2],
			kind,
			tint[0],
			tint[1],
			tint[2],
			look.seed ??
				hash(Math.round(s * 10), Math.round(u * 10), Math.round(h * 10)) % 997,
			lapped(s),
			u,
			look.shear ?? 0,
			look.sign ?? 0,
			look.yaw ? 0 : (look.bend ?? 0),
			look.flag ?? 0,
			look.yaw ?? 0,
		);
	};
	return {
		road,
		coarse,
		block,
		box(
			s: number,
			u: number,
			h: number,
			size: Size,
			kind: number,
			tint: Tint,
			look: Look = {},
		) {
			if (coarse && !sorts.far(kind)) return;
			const list = sorts.board(kind) ? block.signs : block.boxes;
			write(list, s, u, h, size, kind, tint, look);
		},
		round(
			s: number,
			u: number,
			h: number,
			size: Size,
			kind: number,
			tint: Tint,
			look: Look = {},
		) {
			if (coarse && !sorts.farRound(kind)) return;
			write(block.rounds, s, u, h, size, kind, tint, look);
		},
		shop(
			s: number,
			u: number,
			h: number,
			size: Size,
			kind: number,
			tint: Tint,
			look: Look = {},
		) {
			write(block.shops, s, u, h, size, kind, tint, look);
		},
		prop(
			name: N,
			s: number,
			u: number,
			h: number,
			{
				size = [1, 1, 1],
				tint = inks.concrete,
				turn = 0,
				loose = false,
				spare,
			}: PropLook = {},
		) {
			if (coarse) return;
			const random = randomOf(
				road.seed,
				Math.round(s * 10),
				Math.round(u * 10),
				Math.round(h * 10),
			);
			if (loose) {
				s += (random() - 0.5) * 0.2;
				turn += (random() - 0.5) * 0.14;
			}
			const at = spot(s, u);
			const place: PropPlace = {
				name,
				at: [at.x, at.y + h, at.z],
				turn: facing(at.heading, u < 0 ? -1 : 1) + turn,
				size,
				tint,
				seed:
					hash(Math.round(s * 10), Math.round(u * 10), Math.round(h * 10)) %
					997,
				s: lapped(s),
				u,
			};
			block.props.push(place);
			if (spare) spares.push({ place, h, spare });
		},
		/** Sets a place on the ground aside for what stands there whatever else does (as `claim`). */
		hold(s: number, u: number, wide: number, deep: number) {
			taken.push(extent(s, u, wide, deep));
		},
		/** Whether nothing stands there yet; nothing is set aside. */
		free,
		/**
		 * Sets a place on the ground aside for something `wide` along the road and `deep` across it.
		 * False when something stands there already: the thing is then left out.
		 */
		claim(s: number, u: number, wide: number, deep: number) {
			if (!free(s, u, wide, deep)) return false;
			taken.push(extent(s, u, wide, deep));
			return true;
		},
		/** Says that something of boxes stands on the ground here, for its shade and its mirroring. */
		foot(
			s: number,
			u: number,
			[width, depth, height]: Size,
			tint: Tint,
			yaw = 0,
		) {
			if (coarse) return;
			const at = spot(s, u);
			block.feet.push({
				at: [at.x, at.y, at.z],
				// A prop's turn runs the other way round from a heading.
				turn: -(at.heading + yaw),
				size: [width, depth, height],
				s: lapped(s),
				tint,
			});
		},
		vent(s: number, u: number, h: number, height: number) {
			if (coarse) return;
			const at = spot(s, u);
			block.vents.push({
				at: [at.x, at.y + h, at.z],
				height,
				seed: hash(Math.round(s * 10), Math.round(u * 10), 71) % 997,
			});
		},
		glow(
			side: Side,
			from: number,
			to: number,
			low: number,
			high: number,
			colour: Tint,
			share: number,
		) {
			block.glows.push({
				side,
				from,
				to,
				low,
				high,
				colour: scale(colour, share),
			});
		},
		cover(from: number, to: number, share: number) {
			block.covers.push({ from, to, share });
		},
		/** Keeps to the block's share of props, and hands the block over. */
		finish() {
			spares.sort((a, b) => b.h - a.h);
			for (const { place, spare } of spares) {
				if (block.props.length <= PROPS) break;
				block.props.splice(block.props.indexOf(place), 1);
				spare();
			}
			return block;
		},
	};
}
export type Draft<
	D extends string = District,
	N extends string = District extends D ? PropName : string,
> = ReturnType<typeof createDraft<D, N>>;

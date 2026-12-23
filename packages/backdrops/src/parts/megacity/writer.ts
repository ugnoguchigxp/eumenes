/** Numbers in their places: the random numbers of the city, and what writes a block's lists. */
import {
	BLOCK,
	Kind,
	LAP,
	inks,
	type Block,
	type PropName,
	type PropPlace,
	type Road,
	type RoadPoint,
	type ShopKind,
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
 * A board's colour: the whole board shines in it, or a dark board carries marks of it. `mean` is
 * what its light comes to.
 */
export function toneOf(roll: number, solid: number) {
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
	flag?: number;
	/** A turn of its own on top of the heading; it is then not bent. */
	yaw?: number;
	/** Set out straight from the road at this `s`, not along the road. */
	from?: number;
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

/** Props one block may put out. */
const PROPS = 80;

/** A block being written. Far off (`coarse`) only walls, shops, boards and rooms are kept. */
export function createDraft(road: Road, index: number, coarse: boolean) {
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
		const p: RoadPoint = road.at(from);
		const [c, t] = [Math.cos(p.heading), Math.sin(p.heading)];
		const on = s - from;
		return {
			x: p.x + c * on - t * u - start.x,
			y: p.y,
			z: p.z + t * on + c * u - start.z,
			heading: p.heading,
		};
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
			const board = kind === Kind.sign || kind === Kind.paint;
			if (coarse && !(kind === Kind.wall || kind === Kind.pod)) {
				if (kind !== Kind.sign) return;
			}
			write(board ? block.signs : block.boxes, s, u, h, size, kind, tint, look);
		},
		round(
			s: number,
			u: number,
			h: number,
			size: Size,
			kind: number,
			tint: Tint,
		) {
			if (!coarse) write(block.rounds, s, u, h, size, kind, tint, {});
		},
		shop(
			s: number,
			u: number,
			h: number,
			size: Size,
			kind: ShopKind,
			tint: Tint,
			look: Look = {},
		) {
			write(block.shops, s, u, h, size, kind, tint, look);
		},
		prop(
			name: PropName,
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
export type Draft = ReturnType<typeof createDraft>;

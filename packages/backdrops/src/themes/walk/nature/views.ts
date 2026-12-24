import { clamp, mix, smooth } from "../../../parts/vector";
import { noise2 } from "../../../parts/value-noise";
import { formed, formsAt, hill, type Forms } from "./forms";
import type { SceneName, Side, ViewName } from "./kinds";
import type { Route, Visit } from "./route";
import { lumps, rolling, type Soil } from "./soil";

/** What a scene asks of the land far off, while one goes through it. */
type Asks = {
	/** Metres from the way to the sea, and how sheer the land breaks off there, 0 to 1. */
	shore: number;
	sheer: number;
	/** The land falls away on both sides. */
	ridge: number;
	/** And deeper still, for the clouds that lie in the valleys, 0 to 1. */
	deep: number;
	/** The slope above the way, and that below it, begin so near. */
	steep: number;
};
const asks: Record<SceneName, Omit<Asks, "deep">> = {
	woods: { shore: 62, sheer: 0.4, ridge: 0, steep: 0 },
	stream: { shore: 56, sheer: 0.4, ridge: 0, steep: 0 },
	waterfall: { shore: 60, sheer: 0.4, ridge: 0, steep: 0.4 },
	cutting: { shore: 58, sheer: 0.4, ridge: 0, steep: 0.3 },
	cliff: { shore: 7.4, sheer: 1, ridge: 0, steep: 0 },
	shore: { shore: 12, sheer: 0, ridge: 0, steep: 0.3 },
	flowers: { shore: 44, sheer: 0.7, ridge: 0, steep: 0 },
	silverGrass: { shore: 50, sheer: 0.6, ridge: 0, steep: 0 },
	pond: { shore: 80, sheer: 0.4, ridge: 0, steep: 0 },
	rockPath: { shore: 60, sheer: 0.4, ridge: 0, steep: 1 },
	ridge: { shore: 60, sheer: 0.4, ridge: 1, steep: 0 },
	pass: { shore: 70, sheer: 0.4, ridge: 0, steep: 0.6 },
};
const deepAt = (visit: Visit) => (visit.unique === "seaOfClouds" ? 1 : 0);
/** Metres before and after the end of a scene over which the land far off goes over into the next one's. */
const OVER = 24;
/** Far off they do so over more: over as many of these steps, in metres, to either side. */
const WIDE = 45;
const STEPS = [-4, -3, -2, -1, 0, 1, 2, 3, 4] as const;
/** And over which one far view goes over into the next. */
const VIEW_OVER = 90;

/** So far along the way a coast that ends or begins bears on the land. */
const COAST = 2600;
/** Where one ends the sea draws back from the way, this much further by the end of `VIEW_OVER`. */
const BACK = 900;
/** Where between 0 and 1 `smooth` comes to `t`. */
const unsmooth = (t: number) => 0.5 - Math.sin(Math.asin(1 - 2 * t) / 3);
/** All there is to know of the land along one line across the way, at `x`. */
export type Column = {
	x: number;
	/** The way there, and on the whole: its z and its height. */
	z: number;
	mid: number;
	level: number;
	/** What the scene there asks for near the way, and those before and after it together far from it. */
	asks: Asks;
	wide: Pick<Asks, "ridge" | "deep" | "steep">;
	/** How the land lies about the scenes there (./forms.ts), and the cosine of the way's heading. */
	forms: Forms;
	slant: number;
	/** The far views, how much of each, and the side that each has its sea or its valley on. */
	views: { view: ViewName; share: number; side: Side }[];
	/** The same far off the way, where one goes over into the next more slowly. */
	afar: Column["views"];
	/**
	 * The coasts that end before this place or begin after it: metres to where the last of the sea is, less than 0
	 * where it draws back, and from where on it lies before that.
	 */
	coasts: { gap: number; side: Side; shore: number }[];
	/** Where the sea begins, on `side`; `sea`: how much there is one. */
	shore: number;
	side: Side;
	sea: number;
};

/** The land far off on either side of the way, by its far view (./kinds.ts). */
export function createViews(route: Route) {
	const seed = route.seed % 9973;
	const viewOf = (v: Visit) => ({ view: v.view, side: v.side });
	/** The far views `s` metres along, and how much there is of each. */
	function viewsAt(s: number): Column["views"] {
		const visit = route.visitAt(s);
		// One view goes over into the next at the middle of a scene that is shut in.
		const near = route
			.between(Math.max(0, s - VIEW_OVER * 2), s + VIEW_OVER * 2)
			.filter((v) => v.joint);
		const joint = near.sort(
			(p, q) =>
				Math.abs((p.from + p.to) / 2 - s) - Math.abs((q.from + q.to) / 2 - s),
		)[0];
		if (!joint) return [{ ...viewOf(visit), share: 1 }];
		const middle = (joint.from + joint.to) / 2;
		const share = smooth(middle - VIEW_OVER, middle + VIEW_OVER, s);
		return [
			{ ...viewOf(joint), share: 1 - share },
			{ ...viewOf(route.visitAt(joint.to + 1)), share },
		].filter((v) => v.share > 0);
	}
	/** The coasts that end or begin within `COAST` metres of `s`. */
	function coastsNear(s: number, x: number): Column["coasts"] {
		const ends: { gap: number; side: Side; shore: number }[] = [];
		for (const joint of route.between(Math.max(0, s - COAST), s + COAST)) {
			if (!joint.joint) continue;
			const after = route.visitAt(joint.to + 1);
			if ((joint.view === "seaside") === (after.view === "seaside")) continue;
			const ending = joint.view === "seaside";
			const at = (joint.from + joint.to) / 2 + (ending ? 1 : -1) * VIEW_OVER;
			const p = route.at(Math.max(0, at));
			const gap = ending ? x - p.x : p.x - x;
			if (gap < -2 * VIEW_OVER) continue;
			const { side } = ending ? joint : after;
			ends.push({ gap, side, shore: p.z * side + 60 });
		}
		return ends;
	}
	/** What the scenes ask for `s` metres along, going over from one into the next. */
	function askedAt(s: number): Asks {
		const visit = route.visitAt(s);
		const [back, on] = [s - visit.from, visit.to - s];
		const other =
			back < on
				? route.visitAt(Math.max(0, visit.from - 1))
				: route.visitAt(visit.to + 1);
		const t = 0.5 - 0.5 * smooth(0, OVER, Math.min(back, on));
		const [a, b] = [asks[visit.scene], asks[other.scene]];
		return {
			shore: mix(a.shore, b.shore, t),
			sheer: mix(a.sheer, b.sheer, t),
			ridge: mix(a.ridge, b.ridge, t),
			deep: mix(deepAt(visit), deepAt(other), t),
			steep: mix(a.steep, b.steep, t),
		};
	}
	function column(x: number): Column {
		const here = route.atX(x);
		let mid = 0;
		let level = 0;
		for (const off of [-120, -60, 0, 60, 120]) {
			const p = route.atX(x + off);
			mid += p.z / 5;
			level += p.y / 5;
		}
		const own = askedAt(here.s);
		const wide = { ridge: 0, deep: 0, steep: 0 };
		let weights = 0;
		for (const k of STEPS) {
			const weight = 1 - Math.abs(k) / (STEPS.length / 2 + 0.5);
			const there = askedAt(Math.max(0, here.s + k * WIDE));
			wide.ridge += weight * there.ridge;
			wide.deep += weight * there.deep;
			wide.steep += weight * there.steep;
			weights += weight;
		}
		// (The clouds need their valleys whole, on both sides, however short the scene is.)
		wide.deep = smooth(0, 0.36, wide.deep / weights);
		wide.ridge = Math.max(wide.ridge / weights, wide.deep);
		wide.steep /= weights;
		const views = viewsAt(here.s);
		const afar: Column["views"] = [];
		for (const k of STEPS) {
			const weight = (1 - Math.abs(k) / (STEPS.length / 2 + 0.5)) / weights;
			for (const { view, side, share } of viewsAt(
				Math.max(0, here.s + k * WIDE * 3),
			)) {
				const same = afar.find((v) => v.view === view && v.side === side);
				if (same) same.share += weight * share;
				else afar.push({ view, side, share: weight * share });
			}
		}
		const coast = views.find((v) => v.view === "seaside");
		const side = coast?.side ?? 1;
		const out =
			own.shore / Math.max(0.5, Math.cos(here.heading)) +
			own.shore *
				(0.16 * lumps(x, 0, 26, seed + 40) + 0.07 * lumps(x, 0, 9, seed + 41)) +
			// (Where the coast ends the sea draws back.)
			(coast ? BACK * (1 - coast.share) ** 2 : 0);
		return {
			x,
			z: here.z,
			mid,
			level,
			asks: own,
			wide,
			forms: formsAt(route, here.s),
			slant: Math.cos(here.heading),
			views,
			shore: here.z * side + out,
			side,
			sea: coast?.share ?? 0,
			afar,
			coasts: coastsNear(here.s, x),
		};
	}

	/** How high the land of `view` lies, `d` metres off the way's own line. */
	function rise(
		view: ViewName,
		side: Side,
		{ x, asks: own, wide }: Column,
		z: number,
		d: number,
	) {
		const off = Math.abs(d);
		const far = smooth(12, 90, off);
		const ridge = mix(own.ridge, wide.ridge, far);
		const steep = mix(own.steep, wide.steep, far);
		const deep = mix(own.deep, wide.deep, far);
		// Spurs and gullies, bolder the further off.
		const spurs = rolling(x, z, 190, seed + 9);
		if (view === "seaside") {
			const up = -d * side;
			return up < 0
				? 0
				: hill(up - 24, 0.24, 130) +
						(4 + 0.05 * Math.min(up, 700)) * spurs * smooth(10, 120, up);
		}
		if (view === "valley")
			return (
				hill(off - 46 + 16 * steep, 0.5, 210 + 70 * spurs) *
					(1 - 0.4 * smooth(900, 2000, off)) +
				(3 + 0.09 * Math.min(off, 600)) * spurs * smooth(24, 150, off)
			);
		if (view === "highland") {
			const swell = 16 * rolling(x, z, 190, seed + 13) * smooth(16, 130, off);
			return (
				swell -
				70 * smooth(420, 1000, off) -
				ridge * 64 * smooth(6, 130, off) -
				deep * 80 * smooth(14, 190, off) +
				(0.05 * off * spurs * smooth(80, 300, off)) / (1 + off / 500)
			);
		}
		const down = d * side;
		if (down < 0) {
			const up = -down;
			return (
				(1 - ridge) *
					hill(up - 22 + 14 * steep, 0.62, 300 + 90 * spurs) *
					(1 - 0.4 * smooth(900, 2000, up)) -
				ridge * 60 * smooth(6, 170, up) -
				deep * 90 * smooth(14, 190, up) +
				(3 + 0.1 * Math.min(up, 600)) * spurs * smooth(20, 140, up)
			);
		}
		return (
			-118 * smooth(4 - 4 * steep, 250 - 60 * steep, down) -
			deep * 40 * smooth(14, 190, down) +
			330 * smooth(300, 1050, down) +
			(2 + 0.09 * Math.min(down, 700)) * spurs * smooth(20, 160, down)
		);
	}
	/** How wooded it is there, before what stands by the way is taken out. */
	function wooded(view: ViewName, x: number, z: number, d: number, side: Side) {
		const off = Math.abs(d);
		// Far off the woods lie in greater patches, whose edges run out softly: the ground's grid is coarse there, and
		// what is finer it would break up into its own corners (./shaders.ts draws the trees along the edge).
		const far = smooth(260, 700, off);
		const near =
			far < 1
				? 0.6 * noise2(x / 120, z / 120, seed + 3) +
					0.4 * noise2(x / 47, z / 47, seed + 4)
				: 0;
		const broad = far > 0 ? noise2(x / 330, z / 330, seed + 5) : 0;
		const patches = mix(near, broad, far);
		const thick = (from: number, to: number, v: number) =>
			smooth(from - 0.16 * far, to + 0.16 * far, v);
		if (view === "seaside")
			return -d * side > 0
				? thick(0.28, 0.44, patches + 0.3 * smooth(30, 120, off))
				: thick(0.36, 0.5, patches);
		if (view === "valley")
			return thick(0.22, 0.4, patches + 0.35 * smooth(40, 110, off));
		if (view === "highland")
			return thick(0.62, 0.7, patches) * smooth(24, 60, off);
		return thick(0.3, 0.45, patches + 0.2 * smooth(30, 90, off));
	}

	/** How much higher the land lies at `z` on the line `c` for what is about the scene there. */
	const lying = (c: Column, z: number) =>
		formed(
			c.forms,
			(z - c.z) * c.slant,
			1 - Math.min(1, 3 * c.sea),
			c.x,
			z,
			seed,
		);
	/** Puts the land far off at `z` on the line `c` into `soil`: its height, its woods and the sea. */
	function far(c: Column, z: number, soil: Soil) {
		const d = z - c.mid;
		soil.h = c.level;
		soil.woods = 0;
		const slow = smooth(60, 260, Math.abs(d));
		// (From a ridge one looks out over the slopes: few trees stand on them, and none before a sea of clouds.)
		const open =
			1 -
			Math.max(0.75 * c.asks.ridge, c.asks.deep) *
				(1 - smooth(150, 300, Math.abs(d)));
		const add = (views: Column["views"], much: number) => {
			if (much <= 0) return;
			for (const { view, share, side } of views) {
				soil.h += much * share * rise(view, side, c, z, d);
				soil.woods += much * share * open * wooded(view, c.x, z, d, side);
			}
		};
		add(c.views, 1 - slow);
		add(c.afar, slow);
		soil.h += lying(c, z);
		soil.sea = 0;
		// Down to a coast that ends or begins there the land goes, no cliff in the sea's way.
		const away = seaAway(c, z);
		if (away >= COAST) return;
		const over = Math.max(0, soil.h - 4 - 0.4 * away);
		soil.h -= (over * over) / (over + 14);
		soil.h = Math.max(soil.h, 2 - 0.3 * away);
	}
	/** Metres from the line `c` at `z` to the sea of a coast before or after it. */
	const seaAway = ({ coasts }: Pick<Column, "coasts">, z: number) =>
		coasts.reduce((least, { gap, side, shore }) => {
			// (So much of the coast there has to be for the sea to come in as far as `z`.)
			const out = z * side - shore;
			const share = 1 - Math.sqrt(clamp(out / BACK));
			const on = Math.max(0, gap + 2 * VIEW_OVER * unsmooth(share));
			return Math.min(least, Math.hypot(on, Math.max(0, -out)));
		}, COAST);
	/** Lets the sea into the land `soil` has at `z` on the line `c`. */
	function sea(c: Column, z: number, soil: Soil) {
		if (c.sea <= 0) return;
		const edge = c.shore - z * c.side;
		const { sheer } = c.asks;
		if (edge > 0) {
			// The land comes down to the water: over sand and shingle, a steep wooded bank, or not at all.
			const bank =
				(edge * mix(0.27, 1.3, Math.min(1, sheer * 2))) /
				Math.max(0.04, 1 - smooth(0.4, 1, sheer));
			const over = Math.max(
				0,
				soil.h -
					Math.min(bank, c.level + 3 + 0.26 * edge + 0.0008 * edge * edge),
			);
			soil.h -= (over * over) / (over + 1.2);
			if (sheer > 0.8) soil.h -= 0.9 * (1 - smooth(0, 2.4, edge)) ** 2;
			soil.sand =
				(1 - smooth(5, 11, edge + 3 * lumps(c.x, z, 7, seed + 44))) *
				(1 - smooth(0.05, 0.4, sheer));
			soil.woods *= smooth(5, 18, edge);
		} else {
			const out = -edge;
			const floor =
				-0.05 -
				mix(0.12, 1.4, sheer) -
				mix(0.09, 0.16, sheer) * out -
				9 * smooth(10, 60, out) +
				mix(0.35, 1.2, sheer) *
					lumps(c.x, z, 6, seed + 50) *
					smooth(0.5, 5, out);
			// (At the edge it is as low as the bank is there.)
			const over = Math.max(0, soil.h);
			soil.h = mix(
				soil.h - (over * over) / (over + 1.2),
				Math.max(floor, -40),
				smooth(0, mix(0.4, 1.6, sheer), out),
			);
			soil.sand = 1;
			soil.woods = 0;
			soil.grass = 0;
			soil.sea = 1;
		}
	}
	return { column, lying, far, sea, seaAway };
}

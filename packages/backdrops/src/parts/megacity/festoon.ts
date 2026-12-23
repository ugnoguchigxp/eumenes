/** Small lights on wires from house to house, and cloth that hangs over the street and moves in the wind. */
import { Kind, Sign, inks, sections, type Stretch, type Tint } from "./kinds";
import { randomOf, scale, toneOf, type Draft } from "./writer";

/** Metres from one string of lights to the next, and of the lengths of street that have them or not. */
const STRINGS = 8;
const LENGTH = 48;
/** Metres between two lights on one. */
const APART = 0.72;
const glass: readonly Tint[] = [
	[0.52, 0.43, 0.29],
	[0.4, 0.44, 0.45],
	[0.5, 0.35, 0.23],
];

/** Strings of small lights across a neon street or a market, for some lengths of it. */
export function strings(draft: Draft, seg: Stretch, from: number, to: number) {
	if (seg.district !== "neon" && seg.district !== "market") return;
	if (draft.coarse) return;
	const { closed, right } = sections[seg.district];
	const across = closed + right;
	const [left, end] = seg.open > 0 ? [-closed, right] : [-right, closed];
	for (let s = Math.ceil(from / STRINGS) * STRINGS; s < to; s += STRINGS) {
		const { seed } = draft.road;
		const lit = randomOf(seed, Math.floor(s / LENGTH), 85);
		if (lit() < 0.45 || Math.min(s - seg.from, seg.to - s) < 3) continue;
		const tint = glass[Math.floor(lit() * glass.length)]!;
		const random = randomOf(seed, s, 86);
		const high = 6.1 + random() * 0.5;
		const sag = 0.75 + random() * 0.35;
		const hang = (t: number) => high - 4 * sag * t * (1 - t);
		const parts = 8;
		const wide = across / parts;
		for (let i = 0; i < parts; i++) {
			const [a, b] = [hang(i / parts), hang((i + 1) / parts)];
			draft.box(
				s,
				left + wide * (i + 0.5),
				(a + b) / 2,
				[wide * 1.02, 0.025, 0.025],
				Kind.cable,
				inks.dark,
				{ yaw: Math.PI / 2, shear: (b - a) / wide },
			);
		}
		const count = Math.floor(across / APART) - 1;
		for (let i = 1; i <= count; i++) {
			const t = i / (count + 1);
			draft.round(
				s,
				left + (end - left) * t,
				hang(t) - 0.17,
				[0.11, 0.13, 0.11],
				Kind.lamp,
				tint,
			);
		}
	}
}

/** Lengths of printed cloth: on the street lamps along an open street, and over a market. */
export function banners(draft: Draft, seg: Stretch, from: number, to: number) {
	const { district, open } = seg;
	const every = district === "market" ? 13 : 18;
	for (let s = Math.ceil(from / every) * every; s < to; s += every) {
		const random = randomOf(draft.road.seed, s, 87);
		if (Math.min(s - seg.from, seg.to - s) < 4) continue;
		const { colour } = toneOf(random(), 1);
		const cloth = scale(colour, 0.8);
		const hung = (
			at: number,
			u: number,
			high: number,
			size: readonly [number, number],
		) =>
			draft.box(
				at,
				u,
				high - size[1],
				[0.03, size[1], size[0]],
				Kind.sign,
				cloth,
				{
					sign: Sign.cloth,
				},
			);
		if (district === "market") {
			if (random() < 0.45) continue;
			const count = 3 + Math.floor(random() * 2);
			const high = 6.6 + random() * 1.4;
			const across = sections.market.closed + sections.market.right;
			draft.box(s + 4, 0, high, [0.03, 0.03, across], Kind.cable, inks.dark);
			for (let i = 0; i < count; i++)
				hung(s + 4, (i - (count - 1) / 2) * 2.1, high, [
					0.8,
					2 + random() * 0.4,
				]);
		} else if (sections[district].far && district !== "bridge") {
			// Out over the rail, on two short arms off the lamp's post.
			const post = open * (sections[district].right - 0.45);
			const middle = post + open * 0.46;
			for (const h of [4.05, 2.35])
				draft.box(s, middle, h, [0.04, 0.04, 0.8], Kind.metal, inks.dark);
			hung(s, middle, 4.05, [0.66, 1.68]);
		}
	}
}

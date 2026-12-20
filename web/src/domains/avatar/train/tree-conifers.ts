import { createRandom } from "../backdrop-gl";
import { Tree } from "./parts";
import {
	add,
	createTreeBuilder,
	heading,
	scale,
	sub,
	unit,
	type Model,
	type V,
} from "./tree-models";

/** 1: Japanese Cedar (0: narrow spire, drooping whorls) and Hinoki (1: softer horizontal fan). */
export function cedar(seed: number, variant: 0 | 1): Model {
	const random = createRandom(seed);
	const b = createTreeBuilder(Tree.cedar);
	const hinoki = variant === 1;
	const tall = (hinoki ? 11.4 : 12.6) + random() * 1.4;
	b.rootFlare([0, 0, 0], [0, 0.75, 0], 0.28, 0.22, 7);
	b.tube([0, 0.75, 0], [0, tall * 0.5, 0], 0.22, 0.14, 6);
	b.tube([0, tall * 0.5, 0], [0, tall, 0], 0.14, 0.025, 5);
	const low = tall * (hinoki ? 0.26 : 0.24);
	for (
		let y = low;
		y < tall - 0.55;
		y += (hinoki ? 0.72 : 0.66) + random() * 0.2
	) {
		const share = (y - low) / (tall - low);
		const long = 0.45 + (hinoki ? 2.45 : 2.0) * (1 - share) ** 1.12;
		const count = share > 0.75 ? 3 : 4;
		for (let i = 0; i < count; i++) {
			const turn = (i / count) * Math.PI * 2 + random() * 0.9 + y * 1.1;
			const rise = hinoki ? -0.04 + random() * 0.14 : -0.2 + random() * 0.14;
			const d = heading(turn, rise);
			const end = add([0, y, 0], scale(d, long));
			b.tube([0, y, 0], end, 0.048 * (1 - share * 0.45), 0.014, 3);
			b.tuft(
				add([0, y, 0], scale(d, long * 0.68)),
				0.82 + long * 0.56,
				2,
				random,
				hinoki ? 0.34 : 0.2,
			);
		}
	}
	b.tuft([0, tall - 0.28, 0], 0.95, 3, random, 0.15);
	return b.finish();
}

/** 3: Black Pine (0: twisting thick trunk, cloud pads) and Red Pine (1: taller slimmer upper crown). */
export function pine(seed: number, variant: 0 | 1): Model {
	const random = createRandom(seed);
	const b = createTreeBuilder(Tree.pine);
	const red = variant === 1;
	const lean = random() * Math.PI * 2;
	b.rootFlare([0, 0, 0], [0, 0.65, 0], red ? 0.26 : 0.34, red ? 0.23 : 0.3, 7);
	let at: V = [0, 0.6, 0];
	let r = red ? 0.23 : 0.3;
	const rounds = 4;
	for (let i = 0; i < rounds; i++) {
		const d = unit(
			add(
				[0, 1, 0],
				scale(
					heading(lean + (random() - 0.5) * 1.1, 0),
					(red ? 0.18 : 0.28) + random() * 0.25,
				),
			),
		);
		const segLen = (red ? 2.45 : 1.95) + random() * 0.45;
		const next = add(at, scale(d, segLen));
		b.tube(at, next, r, r * 0.78, 6);
		at = next;
		r *= 0.78;
		if (i === 0 || (red && i === 1 && random() < 0.6)) continue;
		const limbs = 2 + (i >= 2 ? 1 : 0);
		const reachOut = (red ? 2.4 : 2.9) - i * 0.32;
		for (let j = 0; j < limbs; j++) {
			const turn = (j / limbs) * Math.PI * 2 + i * 1.1 + random() * 0.9;
			const limbed = b.limb(
				at,
				heading(turn, (random() - 0.32) * 0.35),
				reachOut + random() * 0.85,
				r * 0.62,
				0.04,
				4,
				random,
				0.08,
				2,
			);
			const shoot = b.limb(
				limbed.middle,
				unit(add(limbed.bend, heading(turn + (random() - 0.5) * 1.6, 0.18))),
				0.95 + random() * 0.55,
				r * 0.32,
				0.025,
				3,
				random,
				0.05,
				2,
			);
			for (const end of [limbed.end, shoot.end]) {
				const size =
					end === limbed.end ? 1.65 + random() * 0.38 : 1.25 + random() * 0.3;
				b.tuft(add(end, [0, 0.16, 0]), size, 4, random, 0.36);
				b.tuft(add(end, [0, -0.14, 0]), size * 0.85, 2, random, 0.42);
			}
		}
	}
	b.tuft(add(at, [0, 0.35, 0]), 1.9, 5, random, 0.34);
	b.tuft(add(at, [0, -0.1, 0]), 1.45, 3, random, 0.4);
	return b.finish();
}

/**
 * 4: Bamboo grove clump — 8 tall, thin culms bowing out a little, bare below; from about halfway up
 * short side branches carry hanging sprays of narrow leaves, up to the drooping tip.
 */
export function bamboo(seed: number): Model {
	const random = createRandom(seed);
	const b = createTreeBuilder(Tree.bamboo);
	const culms = 8;
	for (let i = 0; i < culms; i++) {
		const ring = i < 3 ? random() * 0.3 : 0.35 + random() * 0.6;
		const ang = (i / culms) * Math.PI * 2 + random() * 0.4;
		const base: V = [Math.cos(ang) * ring, -0.05, Math.sin(ang) * ring];
		const out = heading(ang + (random() - 0.5) * 0.5, 0);
		const tall = 10 + random() * 2.5;
		const segs = 5;
		let at = base;
		let d = unit(add([0, 1, 0], scale(out, 0.05 + random() * 0.06)));
		for (let k = 0; k < segs; k++) {
			const next = add(at, scale(d, tall / segs));
			b.tube(at, next, 0.06 * (1 - k * 0.12), 0.06 * (1 - (k + 1) * 0.12), 4);
			// Side branches from about halfway up, every node or so, turning round the culm: too thin to
			// model, they are the twigs painted on the hanging sprays.
			if (k >= 2) {
				for (let n = 0; n < 2; n++) {
					const from = add(at, scale(sub(next, at), 0.3 + n * 0.45));
					const side = heading(ang + random() * Math.PI * 2, 0);
					const tip = add(
						from,
						add(scale(side, 0.45 + random() * 0.4), [0, 0.2, 0]),
					);
					b.tuft(
						add(tip, [0, -0.3, 0]),
						1.3 + random() * 0.35,
						1,
						random,
						0,
						true,
					);
				}
			}
			at = next;
			// Bowing out more towards the top, under the leaves' weight.
			d = unit(add(d, scale(out, 0.06 + k * 0.025)));
		}
		b.tuft(add(at, scale(out, 0.2)), 1.1, 2, random, 0, true);
	}
	return b.finish();
}

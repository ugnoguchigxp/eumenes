import {
	ClampToEdgeWrapping,
	DataTexture,
	DataUtils,
	FloatType,
	HalfFloatType,
	LinearFilter,
	LinearMipmapLinearFilter,
	NearestFilter,
	RepeatWrapping,
	RGBAFormat,
} from "three";
import {
	BLOCK,
	LOOP,
	across,
	sectionOf,
	type Block,
	type Road,
	type Section,
	type Side,
} from "./kinds";
import {
	GLOW_HIGH,
	GLOW_HIGH_TEXELS as HIGH,
	GLOW_WIDE_TEXELS as WIDE,
} from "./light-glsl";

/** Metres that a thing of one block may reach over the next: half a high road's width, and a little. */
const OVER = 5;
const PER_METRE = WIDE / LOOP;
const PER_HIGH = HIGH / GLOW_HIGH;
/** Rows of the light's picture, from the ground, that fall on one who walks by; and metres before and behind. */
const LIT = Math.round(7 * PER_HIGH);
const BESIDE = 4;
const ONE = DataUtils.toHalfFloat(1);

/** The mean over the 13 m round `s`: the light does not jump where a district ends. */
function soft(
	road: Road<string>,
	s: number,
	of: (section: Section, open: Side) => number,
) {
	let sum = 0;
	for (let off = -6; off <= 6; off++) {
		const at = road.at(Math.max(0, s + off));
		sum += of(sectionOf(road, at), at.open);
	}
	return sum / 13;
}

/**
 * What the shaders know of the street round the eye (./light-glsl.ts): a picture of the light each
 * wall gives, and the road's own numbers, a column a metre. Both hold `LOOP` metres and are written
 * over as the city goes on.
 */
export function createStrip() {
	const glows = [0, 1].map(() => {
		const data = new Uint16Array(WIDE * HIGH * 4);
		const texture = new DataTexture(
			data,
			WIDE,
			HIGH,
			RGBAFormat,
			HalfFloatType,
		);
		texture.wrapS = RepeatWrapping;
		texture.wrapT = ClampToEdgeWrapping;
		texture.magFilter = LinearFilter;
		texture.minFilter = LinearMipmapLinearFilter;
		texture.generateMipmaps = true;
		texture.needsUpdate = true;
		return { data, texture };
	});
	const rows = new Float32Array(LOOP * 3 * 4);
	const section = new DataTexture(rows, LOOP, 3, RGBAFormat, FloatType);
	section.wrapS = RepeatWrapping;
	section.magFilter = section.minFilter = NearestFilter;
	section.needsUpdate = true;
	/** The mean light of each wall by the metre, up to where it still falls on one who walks by. */
	const faces = new Float32Array(LOOP * 2 * 3);
	const sum = new Float32Array((BLOCK + 2 * OVER) * PER_METRE * HIGH * 3);

	return {
		uniforms: {
			uGlowLeft: { value: glows[0]!.texture },
			uGlowRight: { value: glows[1]!.texture },
			uSection: { value: section },
		},
		/**
		 * Writes the road along `block` and what shines or roofs it over there, its own and what
		 * reaches over from the blocks on either side (`beside`). Their edges are written again, for
		 * what reaches over there from this one.
		 */
		write(road: Road<string>, block: Block, beside: readonly Block[]) {
			const all = [block, ...beside];
			const edge = (index: number) =>
				beside.some((b) => b.index === index) ? OVER : 0;
			const from = block.index * BLOCK - edge(block.index - 1);
			const to = (block.index + 1) * BLOCK + edge(block.index + 1);
			const first = from * PER_METRE;
			const columns = (to - from) * PER_METRE;
			glows.forEach(({ data, texture }, side) => {
				sum.fill(0);
				for (const { glows } of all)
					for (const glow of glows) {
						if (glow.side > 0 !== side > 0) continue;
						const a = Math.max(0, Math.floor(glow.from * PER_METRE) - first);
						const b = Math.min(
							columns - 1,
							Math.floor(glow.to * PER_METRE) - first,
						);
						const top = Math.min(HIGH - 1, Math.floor(glow.high * PER_HIGH));
						for (
							let j = Math.max(0, Math.floor(glow.low * PER_HIGH));
							j <= top;
							j++
						)
							for (let i = a; i <= b; i++)
								for (let c = 0; c < 3; c++) {
									const k = (j * columns + i) * 3 + c;
									sum[k] = Math.max(sum[k]!, glow.colour[c]!);
								}
					}
				for (let j = 0; j < HIGH; j++)
					for (let i = 0; i < columns; i++) {
						const texel = (j * WIDE + ((first + i) % WIDE)) * 4;
						const k = (j * columns + i) * 3;
						for (let c = 0; c < 3; c++)
							data[texel + c] = DataUtils.toHalfFloat(sum[k + c]!);
						data[texel + 3] = ONE;
					}
				texture.needsUpdate = true;
				for (let s = from; s < to; s++)
					for (let c = 0; c < 3; c++) {
						let light = 0;
						for (let j = 0; j < LIT; j++)
							for (let i = 0; i < PER_METRE; i++)
								light +=
									sum[(j * columns + (s - from) * PER_METRE + i) * 3 + c]!;
						faces[((s % LOOP) * 2 + side) * 3 + c] = light / (LIT * PER_METRE);
					}
			});
			for (let s = from; s < to; s++) {
				const here = road.at(s + 0.5);
				const section = sectionOf(road, here);
				const start = road.at(s);
				const roofed = section.roof ? 1 : 0;
				const covered = all
					.flatMap(({ covers }) => covers)
					.filter((cover) => cover.from < s + 1 && cover.to > s)
					.reduce((most, { share }) => Math.max(most, share), roofed);
				const at = (s % LOOP) * 4;
				rows.set(
					[
						across(section, here.open, -1),
						across(section, here.open, 1),
						start.y,
						here.open * section.sort,
					],
					at,
				);
				rows.set(
					[
						covered,
						here.grade,
						soft(road, s + 0.5, (section, open) => across(section, open, -1)),
						soft(road, s + 0.5, (section, open) => across(section, open, 1)),
					],
					LOOP * 4 + at,
				);
				rows[LOOP * 8 + at] = start.heading;
				rows[LOOP * 8 + at + 1] = soft(road, s + 0.5, ({ eaves }) => eaves);
				rows[LOOP * 8 + at + 2] = start.lift ?? 0;
				rows[LOOP * 8 + at + 3] = section.roof ?? 0;
			}
			section.needsUpdate = true;
		},
		/** 0 to 1: how far the road is roofed over there. */
		coveredAt(s: number) {
			return rows[(LOOP + (Math.floor(s) % LOOP)) * 4]!;
		},
		/** The light that falls on one who walks there from the walls on the `side`, r, g and b. */
		lightAt(s: number, side: Side) {
			const light = [0, 0, 0] as [number, number, number];
			const from = Math.floor(s);
			for (let off = -BESIDE; off <= BESIDE + 1; off++) {
				const at = Math.max(0, from + off) % LOOP;
				// (As much of the first and the last metre as lies within reach.)
				const share =
					off === -BESIDE ? 1 - (s - from) : off > BESIDE ? s - from : 1;
				for (let c = 0; c < 3; c++)
					light[c]! +=
						(faces[(at * 2 + (side > 0 ? 1 : 0)) * 3 + c]! * share) /
						(2 * BESIDE + 1);
			}
			return light;
		},
		dispose() {
			for (const { texture } of glows) texture.dispose();
			section.dispose();
		},
	};
}

import { turned } from "../works/shape";
import {
	concrete,
	drum,
	hull,
	lying,
	openFrame,
	pipes as pipeLooks,
	platform,
	sheets,
	steels,
	strut,
	vessel,
	warning,
	type Raise,
} from "./plant-kit";
import { between, Kind, pick, shade, Wall } from "./writer";

/** The high plant at the back of the yard, seen over all the rest. */

/** One in three of the chimneys and the cooling towers steams. */
const steams = (random: () => number) => random() < 1 / 3;

/** Columns of all heights with their platforms, the pipes that join their heads, and vessels at their feet. */
export const columns: Raise = ({ out }, { x, z, w, d }, random) => {
	const count = Math.max(4, Math.round(w / 8));
	const tallest = Math.floor(random() * count);
	let last: { x: number; top: number; z: number } | null = null;
	for (let i = 0; i < count; i++) {
		const across = between([2.6, 4.8], random);
		const high =
			i === tallest ? between([66, 86], random) : between([30, 58], random);
		const px = x + ((i + 0.5) / count - 0.5) * w;
		const pz = z + (random() - 0.5) * d * 0.4;
		const look = shade(pick(steels, random), random);
		const storey = between([7, 10], random);
		const waist = high * between([0.5, 0.75], random);
		vessel(out, [px, 0, pz], [across, waist, across], look, random, storey);
		vessel(
			out,
			[px, waist, pz],
			[across * 0.72, high - waist, across * 0.72],
			look,
			random,
			storey,
		);
		for (let y = storey; y < high - 2; y += storey)
			platform(out, [px, y, pz], y < waist ? across : across * 0.72, random);
		// A pipe down its side from the head, and one over to its neighbour.
		const pipe = shade(pick(pipeLooks, random), random);
		const side = random() < 0.5 ? -1 : 1;
		const at = px + side * (across / 2 + 0.7);
		drum(out, [at, 0, pz + 0.6], [0.7, high + 1.2, 0.7], pipe);
		strut(out, [at, high + 1.2], [px, high + 1.2], pz + 0.6, [0.7, 0.7], pipe);
		if (last && random() < 0.7) {
			const y = Math.min(last.top, high) * between([0.7, 0.95], random);
			strut(out, [last.x, y], [px, y], (last.z + pz) / 2, [0.8, 0.8], pipe);
		}
		last = { x: px, top: high, z: pz };
		if (i === tallest) {
			warning(out, [px, high + 0.2, pz]);
		}
	}
	for (let i = 0; i < count; i++)
		lying(
			out,
			[x + ((i + 0.5) / count - 0.5) * w, 4 + (i % 2) * 5, z + d * 0.34],
			between([5, 8], random),
			between([1.8, 2.8], random),
			shade(pick(steels, random), random),
			random,
		);
	openFrame(
		out,
		[x + w * 0.2, 0, z + d * 0.2],
		[14, 8],
		4,
		5,
		steels[3],
		random,
		0.6,
	);
};

/** An open frame full of vessels, drums and pipes. */
export const frame: Raise = ({ out }, { x, z, w, d }, random) => {
	const far = z < -190;
	const wide = w - 6;
	const deep = Math.min(d * 0.5, 14);
	const storey = between([5, 6], random);
	const floors = far
		? 6 + Math.floor(random() * 3)
		: z < -110
			? 4 + Math.floor(random() * 2)
			: 3;
	const look = shade(
		pick([steels[1], steels[3], [0.46, 0.4, 0.36]], random),
		random,
	);
	const high = openFrame(
		out,
		[x, 0, z],
		[wide, deep],
		floors,
		storey,
		look,
		random,
		0.6,
	);
	for (let i = 0; i < floors; i++) {
		const y = i * storey;
		for (
			let at = -wide / 2 + 4;
			at < wide / 2 - 3;
			at += between([5, 8], random)
		) {
			const own = shade(pick(steels, random), random);
			if (random() < 0.4)
				lying(
					out,
					[x + at, y + 2, z],
					between([3.5, 5], random),
					2,
					own,
					random,
				);
			else if (random() < 0.6) {
				const across = between([1.6, 3], random);
				vessel(
					out,
					[x + at, y + 0.3, z],
					[across, storey * between([0.6, 1.6], random), across],
					own,
					random,
					5,
				);
			}
		}
		const pipe = shade(pick(pipeLooks, random), random);
		strut(
			out,
			[x - wide / 2, y + storey - 0.9],
			[x + wide / 2, y + storey - 0.9],
			z + deep * 0.3,
			[0.45, 0.45],
			pipe,
		);
	}
	const across = between([2.4, 3.6], random);
	const tall = high * between([1.15, 1.5], random);
	const at = x + (random() < 0.5 ? -1 : 1) * wide * 0.28;
	vessel(
		out,
		[at, 0, z],
		[across, tall, across],
		shade(pick(steels, random), random),
		random,
		8,
	);
	platform(out, [at, tall - 1.4, z], across, random);
	for (let i = 0; i < 3; i++)
		drum(
			out,
			[x + (i - 1) * wide * 0.2, 0, z - deep / 2 - 1],
			[0.6, high + 2 + i, 0.6],
			pipeLooks[i]!,
		);
	if (far) warning(out, [at, tall + 0.2, z]);
};

/** Chimneys, banded red and white, or of bare concrete with a few bands under the mouth. */
export const chimneys: Raise = ({ out, vents }, { x, z, w }, random) => {
	const count = Math.max(1, Math.min(3, Math.round(w / 15)));
	for (let i = 0; i < count; i++) {
		const px = x + ((i + 0.5) / count - 0.5) * w;
		const pz = z + (random() - 0.5) * 16;
		const high = between([62, 116], random);
		const foot = between([4.4, 6.6], random);
		const banded = random() < 0.45;
		const parts = 11;
		for (let k = 0; k < parts; k++) {
			const across = foot * (1 - 0.42 * (k / parts));
			const marked = banded || k > parts - 5;
			const look = !marked
				? shade(concrete, random, 0.03)
				: (parts - k) % 2
					? [0.64, 0.31, 0.27]
					: [0.8, 0.79, 0.76];
			drum(
				out,
				[px, (k / parts) * high, pz],
				[across, high / parts + 0.05, across],
				look,
			);
		}
		const mouth = foot * 0.6;
		for (const share of [0.62, 0.95]) {
			platform(
				out,
				[px, high * share, pz],
				foot * (1 - 0.42 * share),
				random,
				0,
			);
			for (const side of [-1, 1])
				warning(out, [px + side * mouth, high * share + 1, pz + 0.6], 0.7);
		}
		warning(out, [px, high, pz + mouth * 0.4], 1.1);
		if (steams(random)) vents.push(px, high, pz, mouth * 0.5);
	}
	hull(
		out,
		[x, 0, z + 14],
		[w, between([9, 14], random), 14],
		shade(pick(sheets, random), random),
		random,
	);
};

/** A cooling tower of concrete, drawn in at its waist. */
export const cooling: Raise = ({ out, works, vents }, { x, z, w }, random) => {
	const r = Math.min(w * 0.42, 25);
	const high = between([52, 72], random);
	const waist = r * 0.6;
	const outline = Array.from({ length: 19 }, (_, k) => {
		const up = k / 18;
		// A hyperbola, narrowest at three quarters of its height.
		const away = (up - 0.76) / 0.76;
		const across = waist * Math.sqrt(1 + ((r / waist) ** 2 - 1) * away * away);
		return [across, 5 + up * (high - 5)] as const;
	});
	turned(works, [x, 0, z], outline, {
		stuff: "concrete",
		sides: 40,
	});
	const legs = 26;
	for (let i = 0; i < legs; i++) {
		const a = (i / legs) * Math.PI * 2;
		drum(
			out,
			[x + Math.cos(a) * r, 0, z + Math.sin(a) * r],
			[0.8, 5.4, 0.8],
			concrete,
		);
	}
	for (let i = 0; i < 4; i++) {
		const a = (i / 4 + 0.12) * Math.PI;
		const top = outline.at(-1)![0];
		warning(out, [x + Math.cos(a) * top, high, z + Math.sin(a) * top], 0.8);
	}
	if (steams(random)) vents.push(x, high - 2, z, waist * 0.86);
};

/** Where iron is made: the furnace in its frame, its stoves, and the bridge that feeds it. */
export const furnace: Raise = ({ out, works }, { x, z, w }, random) => {
	const way = random() < 0.5 ? 1 : -1;
	const at = x - way * w * 0.12;
	const high = between([58, 72], random);
	const rust = shade([0.42, 0.34, 0.3], random);
	turned(
		works,
		[at, 0, z],
		[
			[6.2, 0],
			[6.2, 9],
			[8, 15],
			[7.6, 20],
			[5, high * 0.74],
			[5, high * 0.8],
			[2.4, high * 0.86],
			[2.4, high * 0.94],
		],
		{ stuff: "iron", shade: 1.35, sides: 24 },
	);
	openFrame(
		out,
		[at, 0, z],
		[21, 19],
		Math.round(high / 6.5),
		6.5,
		shade([0.48, 0.42, 0.38], random),
		random,
		0.7,
	);
	hull(
		out,
		[at, 0, z + 3],
		[30, 11, 24],
		shade(pick(sheets, random), random),
		random,
	);
	// The gas goes up over the head and down the great pipe to the dust catcher.
	const head = high + 9;
	for (const side of [-1, 1])
		strut(
			out,
			[at + side * 4, high * 0.8],
			[at + side * 2, head],
			z + 1,
			[1.6, 1.6],
			rust,
		);
	const catcher = at + way * 17;
	strut(out, [at, head], [catcher, 24], z + 1.5, [2.5, 2.5], rust);
	vessel(out, [catcher, 7, z + 1.5], [8, 17, 8], rust, random, 7);
	platform(out, [at, head, z + 1], 3.4, random, 2);
	warning(out, [at, head + 1.2, z + 1]);
	// Four stoves in a row, domed.
	for (let i = 0; i < 4; i++) {
		const px = at + way * (25 + i * 8.6);
		if (Math.abs(px - x) > w / 2 - 3) continue;
		const tall = 40;
		const look = shade([0.5, 0.47, 0.44], random);
		vessel(out, [px, 0, z - 2], [7, tall, 7], look, random, 9);
		turned(
			works,
			[px, tall, z - 2],
			[
				[3.5, 0],
				[3.1, 1.7],
				[1.9, 3],
				[0, 3.5],
			],
			{ stuff: "steel", shade: 0.8, sides: 18 },
		);
		platform(out, [px, tall - 0.4, z - 2], 6.4, random, 2);
	}
	// The skip's bridge comes up from the stock house on the other side.
	const foot = at - way * Math.min(34, w * 0.4);
	strut(
		out,
		[foot, 2],
		[at - way * 2, high * 0.93],
		z - 3,
		[3.2, 3.4],
		shade(pick(sheets, random), random),
		"box",
		Wall.sheet,
	);
	for (const share of [0.35, 0.68])
		out.put(
			"box",
			[foot + (at - way * 2 - foot) * share, 0, z - 3, 0],
			[3, high * 0.9 * share, 3, Kind.frame],
			steels[3],
			7,
			[5, 3, 0.5, 0],
		);
};

import { turned } from "../works/shape";
import {
	box,
	cap,
	concrete,
	drum,
	hull,
	lamp,
	openFrame,
	type Look,
	pipes as pipeLooks,
	platform,
	rails,
	roofs,
	sheets,
	steels,
	strut,
	vessel,
	warning,
	winding,
	windowBand,
	type Raise,
} from "./plant-kit";
import {
	dock,
	mill,
	office,
	sawtooth,
	shed,
	stock,
	substation,
	vacant,
	warehouse,
} from "./plant-sheds";
import { chimneys, columns, cooling, frame, furnace } from "./plant-towers";
import { between, Kind, pick, shade, Wall, type Writer } from "./writer";

/** The plant in the middle of the yard: tanks, silos, conveyors, cranes, heaps, and the bridge of pipes. */

/** Storage tanks behind their dyke, each with its stair, its rim and a low cone over it. */
const tanks: Raise = ({ out, works }, { x, z, w, d }, random) => {
	const rows = d > 40 ? 2 : 1;
	const wide = between([13, 18], random);
	const columns = Math.max(1, Math.floor(w / (wide + 3)));
	for (let row = 0; row < rows; row++)
		for (let i = 0; i < columns; i++) {
			const across = wide * between([0.8, 1], random);
			const high = between([10, 15], random) + row * 4;
			const px = x + ((i + 0.5) / columns - 0.5) * w;
			const pz = z + (rows > 1 ? (0.5 - row) * d * 0.5 : 0);
			const look = shade(pick(steels, random), random);
			vessel(out, [px, 0, pz], [across, high, across], look, random, high / 2);
			turned(
				works,
				[px, high, pz],
				[
					[across / 2, 0],
					[across / 4, across * 0.05],
					[0, across * 0.08],
				],
				{ stuff: "steel", shade: 1.08, sides: 24 },
			);
			platform(out, [px, high - 0.2, pz], across - 1.4, random, 3);
			winding(out, [px, 0, pz], across, high, 0.5 + random() * 0.6);
		}
	box(out, [x, 0, z + d / 2], [w, 1.4, 0.4], concrete);
};

/** Gas under pressure in balls on legs. */
const spheres: Raise = ({ out, works }, { x, z, w, d }, random) => {
	const r = between([6, 8], random);
	const count = Math.max(1, Math.floor(w / (r * 2 + 3)));
	for (let i = 0; i < count; i++) {
		const px = x + ((i + 0.5) / count - 0.5) * w;
		const pz = z + (i % 2 ? -1 : 1) * d * 0.14;
		const middle = r + 2.6;
		const outline = Array.from({ length: 15 }, (_, k) => {
			const a = (k / 14 - 0.5) * Math.PI;
			return [Math.cos(a) * r, middle + Math.sin(a) * r] as const;
		});
		turned(works, [px, 0, pz], outline, {
			stuff: "painted",
			shade: between([0.9, 1.04], random),
			seed: i,
			sides: 28,
		});
		for (let k = 0; k < 10; k++) {
			const a = (k / 10) * Math.PI * 2;
			drum(
				out,
				[px + Math.cos(a) * r * 0.96, 0, pz + Math.sin(a) * r * 0.96],
				[0.55, middle, 0.55],
				steels[1],
			);
		}
		const top = middle + r;
		platform(out, [px, top - 0.3, pz], 1.6, random, 2);
		// The stair runs up one side in two flights.
		const side = i % 2 ? -1 : 1;
		const foot = px + side * (r + 3);
		strut(
			out,
			[foot, 0],
			[px + side * r * 0.8, middle + r * 0.7],
			pz + 1.2,
			[0.35, 0.9],
			[0.62, 0.53, 0.33],
			"box",
		);
		strut(
			out,
			[px + side * r * 0.8, middle + r * 0.7],
			[px + side, top],
			pz + 1.2,
			[0.35, 0.9],
			[0.62, 0.53, 0.33],
			"box",
		);
		lamp(out, [px + side * r * 0.82, middle + r * 0.75, pz + 2], random);
	}
};

/** Silos wall to wall, a gallery over their heads and a lift at one end. */
const silos: Raise = ({ out }, { x, z, w }, random) => {
	const far = z < -190;
	const wide = between(far ? [9, 12] : [6.5, 9], random);
	const high = between(far ? [40, 52] : z < -110 ? [24, 32] : [17, 23], random);
	const count = Math.max(2, Math.floor((w - 7) / wide));
	const look = shade(
		pick([concrete, steels[2], [0.66, 0.65, 0.6]], random),
		random,
	);
	const left = x - w / 2;
	for (let i = 0; i < count; i++)
		vessel(
			out,
			[left + (i + 0.5) * wide, 0, z],
			[wide * 0.98, high, wide * 0.98],
			look,
			random,
			high / 3,
		);
	const long = count * wide;
	const sheet = shade(pick(sheets, random), random);
	hull(
		out,
		[left + long / 2, high, z],
		[long * 0.96, 3.6, wide * 0.6],
		sheet,
		random,
	);
	windowBand(
		out,
		[left + long / 2, high + 3.2, z + wide * 0.3],
		long * 0.9,
		random,
		0.5,
	);
	const lift = left + long + 2.6;
	hull(out, [lift, 0, z], [5, high + 9, 5.4], sheet, random);
	box(out, [lift, high + 9, z], [5.6, 0.3, 6], roofs[0]);
	for (let y = 6; y < high + 6; y += 6) lamp(out, [lift, y, z + 3], random);
	if (far) warning(out, [lift, high + 9.3, z]);
};

/** A gallery that carries ore or grain from a hopper by the ground up to a tower. */
const conveyor: Raise = ({ out }, { x, z, w, d }, random) => {
	const way = random() < 0.5 ? 1 : -1;
	const low = 3.2;
	const top = between(z < -110 ? [22, 30] : [15, 20], random);
	const [a, b] = [x - way * (w / 2 - 5), x + way * (w / 2 - 5)];
	const sheet = shade(pick(sheets, random), random);
	strut(out, [a, low], [b, top], z, [2.7, 3], sheet, "box", Wall.sheet);
	strut(
		out,
		[a, low + 1.55],
		[b, top + 1.55],
		z,
		[0.3, 3.5],
		shade(pick(roofs, random), random),
		"box",
	);
	const bays = Math.max(2, Math.round(w / 15));
	for (let i = 1; i < bays; i++) {
		const share = i / bays;
		const under = low + (top - low) * share - 1.4;
		out.put(
			"box",
			[a + (b - a) * share, 0, z, 0],
			[2.6, under, 2.8, Kind.frame],
			steels[3],
			i,
			[4.2, 2.6, 0, 0],
		);
		lamp(out, [a + (b - a) * share, under + 0.4, z + 1.8], random);
	}
	hull(out, [b, 0, z], [8, top + 5, 8], sheet, random);
	cap(out, [b, top + 5, z], [8.6, 1.6, 8.6], roofs[2], sheet, random);
	windowBand(out, [b, top + 3.8, z + 4], 6, random, 0.7);
	hull(out, [a, 0, z], [7, 5.4, 7], sheet, random);
	// What it carries, heaped beside the hopper.
	const look = shade(
		pick(
			[
				[0.36, 0.3, 0.27],
				[0.3, 0.29, 0.28],
				[0.55, 0.5, 0.42],
			],
			random,
		),
		random,
	);
	for (let i = 0; i < 3; i++)
		heap(
			out,
			[a + way * (12 + i * 8), 0, z + d * 0.28],
			[13, between([4, 6.5], random), 14],
			look,
			i % 2,
		);
};

/** What has been poured out along a line. */
function heap(
	out: Writer,
	at: readonly [number, number, number],
	size: readonly [number, number, number],
	look: readonly number[],
	ridge: number,
) {
	out.put("prism", [...at, ridge], [...size, Kind.plain], look, 0, [
		3,
		3,
		0,
		Wall.loose,
	]);
}
/** Ore and coal in long heaps, between low walls. */
const heaps: Raise = ({ out }, { x, z, w, d }, random) => {
	const looks = [
		[0.42, 0.3, 0.26],
		[0.27, 0.26, 0.26],
		[0.47, 0.41, 0.36],
	];
	const count = Math.max(2, Math.round(w / 15));
	const wide = w / count;
	for (let i = 0; i < count; i++) {
		const at = x + ((i + 0.5) / count - 0.5) * w;
		heap(
			out,
			[at, 0, z],
			[wide * 0.92, between([7, 10], random), d * 0.86],
			shade(looks[i % 3]!, random),
			1,
		);
		box(out, [at - wide / 2, 0, z], [0.6, 3, d * 0.9], concrete);
	}
	// The machine that heaps them: a boom on a turning mast.
	const mast = x + (random() - 0.5) * w * 0.4;
	const high = 17;
	openFrame(
		out,
		[mast, 0, z - d * 0.2],
		[5, 5],
		3,
		4.5,
		steels[3],
		random,
		0.6,
	);
	box(out, [mast, 13.5, z - d * 0.2], [6, 3.2, 5], sheets[4]);
	strut(
		out,
		[mast, high],
		[mast + 24, 11.5],
		z - d * 0.2,
		[1, 1.4],
		steels[3],
		"box",
	);
	strut(
		out,
		[mast, 22],
		[mast + 20, 12.6],
		z - d * 0.2,
		[0.16, 0.16],
		steels[1],
	);
	strut(out, [mast, 13], [mast, 22], z - d * 0.2, [0.7, 0.7], steels[3], "box");
	warning(out, [mast, 22, z - d * 0.2], 0.6);
};

/** A crane that strides over a yard. */
const crane: Raise = (yard, unit, random) => {
	const { out } = yard;
	const { x, z, w, d } = unit;
	const high = z < -190 ? between([38, 46], random) : between([24, 31], random);
	const look = shade(
		pick([sheets[3], sheets[4], sheets[0]], random),
		random,
		0.1,
	);
	const span = w * 0.36;
	const thick = high * 0.055;
	for (const side of [-1, 1]) {
		for (const lean of [-1, 1]) {
			// Two legs to a side, drawn together under the girder.
			out
				.turned({ at: [x + side * span, 0, z], yaw: Math.PI / 2 })
				.put(
					"box",
					[lean * high * 0.2, 0, 0, lean * 0.2],
					[thick, high * 1.01, thick, Kind.plain],
					look,
				);
		}
		box(
			out,
			[x + side * span, 0.8, z],
			[thick * 1.3, thick, high * 0.46],
			look,
		);
		box(
			out,
			[x + side * span, high * 0.42, z],
			[thick * 0.7, thick * 0.7, high * 0.24],
			look,
		);
		for (let y = 6; y < high; y += 7)
			lamp(out, [x + side * span, y, z + high * 0.2], random);
	}
	for (const at of [-1, 1])
		box(out, [x, high, z + at * 2], [w * 0.98, thick * 1.5, 1.1], look);
	rails(out, [x, high + thick * 1.5, z + 2.4], [w * 0.98, 1.2, 0.06]);
	const trolley = x + (random() - 0.5) * span * 1.4;
	box(out, [trolley, high + thick, z], [5, 3.4, 5.4], steels[2]);
	box(out, [trolley + 1, high - 3, z + 1], [2.4, 2.6, 2.4], [0.44, 0.5, 0.52]);
	for (const at of [-1.2, 1.2])
		box(
			out,
			[trolley + at, high * 0.46, z],
			[0.12, high * 0.54, 0.12],
			[0.3, 0.3, 0.3],
		);
	box(out, [trolley, high * 0.44, z], [6, 0.7, 2.4], [0.55, 0.47, 0.32]);
	for (const at of [-0.45, -0.15, 0.15, 0.45])
		lamp(out, [x + at * w, high - 0.4, z + 2.8], random);
	warning(out, [x + span, high + thick * 1.5, z]);
	stock(yard, { ...unit, w: span * 1.7, d: d * 0.5 }, random);
	stock(yard, { ...unit, w: span * 1.6, z: z - 6, d: d * 0.4 }, random);
};

/** A great drum of gas inside its guides. */
const gasholder: Raise = ({ out, works }, { x, z, w }, random) => {
	const across = Math.min(w * 0.9, 38);
	const high = between([26, 34], random);
	const look = shade(
		pick([[0.47, 0.56, 0.52], [0.5, 0.55, 0.58], steels[2]], random),
		random,
	);
	vessel(out, [x, 0, z], [across, high, across], look, random, high / 3);
	turned(
		works,
		[x, high, z],
		[
			[across / 2, 0],
			[across * 0.3, across * 0.05],
			[0, across * 0.075],
		],
		{ stuff: "steel", sides: 32 },
	);
	const posts = 14;
	for (let i = 0; i < posts; i++) {
		const a = (i / posts) * Math.PI * 2;
		const r = across / 2 + 0.5;
		drum(
			out,
			[x + Math.cos(a) * r, 0, z + Math.sin(a) * r],
			[0.7, high + 2, 0.7],
			look,
		);
	}
	for (const share of [0.34, 0.67, 0.99])
		platform(out, [x, high * share, z], across - 0.4, random, 4);
	winding(out, [x, 0, z], across + 1.6, high * 0.98, 0.7);
};

/** The bridge of pipes along the yard: a length of it, joining the next one without a seam. Where none does, the pipes go into the ground. */
const pipes: Raise = ({ out }, { x, z, w, d, ends }, random) => {
	const steel = steels[3];
	// The frame stops short of where the pipes go down, the lower ones first.
	const [left, right] = [ends?.left ? 1 : 0, ends?.right ? 1 : 0];
	const reach = (short: number) =>
		[x - w / 2 + left * short, x + w / 2 - right * short] as const;
	const [from, to] = reach(3.6);
	const posts = [from, x - w / 2 + 8, x - w / 2 + 16];
	for (const at of right ? [...posts, to] : posts) {
		for (const side of [-1, 1])
			box(out, [at, 0, z + side * d * 0.4], [0.4, 8.2, 0.4], steel);
		for (const y of [5.4, 7.8])
			box(out, [at, y, z], [0.35, 0.35, d * 0.86], steel);
	}
	for (const at of [4, 12, 20])
		lamp(out, [x - w / 2 + at, 9, z + d * 0.4], random);
	const middle = (from + to) / 2;
	for (const side of [-1, 1])
		for (const y of [5.4, 7.8])
			box(out, [middle, y, z + side * d * 0.4], [to - from, 0.3, 0.24], steel);
	/** A pipe from end to end at height `y`, with a bend down at each end that is one. */
	const run = (
		y: number,
		pz: number,
		thick: number,
		short: number,
		look: Look,
		loop = false,
	) => {
		const [a, b] = reach(short);
		const size = [thick, thick] as const;
		const [start, stop] = [a - (left * thick) / 2, b + (right * thick) / 2];
		for (const [end, at] of [
			[left, a],
			[right, b],
		] as const)
			if (end) drum(out, [at, 0, pz], [thick, y, thick], look);
		if (!loop) {
			strut(out, [start, y], [stop, y], pz, size, look);
			return;
		}
		// A loop up and over, that gives as the pipe grows with its heat.
		const [up, down] = [x - 3, x + 3];
		strut(out, [start, y], [up, y], pz, size, look);
		strut(out, [down, y], [stop, y], pz, size, look);
		strut(
			out,
			[up - thick / 2, y + 2.6],
			[down + thick / 2, y + 2.6],
			pz,
			size,
			look,
		);
		for (const px of [up, down])
			drum(out, [px, y - thick / 2, pz], [thick, 2.6 + thick / 2, thick], look);
	};
	const sizes = [0.9, 0.5, 1.2, 0.6, 0.4];
	sizes.forEach((thick, i) => {
		const pz = z + (i / 4 - 0.5) * d * 0.66;
		run(5.9 + thick / 2, pz, thick, 2.6, pipeLooks[i % pipeLooks.length]!);
		const upper = sizes[4 - i]! * 0.8;
		run(
			8.3 + upper / 2,
			pz,
			upper,
			1,
			pipeLooks[(i + 2) % pipeLooks.length]!,
			i === 1 && random() <= 0.4,
		);
	});
	rails(out, [middle, 8.1, z + d * 0.42], [to - from, 1.1, 0.06]);
};

export const equipment = {
	shed,
	sawtooth,
	office,
	vacant,
	dock,
	stock,
	substation,
	warehouse,
	mill,
	tanks,
	spheres,
	silos,
	conveyor,
	heaps,
	crane,
	gasholder,
	columns,
	frame,
	chimneys,
	cooling,
	furnace,
	pipes,
};

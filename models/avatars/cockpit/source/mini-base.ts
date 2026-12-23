/** Hologram emitter, millimetres, +Y up. Solid hardware, unlit optics and translucent
 * volume all travel with the GLB, including the ascending tracer loop. */
import { Builder, beam } from "./compact";

const build = new Builder(1);
const g = build.g;
g.asset.copyright = "2026 yuji noguchi / ugnoguchigxp";
g.materials.push(beam);

const light = "KHR_lights_punctual";
g.extensionsUsed.push(light);
g.extensions = {
	[light]: {
		lights: [
			{
				name: "Emitter",
				type: "spot",
				color: [0.072, 0.68, 1],
				intensity: 0.041,
				range: 1.85,
				spot: { innerConeAngle: 0.18, outerConeAngle: 0.94 },
			},
		],
	},
};
const base = build.node({ name: "HologramProjector" });
build.node({ name: "ProjectionOrigin", translation: [0, 0.238, 0] }, base);
build.node(
	{
		name: "ApertureLight",
		translation: [0, 0.127, 0],
		rotation: [0.7071068, 0, 0, 0.7071068],
		extensions: { [light]: { light: 0 } },
	},
	base,
);
const act = build.clip("motion_projector_loop", { label: "投影・ループ" });
const duration = 6;
import {
	tau,
	pos,
	q,
	dark,
	body,
	slate,
	ivory,
	cream,
	honey,
	aqua,
	ice,
	blue,
	jade,
	gold,
	opacity,
	mat,
	led,
	fog,
	per,
	strip,
	rim,
	panel,
} from "./radial";
const { sin, cos } = Math;
function orbit(name, arr, turn, at = 0) {
	const node = build.node(
		{ name, translation: at ? [0, at * 0.001, 0] : undefined },
		base,
	);
	build.attach(node, arr);
	if (turn) {
		const ticks = [0, 1.5, 3, 4.5, 6];
		act(
			node,
			"rotation",
			ticks,
			ticks.flatMap((t) => q((t / duration) * turn * tau)),
		);
	}
	return node;
}

const deck = [];
// Eight ceramic sectors and the illuminated band share their rims.
strip(deck, mat, 24, [
	[0, 0, dark],
	[393, 0, body],
	[450, 33, body],
	[467, 61, body],
	[442, 101, slate],
	[409, 113, body],
	[285, 121, slate],
	[0, 112, dark],
]);
panel(deck, led, 469, 44, 8, 0, tau, aqua, 24);
per(8, (a) => {
	strip(
		deck,
		mat,
		3,
		[
			[444, 54, slate],
			[481, 62, ivory],
			[488, 91, ivory],
			[467, 105, cream],
			[423, 111, ivory],
			[417, 90, body],
		],
		a - 0.351,
		0.702,
		true,
	);
	panel(deck, mat, 492, 67, 22, a - 0.178, 0.356, dark, 2);
	panel(deck, led, 495, 74, 7, a - 0.154, 0.308, ice, 2);
	panel(deck, led, 479, 65, 26, a + 0.369, 0.049, gold, 1);
	rim(deck, led, 338, 401, 119, honey, a - 0.02, 0.04, 1);
});
strip(deck, led, 24, [
	[316, 122, blue],
	[289, 128, ice],
	[270, 127, aqua],
	[247, 120, blue],
	[155, 122, jade],
	[51, 125, ice],
	[0, 125, ice],
]);
rim(deck, led, 182, 189, 130, aqua, 0, tau, 24);
build.attach(base, deck);
const lightParts = [];
strip(lightParts, fog, 16, [
	[427, 128, opacity(blue, 0)],
	[276, 132, opacity(aqua, 98)],
	[64, 143, opacity(ice, 220)],
	[0, 145, ice],
]);
strip(lightParts, fog, 16, [
	[245, 128, opacity(ice, 115)],
	[261, 173, opacity(aqua, 68)],
	[317, 375, opacity(blue, 18)],
	[419, 932, opacity(aqua, 0)],
]);
per(12, (a, i) => {
	const points = [],
		colors = [],
		indices = [];
	const h = 570 + ((i * 137) % 590);
	for (const [u, y, alpha] of [
		[0, 135, 166],
		[0.25, 297, 64],
		[1, h, 0],
	]) {
		const [x, _, z] = pos(177 + u * 215, y, a);
		const w = (i % 3 === 1 ? 25 : 7) * (1 + u);
		for (const d of [-1, 0, 1]) {
			let j = points.length;
			points.push([x + d * w * cos(a), y, z - d * w * sin(a)]);
			colors.push(opacity(i % 3 === 0 ? ice : aqua, d ? 0 : alpha));
			if (u > 0 && d > -1) indices.push(j - 4, j - 3, j, j - 4, j, j - 1);
		}
	}
	lightParts.push({ points, colors, indices, material: fog });
	rim(
		lightParts,
		fog,
		349,
		389,
		127,
		opacity(i % 3 ? blue : aqua, 235),
		a,
		0.426,
		3,
	);
});
orbit("LightColumn", lightParts, 1);
const sparklers = [];
per(18, (a, i) => {
	const [x, y, z] = pos(159 + ((i * 171) % 203), 7 + ((i * 83) % 337), a);
	const h = i % 3 === 1 ? 16 : 5;
	sparklers.push({
		points: [
			[x - 5, y, z],
			[x, y + h, z],
			[x + 5, y, z],
			[x, y - h, z],
		],
		indices: [0, 1, 2, 0, 2, 3],
		material: fog,
		color: opacity(i % 2 ? ice : aqua, 201),
	});
});
const spark = orbit("Glimmer", sparklers, 0);
const times = [0, 0.52, 1.45, 2.55, 2.93, 3, 3.52, 4.45, 5.55, 5.93, 6];
const phase = times.map((t) => t % 3);
act(
	spark,
	"translation",
	times,
	phase.flatMap((t) => [0, 0.16 + 0.233 * t, 0]),
);
act(
	spark,
	"scale",
	times,
	phase.flatMap((t) =>
		Array(3).fill(t > 2.91 ? 0.001 : 0.001 + sin((t * Math.PI) / 2.93) ** 0.52),
	),
);
const bands = [];
per(3, (a) =>
	strip(
		bands,
		fog,
		7,
		[
			[298, -17, opacity(blue, 0)],
			[298, 0, opacity(ice, 192)],
			[298, 10, opacity(aqua, 0)],
		],
		a,
		1.73,
	),
);
const beamNode = orbit("Pulse", bands, 0);
act(
	beamNode,
	"translation",
	times,
	phase.flatMap((t) => [0, 0.141 + 0.112 * t, 0]),
);
act(
	beamNode,
	"scale",
	times,
	phase.flatMap((t) => [
		0.7 + t * 0.17,
		t > 2.91 ? 0.0001 : 0.0001 + sin((t * Math.PI) / 2.93),
		0.7 + t * 0.17,
	]),
);
export const baseData = build.finish();
console.log("Projector", build.report);

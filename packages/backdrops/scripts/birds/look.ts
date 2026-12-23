/** bun look.ts <ID> [shape|beat|stand|glide|walk|peck|flap] … : glb/<ID>.glb を three.js で撮って check/<ID>-<種類>.png に並べる。 */
import { mkdirSync } from "node:fs";
import { basename, join } from "node:path";
import { chromium } from "@playwright/test";
import sharp from "sharp";
import { modelOf, workOf } from "../workshop";
const root = workOf("birds"),
	[id, ...kinds] = process.argv.slice(2);
const span: Record<string, number> = {
		kite: 1.58,
		crow: 1.02,
		sparrow: 0.225,
		gull: 1.13,
		blacktail: 1.19,
		chicken: 0.69,
		pigeon: 0.66,
	},
	tall: Record<string, number> = {
		kite: 0.36,
		crow: 0.32,
		sparrow: 0.1,
		gull: 0.28,
		blacktail: 0.29,
		chicken: 0.4,
		pigeon: 0.22,
	};
const ground = id === "chicken" || id === "pigeon";
const b = span[id!]!,
	t = tall[id!]!,
	w = 480,
	h = 320;
const mid = (z: number): [number, number, number] => [-t * 0.08, t * z, 0];
type Tile = [
	string,
	string,
	number,
	number,
	[number, number, number],
	boolean?,
];
const sheets: Record<string, Tile[]> = {
	shape: [
		["top", "glide", 0, b * 1.1, [-b * 0.05, 0, 0]],
		["below", "glide", 0, b * 1.1, [-b * 0.05, 0, 0]],
		["quarter", "glide", 0, b * 1.0, [0, 0, 0]],
		["side", "glide", 0, b * 0.5, [-b * 0.06, 0, 0]],
		["front", "glide", 0, b * 1.1, [0, 0, 0]],
		["top", "glide", 0, b * 1.1, [-b * 0.05, 0, 0], true],
		["side", "perch", 0, t * 2, [-t * 0.15, t * 0.45, 0]],
		["quarter", "perch", 0, t * 2, [-t * 0.15, t * 0.45, 0]],
		["back", "perch", 0, t * 2, [-t * 0.15, t * 0.45, 0]],
		["front", "perch", 0, t * 2, [0, t * 0.45, 0]],
		["side", "perch", 0, t * 0.8, [t * 0.3, t * 0.85, 0]],
		["side", "perch", 0, t * 2, [-t * 0.15, t * 0.45, 0], true],
	],
	beat: ["front", "side", "quarter"].flatMap((v) =>
		Array.from({ length: 8 }, (_, i): Tile => [
			v,
			"fly",
			i / 8,
			b * (v === "side" ? 0.95 : 1.1),
			[0, 0, 0],
		]),
	),
	glide: ["quarter", "back"].flatMap((v) =>
		[0, 0.2, 0.4, 0.6, 0.8].map((a): Tile => [
			v,
			"glide",
			a,
			b * 1.05,
			[0, 0, 0],
		]),
	),
	stand: [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7].map((a): Tile => [
		"quarter",
		"perch",
		a,
		t * 2,
		[-t * 0.15, t * 0.45, 0],
	]),
};
if (ground)
	Object.assign(sheets, {
		shape: [
			["side", "perch", 0, t * 1.75, mid(0.48)],
			["quarter", "perch", 0, t * 1.75, mid(0.48)],
			["front", "perch", 0, t * 1.75, mid(0.48)],
			["back", "perch", 0, t * 1.75, mid(0.48)],
			["top", "perch", 0, t * 1.75, mid(0.48)],
			["side", "perch", 0, t * 0.75, [t * 0.3, t * 0.85, 0]],
			["quarter", "flap", 0.28, b * 1.25, mid(0.6)],
			["front", "flap", 0.28, b * 1.25, mid(0.6)],
			["side", "perch", 0, t * 1.75, mid(0.48), true],
		],
		walk: ["side", "quarter"].flatMap((v) =>
			Array.from({ length: 8 }, (_, i): Tile => [
				v,
				"walk",
				i / 8,
				t * 1.75,
				mid(0.48),
			]),
		),
		peck: Array.from({ length: 12 }, (_, i): Tile => [
			"side",
			"peck",
			i / 12,
			t * 1.9,
			mid(0.42),
		]),
		flap: ["quarter", "front", "side"].flatMap((v) =>
			[
				0.05, 0.1, 0.13, 0.16, 0.19, 0.22, 0.25, 0.28, 0.31, 0.52, 0.56, 0.62,
			].map((a): Tile => [v, "flap", a, b * 1.3, mid(0.6)]),
		),
	} satisfies Record<string, Tile[]>);
const built = await Bun.build({
	entrypoints: [join(import.meta.dir, "page.ts")],
	target: "browser",
});
if (!built.success) throw Error(built.logs.join("\n"));
const js = await built.outputs[0]!.text();
const browser = await chromium.launch({
	args: ["--mute-audio", "--use-gl=angle", "--use-angle=metal"],
});
try {
	const page = await browser.newPage();
	page.on("pageerror", (e) => console.log("page:", e.message));
	page.on("console", (m) => {
		if (m.type() !== "log") console.log("console:", m.text());
	});
	await page.route("http://127.0.0.1/**", (route) => {
		const path = new URL(route.request().url()).pathname;
		if (path === "/")
			return route.fulfill({ contentType: "text/html", body: "<body></body>" });
		if (path === "/page.js")
			return route.fulfill({ contentType: "text/javascript", body: js });
		return path.endsWith(".glb")
			? route.fulfill({
					contentType: "model/gltf-binary",
					path: modelOf("birds", basename(path)),
				})
			: route.fulfill({ status: 404 });
	});
	await page.goto("http://127.0.0.1/");
	await page.addScriptTag({ url: "/page.js", type: "module" });
	await page.waitForFunction(() => (window as any).shot);
	mkdirSync(join(root, "check"), { recursive: true });
	for (const kind of kinds.length
		? kinds
		: ground
			? ["shape", "walk", "peck", "flap", "stand"]
			: ["shape", "beat", "glide", "stand"]) {
		const tiles = sheets[kind]!,
			columns = kind === "glide" ? 5 : kind === "shape" ? 3 : 4,
			made = [];
		for (const [i, [view, clip, at, wide, aim, wire]] of tiles.entries()) {
			const url: string = await page.evaluate((o) => (window as any).shot(o), {
				src: `/glb/${id}.glb`,
				view,
				clip,
				at,
				wide,
				aim,
				wire,
				w,
				h,
			});
			const label = Buffer.from(
				`<svg width="${w}" height="20"><text x="6" y="15" font-size="13" font-family="Helvetica" fill="black">${view} ${clip} ${at.toFixed(2)}</text></svg>`,
			);
			made.push({
				input: await sharp(Buffer.from(url.split(",")[1]!, "base64"))
					.composite([{ input: label, left: 0, top: 0 }])
					.png()
					.toBuffer(),
				left: (i % columns) * w,
				top: Math.floor(i / columns) * h,
			});
		}
		const out = join(root, "check", `${id}-${kind}.png`);
		await sharp({
			create: {
				width: w * columns,
				height: h * Math.ceil(tiles.length / columns),
				channels: 3,
				background: "#000",
			},
		})
			.composite(made)
			.png()
			.toFile(out);
		console.log(out);
	}
} finally {
	await browser.close();
}

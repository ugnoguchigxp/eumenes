/** bun sheet.ts <出力.png> [ground] : 飛ぶ鳥5種（止まる・滑空・下から・打ち下ろし・打ち上げ）、ground なら歩く鳥2種（立つ・歩く・ついばむ・羽ばたき2つ）を1枚に並べる。 */
import { basename, join } from "node:path";
import { chromium } from "@playwright/test";
import sharp from "sharp";
import { modelOf } from "../workshop";
const out = process.argv[2]!,
	w = 600,
	h = 400,
	left = 190,
	top = 64;
const ground = process.argv[3] === "ground";
const birds = ground
	? ([
			["chicken", "ニワトリ", 0.69, 0.4],
			["pigeon", "ハト", 0.66, 0.22],
		] as const)
	: ([
			["kite", "トビ", 1.58, 0.36],
			["crow", "カラス", 1.02, 0.32],
			["sparrow", "スズメ", 0.225, 0.1],
			["gull", "カモメ", 1.13, 0.28],
			["blacktail", "ウミネコ", 1.19, 0.29],
		] as const);
const columns = ground
	? [
			"立つ",
			"歩く",
			"ついばむ",
			"羽ばたき（打ち下ろし）",
			"羽ばたき（打ち上げ）",
		]
	: [
			"止まる",
			"滑空",
			"下から",
			"羽ばたき（打ち下ろし）",
			"羽ばたき（打ち上げ）",
		];
const built = await Bun.build({
	entrypoints: [join(import.meta.dir, "page.ts")],
	target: "browser",
});
if (!built.success) throw Error(built.logs.join("\n"));
const js = await built.outputs[0]!.text(),
	browser = await chromium.launch({
		args: ["--mute-audio", "--use-gl=angle", "--use-angle=metal"],
	});
const text = (
	s: string,
	width: number,
	height: number,
	size: number,
	sub = "",
) =>
	Buffer.from(
		`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><g font-family="Hiragino Sans" fill="#22292e" text-anchor="middle"><text x="${width / 2}" y="${height / 2 + size * 0.35 - (sub ? 14 : 0)}" font-size="${size}" font-weight="600">${s}</text><text x="${width / 2}" y="${height / 2 + 30}" font-size="19" fill="#5a656b">${sub}</text></g></svg>`,
	);
const made: { input: Buffer; left: number; top: number }[] = columns.map(
	(c, i) => ({ input: text(c, w, top, 25), left: left + i * w, top: 0 }),
);
try {
	const page = await browser.newPage();
	page.on("pageerror", (e) => console.log("page:", e.message));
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
	for (const [row, [id, ja, b, t]] of birds.entries()) {
		made.push({
			input: text(
				ja,
				left,
				h,
				32,
				`翼幅 ${b < 1 ? `${Math.round(b * 100)} cm` : `${b.toFixed(2)} m`}`,
			),
			left: 0,
			top: top + row * h,
		});
		const low = id === "kite" ? 0.1 : 0.47,
			shots = ground
				? [
						{
							view: "quarter",
							clip: "perch",
							at: 0,
							wide: t * 1.9,
							aim: [-t * 0.08, t * 0.48, 0],
						},
						{
							view: "side",
							clip: "walk",
							at: 0.02,
							wide: t * 1.9,
							aim: [-t * 0.08, t * 0.48, 0],
						},
						{
							view: "side",
							clip: "peck",
							at: id === "chicken" ? 0.158 : 0.143,
							wide: t * 2.5,
							aim: [-t * 0.1, t * 0.56, 0],
						},
						{
							view: "quarter",
							clip: "flap",
							at: id === "chicken" ? 0.25 : 0.25,
							wide: b * 1.35,
							aim: [0, t * 0.62, 0],
						},
						{
							view: "quarter",
							clip: "flap",
							at: id === "chicken" ? 0.285 : 0.28,
							wide: b * 1.35,
							aim: [0, t * 0.62, 0],
						},
					]
				: [
						{
							view: "quarter",
							clip: "perch",
							at: 0,
							wide: t * (id === "kite" ? 2.7 : 2),
							aim: [-t * 0.15, t * low, 0],
						},
						{
							view: "quarter",
							clip: "glide",
							at: 0,
							wide: b * 1.02,
							aim: [0, 0, 0],
						},
						{
							view: "below",
							clip: "glide",
							at: 0,
							wide: b * 1.28,
							aim: [-b * 0.05, 0, 0],
						},
						{
							view: "quarter",
							clip: "fly",
							at: 0.25,
							wide: b * 1.02,
							aim: [0, b * 0.04, 0],
						},
						{
							view: "quarter",
							clip: "fly",
							at: 0.75,
							wide: b * 1.02,
							aim: [0, 0, 0],
						},
					];
		for (const [i, s] of shots.entries()) {
			const url: string = await page.evaluate((o) => (window as any).shot(o), {
				src: `/glb/${id}.glb`,
				...s,
				w: w * 2,
				h: h * 2,
				sky: "#a9bccb",
			});
			made.push({
				input: await sharp(Buffer.from(url.split(",")[1]!, "base64"))
					.resize(w - 4, h - 4)
					.png()
					.toBuffer(),
				left: left + i * w + 2,
				top: top + row * h + 2,
			});
		}
	}
} finally {
	await browser.close();
}
await sharp({
	create: {
		width: left + w * 5,
		height: top + h * birds.length,
		channels: 3,
		background: "#eef0f0",
	},
})
	.composite(made)
	.png({ compressionLevel: 9 })
	.toFile(out);
console.log(out);

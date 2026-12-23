/** bun look.ts <ID> [出力名] [場面…] : 最後に作った <ID>.glb、無ければ部品の assets/ の物（--raw なら raw/<ID>.glb）を並べて撮り、check/<出力名>.png にする。
 *  場面は「向き[@動き:0..1][*大きさ][+x,y,z 見る所][/far|/grey|/wire]」。例 side  front@swim:0.25  head*2.5+0.3,0,0  side/wire
 *  場面を書かなければ、決まった12場面。向き：side side2 front face top flat below back head high。x は頭の側、y は上、z は体の右。 */
import { mkdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { chromium } from "@playwright/test";
import sharp from "sharp";
import { modelOf, turn, workOf } from "../workshop";
const args = process.argv.slice(2),
	raw = args.includes("--raw");
const [id, name = id, ...asked] = args.filter((a) => a !== "--raw");
const root = workOf("creatures");
const fileOf = (path: string) =>
	path.startsWith("/raw/")
		? join(root, path)
		: modelOf("creatures", basename(path));
const scenes = asked.length
	? asked
	: [
			"side",
			"front",
			"below",
			"top",
			"back",
			"head*2.2+0.3,0,0",
			"side@:0.25",
			"side@:0.5",
			"side@:0.75",
			"front@:0.25",
			"side/wire",
			"side/far",
		];
const built = await Bun.build({
	entrypoints: [join(import.meta.dir, "page.ts")],
	target: "browser",
});
if (!built.success) throw Error(built.logs.join("\n"));
const js = await built.outputs[0]!.text();
const done = await turn("browser", 2);
const browser = await chromium.launch({
	args: ["--mute-audio", "--use-gl=angle", "--use-angle=metal"],
});
const w = 600,
	h = 338,
	columns = 3,
	tiles: { input: Buffer; left: number; top: number }[] = [];
try {
	const page = await browser.newPage();
	page.on("pageerror", (e) => console.log("page:", e.message));
	await page.route("http://127.0.0.1/**", (route) => {
		const path = new URL(route.request().url()).pathname;
		if (path === "/")
			return route.fulfill({
				contentType: "text/html",
				body: "<body style='margin:0'></body>",
			});
		if (path === "/page.js")
			return route.fulfill({ contentType: "text/javascript", body: js });
		if (path.endsWith(".glb"))
			return route.fulfill({
				contentType: "model/gltf-binary",
				path: fileOf(path),
			});
		return route.fulfill({ status: 404 });
	});
	await page.goto("http://127.0.0.1/");
	await page.addScriptTag({ url: "/page.js", type: "module" });
	await page.waitForFunction(() => (window as any).shot);
	const hasFar = readFileSync(
		fileOf(`/${raw ? "raw" : "glb"}/${id}.glb`),
	).includes(`${id}_far`);
	for (const [i, text] of scenes.entries()) {
		const m =
			/^(\w+?)(?:@(\w*):([\d.]+))?(?:\*([\d.]+))?(?:\+(-?[\d.]+),(-?[\d.]+),(-?[\d.]+))?((?:\/\w+)*)$/.exec(
				text,
			);
		if (!m) throw Error(`場面が読めない: ${text}`);
		const flags = m[8]!.split("/");
		const shot = {
			src: `/${raw ? "raw" : "glb"}/${id}.glb`,
			view: m[1],
			clip: m[2] || undefined,
			at: m[3] ? +m[3] : 0,
			zoom: m[4] ? 0.88 * +m[4] : undefined,
			aim: m[5] ? [+m[5], +m[6]!, +m[7]!] : undefined,
			far: flags.includes("far"),
			look: flags.includes("grey")
				? "grey"
				: flags.includes("wire")
					? "wire"
					: undefined,
		};
		if (shot.far && !hasFar) {
			console.log("遠い形が無いので飛ばす:", text);
			continue;
		}
		const got: any = await page.evaluate((o) => (window as any).shot(o), shot);
		if (!i)
			console.log(
				"大きさ",
				got.size.join("×"),
				"中心",
				got.centre.join(","),
				"動き",
				got.clips.join(","),
			);
		const label = Buffer.from(
			`<svg width="${w}" height="22"><rect width="${w}" height="22" fill="black" fill-opacity="0.55"/><text x="6" y="16" font-size="14" font-family="Helvetica" fill="white">${text}</text></svg>`,
		);
		tiles.push({
			input: await sharp(
				await sharp(Buffer.from(got.url.split(",")[1], "base64"))
					.resize(w, h)
					.png()
					.toBuffer(),
			)
				.composite([{ input: label, left: 0, top: 0 }])
				.png()
				.toBuffer(),
			left: (tiles.length % columns) * w,
			top: Math.floor(tiles.length / columns) * h,
		});
	}
} finally {
	await browser.close();
	done();
}
mkdirSync(join(root, "check"), { recursive: true });
const out = join(root, "check", `${name}.png`);
await sharp({
	create: {
		width: w * Math.min(columns, tiles.length),
		height: h * Math.ceil(tiles.length / columns),
		channels: 3,
		background: "#000",
	},
})
	.composite(tiles)
	.png()
	.toFile(out);
console.log(out);

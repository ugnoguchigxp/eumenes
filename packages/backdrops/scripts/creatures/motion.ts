/** bun motion.ts <出力名> <秒> <列数> <ID…> : 動く様子を check/<出力名>.mp4 にする（15コマ毎秒。Blender は使わない）。 */
import { basename, join } from "node:path";
import { chromium } from "@playwright/test";
import sharp from "sharp";
import { modelOf, turn, workOf } from "../workshop";
const [out, seconds, cols, ...ids] = process.argv.slice(2),
	root = workOf("creatures"),
	W = 320,
	H = 180,
	fps = 15,
	C = Number(cols);
const built = await Bun.build({
	entrypoints: [join(import.meta.dir, "motion-page.ts")],
	target: "browser",
});
if (!built.success) throw Error(built.logs.join("\n"));
const js = await built.outputs[0]!.text();
const done = await turn("browser", 2);
const browser = await chromium.launch({
	args: ["--mute-audio", "--use-gl=angle", "--use-angle=metal"],
});
const width = C * W,
	height = Math.ceil(ids.length / C) * H;
const names = Buffer.from(
	`<svg width="${width}" height="${height}">${ids.map((id, i) => `<text x="${(i % C) * W + 6}" y="${Math.floor(i / C) * H + 15}" font-size="12" font-family="Helvetica" fill="white">${id}</text>`).join("")}</svg>`,
);
const ff = Bun.spawn(
	[
		"ffmpeg",
		"-y",
		"-loglevel",
		"error",
		"-f",
		"image2pipe",
		"-c:v",
		"mjpeg",
		"-r",
		String(fps),
		"-i",
		"-",
		"-c:v",
		"libx264",
		"-pix_fmt",
		"yuv420p",
		"-crf",
		"24",
		"-movflags",
		"+faststart",
		join(root, "check", `${out}.mp4`),
	],
	{ stdin: "pipe", stdout: "inherit", stderr: "inherit" },
);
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
		return path.endsWith(".glb")
			? route.fulfill({
					contentType: "model/gltf-binary",
					path: modelOf("creatures", basename(path)),
				})
			: route.fulfill({ status: 404 });
	});
	await page.goto("http://127.0.0.1/");
	await page.addScriptTag({ url: "/page.js", type: "module" });
	await page.waitForFunction(() => (window as any).frame);
	await page.evaluate(([a, c, w, h]) => (window as any).load(a, c, w, h), [
		ids,
		C,
		W,
		H,
	] as const);
	for (let i = 0; i < Number(seconds) * fps; i++) {
		const url: string = await page.evaluate(
			(t) => (window as any).frame(t),
			i / fps,
		);
		ff.stdin.write(
			await sharp(Buffer.from(url.split(",")[1]!, "base64"))
				.composite([{ input: names }])
				.jpeg({ quality: 92 })
				.toBuffer(),
		);
	}
} finally {
	await browser.close();
	done();
	await ff.stdin.end();
	await ff.exited;
}
console.log(join(root, "check", `${out}.mp4`));

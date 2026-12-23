/**
 * Takes pictures of the steampunk town's props from their files (./look-page.ts).
 *   bun packages/backdrops/scripts/steamtown/look.ts [name [turn in radians]]
 * With a name, one large picture of it.
 * No server is needed. The pictures go to verification-reports/images/avatar-walk-steampunk/props (not
 * kept by git).
 */
import { chromium } from "@playwright/test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { evidencePath } from "../../browser/evidence";

const assets = resolve(import.meta.dir, "../../src/parts/steamtown/assets");
const out = evidencePath("avatar-walk-steampunk/props");
mkdirSync(out, { recursive: true });

const directory = mkdtempSync(join(tmpdir(), "steamtown-look-"));
const browser = await chromium.launch({
	args: [
		"--mute-audio",
		"--use-gl=angle",
		process.platform === "darwin"
			? "--use-angle=metal"
			: "--use-angle=swiftshader",
	],
});
try {
	const made = await Bun.build({
		entrypoints: [join(import.meta.dir, "look-page.ts")],
		target: "browser",
		outdir: directory,
		naming: "page.js",
	});
	if (!made.success) throw new Error(made.logs.join("\n"));
	const page = await browser.newPage();
	page.on("pageerror", (e) => console.error(e.message));
	page.on("console", (m) => console.log(m.text()));
	// Nothing listens here: every request is answered from the disk.
	await page.route("http://127.0.0.1/**", (route) => {
		const path = new URL(route.request().url()).pathname;
		if (path === "/page.js")
			return route.fulfill({ path: join(directory, "page.js") });
		const asset = /^\/assets\/([a-z]+\.glb)$/.exec(path)?.[1];
		if (asset)
			return route.fulfill({
				contentType: "model/gltf-binary",
				path: join(assets, asset),
			});
		return route.fulfill({
			contentType: "text/html; charset=utf-8",
			body: '<body></body><script type="module" src="/page.js"></script>',
		});
	});
	await page.goto("http://127.0.0.1/");
	await page.waitForFunction(() => "pictures" in window);
	const [only, turn] = process.argv.slice(2);
	const pictures = await page.evaluate(
		([name, from]) =>
			(
				window as unknown as {
					pictures: (
						name?: string,
						turn?: number,
					) => Promise<Record<string, string>>;
				}
			).pictures(name, from === undefined ? undefined : Number(from)),
		[only, turn] as const,
	);
	for (const [name, url] of Object.entries(pictures)) {
		const file = join(out, `${name}.png`);
		writeFileSync(file, Buffer.from(url.split(",")[1]!, "base64"));
		console.log(file);
	}
} finally {
	await browser.close();
	rmSync(directory, { recursive: true, force: true });
}

import { test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";

/**
 * What the avatar's browser tests share: the stage's selectors, the fixture page built once per
 * file, and the measure of the whole area's colour.
 */
export const host = ".avatar-background";
export const ribbons = `${host} canvas.avatar-ribbons`;

/** Builds the fixture page into a new directory, which the caller removes. */
export function buildAvatarFixture() {
	const directory = mkdtempSync(join(tmpdir(), "eumenes-avatar-ribbons-"));
	// The fixture never opens audio input/output: the ribbons' loudness is covered by the fixed tests.
	execFileSync(
		"bun",
		[
			"--eval",
			`
 const result = await Bun.build({entrypoints:["tests/browser/avatar-ribbons.fixture.tsx"],outdir:${JSON.stringify(directory)},target:"browser",format:"esm",define:{"process.env.NODE_ENV":JSON.stringify("development")},plugins:[{name:"unused-audio-workers",setup(b){
 b.onResolve({filter:/recorder.worklet.ts\\?worker&url$/},()=>({path:"recorder-url",namespace:"unused-worker"}));
 b.onResolve({filter:/vad.worker.ts\\?worker$/},()=>({path:"vad-worker",namespace:"unused-worker"}));
 b.onLoad({filter:/recorder-url/,namespace:"unused-worker"},()=>({contents:'export default "/unused-recorder.js";',loader:"js"}));
 b.onLoad({filter:/vad-worker/,namespace:"unused-worker"},()=>({contents:'export default class extends Worker { constructor(){super("/unused-vad.js");} }',loader:"js"}));
 }}]});if(!result.success)throw new Error(result.logs.join("\\n"));
 const worker = await Bun.build({entrypoints:["mountains/mountain-worker.ts","mountains/skyline-worker.ts","dunes/dune-worker.ts","shoal/shoal-worker.ts"].map((path)=>"web/src/domains/avatar/"+path),naming:"[name].[ext]",outdir:${JSON.stringify(directory)},target:"browser",format:"esm"});if(!worker.success)throw new Error(worker.logs.join("\\n"));
 `,
		],
		{ stdio: "pipe" },
	);
	return directory;
}

/** Where the files of the creatures and the birds lie. */
const models = ["creatures", "birds"].map(
	(part) => `web/src/domains/avatar/${part}/assets`,
);

/** The workers of the themes and the files of the creatures and the birds, asked for beside the page's own script: what to answer. */
export function workerAt(directory: string, path: string) {
	const [, model] = /^\/assets\/([a-z0-9-]+\.(?:glb|webp))$/.exec(path) ?? [];
	const folder = model && models.find((at) => existsSync(join(at, model)));
	if (folder)
		return {
			contentType: model.endsWith(".glb") ? "model/gltf-binary" : "image/webp",
			path: join(folder, model),
		};
	if (!/^\/[a-z]+-worker\.ts$/.test(path)) return;
	return {
		contentType: "text/javascript",
		path: join(directory, path.slice(1).replace(".ts", ".js")),
	};
}

/** Builds the fixture page before the file's tests and removes it after them. */
export function useAvatarFixture() {
	let directory = "";
	test.beforeAll(() => {
		directory = buildAvatarFixture();
	});
	test.afterAll(() => {
		if (directory) rmSync(directory, { recursive: true, force: true });
	});
	return {
		get directory() {
			return directory;
		},
		workerAt: (path: string) => workerAt(directory, path),
	};
}

/** The whole area: its mean colour, and how many pixels are lit and how many are all but white. */
export async function sky(page: Page, name: string) {
	const picture = await page
		.locator(host)
		.screenshot({ path: `test-results/space-${name}.png` });
	const pixels = await sharp(picture).removeAlpha().raw().toBuffer();
	const sum = [0, 0, 0];
	let lit = 0;
	let white = 0;
	for (let i = 0; i < pixels.length; i += 3) {
		for (let c = 0; c < 3; c++) sum[c]! += pixels[i + c]!;
		if (Math.max(pixels[i]!, pixels[i + 1]!, pixels[i + 2]!) >= 110) lit++;
		if (Math.min(pixels[i]!, pixels[i + 1]!, pixels[i + 2]!) >= 245) white++;
	}
	const count = pixels.length / 3;
	return {
		picture,
		lit,
		white: white / count,
		red: sum[0]! / count,
		green: sum[1]! / count,
		blue: sum[2]! / count,
	};
}

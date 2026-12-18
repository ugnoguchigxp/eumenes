import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import sharp from "sharp";
import type {} from "./avatar-emotion.clock";
import type {} from "./avatar-emotion.fixture";

let directory: string;
test.beforeAll(() => {
	directory = mkdtempSync(join(tmpdir(), "eumenes-avatar-emotion-"));
	// The fixture never opens audio input/output.
	execFileSync(
		"bun",
		[
			"--eval",
			`
 const result = await Bun.build({entrypoints:["tests/browser/avatar-emotion.fixture.tsx"],outdir:${JSON.stringify(directory)},target:"browser",format:"esm",define:{"process.env.NODE_ENV":JSON.stringify("development")},plugins:[{name:"unused-audio-workers",setup(b){
 b.onResolve({filter:/recorder.worklet.ts\\?worker&url$/},()=>({path:"recorder-url",namespace:"unused-worker"}));
 b.onResolve({filter:/vad.worker.ts\\?worker$/},()=>({path:"vad-worker",namespace:"unused-worker"}));
 b.onLoad({filter:/recorder-url/,namespace:"unused-worker"},()=>({contents:'export default "/unused-recorder.js";',loader:"js"}));
 b.onLoad({filter:/vad-worker/,namespace:"unused-worker"},()=>({contents:'export default class extends Worker { constructor(){super("/unused-vad.js");} }',loader:"js"}));
 }}]});if(!result.success)throw new Error(result.logs.join("\\n"));
 `,
		],
		{ stdio: "pipe" },
	);
});
test.afterAll(() => {
	if (directory) rmSync(directory, { recursive: true, force: true });
});

const host = ".avatar-background";
const pictures = process.env.AVATAR_EMOTION_PICTURES;

// The length of emotion_sadness in each export; the pose is judged in the middle of the clip.
const models = [
	{ name: "maid", label: "AIメイドさん", sadness: 4.29 },
	{ name: "midnight", label: "Midnight", sadness: 5.1 },
] as const;

/**
 * The rows from the top of the figure's canvas to its highest opaque pixel, and which pixels of the
 * head and shoulders (the top third) are opaque.
 */
async function look(picture: Buffer) {
	const { data, info } = await sharp(picture)
		.ensureAlpha()
		.raw()
		.toBuffer({ resolveWithObject: true });
	const upper = Math.floor(info.height / 3);
	const head = new Uint8Array(upper * info.width);
	let crown = -1;
	for (let y = 0; y < info.height; y++)
		for (let x = 0; x < info.width; x++) {
			const opaque = data[(y * info.width + x) * 4 + 3]! > 128;
			if (opaque && crown < 0) crown = y;
			if (opaque && y < upper) head[y * info.width + x] = 1;
		}
	if (crown < 0) throw new Error("The figure is not drawn");
	return { crown, head };
}

/** The share of the resting head and shoulders' pixels that the other pose does not share. */
function changed(rest: Uint8Array, other: Uint8Array) {
	let area = 0;
	let different = 0;
	for (let i = 0; i < rest.length; i++) {
		area += rest[i]!;
		if (rest[i] !== other[i]) different++;
	}
	return different / area;
}

for (const { name, label, sadness } of models) {
	test(`${label} bows and droops with the emotion and returns to rest once it has been shown`, async ({
		playwright,
	}) => {
		test.skip(
			!existsSync(`web/public/avatars/${name}.glb`),
			"The 3D model is not installed.",
		);
		// A frame of the software renderer takes about a second; a clip is forty of them.
		test.setTimeout(600_000);
		const browser = await playwright.chromium.launch({
			args: [
				"--mute-audio",
				"--use-gl=angle",
				process.platform === "darwin"
					? "--use-angle=metal"
					: "--use-angle=swiftshader",
				"--enable-unsafe-swiftshader",
			],
		});
		const page = await browser.newPage({
			viewport: { width: 360, height: 480 },
		});
		const errors: string[] = [];
		page.on("pageerror", (error) => errors.push(error.message));
		if (pictures) mkdirSync(pictures, { recursive: true });
		try {
			await page.route("http://127.0.0.1/**", (route) => {
				const path = new URL(route.request().url()).pathname;
				if (path.startsWith("/avatars/"))
					return route.fulfill({ path: resolve("web/public", "." + path) });
				if (path === "/fixture.js")
					return route.fulfill({
						contentType: "text/javascript; charset=utf-8",
						body: readFileSync(join(directory, "avatar-emotion.fixture.js")),
					});
				return route.fulfill({
					contentType: "text/html; charset=utf-8",
					body: '<body style="margin:0;height:100vh"><div id="root" style="height:100%"></div><script type="module" src="/fixture.js"></script></body>',
				});
			});
			await page.goto(`http://127.0.0.1/__avatar_emotion__?model=${name}`, {
				waitUntil: "domcontentloaded",
			});
			await page.addStyleTag({
				content: readFileSync(
					join(directory, "avatar-emotion.fixture.css"),
					"utf8",
				),
			});
			await expect(page.locator(host)).toHaveAttribute(
				"data-avatar-state",
				"ready",
				{ timeout: 60_000 },
			);
			const scene = async (
				cue: Parameters<Window["emotionScene"]>[0]["cue"],
			) => {
				await page.evaluate(
					(value) => window.emotionScene({ cue: value }),
					cue,
				);
				// The background reads the cue after React has committed it.
				await page.waitForTimeout(100);
			};
			/**
			 * Moves the page's clock on and takes the figure's canvas in the same task, before the
			 * browser presents the next frame and clears it.
			 */
			const advance = async (seconds: number, state?: string) => {
				const url = await page.evaluate((ms) => {
					window.advanceFrames(ms);
					return document
						.querySelector<HTMLCanvasElement>(`${".avatar-background"} canvas`)!
						.toDataURL("image/png");
				}, seconds * 1000);
				const picture = Buffer.from(url.split(",")[1]!, "base64");
				if (pictures && state)
					await sharp(picture)
						.flatten({ background: "#eceaf0" })
						.toFile(join(pictures, `${name}-${state}.png`));
				return look(picture);
			};
			const speak = (
				emotion: "apologetic" | "sadness" | undefined,
				id: string,
			) => ({
				key: `voice:${id}:0`,
				gestureKey: `voice:${id}`,
				motion: "speaking" as const,
				speaking: true,
				...(emotion ? { emotion } : {}),
			});
			// Beyond the 0.16 s blend and inside the held part of the pose.
			const peak = sadness / 2;
			const afterwards = sadness / 2 + 1.5;

			const rest = await advance(0.5, "rest");
			await scene(speak(undefined, "plain"));
			await advance(0.5);
			const speaking = await advance(0.1, "speaking");
			await scene(null);
			await advance(1);
			// The cue is gone but the gesture is not: it ends by itself.
			await scene(speak("apologetic", "apology"));
			const bowed = await advance(peak, "apologetic-peak");
			await scene(null);
			const afterBow = await advance(afterwards, "rest-after-apologetic");
			await scene(speak("sadness", "sadness"));
			const drooped = await advance(peak, "sadness-peak");
			await scene(null);
			const afterDroop = await advance(afterwards, "rest-after-sadness");

			// The head is clearly lower at the peak than at rest, a bow more than a droop, and the pose
			// differs from rest by far more than speaking does.
			expect(bowed.crown - rest.crown).toBeGreaterThanOrEqual(5);
			expect(drooped.crown - rest.crown).toBeGreaterThanOrEqual(2);
			expect(bowed.crown - speaking.crown).toBeGreaterThanOrEqual(5);
			expect(bowed.crown).toBeGreaterThan(drooped.crown);
			expect(changed(rest.head, speaking.head)).toBeLessThan(0.1);
			expect(changed(rest.head, bowed.head)).toBeGreaterThan(0.14);
			expect(changed(rest.head, drooped.head)).toBeGreaterThan(0.14);
			// Nothing of the pose is left behind.
			expect(Math.abs(afterBow.crown - rest.crown)).toBeLessThan(4);
			expect(Math.abs(afterDroop.crown - rest.crown)).toBeLessThan(4);
			expect(errors).toEqual([]);
		} finally {
			await browser.close();
		}
	});
}

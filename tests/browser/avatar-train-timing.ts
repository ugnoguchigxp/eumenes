/**
 * How long the train window keeps the machine busy, alone and with the maid before it:
 *
 *   bun tests/browser/avatar-train-timing.ts [landscape] [start] [hour] [seed] [seconds] [width] [height]
 *
 * For each landscape, or the one named, from `start` metres along the line: frame by frame, the time from the
 * start of a frame's work until the graphics card has finished it. Run it alone: another browser or a build at
 * the same time shows up in the figures. It is no test and passes no judgement.
 */
import { chromium } from "@playwright/test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import {
	defaultTrainChoice,
	trainLandscapes,
} from "@eumenes/backdrops/themes/train";
import { fileAt } from "@eumenes/backdrops/testing/files";
import { buildAvatarFixture } from "./avatar-fixture";
import type {} from "./avatar-ribbons.fixture";

/** Where each landscape has most to draw, on the line that seed 41 lays when one of them is chosen. */
const places = {
	city: 2200,
	suburb: 1500,
	mountains: 3700,
	fields: 4300,
	sea: 1400,
	industry: 1500,
};
type Place = keyof typeof places;

const [asked = "all", ...figures] = process.argv.slice(2);
const [start, hour = 12, seed = 41, seconds = 4, width = 1920, height = 1080] =
	figures.map((figure) => (figure === "" ? undefined : Number(figure)));
const landscapes = trainLandscapes.filter(
	(name): name is Place =>
		name !== "auto" && (asked === "all" || name === asked),
);
if (!landscapes.length) throw new Error(`no such landscape: ${asked}`);

/** Milliseconds of a frame: in all, on the CPU, and waiting for the window's own canvas. */
type TrainFrame = { whole: number; cpu: number; train: number };

declare global {
	interface Window {
		trainFrames: TrainFrame[];
		trainWaiting: boolean;
	}
}

/** Times whole frames: every callback of a frame, and the wait for each canvas drawn in it. */
function observe() {
	const drawn = new Set<WebGL2RenderingContext>();
	const proto = WebGL2RenderingContext.prototype;
	for (const name of [
		"drawArrays",
		"drawElements",
		"drawArraysInstanced",
		"drawElementsInstanced",
	] as const) {
		const draw = proto[name] as (...args: number[]) => void;
		(proto[name] as unknown) = function (
			this: WebGL2RenderingContext,
			...args: number[]
		) {
			drawn.add(this);
			return draw.apply(this, args);
		};
	}
	window.trainFrames = [];
	window.trainWaiting = false;
	const pixel = new Uint8Array(4);
	let at = -1;
	const ask = window.requestAnimationFrame.bind(window);
	window.requestAnimationFrame = (callback) =>
		ask((time) => {
			if (!window.trainWaiting) return callback(time);
			const from = performance.now();
			callback(time);
			const cpu = performance.now() - from;
			let train = 0;
			for (const gl of drawn) {
				const before = performance.now();
				gl.bindFramebuffer(gl.FRAMEBUFFER, null);
				gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
				if ((gl.canvas as HTMLCanvasElement).className.includes("train"))
					train += performance.now() - before;
			}
			const whole = performance.now() - from;
			const drew = drawn.size > 0;
			drawn.clear();
			// A frame may have several callbacks; it counts from the first that draws.
			if (time !== at && !drew) return;
			if (time !== at) window.trainFrames.push({ whole: 0, cpu: 0, train: 0 });
			at = time;
			const frame = window.trainFrames.at(-1)!;
			frame.whole += whole;
			frame.cpu += cpu;
			frame.train += train;
		});
}

const share = (list: number[], part: number) =>
	list
		.toSorted((a, b) => a - b)
		[Math.floor(part * (list.length - 1))]?.toFixed(1) ?? "-";

const directory = buildAvatarFixture();
const browser = await chromium.launch({
	args: ["--mute-audio", "--use-gl=angle", "--use-angle=metal"],
});
try {
	console.log(`${width}x${height}, median / p90 / max in ms`);
	for (const landscape of landscapes) {
		const page = await browser.newPage({ viewport: { width, height } });
		page.on("pageerror", (error) => console.log("page:", error.message));
		await page.route("http://127.0.0.1/**", (route) => {
			const path = new URL(route.request().url()).pathname;
			if (path === "/fixture.js" || path === "/fixture.css")
				return route.fulfill({
					path: join(directory, `avatar-ribbons.${path.slice(1)}`),
				});
			const worker = fileAt(directory, path);
			if (worker) return route.fulfill(worker);
			if (path.startsWith("/avatars/"))
				return route.fulfill({ path: join("web/public", path) });
			return route.fulfill({
				contentType: "text/html; charset=utf-8",
				body: '<link rel="stylesheet" href="/fixture.css"><body style="margin:0;height:100vh"><div id="root" style="height:100%"></div><script type="module" src="/fixture.js"></script></body>',
			});
		});
		await page.addInitScript(observe);
		await page.goto(
			`http://127.0.0.1/?glb&seed=${seed}&start=${start ?? places[landscape]}&hour=${hour}`,
		);
		await page.waitForSelector(
			'.avatar-background[data-avatar-state="ready"]',
			{},
		);
		await page.evaluate(
			(train) =>
				window.ribbonScene({ theme: "train", train, interactive: false }),
			{ ...defaultTrainChoice, landscape },
		);
		await page.waitForTimeout(3000);
		await page.evaluate(() => {
			window.trainFrames = [];
			window.trainWaiting = true;
		});
		await page.waitForTimeout(seconds * 1000);
		const frames = await page.evaluate(() => {
			window.trainWaiting = false;
			return window.trainFrames;
		});
		const spread = (of: (frame: TrainFrame) => number) => {
			const list = frames.map(of);
			return `${share(list, 0.5)} / ${share(list, 0.9)} / ${share(list, 1)}`;
		};
		console.log(
			`${landscape}: ${(frames.length / seconds).toFixed(1)} frames a second; whole ${spread(
				(frame) => frame.whole,
			)}, CPU ${spread((frame) => frame.cpu)}, waiting for the window ${spread(
				(frame) => frame.train,
			)}, for the figure and the rest ${spread(
				(frame) => frame.whole - frame.cpu - frame.train,
			)}`,
		);
		const picture = process.env.TRAIN_PICTURE;
		if (picture) await page.screenshot({ path: `${picture}-${landscape}.png` });
		await page.close();
	}
} finally {
	await browser.close();
	rmSync(directory, { recursive: true, force: true });
}

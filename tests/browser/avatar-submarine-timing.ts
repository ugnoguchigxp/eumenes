/**
 * How long the voyage under the sea keeps the machine busy, with the maid as a hologram before it:
 *
 *   bun tests/browser/avatar-submarine-timing.ts [start] [hour] [seed] [seconds] [width] [height]
 *
 * First the ten seconds after the theme is chosen in a browser that has just started, `start`
 * seconds into the voyage, as the viewer gets them; then, frame by frame, the time from the start
 * of a frame's work until the graphics card has finished it. Run it alone: another browser or a
 * build at the same time shows up in the figures. It is no test and passes no judgement.
 */
import { chromium } from "@playwright/test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { fileAt } from "@eumenes/backdrops/testing/files";
import { buildAvatarFixture } from "./avatar-fixture";
import type {} from "./avatar-ribbons.fixture";

const [
	start = 722,
	hour = 12,
	seed = 7,
	seconds = 12,
	width = 1920,
	height = 1080,
] = process.argv.slice(2).map(Number);

/** Milliseconds of a frame: in all, on the CPU, and waiting for the sea's own canvas. */
type SeaFrame = { whole: number; cpu: number; sea: number };

declare global {
	interface Window {
		seaFrames: SeaFrame[];
		seaWaiting: boolean;
		seaTicks: number[];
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
	window.seaFrames = [];
	window.seaWaiting = false;
	const pixel = new Uint8Array(4);
	let at = -1;
	const ask = window.requestAnimationFrame.bind(window);
	window.requestAnimationFrame = (callback) =>
		ask((time) => {
			if (!window.seaWaiting) return callback(time);
			const from = performance.now();
			callback(time);
			const cpu = performance.now() - from;
			let sea = 0;
			for (const gl of drawn) {
				const before = performance.now();
				gl.bindFramebuffer(gl.FRAMEBUFFER, null);
				gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
				if ((gl.canvas as HTMLCanvasElement).className.includes("submarine"))
					sea += performance.now() - before;
			}
			const whole = performance.now() - from;
			const drew = drawn.size > 0;
			drawn.clear();
			// A frame may have several callbacks; it counts from the first that draws.
			if (time !== at && !drew) return;
			if (time !== at) window.seaFrames.push({ whole: 0, cpu: 0, sea: 0 });
			at = time;
			const frame = window.seaFrames.at(-1)!;
			frame.whole += whole;
			frame.cpu += cpu;
			frame.sea += sea;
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
		`http://127.0.0.1/?glb&seed=${seed}&start=${start}&hour=${hour}`,
	);
	await page.waitForSelector(
		'.avatar-background[data-avatar-state="ready"]',
		{},
	);
	await page.waitForTimeout(800);
	await page.evaluate(() => {
		window.seaTicks = [];
		const from = performance.now();
		const tick = () => {
			window.seaTicks.push(performance.now() - from);
			requestAnimationFrame(tick);
		};
		requestAnimationFrame(tick);
		window.ribbonScene({ theme: "submarine", interactive: false });
	});
	await page.waitForTimeout(10_000);
	const ticks = await page.evaluate(() => window.seaTicks);
	console.log(
		`opening, ${width}x${height}: longest gaps`,
		ticks
			.map((at, i) => [at - (ticks[i - 1] ?? 0), at] as const)
			.toSorted((a, b) => b[0] - a[0])
			.slice(0, 4)
			.map(([gap, at]) => `${gap.toFixed(0)} ms at ${(at / 1000).toFixed(1)} s`)
			.join(", "),
	);
	await page.evaluate(() => {
		window.seaFrames = [];
		window.seaWaiting = true;
	});
	await page.waitForTimeout(seconds * 1000);
	const [frames, place] = await page.evaluate(() => {
		window.seaWaiting = false;
		return [window.seaFrames, window.submarinePlace()] as const;
	});
	const spread = (of: (frame: SeaFrame) => number) => {
		const list = frames.map(of);
		return `${share(list, 0.5)} / ${share(list, 0.9)} / ${share(list, 1)}`;
	};
	console.log(
		`${place?.sight}, ${place?.stage}: ${(frames.length / seconds).toFixed(1)} frames a second; median / p90 / max in ms: whole ${spread(
			(frame) => frame.whole,
		)}, CPU ${spread((frame) => frame.cpu)}, waiting for the sea ${spread(
			(frame) => frame.sea,
		)}, for the figure and the rest ${spread(
			(frame) => frame.whole - frame.cpu - frame.sea,
		)}`,
	);
	const picture = process.env.SEA_PICTURE;
	if (picture) await page.screenshot({ path: picture });
} finally {
	await browser.close();
	rmSync(directory, { recursive: true, force: true });
}

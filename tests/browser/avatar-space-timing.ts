/**
 * How long the voyage through space keeps the machine busy, with the maid in her cockpit before it:
 *
 *   bun tests/browser/avatar-space-timing.ts [seconds] [seed] [width] [height]
 *
 * First the ten seconds after space is chosen in a browser that has just started, as the viewer
 * gets them; then, frame by frame, the time from the start of a frame's work until the graphics
 * card has finished it, coasting and through a jump. Run it alone: another browser or a build at
 * the same time shows up in the figures. It is no test and passes no judgement.
 */
import { fileAt } from "@eumenes/backdrops/testing/files";
import { chromium, type Page } from "@playwright/test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { buildAvatarFixture } from "./avatar-fixture";
import type {} from "./avatar-ribbons.fixture";

const [seconds = 12, seed = 3, width = 1920, height = 1080] = process.argv
	.slice(2)
	.map(Number);

type TimedFrame = { whole: number; cpu: number; space: number; tunnel: number };

declare global {
	interface Window {
		/** One entry a frame that drew something: milliseconds in all, on the CPU, and the tunnel. */
		timedFrames: TimedFrame[];
		/** While true, every frame waits for the graphics card. */
		waiting: boolean;
		/** When each frame came, from the moment space was chosen. */
		ticks: number[];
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
	window.timedFrames = [];
	window.waiting = false;
	const pixel = new Uint8Array(4);
	let at = -1;
	const ask = window.requestAnimationFrame.bind(window);
	window.requestAnimationFrame = (callback) =>
		ask((time) => {
			if (!window.waiting) return callback(time);
			const start = performance.now();
			callback(time);
			const cpu = performance.now() - start;
			let space = 0;
			for (const gl of drawn) {
				const before = performance.now();
				gl.bindFramebuffer(gl.FRAMEBUFFER, null);
				gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
				if ((gl.canvas as HTMLCanvasElement).className.includes("space"))
					space += performance.now() - before;
			}
			const whole = performance.now() - start;
			const drew = drawn.size > 0;
			drawn.clear();
			// A frame may have several callbacks; it counts from the first that draws.
			if (time !== at && !drew) return;
			if (time !== at)
				window.timedFrames.push({
					whole: 0,
					cpu: 0,
					space: 0,
					tunnel: window.spaceFlight()?.tunnel ?? 0,
				});
			at = time;
			const frame = window.timedFrames.at(-1)!;
			frame.whole += whole;
			frame.cpu += cpu;
			frame.space += space;
		});
}

const share = (list: number[], part: number) =>
	[...list]
		.sort((a, b) => a - b)
		[Math.floor(part * (list.length - 1))]?.toFixed(1) ?? "-";
function tell(name: string, frames: TimedFrame[]) {
	const whole = frames.map((frame) => frame.whole);
	console.log(
		`${name}: ${frames.length} frames, whole median ${share(whole, 0.5)} / p90 ${share(whole, 0.9)} / max ${share(whole, 1)} ms;`,
		`CPU median ${share(
			frames.map((frame) => frame.cpu),
			0.5,
		)}, space's canvas p90 ${share(
			frames.map((frame) => frame.space),
			0.9,
		)}`,
	);
}

async function open(page: Page, directory: string) {
	await page.route("http://127.0.0.1/**", (route) => {
		const path = new URL(route.request().url()).pathname;
		if (path === "/fixture.js" || path === "/fixture.css")
			return route.fulfill({
				path: join(directory, `avatar-ribbons.${path.slice(1)}`),
			});
		if (path.startsWith("/avatars/"))
			return route.fulfill({ path: join("web/public", path) });
		return route.fulfill(
			fileAt(directory, path) ?? {
				contentType: "text/html; charset=utf-8",
				body: '<link rel="stylesheet" href="/fixture.css"><body style="margin:0;height:100vh"><div id="root" style="height:100%"></div><script type="module" src="/fixture.js"></script></body>',
			},
		);
	});
	await page.addInitScript(observe);
	await page.goto(`http://127.0.0.1/?glb&seed=${seed}`);
	await page.waitForSelector(
		'.avatar-background[data-avatar-state="ready"]',
		{},
	);
	await page.waitForTimeout(800);
}

const directory = buildAvatarFixture();
const browser = await chromium.launch({
	args: ["--mute-audio", "--use-gl=angle", "--use-angle=metal"],
});
try {
	const page = await browser.newPage({ viewport: { width, height } });
	page.on("pageerror", (error) => console.log("page:", error.message));
	await open(page, directory);
	await page.evaluate(() => {
		window.ticks = [];
		const start = performance.now();
		const tick = () => {
			window.ticks.push(performance.now() - start);
			requestAnimationFrame(tick);
		};
		requestAnimationFrame(tick);
		window.ribbonScene({ theme: "space", interactive: false });
	});
	await page.waitForTimeout(10_000);
	const ticks = await page.evaluate(() => window.ticks);
	const gaps = ticks.map((at, i) => [at - (ticks[i - 1] ?? 0), at] as const);
	console.log(
		`opening, ${width}x${height}: longest gaps`,
		gaps
			.toSorted((a, b) => b[0] - a[0])
			.slice(0, 4)
			.map(([gap, at]) => `${gap.toFixed(0)} ms at ${(at / 1000).toFixed(1)} s`)
			.join(", "),
	);
	console.log(
		"frames in each second:",
		Array.from(
			{ length: 10 },
			(_, second) =>
				ticks.filter((at) => Math.floor(at / 1000) === second).length,
		).join(" "),
	);

	const timed = async (wait: number) => {
		await page.evaluate(() => {
			window.timedFrames = [];
			window.waiting = true;
		});
		await page.waitForTimeout(wait);
		return page.evaluate(() => {
			window.waiting = false;
			return window.timedFrames;
		});
	};
	tell("coasting", await timed(seconds * 1000));
	for (let jump = 1; jump <= 2; jump++) {
		await page.evaluate(() => window.spaceJump());
		const through = await timed(6800);
		tell(
			`jump ${jump}, in the tunnel`,
			through.filter((frame) => frame.tunnel > 0),
		);
		tell(
			`jump ${jump}, setting off and arriving`,
			through.filter((frame) => frame.tunnel === 0),
		);
		tell(`system ${jump + 1}, coasting`, await timed(seconds * 500));
	}
} finally {
	await browser.close();
	rmSync(directory, { recursive: true, force: true });
}

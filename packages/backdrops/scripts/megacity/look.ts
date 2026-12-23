/**
 * Takes pictures of the megacity's props where they stand in the street, as they are drawn there.
 *   bun packages/backdrops/scripts/megacity/look.ts [name...] [--district market] [--weather drizzle] [--time dusk]
 * No server is needed. The pictures go to verification-reports/images/megacity-props (not kept by git).
 */
import { chromium } from "@playwright/test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { evidencePath } from "../../browser/evidence";
import { fileAt } from "../../browser/files";
import type { CityAsked } from "../../browser/megacity.fixture";
import { buildBlock } from "../../src/parts/megacity/block";
import {
	districts,
	propNames,
	type District,
	type PropName,
	type PropPlace,
} from "../../src/parts/megacity/kinds";
import { createStreet } from "../../src/themes/walk/street";

/** Metres from the eye to it, up to the middle of it, and up to the eye; and how high it may stand. */
const views: Record<
	PropName,
	[away: number, middle: number, eye: number, most?: number]
> = {
	cooler: [2.2, 0.5, 2.2, 3],
	pod: [4.6, 1.2, 4.5, 12],
	lamp: [3, 1.2, 1.5],
	vending: [2.8, 0.95, 1.5],
	stall: [5, 1.2, 1.6],
	bin: [2, 0.5, 1.4],
	pipes: [2.8, 1.4, 6, 12],
	cables: [2.4, 0.45, 4.5, 12],
	stool: [1.6, 0.35, 1.3],
	table: [1.9, 0.5, 1.4],
	crate: [1.9, 0.25, 1.4],
	produce: [1.8, 0.25, 1.4],
	bollard: [1.7, 0.5, 1.4],
	cabinet: [2.6, 0.85, 1.5],
	rail: [2.4, 0.55, 1.4],
	planter: [2.4, 0.5, 1.4],
	potted: [1.8, 0.5, 1.3],
	cargo: [2.6, 0.5, 1.5],
	door: [2.8, 1.1, 1.5],
	sconce: [2.1, 0.1, 2.1, 5],
	meter: [1.2, 0.2, 1.4],
};
const SEED = 1;

/** The first of them along a street, and that street. */
function found(name: PropName, only: District) {
	const road = createStreet(SEED, only);
	for (let i = 2; i < 40; i++) {
		const block = buildBlock(road, i, false);
		for (const place of block.props)
			if (
				place.name === name &&
				place.at[1] - road.at(place.s).y <= (views[name][3] ?? 2)
			)
				return { road, block, place };
	}
	return undefined;
}

/** Where to stand and which way to look, as the page of the city is asked (browser/megacity.fixture.ts). */
function standing(
	name: PropName,
	{ road, block, place }: NonNullable<ReturnType<typeof found>>,
): Pick<CityAsked, "at" | "aside" | "high" | "look" | "up"> {
	const [away, middle, high] = views[name];
	const { at, turn, s }: PropPlace = place;
	const [x, z] = [block.origin[0] + at[0], block.origin[1] + at[2]];
	const [ex, ez] = [
		x + Math.sin(turn + 0.45) * away,
		z + Math.cos(turn + 0.45) * away,
	];
	let eye = { s, u: 0, off: Infinity };
	for (let there = s - away - 2; there <= s + away + 2; there += 0.02) {
		const p = road.at(Math.max(0, there));
		const [dx, dz] = [ex - p.x, ez - p.z];
		const [c, t] = [Math.cos(p.heading), Math.sin(p.heading)];
		const off = Math.abs(dx * c + dz * t);
		if (off < eye.off) eye = { s: there, u: dz * c - dx * t, off };
	}
	const here = road.at(eye.s);
	const ahead = road.at(eye.s + 17);
	const turned =
		Math.atan2(z - ez, x - ex) - Math.atan2(ahead.z - ez, ahead.x - ex);
	return {
		at: eye.s,
		aside: eye.u,
		high,
		look: Math.atan2(Math.sin(turned), Math.cos(turned)) * here.open,
		up:
			Math.atan2(at[1] + middle - here.y - high, Math.hypot(x - ex, z - ez)) -
			here.grade,
	};
}

const args = process.argv.slice(2);
const option = (name: string) => {
	const i = args.indexOf(`--${name}`);
	return i < 0 ? undefined : args.splice(i, 2)[1];
};
const [district, weather, time] = ["district", "weather", "time"].map(option);
const names = (args.length ? args : propNames) as readonly PropName[];
const out = evidencePath("megacity-props");
mkdirSync(out, { recursive: true });

const directory = mkdtempSync(join(tmpdir(), "megacity-look-"));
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
	await Bun.build({
		entrypoints: [join(import.meta.dir, "../../browser/megacity.fixture.ts")],
		target: "browser",
		outdir: directory,
		naming: "city.js",
	});
	const page = await browser.newPage();
	page.on("pageerror", (e) => console.error(e.message));
	await page.route("http://127.0.0.1/**", (route) => {
		const path = new URL(route.request().url()).pathname;
		if (path === "/city.js")
			return route.fulfill({ path: join(directory, "city.js") });
		const own = fileAt(directory, path);
		if (own) return route.fulfill(own);
		return route.fulfill({
			contentType: "text/html; charset=utf-8",
			body: '<body></body><script type="module" src="/city.js"></script>',
		});
	});
	await page.goto("http://127.0.0.1/");
	await page.waitForFunction(() => "city" in window);
	for (const name of names) {
		const places = district ? [district as District] : districts;
		let only: District | undefined;
		let there: ReturnType<typeof found>;
		for (const place of places) {
			there = found(name, place);
			only = place;
			if (there) break;
		}
		if (!there) {
			console.log(`${name}: nowhere`);
			continue;
		}
		const { url } = await page.evaluate((ask) => window.city.cityShot(ask), {
			...standing(name, there),
			seed: SEED,
			only,
			fov: 45,
			size: [1280, 860],
			choice: { time: time ?? "dusk", weather: weather ?? "drizzle" },
		} as CityAsked);
		writeFileSync(
			join(out, `${name}.png`),
			Buffer.from(url.split(",")[1]!, "base64"),
		);
		console.log(join(out, `${name}.png`));
	}
} finally {
	await browser.close();
	rmSync(directory, { recursive: true, force: true });
}

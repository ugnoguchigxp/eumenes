import { deckOutline, usualBridge } from "../../web/src/domains/avatar/bridge";
import { ahead } from "../../web/src/domains/avatar/space/camera";
import {
	compose,
	covers,
	eye,
	shown,
} from "../../web/src/domains/avatar/space/layout";
import { createSpaceScene } from "../../web/src/domains/avatar/space/scene";
import { createSystem, WIDE } from "../../web/src/domains/avatar/space/systems";
import { traffic } from "../../web/src/domains/avatar/space/traffic";
import { createVoyage } from "../../web/src/domains/avatar/space/voyage";

/** What one system's picture says in numbers. Levels are 0 to 255, shares are of the whole area. */
export type Sight = {
	seed: number;
	index: number;
	composition: string;
	lighting: string;
	/** The kind of its own world, or of its showpiece. */
	kind: string;
	/** Share of pixels darker than 26, and of those all but white outside the star's disc. */
	dark: number;
	white: number;
	/** All but white pixels in the star's disc, by the disc's area, and the highest level there. */
	discWhite: number;
	top: number;
	/** Whether the brighter half of the world is the one that stands towards the star. */
	agrees: boolean | null;
	/**
	 * The widest step between neighbours across the edge of a world under haze: nine tenths of
	 * the edge stay below it. The rest may have a star or a ship beside it.
	 */
	limb: number | null;
	/** How much a piece of a cloudy world that fills the area varies: standard deviation. */
	cloud: number | null;
	picture: string;
};

/** The grains of dust beside the figure: how many, and how they move. */
export type Dust = {
	count: number;
	/** Of those found again a moment later: degrees off the way out of the point ahead. */
	astray: number[];
	/** And pixels a second. */
	speeds: number[];
};

declare global {
	interface Window {
		spaceReady: () => Promise<void>;
		spaceSight: (
			seed: number,
			index: number,
			width: number,
			height: number,
		) => Sight;
		spaceDust: (
			seed: number,
			index: number,
			width: number,
			height: number,
		) => Dust;
	}
}

const canvas = document.createElement("canvas");
document.body.append(canvas);
const scene = createSpaceScene(canvas)!;
window.spaceReady = () => scene.compile();

/** A system in an area of this size, and what draws a moment of it. */
function visit(seed: number, index: number, width: number, height: number) {
	const aspect = width / height;
	canvas.width = width;
	canvas.height = height;
	scene.resize(width, height, 1);
	const system = createSystem(seed, index, aspect >= WIDE);
	const bridge = usualBridge(aspect);
	const view = bridge.camera;
	const deck = deckOutline(bridge);
	const layout = compose(seed, system, view, deck);
	const plan = traffic(seed, system, layout, view);
	const frame = {
		...createVoyage(seed, aspect >= WIDE).step(0, true),
		system,
		age: 12,
		clock: 40 + index * 60,
		jumps: index,
	};
	const copy = document.createElement("canvas");
	copy.width = width;
	copy.height = height;
	const pen = copy.getContext("2d", { willReadFrequently: true })!;
	const draw = (change: Partial<typeof frame> = {}) => {
		scene.draw({ ...frame, ...change }, view, layout, plan, bridge);
		pen.drawImage(canvas, 0, 0);
		return pen.getImageData(0, 0, width, height).data;
	};
	return { system, view, deck, layout, frame, copy, draw };
}

window.spaceDust = (seed, index, width, height) => {
	const { view, draw } = visit(seed, index, width, height);
	/** The middles of the grains: what is there while the viewer moves and not while they rest. */
	const grains = (travel: number) => {
		const rest = draw({ travel });
		const moving = draw({ travel, moving: true });
		const more = new Uint8Array(width * height);
		for (let i = 0; i < more.length; i++) {
			const level =
				0.2126 * (moving[i * 4]! - rest[i * 4]!) +
				0.7152 * (moving[i * 4 + 1]! - rest[i * 4 + 1]!) +
				0.0722 * (moving[i * 4 + 2]! - rest[i * 4 + 2]!);
			if (level > 5) more[i] = 1;
		}
		const found: [number, number][] = [];
		for (let i = 0; i < more.length; i++) {
			if (!more[i]) continue;
			const todo = [i];
			more[i] = 0;
			let [count, across, down] = [0, 0, 0];
			for (let at = todo.pop(); at !== undefined; at = todo.pop()) {
				count++;
				across += at % width;
				down += Math.floor(at / width);
				for (const row of [-width, 0, width])
					for (const step of [-1, 0, 1])
						if (more[at + row + step]) {
							more[at + row + step] = 0;
							todo.push(at + row + step);
						}
			}
			found.push([across / count, down / count]);
		}
		return found;
	};
	const beside = ([x]: [number, number]) =>
		Math.abs(x - width / 2) > width * 0.2;
	const [cx, cy] = ahead(view);
	const out = [width / 2 + (cx * height) / 2, height / 2 - (cy * height) / 2];
	/** Seconds between the two looks, and how far the viewer travels in one (voyage.ts). */
	const wait = width > height ? 0.1 : 0.2;
	const speed = 5;
	const one = grains(200);
	const other = grains(200 + speed * wait);
	const astray: number[] = [];
	const speeds: number[] = [];
	for (const from of one.filter(beside)) {
		const near = other
			.map((to) => [to[0] - from[0], to[1] - from[1]] as const)
			.sort((a, b) => Math.hypot(...a) - Math.hypot(...b))[0];
		// Farther off it is another grain, and this one is gone.
		if (!near || Math.hypot(...near) > height * 0.025) continue;
		speeds.push(Math.hypot(...near) / wait);
		// Over a shorter way the middle of a grain is not known well enough.
		if (Math.hypot(...near) < 3) continue;
		const way = [from[0] - out[0]!, from[1] - out[1]!];
		const turn = Math.atan2(near[1], near[0]) - Math.atan2(way[1]!, way[0]!);
		astray.push(
			Math.abs((Math.atan2(Math.sin(turn), Math.cos(turn)) * 180) / Math.PI),
		);
	}
	return { count: one.filter(beside).length, astray, speeds };
};

window.spaceSight = (seed, index, width, height) => {
	const { system, view, deck, layout, frame, draw } = visit(
		seed,
		index,
		width,
		height,
	);
	const pixels = draw();
	const level = (x: number, y: number) => {
		const i = (Math.round(y) * width + Math.round(x)) * 4;
		return (
			0.2126 * pixels[i]! + 0.7152 * pixels[i + 1]! + 0.0722 * pixels[i + 2]!
		);
	};
	/** A place on the screen, counted in half heights, as pixels. */
	const pixel = (at: { x: number; y: number; r: number }) => ({
		x: width / 2 + (at.x * height) / 2,
		y: height / 2 - (at.y * height) / 2,
		r: (at.r * height) / 2,
	});
	/** Open space: neither the viewer's own ship nor the slim posts at the sides. */
	const open = (x: number, y: number) =>
		x > width * 0.03 &&
		x < width * 0.97 &&
		y >= 1 &&
		y < height - 1 &&
		!covers(deck, (x * 2 - width) / height, 1 - (y * 2) / height);

	const from = eye(layout, frame);
	const star = system.showpiece ? null : shown(view, layout.sun, from);
	const sun = star && pixel(star);
	let dark = 0;
	let white = 0;
	let discWhite = 0;
	let top = 0;
	for (let y = 0; y < height; y++)
		for (let x = 0; x < width; x++) {
			const i = (y * width + x) * 4;
			if (level(x, y) < 26) dark++;
			const near = sun && Math.hypot(x - sun.x, y - sun.y) < sun.r * 1.6;
			if (near) top = Math.max(top, pixels[i]!, pixels[i + 1]!, pixels[i + 2]!);
			if (Math.min(pixels[i]!, pixels[i + 1]!, pixels[i + 2]!) < 230) continue;
			if (near) discWhite++;
			else white++;
		}

	const own = system.worlds.findIndex((world) => world.role === "main");
	const world = system.worlds[own];
	const place = world ? shown(view, layout.worlds[own]!, from) : null;
	const disc = place && pixel(place);
	let agrees: boolean | null = null;
	let limb: number | null = null;
	let cloud: number | null = null;
	const cloudy = world?.kind === "gas" || world?.kind === "haze";
	// On a small one far off the lit rim and the haze are a pixel wide.
	const small = !disc || disc.r < height * 0.15;
	if (disc && !small && disc.r < height * 0.45) {
		const at = layout.sun.at;
		const middle = layout.worlds[own]!.at;
		const towards = [at[0] - middle[0], middle[1] - at[1]] as const;
		// Lit from behind, only its rim shows the light.
		const least = system.lighting === "back" ? 0.96 : 0;
		// The half towards the star, and the other.
		const light = [0, 0];
		const count = [0, 0];
		for (let y = -1; y <= 1; y += 0.01)
			for (let x = -1; x <= 1; x += 0.01) {
				const [px, py] = [disc.x + x * disc.r, disc.y + y * disc.r];
				const out = Math.hypot(x, y);
				if (out < least || out > 1 || !open(px, py)) continue;
				const half = x * towards[0] + y * towards[1] > 0 ? 0 : 1;
				light[half]! += level(px, py);
				count[half]!++;
			}
		if (Math.min(...count) > 500)
			agrees = light[0]! / count[0]! > light[1]! / count[1]!;
	}
	if (disc && world?.kind === "haze" && !small) {
		const steps: number[] = [];
		for (let turn = 0; turn < 360; turn++) {
			const [c, s] = [
				Math.cos((turn * Math.PI) / 180),
				Math.sin((turn * Math.PI) / 180),
			];
			let step = -1;
			for (let out = disc.r * 0.97; out < disc.r * 1.05; out++) {
				const [x, y] = [disc.x + c * out, disc.y + s * out];
				if (!open(x, y) || !open(x + c, y + s)) continue;
				step = Math.max(step, Math.abs(level(x + c, y + s) - level(x, y)));
			}
			if (step >= 0) steps.push(step);
		}
		steps.sort((a, b) => a - b);
		limb = steps[Math.floor(steps.length * 0.9)] ?? null;
	}
	if (disc && cloudy && system.composition === "horizon") {
		// The most varied of the pieces that lie wholly on the world and above the ship.
		for (let y = 0; y + 256 < height * 0.62; y += 64)
			for (let x = 0; x + 256 < width; x += 64) {
				const corners = [0, 256].flatMap((a) =>
					[0, 256].map((b) => Math.hypot(x + a - disc.x, y + b - disc.y)),
				);
				if (Math.max(...corners) > disc.r * 0.97) continue;
				let sum = 0;
				let squares = 0;
				for (let b = 0; b < 256; b += 2)
					for (let a = 0; a < 256; a += 2) {
						const here = level(x + a, y + b);
						sum += here;
						squares += here * here;
					}
				const count = 128 * 128;
				cloud = Math.max(
					cloud ?? 0,
					Math.sqrt(squares / count - (sum / count) ** 2),
				);
			}
	}
	return {
		seed,
		index,
		composition: system.composition,
		lighting: system.lighting,
		kind: system.showpiece?.kind ?? world?.kind ?? "",
		dark: dark / (width * height),
		white: white / (width * height),
		discWhite: sun ? discWhite / (Math.PI * sun.r ** 2) : 0,
		top,
		agrees,
		limb,
		cloud,
		picture: canvas.toDataURL("image/jpeg", 0.92),
	};
};

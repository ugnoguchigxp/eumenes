import { expect, test } from "bun:test";
import {
	BOW,
	DECK_WIDEST,
	SEAT_TARGET,
	deckOutline,
	deckShape,
	project,
	ray,
	usualBridge,
} from "@eumenes/backdrops/testing";
import {
	PROJECTOR,
	solveBridge,
	type Bridge,
} from "@eumenes/backdrops/themes/space";
import { projectionFrame } from "../glb/flight-view";

const figure = {
	bottom: 0,
	top: 1.6,
	centerX: 0,
	width: 0.63,
	faceX: 0,
	faceY: 1.45,
};
const shapes = [
	["16:9", 1920, 1080, 0.29],
	["1:1", 900, 900, 0.34],
	["420x820", 420, 820, 0.35],
] as const;
const zooms = [0.5, 0.6, 0.75, 0.9, 1, 1.15, 1.3, 1.6, 2.6, 4, 8];
const offsets = Array.from({ length: 21 }, (_, i) => (i - 10) / 20);

function boarded(
	width: number,
	height: number,
	view: { zoom: number; x: number; y: number },
) {
	const frame = projectionFrame(view, width / height, figure);
	const horizontal = 0.5 - frame.x / frame.width;
	const feet = 0.5 + frame.y / frame.height;
	return {
		horizontal,
		feet,
		bridge: solveBridge({
			width,
			height,
			horizontal,
			feet,
			span: frame.height,
		}),
	};
}

/** How much of the picture the deck covers. */
function covered({ camera, eye, deck }: Bridge) {
	const across = 60;
	let hit = 0;
	for (let j = 0; j < across; j++)
		for (let i = 0; i < across; i++) {
			const [x, y, z] = ray(
				camera,
				(((i + 0.5) / across) * 2 - 1) * camera.aspect,
				1 - ((j + 0.5) / across) * 2,
			);
			if (y >= -1e-6) continue;
			const far = eye / -y;
			const wide = deckShape(far * z);
			if (
				far * z < BOW.end &&
				far * x > -deck.left * wide &&
				far * x < deck.right * wide
			)
				hit++;
		}
	return hit / across ** 2;
}

test.each(shapes)(
	"in a %s picture the projector stands on the deck however the figure is framed",
	(_, width, height, most) => {
		let under = 0;
		let shares = 0;
		for (const zoom of zooms)
			for (const x of offsets)
				for (const y of offsets) {
					const { bridge, horizontal, feet } = boarded(width, height, {
						zoom,
						x,
						y,
					});
					const { camera, eye, seat, deck, pad } = bridge;
					for (const wide of [deck.left, deck.right]) {
						expect(wide).toBeGreaterThanOrEqual(4.6);
						expect(wide).toBeLessThanOrEqual(DECK_WIDEST);
					}
					// The bow lies on the point everything comes from: straight ahead, in the middle.
					expect(project(camera, [0, 0, 1e6])!.x).toBe(0);
					// The cockpit shows on the other side of the hologram.
					const pilot = project(camera, [
						seat.x + Math.sin(seat.yaw) * SEAT_TARGET.ahead,
						SEAT_TARGET.height - eye,
						seat.z + Math.cos(seat.yaw) * SEAT_TARGET.ahead,
					])!;
					expect(pilot.x * (horizontal < 0.49 ? -1 : 1)).toBeLessThan(0);
					expect(!pad).toBe(feet > 1.05);
					if (++shares % 23 === 0)
						expect(covered(bridge)).toBeLessThanOrEqual(most);
					if (!pad) continue;
					// Its far side too, where the bow is already rounding off.
					const front = deckShape(pad.z + pad.radius);
					const free = Math.min(
						deck.right * front - pad.x,
						deck.left * front + pad.x,
					);
					expect(free - pad.radius).toBeGreaterThanOrEqual(0.5 - 1e-6);
					expect(pad.z).toBeGreaterThanOrEqual(5);
					expect(pad.z).toBeLessThanOrEqual(30 + 1e-6);
					const light = project(camera, [
						pad.x,
						(PROJECTOR.light / PROJECTOR.radius) * pad.radius - eye,
						pad.z,
					])!;
					expect(light.x).toBeCloseTo((2 * horizontal - 1) * camera.aspect, 9);
					// Under the soles, or nearer in the same column where the deck has no room.
					if (Math.abs(light.y - (1 - 2 * feet)) < 1e-9) under++;
					else expect(light.y).toBeLessThan(1 - 2 * feet);
				}
		expect(under).toBeGreaterThan(800);
	},
);

test("moving the framing a little moves the ship a little", () => {
	for (const [, width, height] of shapes)
		for (const zoom of [0.6, 1, 1.15])
			for (const [dx, dy] of [
				[0.01, 0],
				[0, 0.01],
			] as const)
				for (let step = -45; step < 45; step++) {
					const at = { zoom, x: dx ? step / 100 : 0, y: dy ? step / 100 : 0 };
					const before = boarded(width, height, at);
					const after = boarded(width, height, {
						zoom,
						x: at.x + dx,
						y: at.y + dy,
					});
					// The cockpit changes sides there, as the figure crosses the middle.
					if (before.horizontal < 0.49 !== after.horizontal < 0.49) continue;
					const jump = Math.max(
						Math.abs(before.bridge.deck.left - after.bridge.deck.left),
						Math.abs(before.bridge.deck.right - after.bridge.deck.right),
					);
					// Far off, near the horizon, a small step on the screen is a long way on the deck.
					const far = Math.max(
						before.bridge.pad?.z ?? 0,
						after.bridge.pad?.z ?? 0,
					);
					expect(jump).toBeLessThan(far < 25 ? 1 : 3);
				}
});

test("the ship ends in a broad, blunt bow", () => {
	// Its sides run straight, and still two thirds of its width are left two metres before the end.
	expect(deckShape(BOW.start)).toBe(1);
	expect(deckShape(BOW.end - 2)).toBeGreaterThan(0.66);
	expect(deckShape(BOW.end)).toBe(0);
	for (const [, width, height] of shapes) {
		const usual = usualBridge(width / height);
		const at = (z: number, side: number) =>
			project(usual.camera, [side * deckShape(z), -usual.eye, z])!;
		const left = at(BOW.end - 2, -usual.deck.left);
		const right = at(BOW.end - 2, usual.deck.right);
		// On the screen it is a wide end and not a point: many times wider than what is beyond it.
		const beyond = at(BOW.end - 0.001, 0).y - left.y;
		expect((right.x - left.x) / beyond).toBeGreaterThan(20);
		expect((right.x - left.x) / (2 * usual.camera.aspect)).toBeGreaterThan(
			0.15,
		);
	}
});

test("the usual framing is the one the worlds are placed for", () => {
	for (const [, width, height] of shapes) {
		const usual = usualBridge(width / height);
		const { bridge } = boarded(width, height, { zoom: 1, x: 0, y: 0 });
		expect(usual.camera.pitch).toBeCloseTo(bridge.camera.pitch, 2);
		expect(usual.eye).toBeCloseTo(bridge.eye, 1);
		const outline = deckOutline(usual);
		expect(outline.length).toBeGreaterThan(6);
		// It ends in the bow, near the middle, and opens towards the viewer.
		const top = outline.reduce((a, b) => (b[1] > a[1] ? b : a));
		expect(Math.abs(top[0])).toBeLessThan(0.1);
		expect(Math.min(...outline.map(([, y]) => y))).toBeLessThan(-0.5);
	}
});

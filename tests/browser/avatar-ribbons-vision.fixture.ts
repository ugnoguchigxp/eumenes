import {
	createRibbons,
	type AvatarVision,
	type Ribbons,
} from "../../web/src/domains/avatar";
import { createRibbonLayer } from "../../web/src/domains/avatar/ribbons/layer";
import { createRibbonMotion } from "../../web/src/domains/avatar/ribbons/motion";

type Compared = {
	/** How many values of the two pictures differ, and by how much at most. */
	changed: number;
	most: number;
};
/** How alike two pictures are (1: the same but for brightness), and with one moved by three pixels. */
type Alike = { inPlace: number; moved: number };
declare global {
	interface Window {
		/** The ribbons by themselves; every picture is of the moment asked for. */
		ribbonPictures: {
			/** Draws and keeps a picture under a name. */
			draw(name: string, vision: AvatarVision, seconds: number): void;
			compare(a: string, b: string): Compared;
			/** The share of a picture that is clear. */
			clear(name: string): number;
			/** One moment, and the same with the whole flight turned a quarter round the line of sight, turned back. */
			turned(vision: AvatarVision): Alike;
			error(): number;
		};
	}
}

const still = new URLSearchParams(location.search).has("still");
const host = document.createElement("div");
host.style.cssText = "position:fixed;inset:0";
document.body.append(host);
const ribbons: Ribbons = createRibbons(host)!;
const canvas = host.querySelector("canvas")!;
const kept = new Map<string, Uint8ClampedArray>();
const render = (seconds: number) =>
	ribbons.render(
		seconds,
		{
			expressing: false,
			speaking: false,
			phase: "neutral",
			level: 0,
			anchor: 0.5,
			still,
		},
		"rich",
	);
// Until their colours have come in.
for (let i = 0; i <= 600; i++) render(i / 24);

/** Wide and high. */
const square = 540;
const flight = document.createElement("div");
flight.style.cssText = `position:fixed;left:0;top:0;width:${square}px;height:${square}px`;
document.body.append(flight);
const layer = createRibbonLayer(flight)!;
layer.resize();
const motion = createRibbonMotion();
let moment!: ReturnType<typeof motion.step>;
for (let i = 0; i < 400; i++)
	moment = motion.step(
		1 / 24,
		{
			expressing: false,
			speaking: false,
			phase: "neutral",
			level: 0,
			anchor: 0.5,
			still: false,
		},
		"subtle",
	);
/** How bright the moment is in each place of the picture, its flight turned like this. */
function brightness(vision: AvatarVision, tilt: Float32Array) {
	layer.draw({ ...moment, tilt }, vision, true);
	const copy = new OffscreenCanvas(square, square);
	const at = copy.getContext("2d", { willReadFrequently: true })!;
	at.fillRect(0, 0, square, square);
	at.drawImage(layer.canvas, 0, 0, square, square);
	const { data } = at.getImageData(0, 0, square, square);
	return (x: number, y: number) => {
		const i = (y * square + x) * 4;
		return data[i]! + data[i + 1]! + data[i + 2]!;
	};
}
/** The correlation of what two say of the same places, but for a rim. */
function likeness(
	a: (x: number, y: number) => number,
	b: (x: number, y: number) => number,
) {
	let [n, sa, sb, saa, sbb, sab] = [0, 0, 0, 0, 0, 0];
	for (let y = 20; y < square - 20; y++)
		for (let x = 20; x < square - 20; x++) {
			const [p, q] = [a(x, y), b(x, y)];
			n++;
			sa += p;
			sb += q;
			saa += p * p;
			sbb += q * q;
			sab += p * q;
		}
	return (
		(n * sab - sa * sb) / Math.sqrt((n * saa - sa ** 2) * (n * sbb - sb ** 2))
	);
}

window.ribbonPictures = {
	draw(name, vision, seconds) {
		ribbons.vision(vision);
		render(600 / 24 + seconds);
		const copy = new OffscreenCanvas(canvas.width, canvas.height);
		const at = copy.getContext("2d", { willReadFrequently: true })!;
		at.drawImage(canvas, 0, 0);
		kept.set(name, at.getImageData(0, 0, copy.width, copy.height).data);
	},
	compare(a, b) {
		const [x, y] = [kept.get(a)!, kept.get(b)!];
		let changed = 0;
		let most = 0;
		for (let i = 0; i < x.length; i++) {
			const by = Math.abs(x[i]! - y[i]!);
			if (by) changed++;
			most = Math.max(most, by);
		}
		return { changed, most };
	},
	clear(name) {
		const picture = kept.get(name)!;
		let count = 0;
		for (let i = 3; i < picture.length; i += 4) if (!picture[i]) count++;
		return count / (picture.length / 4);
	},
	turned(vision) {
		const tilt = moment.tilt.slice();
		const quarter = tilt.slice();
		for (let c = 0; c < 9; c += 3) {
			quarter[c] = -tilt[c + 1]!;
			quarter[c + 1] = tilt[c]!;
		}
		const one = brightness(vision, tilt);
		const other = brightness(vision, quarter);
		const back = (off: number) => (x: number, y: number) =>
			other(y + off, square - 1 - x);
		return { inPlace: likeness(one, back(0)), moved: likeness(one, back(3)) };
	},
	error: () => canvas.getContext("webgl2")!.getError(),
};

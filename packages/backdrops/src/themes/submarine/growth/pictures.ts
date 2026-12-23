import { ImageLoader } from "three";
import { plantsFile } from "../../../parts/creatures/kinds";
import { inTurns } from "../turns";
import type { TuftForm } from "./kinds";

/**
 * The pictures of the soft growth, all in one file, painted in Blender as the creatures were
 * (../../../parts/creatures). Each is cut out into a layer of its own, so that none runs into its neighbour
 * in the smaller copies; its first row is the plant's foot.
 */
type Pictured = Exclude<TuftForm, "kelpFar">;
/** Where in the file each lies: its left, top, right and bottom edge, in picture elements. (A sea pen's foot is in the mud.) */
export const places: Record<
	Pictured,
	readonly [left: number, top: number, right: number, bottom: number]
> = {
	kelp: [4, 4, 393, 508],
	turf: [402, 62, 799, 252],
	blades: [815, 18, 1001, 252],
	ribbon: [430, 262, 566, 508],
	whips: [610, 282, 771, 508],
	pen: [815, 266, 927, 484],
};
/** How wide each is for its height, as it was painted. */
export const breadthOf = (form: Pictured) => {
	const [left, top, right, bottom] = places[form];
	return (right - left) / (bottom - top);
};
/** The layer each form's picture is; a kelp far off wears that of a near one. */
export const layerOf = Object.fromEntries([
	...Object.keys(places).map((form, i) => [form, i]),
	["kelpFar", 0],
]) as Record<TuftForm, number>;

const WIDTH = 256;
const HEIGHT = 512;

/** The layers one after another: each colour times its cover, or the smaller copies would take in what lies where nothing is. */
export type PictureStock = {
	data: Uint8Array;
	width: number;
	height: number;
	layers: number;
};

/** One layer a step. */
function* cut(image: HTMLImageElement): Generator<void, PictureStock> {
	const canvas = document.createElement("canvas");
	canvas.width = WIDTH;
	canvas.height = HEIGHT;
	const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
	ctx.imageSmoothingQuality = "high";
	const layers = Object.values(places);
	const row = WIDTH * 4;
	const data = new Uint8Array(row * HEIGHT * layers.length);
	for (const [layer, [left, top, right, bottom]] of layers.entries()) {
		ctx.clearRect(0, 0, WIDTH, HEIGHT);
		ctx.drawImage(
			image,
			left,
			top,
			right - left,
			bottom - top,
			0,
			0,
			WIDTH,
			HEIGHT,
		);
		const picture = ctx.getImageData(0, 0, WIDTH, HEIGHT).data;
		for (let y = 0; y < HEIGHT; y++) {
			let to = (layer * HEIGHT + HEIGHT - 1 - y) * row;
			for (let k = y * row; k < (y + 1) * row; k += 4, to += 4) {
				const cover = picture[k + 3]!;
				if (!cover) continue;
				for (let c = 0; c < 3; c++)
					data[to + c] = (picture[k + c]! * cover) / 255 + 0.5;
				data[to + 3] = cover;
			}
		}
		yield;
	}
	return { data, width: WIDTH, height: HEIGHT, layers: layers.length };
}

/** Reads them; where that fails, a warning, and none of the soft growth is drawn. */
export const readPictures = (): Promise<PictureStock | undefined> =>
	new ImageLoader()
		.loadAsync(plantsFile)
		.then((image) => inTurns(cut(image)))
		.catch(() => {
			console.warn("creature_missing: plants");
			return undefined;
		});

import {
	ClampToEdgeWrapping,
	DataTexture,
	LinearFilter,
	LinearMipmapLinearFilter,
	NoColorSpace,
	RGBAFormat,
	UnsignedByteType,
	Vector2,
	type WebGLRenderer,
} from "three";
import { cross, type V } from "../vector";
import {
	buildAlphaMipmaps,
	dilateTile,
	type FarTile,
	type MipLevel,
} from "./mipmaps";
import { blades } from "./blades";
import {
	type Blossom,
	blossomSprig,
	type Leafy,
	leafySprig,
	needlesOf,
	type Room,
	type Sprig,
	type Tufted,
	tuftedSprig,
} from "./sprigs";
export type { MipLevel };

/** A tile's picture, painted from a sprig that stands in space (./sprigs.ts), all on it in its real size. */
export type SprayPicture = (Blossom | Leafy | Tufted) & {
	/** So small, far off, that no flower or leaf is seen: how full and how light the picture is to look then. */
	far: FarTile;
};

/** What the picture on tile `tile` is painted from. */
export function sprigOn(tile: number, picture: SprayPicture, room: Room) {
	if ("umbels" in picture) return blossomSprig(room, picture, seedOf(tile));
	if ("needle" in picture) return tuftedSprig(room, picture, seedOf(tile));
	return leafySprig(room, picture, seedOf(tile));
}
const seedOf = (tile: number) => 1201 + tile * 211;

export const SIDE = 256;
export const ATLAS_COLS = 8;
export const ATLAS_ROWS = 4;
export const ATLAS_TILES = ATLAS_COLS * ATLAS_ROWS;
export const ATLAS_W = SIDE * ATLAS_COLS;
export const ATLAS_H = SIDE * ATLAS_ROWS;

const flat = ([x, y]: V): [number, number] => [x, y];
/** Of how many of its needles a tuft is drawn. */
const NEEDLES_DRAWN = 0.22;

/** A flower seen from above, a metre across: five petals, each with the notch at its tip. */
function flowerOutline() {
	const path = new Path2D();
	for (let k = 0; k < 5; k++) {
		const turn = (k / 5) * Math.PI * 2;
		const to = (x: number, y: number): [number, number] => [
			x * Math.cos(turn) - y * Math.sin(turn),
			x * Math.sin(turn) + y * Math.cos(turn),
		];
		for (const hand of [-1, 1]) {
			const edge = [to(0.16, 0.19 * hand), to(0.42, 0.27 * hand)] as const;
			path.moveTo(...to(0.02, 0));
			path.bezierCurveTo(...edge[0], ...edge[1], ...to(0.5, 0.085 * hand));
			path.lineTo(...to(0.445, 0));
		}
	}
	return path;
}

/** A leaf seen from above, its foot at 0 and its end at 1: all of it, or the half that is the darker. */
function bladeOutline({ shape, wide }: Leafy, whole: boolean) {
	const path = new Path2D();
	const { fine } = blades[shape].half;
	path.moveTo(0, 0);
	if (whole) for (const [x, y] of fine) path.lineTo(x, (y * wide) / 2);
	for (const [x, y] of [...fine].reverse()) path.lineTo(x, (-y * wide) / 2);
	path.closePath();
	return path;
}

/** Paints a sprig as it looks from the front of its card. */
function paintSprig(
	picture: SprayPicture,
	{ twigs, flowers, leaves, tufts }: Sprig,
	{ long, wide }: Room,
	shade: OffscreenCanvasRenderingContext2D,
	mask: OffscreenCanvasRenderingContext2D,
) {
	for (const context of [shade, mask]) {
		context.setTransform(1, 0, 0, 1, 0, 0);
		context.globalCompositeOperation = "source-over";
		context.fillStyle = context === shade ? "rgb(128,128,0)" : "#000";
		context.fillRect(0, 0, SIDE, SIDE);
		context.setTransform(SIDE / wide, 0, 0, -SIDE / long, SIDE / 2, SIDE);
	}
	mask.globalCompositeOperation = "lighter";
	mask.strokeStyle = "rgb(0,0,255)";
	mask.lineCap = "round";
	for (const { from, to, radius } of twigs) {
		mask.lineWidth = radius * 2;
		mask.beginPath();
		mask.moveTo(from[0], from[1]);
		mask.lineTo(to[0], to[1]);
		mask.stroke();
	}
	mask.globalCompositeOperation = "lighten";
	mask.fillStyle = "rgb(255,0,0)";
	const whole = flowerOutline();
	for (const { at, facing, turn, size, light } of flowers.sort(
		(a, b) => a.at[2] - b.at[2],
	)) {
		const aside = Math.atan2(facing[1], facing[0]);
		const tone = (k: number) => `rgb(${Math.round(light * k * 255)},128,0)`;
		const place = (
			context: OffscreenCanvasRenderingContext2D,
			x: number,
			y: number,
		) => {
			context.save();
			context.translate(x, y);
			// Seen from the side the round flower is an ellipse.
			context.rotate(aside);
			context.scale(size * Math.max(0.35, Math.abs(facing[2])), size);
			context.rotate(turn - aside);
		};
		// What lies behind it is a little in its shade.
		place(shade, at[0] + size * 0.06, at[1] - size * 0.16);
		shade.globalAlpha = 0.22;
		shade.fillStyle = "rgb(24,128,0)";
		shade.fill(whole);
		shade.restore();
		place(shade, at[0], at[1]);
		shade.fillStyle = tone(1);
		shade.fill(whole);
		shade.fillStyle = tone(0.7);
		shade.beginPath();
		shade.arc(0, 0, 0.11, 0, Math.PI * 2);
		shade.fill();
		shade.restore();
		place(mask, at[0], at[1]);
		mask.fill(whole);
		mask.restore();
	}
	if ("needle" in picture) {
		// A needle is thinner than a pixel of the picture: some are drawn for all, as much thicker.
		mask.globalCompositeOperation = "source-over";
		mask.strokeStyle = "rgb(255,0,0)";
		const many = Math.round(picture.many * NEEDLES_DRAWN);
		const thick = (picture.thick * 0.6) / NEEDLES_DRAWN;
		for (const tuft of tufts.sort((a, b) => a.at[2] - b.at[2])) {
			const needles = needlesOf(tuft, picture, many);
			const own = Math.round(tuft.due * 255);
			shade.lineWidth = thick;
			mask.lineWidth = thick;
			needles.forEach(([from, to], k) => {
				const needle = new Path2D();
				needle.moveTo(from[0], from[1]);
				needle.lineTo(to[0], to[1]);
				mask.stroke(needle);
				// Dark at its foot, deep in the tuft.
				const tone = tuft.light * (0.8 + 0.3 * ((k * 0.382) % 1)) * 255;
				const along = shade.createLinearGradient(...flat(from), ...flat(to));
				along.addColorStop(0, `rgb(${Math.round(tone * 0.5)},${own},0)`);
				along.addColorStop(0.6, `rgb(${Math.round(tone)},${own},0)`);
				shade.strokeStyle = along;
				shade.stroke(needle);
			});
		}
	}
	if (!("leaf" in picture)) return;
	const leaf = bladeOutline(picture, true);
	const half = bladeOutline(picture, false);
	for (const { at, way, facing, long: size, light, due } of leaves.sort(
		(a, b) => a.at[2] - b.at[2],
	)) {
		const side = cross(facing, way);
		const own = Math.round(due * 255);
		const tone = (k: number) =>
			`rgb(${Math.round(Math.min(1, light * k) * 255)},${own},0)`;
		const place = (
			context: OffscreenCanvasRenderingContext2D,
			x: number,
			y: number,
		) => {
			context.save();
			context.transform(
				way[0] * size,
				way[1] * size,
				side[0] * size,
				side[1] * size,
				x,
				y,
			);
		};
		place(shade, at[0] + size * 0.04, at[1] - size * 0.1);
		shade.globalAlpha = 0.2;
		shade.fillStyle = `rgb(24,${own},0)`;
		shade.fill(leaf);
		shade.restore();
		place(shade, at[0], at[1]);
		shade.fillStyle = tone(1);
		shade.fill(leaf);
		shade.fillStyle = tone(0.84);
		shade.fill(half);
		shade.restore();
		place(mask, at[0], at[1]);
		mask.fill(leaf);
		mask.restore();
	}
}

/** The painted tile's bytes: light, when it falls, twig, leaf. */
function readTile(
	shade: OffscreenCanvasRenderingContext2D,
	mask: OffscreenCanvasRenderingContext2D,
	out: Uint8Array,
) {
	const shades = shade.getImageData(0, 0, SIDE, SIDE).data;
	const masks = mask.getImageData(0, 0, SIDE, SIDE).data;
	for (let y = 0; y < SIDE; y++) {
		for (let x = 0; x < SIDE; x++) {
			const from = ((SIDE - 1 - y) * SIDE + x) * 4;
			const to = (y * SIDE + x) * 4;
			out[to] = shades[from]!;
			out[to + 1] = shades[from + 1]!;
			out[to + 2] = masks[from + 2]!;
			out[to + 3] = masks[from]!;
		}
	}
	dilateTile(out, SIDE, SIDE);
}

export type SprayKind = {
	picture: SprayPicture;
	room: Room;
	variants: number;
};

/** The picture on tile `tile`, coarser and coarser. */
export function paintSpray(
	tile: number,
	{ picture, room }: Pick<SprayKind, "picture" | "room">,
): MipLevel[] {
	const context = () =>
		new OffscreenCanvas(SIDE, SIDE).getContext("2d", {
			willReadFrequently: true,
		})!;
	const shade = context();
	const mask = context();
	paintSprig(picture, sprigOn(tile, picture, room), room, shade, mask);
	const level0 = new Uint8Array(SIDE * SIDE * 4);
	readTile(shade, mask, level0);
	return buildAlphaMipmaps(level0, SIDE, picture.far);
}

/** The one texture that all the tiles are in: each is put there once it is painted. */
export function createSprayAtlas(renderer: WebGLRenderer) {
	const texture = new DataTexture(
		null,
		ATLAS_W,
		ATLAS_H,
		RGBAFormat,
		UnsignedByteType,
	);
	texture.colorSpace = NoColorSpace;
	texture.wrapS = texture.wrapT = ClampToEdgeWrapping;
	texture.minFilter = LinearMipmapLinearFilter;
	texture.magFilter = LinearFilter;
	texture.generateMipmaps = false;
	texture.anisotropy = 4;
	// Only room is made for them: a level for each size of a tile.
	texture.mipmaps = Array.from({ length: Math.log2(SIDE) + 1 }, (_, level) => ({
		data: null,
		width: ATLAS_W >> level,
		height: ATLAS_H >> level,
	})) as unknown as DataTexture["mipmaps"];
	texture.source.dataReady = false;
	texture.needsUpdate = true;
	return {
		texture,
		put(tile: number, levels: readonly MipLevel[]) {
			const [column, row] = [tile % ATLAS_COLS, Math.floor(tile / ATLAS_COLS)];
			levels.forEach(({ data, width, height }, level) => {
				const part = new DataTexture(data, width, height);
				renderer.copyTextureToTexture(
					part,
					texture,
					null,
					new Vector2(column * width, row * height),
					0,
					level,
				);
			});
		},
		dispose: () => texture.dispose(),
	};
}

import { makeAll } from "../making";
import { asTheyLie, createPictureStack } from "../picture-stack";
import { SITES, sitesAround, type Layout, type Stock } from "./layout";
import type { MassifMaps } from "./maps";

export const rangeUniforms = ["uMassifs", "uSites", "uSiteCells"] as const;

const open = () =>
	new Worker(new URL("./mountain-worker.ts", import.meta.url), {
		type: "module",
	});

/**
 * The mountains on the graphics card, for programs holding ./glsl.ts: their pictures, one layer
 * each, sent up as they are made; and where the mountains round the eye stand, written again when
 * the eye comes into another cell. `made` gets each one's heights for the page's own use.
 */
export function createRangeTextures(
	gl: WebGL2RenderingContext,
	stock: readonly Stock[],
	anisotropy: EXT_texture_filter_anisotropic | null,
	made: (index: number, height: Float32Array) => void,
) {
	let stopMaking: (() => void) | undefined;
	const drawn = new Set<number>();
	const pictures = createPictureStack(gl, {
		side: stock[0]!.cells,
		layers: stock.length,
		wrap: gl.CLAMP_TO_EDGE,
		anisotropy,
	});
	const sites = gl.createTexture();
	gl.bindTexture(gl.TEXTURE_2D, sites);
	gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, SITES * 2, SITES);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
	/** The sites now in the texture: whose, and round which cell. */
	let shown: Layout | undefined;
	let where = "";
	let cells: readonly [number, number, number] = [0, 0, 1];

	/**
	 * Writes the sites of `layout` round `x`, `z` (counted from absolute metres `fromX`, `fromZ`),
	 * unless they are there already; whether it had to.
	 */
	function aim(
		layout: Layout,
		x: number,
		z: number,
		fromX: number,
		fromZ: number,
	) {
		const { cell } = layout;
		const key = `${fromX} ${fromZ} ${Math.floor((fromX + x) / cell)} ${Math.floor((fromZ + z) / cell)}`;
		if (layout === shown && key === where) return false;
		shown = layout;
		where = key;
		const { data, corner } = sitesAround(
			layout,
			fromX + x,
			fromZ + z,
			fromX,
			fromZ,
		);
		cells = [...corner, cell];
		gl.bindTexture(gl.TEXTURE_2D, sites);
		asTheyLie(gl);
		gl.texSubImage2D(
			gl.TEXTURE_2D,
			0,
			0,
			0,
			SITES * 2,
			SITES,
			gl.RGBA,
			gl.FLOAT,
			data,
		);
		return true;
	}
	/** Takes one of the stock, made. */
	function take(index: number, { levels, height }: MassifMaps) {
		if (gl.isContextLost()) return;
		pictures.put(index, levels);
		drawn.add(index);
		made(index, height);
	}
	return {
		aim,
		take,
		sites,
		get pictures() {
			return pictures.texture;
		},
		get cells() {
			return cells;
		},
		/** Whether every mountain in stock can be drawn. */
		get whole() {
			return drawn.size === stock.length;
		},
		/** Has the mountains made, once, off the page's thread; `done` once all are. (Or `take` each.) */
		make(done: () => void, failed: () => void) {
			if (stopMaking) return;
			let broken = false;
			const stop = makeAll<Stock, MassifMaps>(
				open,
				stock,
				(index, maps) => {
					take(index, maps);
					if (drawn.size === stock.length) done();
				},
				// (Asked for again, they are made anew.)
				() => {
					broken = true;
					stopMaking = undefined;
					failed();
				},
			);
			if (!broken) stopMaking = stop;
		},
		/**
		 * The mountains of `layout` for the program in use, on `unit` and the one after it, the eye
		 * at `x`, `z` counted from absolute metres `fromX`, `fromZ`, as the program counts its places.
		 */
		set(
			at: Partial<Record<string, WebGLUniformLocation | null>>,
			layout: Layout,
			x: number,
			z: number,
			fromX: number,
			fromZ: number,
			unit: number,
		) {
			if (!pictures.texture) return;
			gl.activeTexture(gl.TEXTURE0 + unit + 1);
			aim(layout, x, z, fromX, fromZ);
			gl.bindTexture(gl.TEXTURE_2D, sites);
			gl.activeTexture(gl.TEXTURE0 + unit);
			gl.bindTexture(gl.TEXTURE_2D_ARRAY, pictures.texture);
			gl.activeTexture(gl.TEXTURE0);
			gl.uniform1i(at.uMassifs ?? null, unit);
			gl.uniform1i(at.uSites ?? null, unit + 1);
			gl.uniform3fv(at.uSiteCells ?? null, cells);
		},
		/** Calls off the making; safe with the context lost. */
		stop() {
			stopMaking?.();
		},
		dispose() {
			pictures.dispose();
			gl.deleteTexture(sites);
		},
	};
}
export type RangeTextures = ReturnType<typeof createRangeTextures>;

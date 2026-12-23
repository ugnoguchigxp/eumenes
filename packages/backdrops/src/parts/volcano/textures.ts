import { makeAll } from "../making";
import { asTheyLie } from "../picture-stack";
import { SITES, type Layout } from "../mountains/layout";
import type { LavaOrder } from "./lava-worker";
import type { Crater } from "./crater";
import { LAVA } from "./lava";
import { firstCell } from "./stages";

export const lavaUniforms = ["uLava", "uFirstCell", "uCraters"] as const;

const open = () =>
	new Worker(new URL("./lava-worker.ts", import.meta.url), { type: "module" });

/** The volcanoes' lava on the graphics card, for programs holding ./glsl.ts: a layer each, `count` of them. */
export function createLavaTextures(
	gl: WebGL2RenderingContext,
	count: number,
	anisotropy: EXT_texture_filter_anisotropic | null,
) {
	const target = gl.TEXTURE_2D_ARRAY;
	let texture: WebGLTexture | undefined;
	let stopMaking: (() => void) | undefined;
	const drawn = new Set<number>();
	function put(layer: number, picture: Uint8Array) {
		if (gl.isContextLost()) return;
		gl.activeTexture(gl.TEXTURE0);
		if (!texture) {
			texture = gl.createTexture();
			gl.bindTexture(target, texture);
			const levels = Math.log2(LAVA) + 1;
			gl.texStorage3D(target, levels, gl.RGB8, LAVA, LAVA, count);
			for (const [name, value] of [
				[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
				[gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
				[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR],
				[gl.TEXTURE_MAG_FILTER, gl.LINEAR],
			] as const)
				gl.texParameteri(target, name, value);
			if (anisotropy)
				gl.texParameterf(target, anisotropy.TEXTURE_MAX_ANISOTROPY_EXT, 4);
		}
		gl.bindTexture(target, texture);
		asTheyLie(gl);
		gl.texSubImage3D(
			target,
			0,
			0,
			0,
			layer,
			LAVA,
			LAVA,
			1,
			gl.RGB,
			gl.UNSIGNED_BYTE,
			picture,
		);
		drawn.add(layer);
		if (drawn.size === count) gl.generateMipmap(target);
	}
	return {
		/** Whether every volcano's lava can be drawn. */
		get whole() {
			return drawn.size === count;
		},
		/** Has it made from the volcanoes' heights, off the page's thread, once. */
		make(orders: readonly LavaOrder[], done: () => void, failed: () => void) {
			if (stopMaking) return;
			let over = false;
			const stop = makeAll<LavaOrder, Uint8Array>(
				open,
				orders,
				(layer, picture) => {
					put(layer, picture);
					if (drawn.size === count) done();
				},
				// (Asked for again, it is made anew.)
				() => {
					over = true;
					stopMaking = undefined;
					failed();
				},
			);
			if (!over) stopMaking = stop;
		},
		/** For the program in use, the eye at absolute metres `x`, `z`: the lava on `unit`, and each volcano's crater. */
		set(
			at: Partial<Record<string, WebGLUniformLocation | null>>,
			{ cell }: Layout,
			craters: readonly Crater[],
			x: number,
			z: number,
			unit: number,
		) {
			gl.activeTexture(gl.TEXTURE0 + unit);
			gl.bindTexture(target, texture ?? null);
			gl.activeTexture(gl.TEXTURE0);
			gl.uniform1i(at.uLava ?? null, unit);
			// (The first of the cells the mountains are handed over in: ../mountains/layout.ts.)
			gl.uniform2i(
				at.uFirstCell ?? null,
				...firstCell(
					Math.floor(x / cell) - SITES / 2,
					Math.floor(z / cell) - SITES / 2,
				),
			);
			gl.uniform3fv(
				at.uCraters ?? null,
				craters.flatMap(({ u, v, floor }) => [u, v, floor]),
			);
		},
		/** Calls off the making; safe with the context lost. */
		stop() {
			stopMaking?.();
		},
		dispose() {
			if (texture) gl.deleteTexture(texture);
		},
	};
}

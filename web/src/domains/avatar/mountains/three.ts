import {
	DataArrayTexture,
	ExternalTexture,
	LinearFilter,
	LinearMipmapLinearFilter,
	RepeatWrapping,
	Vector3,
	type WebGLRenderer,
} from "three";
import { makeAll } from "../making";
import type { Layout, Stock } from "./layout";
import { AROUND, UP, bands } from "./skyline";
import { createRangeTextures } from "./textures";

/** Places are counted from corners this far apart, so the numbers the shaders see stay small. */
const TILE = 4096;

/**
 * The mountains for a three.js scene: `uniforms` go with ./glsl.ts into a material, whose places
 * are the scene's own plus `uRangeAt`. The pictures are sent up beside three.js, which keeps its
 * own account of what is bound: it starts afresh after each.
 */
export function createSceneRange(
	renderer: WebGLRenderer,
	stock: readonly Stock[],
	made: (index: number, height: Float32Array) => void,
) {
	const gl = renderer.getContext() as WebGL2RenderingContext;
	const range = createRangeTextures(
		gl,
		stock,
		gl.getExtension("EXT_texture_filter_anisotropic"),
		made,
	);
	renderer.resetState();
	const uniforms = {
		uMassifs: { value: null as ExternalTexture | null },
		uSites: { value: new ExternalTexture(range.sites) },
		uSiteCells: { value: new Vector3(0, 0, 1) },
		/** Where the scene's own origin lies, counted from the corner the sites are counted from. */
		uRangeAt: { value: [0, 0] },
	};
	return {
		uniforms,
		get whole() {
			return range.whole;
		},
		make(done: () => void, failed: () => void) {
			range.make(() => {
				uniforms.uMassifs.value = new ExternalTexture(range.pictures!);
				renderer.resetState();
				done();
			}, failed);
		},
		/** The mountains of `layout` round the eye, for a scene whose origin is at absolute metres `originX`, `originZ`. */
		aim(
			layout: Layout,
			eyeX: number,
			eyeZ: number,
			originX: number,
			originZ: number,
		) {
			const fromX = Math.floor(originX / TILE) * TILE;
			const fromZ = Math.floor(originZ / TILE) * TILE;
			uniforms.uRangeAt.value = [originX - fromX, originZ - fromZ];
			if (!range.aim(layout, eyeX - fromX, eyeZ - fromZ, fromX, fromZ)) return;
			uniforms.uSiteCells.value.set(...range.cells);
			renderer.resetState();
		},
		stop: range.stop,
		dispose: range.dispose,
	};
}

/** Seconds the far mountains take to come in once made. */
const COMING = 0.6;
const openSkyline = () =>
	new Worker(new URL("./skyline-worker.ts", import.meta.url), {
		type: "module",
	});

/**
 * The far mountains for a three.js sky holding ./skyline.ts. They are never waited for: the sky
 * goes without until they are made, then they come in.
 */
export function createSceneSkyline() {
	const data = new Uint8Array(AROUND * UP * 4 * bands.length);
	const texture = new DataArrayTexture(data, AROUND, UP, bands.length);
	texture.wrapS = RepeatWrapping;
	texture.magFilter = LinearFilter;
	texture.minFilter = LinearMipmapLinearFilter;
	texture.generateMipmaps = true;
	const uniforms = {
		uSkyline: { value: texture },
		uSkylineShown: { value: 0 },
		uTravel: { value: 0 },
	};
	let stop: (() => void) | undefined;
	let made = false;
	let since: number | undefined;
	return {
		uniforms,
		/** Has them made, once, off the page's thread; `done` once they can show. */
		make(done: () => void) {
			stop ??= makeAll<undefined, Uint8Array>(
				openSkyline,
				[undefined],
				(_, picture) => {
					data.set(picture);
					made = true;
					texture.needsUpdate = true;
					done();
				},
				// Without them the sky is as before they came.
				() => {},
			);
		},
		/** Before each picture, at `clock` seconds; `still`: the one picture has them in full. */
		come(clock: number, still: boolean) {
			if (!made) return;
			since ??= clock;
			uniforms.uSkylineShown.value = still
				? 1
				: Math.min(1, Math.max(0, (clock - since) / COMING));
		},
		dispose() {
			stop?.();
			texture.dispose();
		},
	};
}

/** Both, for a scene with mountains of its own on the ground and the far ones behind them. */
export function createSceneMountains(
	...of: Parameters<typeof createSceneRange>
) {
	const range = createSceneRange(...of);
	const skyline = createSceneSkyline();
	return {
		range,
		skyline,
		/** Has the ground's own made, once, off the page's thread; after them the far ones, waited for by nothing. */
		raise(done: () => void, failed: () => void) {
			range.make(() => {
				done();
				skyline.make(done);
			}, failed);
		},
		dispose() {
			range.stop();
			range.dispose();
			skyline.dispose();
		},
	};
}

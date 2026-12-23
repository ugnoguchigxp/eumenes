import { ExternalTexture, Vector2, Vector3, type WebGLRenderer } from "three";
import { TILE } from "../noise";
import { createDuneLand, type DuneLand } from "./land";
import { createDuneTextures } from "./textures";

/**
 * The sand sea for a three.js scene: `uniforms` go into a material whose shaders hold
 * `landNoiseGlsl` and `bendGlsl` (../noise.ts), `duneLandGlsl` and `sandSkinGlsl`, and count their
 * places as the scene's own plus `uDunesAt`. The pictures are sent up beside three.js, which keeps
 * its own account of what is bound: it starts afresh after each.
 * @public A part of the catalogue (docs/avatar-parts.md) that no scene here uses yet.
 */
export function createSceneDunes(renderer: WebGLRenderer) {
	const gl = renderer.getContext() as WebGL2RenderingContext;
	let land: DuneLand | undefined;
	const sands = createDuneTextures(
		gl,
		gl.getExtension("EXT_texture_filter_anisotropic"),
		(heights) => {
			land = createDuneLand(heights);
		},
	);
	renderer.resetState();
	const picture = () => ({
		value: null as ExternalTexture | null,
	});
	const uniforms = {
		uDunes: picture(),
		uSmallDunes: picture(),
		uRipples: picture(),
		uMassifs: picture(),
		uSites: picture(),
		uSiteCells: { value: new Vector3(0, 0, 1) },
		uFields: { value: new Float32Array(1) },
		uFirstField: { value: new Vector2() },
		uNoiseTile: { value: new Vector2() },
		/** Where the scene's own origin lies, counted from the corner of the tile `uNoiseTile`. */
		uDunesAt: { value: new Vector2() },
	};
	return {
		uniforms,
		/** The ground's height for the page, once it is made; places are absolute metres. */
		get land() {
			return land;
		},
		/** Has it made, once: some seconds' work, off the page's thread; `done` once it can be drawn. */
		make(done: () => void, failed: () => void) {
			sands.make(
				() => {
					for (const [name, texture] of Object.entries(sands.pictures))
						uniforms[name as keyof typeof sands.pictures].value =
							new ExternalTexture(texture!);
					done();
				},
				failed,
				() => renderer.resetState(),
			);
		},
		/** The sands round the eye, for a scene whose own places are counted from `originX`, `originZ`; all in absolute metres. */
		aim(eyeX: number, eyeZ: number, originX: number, originZ: number) {
			if (!land) return;
			const [i, j] = [Math.floor(originX / TILE), Math.floor(originZ / TILE)];
			const [fromX, fromZ] = [i * TILE, j * TILE];
			uniforms.uNoiseTile.value.set(i, j);
			uniforms.uDunesAt.value.set(originX - fromX, originZ - fromZ);
			if (!sands.aim(land.standing, eyeX - fromX, eyeZ - fromZ, fromX, fromZ))
				return;
			uniforms.uSiteCells.value.set(...sands.cells);
			uniforms.uFields.value = sands.fields!.data;
			uniforms.uFirstField.value.set(...sands.fields!.first);
			renderer.resetState();
		},
		/** Calls off the making; safe with the context lost. */
		stop: sands.stop,
		dispose() {
			sands.stop();
			sands.dispose();
			renderer.resetState();
		},
	};
}

import { ExternalTexture, type WebGLRenderer } from "three";
import type { Water } from "./kinds";
import { createWaters, waterUniforms } from "./textures";

/**
 * The shared water for a three.js scene: `uniforms(water)` for the material of each kind it draws
 * (its fragment shader holds waterGlsl), and `move` before each picture.
 */
export function createSceneWaters(renderer: WebGLRenderer) {
	const gl = renderer.getContext() as WebGL2RenderingContext;
	const waters = createWaters(
		gl,
		gl.getExtension("EXT_texture_filter_anisotropic"),
	);
	const wrapped = new Map<WebGLTexture, ExternalTexture>();
	const wrap = (texture: WebGLTexture) => {
		let own = wrapped.get(texture);
		if (!own) wrapped.set(texture, (own = new ExternalTexture(texture)));
		return own;
	};
	const kinds = new Map<
		Water,
		Record<string, { value: ExternalTexture | null }>
	>();
	const uniforms = (water: Water) => {
		let own = kinds.get(water);
		if (!own)
			kinds.set(
				water,
				(own = Object.fromEntries(
					waterUniforms.map((name) => [name, { value: null }]),
				)),
			);
		return own;
	};
	return {
		uniforms,
		/** See `move` of createWaters. */
		move(water: Water, seconds: number, away = 0) {
			if (!waters.move(water, seconds, away)) return;
			// three.js keeps its own account of what is bound: it starts afresh after each drawing here.
			renderer.resetState();
			const own = uniforms(water);
			for (const [name, texture] of Object.entries(waters.fields(water)))
				own[name]!.value = wrap(texture);
		},
		dispose: waters.dispose,
	};
}

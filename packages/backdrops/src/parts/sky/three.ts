import {
	AdditiveBlending,
	BufferAttribute,
	BufferGeometry,
	ExternalTexture,
	GLSL3,
	Matrix4,
	Points,
	RawShaderMaterial,
	Vector2,
	type Texture,
	type WebGLRenderer,
} from "three";
import { createDome, skyUniforms, skyValues, type SkyUniform } from "./dome";
import type { SkyState } from "./lamps";
import {
	landStars,
	starFragment,
	starsSeen,
	starValues,
	starVertex,
} from "./stars";

/**
 * The shared sky for a three.js scene: `uniforms` for the shader that draws it (skyGlsl), and
 * `map` for all that takes its colour (skyMapGlsl). `update` comes before each picture.
 */
export function createSceneSky(renderer: WebGLRenderer) {
	const dome = createDome(renderer.getContext() as WebGL2RenderingContext);
	// three.js keeps its own account of what is bound: it starts afresh after each drawing here.
	renderer.resetState();
	const uniforms = Object.fromEntries(
		skyUniforms.map((name) => [name, { value: [0, 0, 0, 0] as unknown }]),
	) as Record<SkyUniform, { value: unknown }>;
	uniforms.uDome.value = new ExternalTexture(dome.dome);
	return {
		uniforms,
		map: { uSkyMap: { value: new ExternalTexture(dome.map) as Texture } },
		update(state: SkyState) {
			if (dome.update(state)) renderer.resetState();
			for (const [name, value] of Object.entries(skyValues(state)))
				uniforms[name as SkyUniform].value = value;
		},
		dispose: dome.dispose,
	};
}
export type SceneSky = ReturnType<typeof createSceneSky>;

/**
 * The stars over the land for a three.js scene: `mesh` goes into it and is drawn after the sky.
 * `open` and its uniforms: see starVertex.
 */
export function createSceneStars(
	open?: string,
	uniforms: Record<string, { value: unknown }> = {},
) {
	const field = landStars();
	const geometry = new BufferGeometry();
	geometry.setAttribute("towards", new BufferAttribute(field.towards, 3));
	geometry.setAttribute("look", new BufferAttribute(field.look, 4));
	const look = new Matrix4();
	const size = { value: 1 };
	const own = {
		uStarLook: { value: look },
		uStarSky: { value: [0, 0, 0, 0] },
		uStarMoon: { value: [0, -1, 0] },
		uStarSize: size,
	};
	const material = new RawShaderMaterial({
		glslVersion: GLSL3,
		uniforms: { ...uniforms, ...own },
		vertexShader: starVertex(open),
		fragmentShader: starFragment(),
		blending: AdditiveBlending,
		premultipliedAlpha: true,
		depthWrite: false,
	});
	const mesh = new Points(geometry, material);
	mesh.frustumCulled = false;
	mesh.renderOrder = 11;
	const drawing = new Vector2();
	mesh.onBeforeRender = (renderer, _scene, camera) => {
		look.copy(camera.matrixWorldInverse).setPosition(0, 0, 0);
		look.premultiply(camera.projectionMatrix);
		const into = renderer.getRenderTarget();
		size.value =
			(into?.height ?? renderer.getDrawingBufferSize(drawing).y) / 1080;
	};
	return {
		mesh,
		/** Sets them for a sky; `still`: they do not twinkle. */
		update(state: SkyState, seconds: number, still: boolean) {
			const count = starsSeen(state);
			mesh.visible = count > 0;
			geometry.setDrawRange(0, count);
			const { uStarSky, uStarMoon } = starValues(state, seconds, still);
			own.uStarSky.value = uStarSky;
			own.uStarMoon.value = uStarMoon;
		},
		dispose() {
			geometry.dispose();
			material.dispose();
		},
	};
}

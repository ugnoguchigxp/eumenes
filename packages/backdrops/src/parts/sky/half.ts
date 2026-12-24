import {
	HalfFloatType,
	LinearFilter,
	Mesh,
	OrthographicCamera,
	PlaneGeometry,
	Scene,
	ShaderMaterial,
	Vector2,
	WebGLRenderTarget,
	type WebGLRenderer,
} from "three";
import { createSkyClouds, type CloudSea, type SkyView } from "../clouds/sky";
import { createSceneStars, type SceneSky } from "./three";

const displayVertex = /* glsl */ `
void main() {
	gl_Position = vec4(position.xy, 0.9999, 1.0);
}
`;

const displayFragment = /* glsl */ `
uniform sampler2D uSky;
uniform vec2 uSize;
void main() {
	gl_FragColor = vec4(texture2D(uSky, gl_FragCoord.xy / uSize).rgb, 1.0);
}
`;

/** Stars shine only between the clouds and over the far mountains: as much as the sky's alpha says there. */
const open = /* glsl */ `
uniform sampler2D uSky;
float skyOpen(vec3 d, vec2 at) {
	return textureLod(uSky, at, 0.0).a;
}
`;

/**
 * The sky (shared with the walk), worked out at half the picture's width and height and drawn
 * from that: its glow and the far ridges are soft. Its clouds are the flight's (../clouds), drawn
 * first, smaller still. `material` draws the sky over a quad covering the picture, the clouds in
 * its `uClouds`. Its colours and discs are `heaven`'s, and its stars every scene's (../sky).
 * `meshes` go into the scene; `render` comes before each picture, once the sky's values are set.
 */
export function createHalfSky(
	renderer: WebGLRenderer,
	heaven: SceneSky,
	material: ShaderMaterial,
) {
	const clouds = createSkyClouds(renderer);
	material.uniforms.uClouds = { value: clouds.texture };
	Object.assign(material.uniforms, heaven.uniforms);
	material.depthTest = false;
	material.depthWrite = false;
	const target = new WebGLRenderTarget(1, 1, {
		type: HalfFloatType,
		minFilter: LinearFilter,
		magFilter: LinearFilter,
		depthBuffer: false,
	});
	const quad = new PlaneGeometry(2, 2);
	const own = new Scene();
	const sky = new Mesh(quad, material);
	sky.frustumCulled = false;
	own.add(sky);
	const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
	const drawing = new Vector2();
	const display = new ShaderMaterial({
		uniforms: {
			uSky: { value: target.texture },
			uSize: { value: new Vector2(1, 1) },
		},
		vertexShader: displayVertex,
		fragmentShader: displayFragment,
		depthWrite: false,
	});
	const mesh = new Mesh(quad, display);
	mesh.frustumCulled = false;
	// After everything opaque, on the far plane: the pixels the ground and the trees cover never
	// read the sky.
	mesh.renderOrder = 10;
	mesh.onBeforeRender = (r) => {
		const into = r.getRenderTarget();
		if (into) display.uniforms.uSize!.value.set(into.width, into.height);
		else r.getDrawingBufferSize(display.uniforms.uSize!.value);
	};
	const stars = createSceneStars(open, { uSky: { value: target.texture } });
	return {
		meshes: [mesh, stars.mesh],
		/** The sky as last drawn for the whole picture, for what mirrors it. */
		picture: target.texture,
		/** The sea of clouds last drawn, for `cloudsDrawn` (../clouds/sky.ts). */
		cloudSea: clouds.sea,
		renderSea(view: SkyView, sea: CloudSea) {
			renderer.getDrawingBufferSize(drawing);
			clouds.renderSea(view, drawing.x, drawing.y, sea);
		},
		render(view: SkyView) {
			heaven.update(view.light.sky);
			stars.update(view.light.sky, view.clock, view.still);
			renderer.getDrawingBufferSize(drawing);
			clouds.render(view, drawing.x, drawing.y);
			const w = Math.max(1, Math.ceil(drawing.x / 2));
			const h = Math.max(1, Math.ceil(drawing.y / 2));
			if (target.width !== w || target.height !== h) target.setSize(w, h);
			const previous = renderer.getRenderTarget();
			renderer.setRenderTarget(target);
			renderer.render(own, camera);
			renderer.setRenderTarget(previous);
		},
		dispose() {
			clouds.dispose();
			target.dispose();
			quad.dispose();
			material.dispose();
			display.dispose();
			stars.dispose();
			heaven.dispose();
		},
	};
}

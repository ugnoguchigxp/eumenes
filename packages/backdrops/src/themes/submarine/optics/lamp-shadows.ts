import {
	DepthFormat,
	DepthTexture,
	LessEqualCompare,
	LinearFilter,
	Matrix4,
	PerspectiveCamera,
	RedFormat,
	UnsignedIntType,
	Vector3,
	WebGLRenderTarget,
	type Scene,
	type WebGLRenderer,
} from "three";

/** Texels along a side of the map; the lamp's cone is 55 degrees to either side. */
const SIZE = 1024;
const NEAR = 0.6;
const FAR = 60;
/** What of the lamp's light still comes into its shadows, off the water. */
const LEFT = 0.06;

/**
 * `lampShadowAt(world, n, toLamp, far)`: how much of the first lamp's light comes to a place, 1 all
 * of it, `far` metres from the lamp in the direction `toLamp`.
 */
export const lampShadowGlsl = /* glsl */ `
uniform highp sampler2DShadow uLampMap;
uniform mat4 uLampMatrix;
uniform float uLampShadow;
float lampShadowAt(vec3 world, vec3 n, vec3 toLamp, float far) {
	if (uLampShadow < 0.01) return 1.0;
	// Lifted off itself by a texel's width there, more where the light only grazes it.
	float texel = far * ${((2 * Math.tan((55 * Math.PI) / 180)) / SIZE).toFixed(6)};
	vec4 at = uLampMatrix * vec4(world + (n * (2.5 - 1.5 * max(dot(n, toLamp), 0.0)) + toLamp) * texel * 1.5, 1.0);
	if (at.w <= 0.0) return 1.0;
	vec3 q = at.xyz / at.w * 0.5 + 0.5;
	if (any(lessThan(q, vec3(0.0))) || any(greaterThan(q, vec3(1.0)))) return 1.0;
	// Four samples, each blended from four texels by the hardware: an edge some five texels wide.
	const float o = ${(1.25 / SIZE).toFixed(6)};
	float open = texture(uLampMap, q + vec3(-o, -o * 0.4, 0.0)) + texture(uLampMap, q + vec3(o * 0.4, -o, 0.0))
		+ texture(uLampMap, q + vec3(o, o * 0.4, 0.0)) + texture(uLampMap, q + vec3(-o * 0.4, o, 0.0));
	return 1.0 - uLampShadow * ${(1 - LEFT).toFixed(2)} * (1.0 - open * 0.25);
}
`;

/** The shadows of the craft's main lamp: what it sees, drawn each picture from where it stands. */
export function createLampShadows(renderer: WebGLRenderer) {
	const depthTexture = new DepthTexture(SIZE, SIZE);
	depthTexture.format = DepthFormat;
	depthTexture.type = UnsignedIntType;
	depthTexture.compareFunction = LessEqualCompare;
	depthTexture.minFilter = LinearFilter;
	depthTexture.magFilter = LinearFilter;
	const target = new WebGLRenderTarget(SIZE, SIZE, {
		depthTexture,
		depthBuffer: true,
		stencilBuffer: false,
		format: RedFormat,
	});
	// Every program that asks for the map is given one, drawn into or not.
	renderer.initRenderTarget(target);
	const camera = new PerspectiveCamera(110, 1, NEAR, FAR);
	const look = new Vector3();
	const uniforms = {
		uLampMap: { value: depthTexture },
		uLampMatrix: { value: new Matrix4() },
		uLampShadow: { value: 0 },
	};
	return {
		uniforms,
		/** Draws `casters` as the lamp at `at` sees them along `aim`; `on`: how dark its shadows are, 0 none to 1. */
		draw(casters: Scene, at: Vector3, aim: Vector3, on: number) {
			uniforms.uLampShadow.value = on;
			if (on < 0.01) return;
			camera.position.copy(at);
			camera.up.set(0, Math.abs(aim.y) > 0.95 ? 0 : 1, 0);
			if (!camera.up.y) camera.up.set(1, 0, 0);
			camera.lookAt(look.copy(at).add(aim));
			camera.updateMatrixWorld();
			const before = renderer.getRenderTarget();
			const { autoClear } = renderer;
			renderer.autoClear = true;
			renderer.setRenderTarget(target);
			renderer.render(casters, camera);
			renderer.setRenderTarget(before);
			renderer.autoClear = autoClear;
			uniforms.uLampMatrix.value.multiplyMatrices(
				camera.projectionMatrix,
				camera.matrixWorldInverse,
			);
		},
		dispose() {
			target.dispose();
			depthTexture.dispose();
		},
	};
}

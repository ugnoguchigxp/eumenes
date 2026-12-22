import {
	DepthFormat,
	DepthTexture,
	LessEqualCompare,
	LinearFilter,
	Matrix4,
	OrthographicCamera,
	RedFormat,
	Scene,
	UnsignedIntType,
	Vector3,
	WebGLRenderTarget,
	type WebGLRenderer,
} from "three";
import type { Atmosphere } from "./climate/atmosphere";

/** A square of land seen from the sun: how the map lies, and how its shadows' edges look. */
export type ShadowMap = {
	/** Texels along a side. */
	size: number;
	/** Metres from the middle to a side. */
	half: number;
	/** Metres from the sun's camera to the middle, and as far as it sees. */
	away: number;
	far: number;
	/** The sun is a disc, not a point: metres from the middle of a shadow's edge to its end. */
	soft: number;
	/** Metres a surface is lifted off itself, so that it does not shade itself. */
	lift: number;
	bias: number;
};

const NEAR = 1;
/**
 * Metres between the points the map's texels are counted from. The sun turns the map as it goes:
 * counted from kilometres off, the texels would sweep over the ground with it.
 */
const POSTS = 64;
const f = (n: number) => n.toFixed(6);

/** Points spread evenly over a disc of radius 1. */
function disc(count: number) {
	return Array.from({ length: count }, (_, i) => {
		const r = Math.sqrt((i + 0.5) / count);
		const a = i * Math.PI * (3 - Math.sqrt(5));
		return `vec2(${f(r * Math.cos(a))}, ${f(r * Math.sin(a))})`;
	}).join(", ");
}

/**
 * `shadowAt(place, normal)`: how much of the sun's disc is hidden there, 0 to 1. Needs `uSunDir`.
 *
 * The samples lie evenly over the disc, each blended by the hardware from the four texels round it,
 * so an edge is a smooth slope: no noise, no steps. Where a pixel covers more of the land than the
 * disc (a road going away, seen nearly edge on) they spread over all it covers, or the shadows there
 * would break up and flicker.
 */
export const shadowGlsl = (map: ShadowMap, samples = 16) => /* glsl */ `
uniform highp sampler2DShadow uShadowMap;
uniform mat4 uShadowMatrix;
uniform float uShadowStrength;
const vec2 sunDisc[${samples}] = vec2[${samples}](${disc(samples)});
float shadowAt(vec3 worldPos, vec3 n) {
	// (Before any branch: what the pixel covers comes from its neighbours.)
	vec3 at = (uShadowMatrix * vec4(worldPos, 1.0)).xyz * 0.5 + 0.5;
	vec2 dx = dFdx(at.xy);
	vec2 dy = dFdy(at.xy);
	if (uShadowStrength <= 0.01) return 0.0;
	float edge = min(min(at.x, 1.0 - at.x), min(at.y, 1.0 - at.y));
	if (edge <= 0.0 || at.z >= 1.0 || at.z <= 0.0) return 0.0;
	float ndl = max(dot(n, uSunDir), 0.0);
	vec3 lie = mat3(uShadowMatrix) * n;
	at += lie * ${f(map.lift * 0.5)} * (1.0 + 1.25 * (1.0 - ndl));
	at.z -= ${f(map.bias / (map.far - NEAR))} * (1.0 + 2.0 * (1.0 - ndl));
	// The surface goes on under the other samples: how its depth changes across the map.
	vec2 slope = lie.xy * ${f((2 * map.half * map.half) / (map.far - NEAR))} / max(ndl, 0.12);
	// The disc and the pixel's own area together: an ellipse, by its long and short half axes.
	const float disc = ${f(map.soft / (2 * map.half))};
	float xx = disc * disc + (dx.x * dx.x + dy.x * dy.x) / 3.0;
	float yy = disc * disc + (dx.y * dx.y + dy.y * dy.y) / 3.0;
	float xy = (dx.x * dx.y + dy.x * dy.y) / 3.0;
	float middle = (xx + yy) * 0.5;
	float apart = (xx - yy) * 0.5;
	float root = sqrt(apart * apart + xy * xy);
	float turn = 0.5 * atan(xy, apart + 1e-12);
	vec2 along = vec2(cos(turn), sin(turn));
	vec2 across = vec2(-along.y, along.x) * min(sqrt(max(middle - root, disc * disc)), disc * 12.0);
	along *= min(sqrt(middle + root), disc * 12.0);
	float open = 0.0;
	for (int i = 0; i < ${samples}; i++) {
		vec2 off = along * sunDisc[i].x + across * sunDisc[i].y;
		open += texture(uShadowMap, vec3(at.xy + off, at.z + dot(off, slope)));
	}
	return (1.0 - open * ${f(1 / samples)}) * smoothstep(0.0, 0.12, edge);
}
`;

function smoothstep(a: number, b: number, x: number) {
	const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
	return t * t * (3 - 2 * t);
}

/** The land's depths as the sun sees them; null where it cannot be drawn. */
function depthTarget(renderer: WebGLRenderer, size: number) {
	if (!renderer.capabilities.isWebGL2) return null;
	const depthTexture = new DepthTexture(size, size);
	depthTexture.format = DepthFormat;
	depthTexture.type = UnsignedIntType;
	depthTexture.compareFunction = LessEqualCompare;
	depthTexture.minFilter = LinearFilter;
	depthTexture.magFilter = LinearFilter;
	depthTexture.generateMipmaps = false;
	const target = new WebGLRenderTarget(size, size, {
		depthTexture,
		depthBuffer: true,
		stencilBuffer: false,
		// (Only the depths are looked at.)
		format: RedFormat,
	});
	let complete = false;
	try {
		const gl = renderer.getContext();
		const before = renderer.getRenderTarget();
		renderer.setRenderTarget(target);
		complete =
			gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
		renderer.setRenderTarget(before);
	} catch {
		// Without the map there are no shadows, and the rest is drawn as ever.
	}
	if (complete) return { target, depthTexture };
	target.dispose();
	depthTexture.dispose();
	return null;
}

/** How far to move `at` along one of the map's axes, for it to fall on a corner of the texels. */
const toTexel = (at: Vector3, axis: Vector3, texel: number) => {
	const along = at.dot(axis);
	return Math.round(along / texel) * texel - along;
};

/**
 * The sun's shadows over the land near the eye: a map drawn each frame from the sun's side, that
 * `shadowGlsl` looks things up in. The scene puts what casts shadows into `casters`. Nothing is
 * drawn at night or under thick cloud.
 */
export function createSunShadows(
	renderer: WebGLRenderer,
	shared: Record<string, { value: unknown }>,
	map: ShadowMap,
) {
	const made = depthTarget(renderer, map.size);
	const casters = new Scene();
	const { half, away, far } = map;
	const camera = new OrthographicCamera(-half, half, half, -half, NEAR, far);
	const texel = (half * 2) / map.size;
	const sun = new Vector3();
	const middle = new Vector3();
	const place = new Vector3();
	const nearest = new Vector3();
	const right = new Vector3();
	const up = new Vector3();
	shared.uShadowMap!.value = made?.depthTexture ?? null;
	return {
		casters,
		/**
		 * Turns the map to the sun over `focus`. Places are counted from `origin`, a place in the land.
		 * Returns whether there are shadows to draw.
		 */
		aim(light: Atmosphere, focus: Vector3, origin: Vector3) {
			const clarity = Math.max(0, 1 - light.cloud * 0.82);
			const strength =
				clarity * (1 - light.night) * smoothstep(0.03, 0.11, light.sun[1]);
			const shown = made !== null && strength >= 0.03;
			shared.uShadowStrength!.value = shown ? strength : 0;
			if (!shown) return false;
			sun.set(...light.sun).normalize();
			const overhead = Math.abs(sun.y) > 0.96;
			camera.up.set(0, overhead ? 0 : 1, overhead ? 1 : 0);
			camera.position.copy(sun);
			camera.lookAt(0, 0, 0);
			camera.updateMatrixWorld();
			right.setFromMatrixColumn(camera.matrixWorld, 0);
			up.setFromMatrixColumn(camera.matrixWorld, 1);
			// Its texels stay where they are on the ground as the eye goes on, or the shadows' edges
			// would crawl: so they are counted from a place in the land, not from the eye.
			place.copy(focus).add(origin);
			nearest.copy(place).divideScalar(POSTS).round().multiplyScalar(POSTS);
			place.sub(nearest);
			middle
				.copy(focus)
				.addScaledVector(right, toTexel(place, right, texel))
				.addScaledVector(up, toTexel(place, up, texel));
			camera.position.copy(middle).addScaledVector(sun, away);
			camera.updateMatrixWorld();
			return true;
		},
		/** Draws the casters into the map. */
		draw() {
			if (!made) return;
			const before = renderer.getRenderTarget();
			const autoClear = renderer.autoClear;
			renderer.autoClear = true;
			renderer.setRenderTarget(made.target);
			renderer.render(casters, camera);
			renderer.setRenderTarget(before);
			renderer.autoClear = autoClear;
			(shared.uShadowMatrix!.value as Matrix4).multiplyMatrices(
				camera.projectionMatrix,
				camera.matrixWorldInverse,
			);
		},
		dispose() {
			casters.clear();
			made?.target.dispose();
			made?.depthTexture.dispose();
		},
	};
}

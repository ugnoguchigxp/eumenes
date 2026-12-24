import {
	BufferGeometry,
	Float32BufferAttribute,
	HalfFloatType,
	LinearFilter,
	Mesh,
	NoBlending,
	OrthographicCamera,
	RGBAFormat,
	Scene,
	ShaderMaterial,
	UnsignedByteType,
	Vector2,
	Vector3,
	Vector4,
	WebGLRenderTarget,
	type WebGLRenderer,
} from "three";
import type { Look, Vision } from "./vision/kinds";
import { visionBloom } from "./vision/picture";
import { createVisionPass, depthOf, type VisionView } from "./vision/three";

export type BackdropPostOptions = {
	bloomStrength: number;
	bloomThreshold: number;
	/** Where the picture is seen from: with it, a vision can paint it anew (./vision). */
	view?: VisionView;
	/** Nothing moves: a newly chosen vision shows at once. */
	still?: boolean;
};

/** How bright lights end up, and how far they bleed: a theme's own, the same for all its pictures. */
export type Finish = {
	/** From here on brightness is pressed together, ever nearer to `peak`. */
	knee: number;
	peak: number;
	/** How often the glow's picture is halved: each time it reaches twice as far. */
	halvings: number;
	/** How strong the glow is, next to what the weather asks for. */
	glow: number;
	/** Glow about as faint as this is halved, fainter glow all but gone: it stays round the lights, and the dark dark. */
	veil: number;
	/** Where one thing meets another it is dark: under ledges, in corners, round what stands on the ground; not in a vision. */
	shade?: Shade;
};
export type Shade = {
	/** 0 to 1. */
	strength: number;
	/** Metres that it reaches out from where they meet. */
	wide: number;
	/** Metres from the eye after which it has thinned to a third. */
	reach: number;
	/** Each of the turns it is drawn with counts as much as the others: no weave is left on large pale faces. */
	even?: boolean;
};
const calm: Finish = { knee: 0.58, peak: 0.91, halvings: 2, glow: 1, veil: 0 };
/** Paper stays as white as it is: pressed together like light it would be grey. */
const printed: Finish = { ...calm, knee: 1, peak: 1 };

const quadVertex = /* glsl */ `
varying vec2 vUv;
void main() {
	vUv = uv;
	gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const downsampleFragment = /* glsl */ `
uniform sampler2D uSource;
uniform vec2 uTexel;
uniform float uThreshold;
uniform float uPrefilter;
varying vec2 vUv;

vec3 pickBright(vec3 c) {
	if (uPrefilter < 0.5) return c;
	float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
	float knee = 0.12;
	float soft = clamp(lum - uThreshold + knee, 0.0, 2.0 * knee);
	float contrib = max(lum - uThreshold, 0.0) + (soft * soft) / (4.0 * knee);
	return c * (contrib / max(lum, 1e-4));
}

float karisWeight(vec3 c) {
	return 1.0 / (1.0 + dot(c, vec3(0.2126, 0.7152, 0.0722)));
}

void main() {
	vec3 a = pickBright(texture2D(uSource, vUv + vec2(-1.0, -1.0) * uTexel).rgb);
	vec3 b = pickBright(texture2D(uSource, vUv + vec2( 1.0, -1.0) * uTexel).rgb);
	vec3 c = pickBright(texture2D(uSource, vUv + vec2(-1.0,  1.0) * uTexel).rgb);
	vec3 d = pickBright(texture2D(uSource, vUv + vec2( 1.0,  1.0) * uTexel).rgb);
	vec3 center = pickBright(texture2D(uSource, vUv).rgb);
	vec3 sum;
	if (uPrefilter >= 0.5) {
		float wc = 0.5 * karisWeight(center);
		float wa = 0.125 * karisWeight(a);
		float wb = 0.125 * karisWeight(b);
		float wcc = 0.125 * karisWeight(c);
		float wd = 0.125 * karisWeight(d);
		float total = max(wc + wa + wb + wcc + wd, 1e-4);
		sum = (center * wc + a * wa + b * wb + c * wcc + d * wd) / total;
	} else {
		sum = center * 0.5 + (a + b + c + d) * 0.125;
	}
	gl_FragColor = vec4(max(sum, vec3(0.0)), 1.0);
}
`;

const upsampleFragment = /* glsl */ `
uniform sampler2D uLow;
uniform sampler2D uHigh;
uniform vec2 uTexel;
varying vec2 vUv;

void main() {
	vec3 sum = vec3(0.0);
	sum += texture2D(uLow, vUv + vec2(-2.0,  0.0) * uTexel).rgb;
	sum += texture2D(uLow, vUv + vec2(-1.0,  1.0) * uTexel).rgb * 2.0;
	sum += texture2D(uLow, vUv + vec2( 0.0,  2.0) * uTexel).rgb;
	sum += texture2D(uLow, vUv + vec2( 1.0,  1.0) * uTexel).rgb * 2.0;
	sum += texture2D(uLow, vUv + vec2( 2.0,  0.0) * uTexel).rgb;
	sum += texture2D(uLow, vUv + vec2( 1.0, -1.0) * uTexel).rgb * 2.0;
	sum += texture2D(uLow, vUv + vec2( 0.0, -2.0) * uTexel).rgb;
	sum += texture2D(uLow, vUv + vec2(-1.0, -1.0) * uTexel).rgb * 2.0;
	vec3 wide = sum * (1.0 / 12.0);
	vec3 tight = texture2D(uHigh, vUv).rgb;
	gl_FragColor = vec4(mix(tight, wide, 0.5), 1.0);
}
`;

/**
 * How much each place sees of what is round it, from the picture's depth alone. One over the distance
 * is even over any flat face, so of two places on either side the mean is what a flat face would have
 * here: how far the place lies behind it is how deep in a corner it is.
 */
const shadeFragment = /* glsl */ `
uniform highp sampler2D uDepth;
/** The camera's nearest and farthest. */
uniform vec2 uRange;
/** Its strength, its metres and its reach, and the picture's heights to a metre a metre away. */
uniform vec4 uShade;
/** The picture's height to its width. */
uniform float uAspect;
varying vec2 vUv;
const int PAIRS = 6;
float nearness(vec2 uv) {
	return (uRange.y - texture2D(uDepth, uv).r * (uRange.y - uRange.x)) / (uRange.x * uRange.y);
}
void main() {
	float k = nearness(vUv);
	float dist = 1.0 / max(k, 1e-5);
	float much = uShade.x * exp(-dist / uShade.z);
	if (much < 0.02) {
		gl_FragColor = vec4(1.0);
		return;
	}
	ivec2 g = ivec2(gl_FragCoord.xy) & 3;
	// (Sixteen turns, no two alike among four by four.)
	float turn = float(((g.x * 5 + g.y * 3) & 3) * 4 + ((g.x + g.y * 2 + (g.y >> 1)) & 3)) / 16.0;
	float wide = min(uShade.y * uShade.w * k, 0.12);
	float hidden = 0.0;
	for (int i = 0; i < PAIRS; i++) {
		float share = (float(i) + 0.35 + 0.65 * turn) / float(PAIRS);
		float a = (float(i) * 0.618 + turn) * 3.14159;
		vec2 o = vec2(cos(a) * uAspect, sin(a)) * wide * share;
		float back = (0.5 * (nearness(vUv + o) + nearness(vUv - o)) - k) * dist * dist;
		float deep = back / (wide * share / (uShade.w * k));
		// What stands far before a place throws no shade on it.
		hidden += smoothstep(0.015, 0.42, deep) * (1.0 - smoothstep(1.2, 3.0, deep));
	}
	gl_FragColor = vec4(vec3(1.0 - much * min(1.35 * hidden / float(PAIRS), 1.0)), 1.0);
}
`;

const compositeFragment = /* glsl */ `
uniform sampler2D uScene;
uniform sampler2D uBloom;
uniform float uBloomStrength;
/** Finish: its knee, its peak and its veil. */
uniform vec3 uTone;
varying vec2 vUv;
#ifdef SHADE
/** How much of its surroundings each place sees (shadeFragment), at half the size. */
uniform sampler2D uShade;
uniform vec2 uShadeTexel;
#endif

vec3 filmTone(vec3 x) {
	float knee = uTone.x;
	float span = uTone.y - knee;
	float m = max(max(x.r, x.g), x.b);
	vec3 c = x;
	if (m > knee) {
		float over = m - knee;
		float compressed = knee + span * (over / (over + span));
		c = x * (compressed / max(m, 1e-4));
	}
	float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
	float desat = smoothstep(0.72, 0.90, lum) * 0.22;
	return mix(c, vec3(lum), desat);
}

float ign(vec2 p) {
	return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}

void main() {
	vec3 base = texture2D(uScene, vUv).rgb;
#ifdef SHADE
	// (Four by four of its elements together hold every one of its turns.)
#ifdef EVEN
	vec2 meet = floor(vUv / uShadeTexel + 0.5) * uShadeTexel;
#else
	vec2 meet = vUv;
#endif
	vec4 off = vec4(-1.0, -1.0, 1.0, 1.0) * uShadeTexel.xyxy;
	float open_ = 0.25 * (texture2D(uShade, meet + off.xy).r + texture2D(uShade, meet + off.zy).r + texture2D(uShade, meet + off.xw).r + texture2D(uShade, meet + off.zw).r);
	// What shines by itself stays as it is.
	base *= mix(open_, 1.0, smoothstep(0.5, 1.1, max(max(base.r, base.g), base.b)));
#endif
	vec3 bloom = uBloomStrength > 0.004 ? texture2D(uBloom, vUv).rgb : vec3(0.0);
	if (uTone.z > 0.0) {
		float m = max(max(bloom.r, bloom.g), bloom.b);
		bloom *= m / (m + uTone.z);
	}
	vec3 col = filmTone(max(base + bloom * uBloomStrength, vec3(0.0)));
	// Purely spatial dither keeps reduced-motion frames byte-identical.
	col += (ign(gl_FragCoord.xy) - 0.5) / 255.0;
#ifdef OVER
	// A glow goes on past what is there: it hides as much of what is behind as it is bright.
	float there = max(texture2D(uScene, vUv).a, max(col.r, max(col.g, col.b)));
#else
	float there = 1.0;
#endif
	gl_FragColor = vec4(clamp(col, 0.0, min(uTone.y + 0.04, 1.0)), there);
}
`;

function fullscreenQuad() {
	const geometry = new BufferGeometry();
	geometry.setAttribute(
		"position",
		new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3),
	);
	geometry.setAttribute(
		"uv",
		new Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2),
	);
	return geometry;
}

function makeTarget(
	w: number,
	h: number,
	halfFloat: boolean,
	samples: number,
	depthBuffer: boolean,
) {
	return new WebGLRenderTarget(Math.max(1, w), Math.max(1, h), {
		type: halfFloat ? HalfFloatType : UnsignedByteType,
		format: RGBAFormat,
		minFilter: LinearFilter,
		magFilter: LinearFilter,
		depthBuffer,
		stencilBuffer: false,
		samples,
	});
}

function isTargetComplete(renderer: WebGLRenderer, target: WebGLRenderTarget) {
	try {
		const gl = renderer.getContext();
		const prev = renderer.getRenderTarget();
		renderer.setRenderTarget(target);
		const ok =
			gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
		renderer.setRenderTarget(prev);
		return ok;
	} catch {
		return false;
	}
}

/**
 * Shared post-processing pipeline for the 3D backdrop themes (`train`, `walk`, `submarine`):
 * MSAA/HalfFloat scene target (with clean fallback), Dual Kawase selective bloom, a C1 filmic
 * soft-shoulder tone curve (both as `finish` has them), and spatial-only IGN dithering.
 * With a vision in `look`, the scene is painted anew before the bloom.
 *
 * `plain`: for a scene that is laid over what the page has behind it. It draws the scene straight to
 * the screen for as long as no vision does; in dots and cubes what is empty stays clear.
 */
export function createBackdropPost(
	renderer: WebGLRenderer,
	look: Readonly<Look> = { vision: "none" },
	finish: Readonly<Finish> = calm,
	plain?: () => void,
) {
	const isWebGL2 = renderer.capabilities.isWebGL2;
	const gl = renderer.getContext();
	let useHalfFloat =
		isWebGL2 &&
		Boolean(
			gl.getExtension("EXT_color_buffer_float") ||
			gl.getExtension("EXT_color_buffer_half_float"),
		);
	let useSamples = isWebGL2 ? 4 : 0;
	let usable = true;

	const quad = fullscreenQuad();
	const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
	const passScene = new Scene();
	const commonOpts = {
		depthTest: false,
		depthWrite: false,
		blending: NoBlending,
	};

	const downMat = new ShaderMaterial({
		...commonOpts,
		vertexShader: quadVertex,
		fragmentShader: downsampleFragment,
		uniforms: {
			uSource: { value: null },
			uTexel: { value: new Vector2(1, 1) },
			uThreshold: { value: 0.72 },
			uPrefilter: { value: 0 },
		},
	});
	const upMat = new ShaderMaterial({
		...commonOpts,
		vertexShader: quadVertex,
		fragmentShader: upsampleFragment,
		uniforms: {
			uLow: { value: null },
			uHigh: { value: null },
			uTexel: { value: new Vector2(1, 1) },
		},
	});
	const compMat = new ShaderMaterial({
		...commonOpts,
		vertexShader: quadVertex,
		fragmentShader: compositeFragment,
		defines: {
			...(finish.shade && { SHADE: 1 }),
			...(finish.shade?.even && { EVEN: 1 }),
			...(plain && { OVER: 1 }),
		},
		uniforms: {
			uShade: { value: null },
			uShadeTexel: { value: new Vector2(1, 1) },
			uScene: { value: null },
			uBloom: { value: null },
			uBloomStrength: { value: 0 },
			uTone: { value: new Vector3(calm.knee, calm.peak, calm.veil) },
		},
	});

	const shadeMat = new ShaderMaterial({
		...commonOpts,
		vertexShader: quadVertex,
		fragmentShader: shadeFragment,
		uniforms: {
			uDepth: { value: null },
			uRange: { value: new Vector2(1, 2) },
			uShade: { value: new Vector4() },
			uAspect: { value: 1 },
		},
	});

	const mesh = new Mesh(quad, compMat);
	mesh.frustumCulled = false;
	passScene.add(mesh);

	let sceneTarget: WebGLRenderTarget | null = null;
	/** The bright of the picture at a quarter of its size, then halved and halved again. */
	let downs: WebGLRenderTarget[] = [];
	/** The same with all the smaller ones laid over it, but for the smallest. */
	let ups: WebGLRenderTarget[] = [];
	/** How much each place sees of what is round it; only with a `finish.shade`. */
	let shades: WebGLRenderTarget | null = null;
	let curW = 0;
	let curH = 0;
	/** Its pixels to one of the page's. */
	let finer = 1;
	/** Made once a vision is chosen; `shown` is the one of this picture. */
	let visions: ReturnType<typeof createVisionPass> | undefined;
	let shown: Vision = "none";

	function dropTargets() {
		sceneTarget?.depthTexture?.dispose();
		sceneTarget?.dispose();
		for (const target of [...downs, ...ups]) target.dispose();
		shades?.dispose();
		shades = null;
		sceneTarget = null;
		downs = [];
		ups = [];
	}

	function allocate(pw: number, ph: number) {
		dropTargets();
		if (pw === 0 || ph === 0) return;
		const attempts: Array<{ half: boolean; samples: number }> = [
			{ half: useHalfFloat, samples: useSamples },
		];
		if (useSamples > 0) attempts.push({ half: useHalfFloat, samples: 0 });
		if (useHalfFloat) attempts.push({ half: false, samples: 0 });
		for (const attempt of attempts) {
			const st = makeTarget(pw, ph, attempt.half, attempt.samples, true);
			const bright = Array.from({ length: finish.halvings * 2 - 1 }, (_, i) => {
				const part = 4 * 2 ** (i % finish.halvings);
				return makeTarget(
					Math.ceil(pw / part),
					Math.ceil(ph / part),
					attempt.half,
					0,
					false,
				);
			});
			if ([st, ...bright].every((one) => isTargetComplete(renderer, one))) {
				useHalfFloat = attempt.half;
				useSamples = attempt.samples;
				sceneTarget = st;
				downs = bright.slice(0, finish.halvings);
				ups = bright.slice(finish.halvings);
				if (finish.shade)
					shades = makeTarget(
						Math.ceil(pw / 2),
						Math.ceil(ph / 2),
						false,
						0,
						false,
					);
				curW = pw;
				curH = ph;
				usable = true;
				return;
			}
			for (const one of [st, ...bright]) one.dispose();
		}
		usable = false;
	}

	function drawPass(
		material: ShaderMaterial,
		target: WebGLRenderTarget | null,
	) {
		mesh.material = material;
		renderer.setRenderTarget(target);
		renderer.render(passScene, camera);
	}

	/** The vision to draw now, with the scene's depth kept for it or for the shade, and else not. */
	function turn(
		target: WebGLRenderTarget,
		{ view, still = false }: BackdropPostOptions,
	): Vision {
		if (!view) return "none";
		let vision: Vision = "none";
		if (look.vision !== "none" || visions) {
			visions ??= createVisionPass(renderer, !!plain);
			vision = visions.turnTo(look.vision, still, target, view);
		}
		const deep = vision !== "none" || !!finish.shade;
		if (deep !== !!target.depthTexture) {
			// The target is made again by itself, with the depth or without it.
			target.depthTexture?.dispose();
			target.dispose();
			target.depthTexture = deep ? depthOf(curW, curH) : null;
		}
		return vision;
	}

	return {
		/** The vision the picture under way is painted in: some things are left out of it. */
		get vision() {
			return shown;
		},
		resize(width: number, height: number, pixels: number) {
			finer = pixels;
			const pw = Math.max(1, Math.round(width * pixels));
			const ph = Math.max(1, Math.round(height * pixels));
			if (pw === curW && ph === curH && sceneTarget) return;
			allocate(pw, ph);
		},
		render(drawScene: () => void, options: BackdropPostOptions) {
			if (!usable || !sceneTarget) {
				shown = "none";
				renderer.setRenderTarget(null);
				(plain ?? drawScene)();
				return;
			}
			shown = turn(sceneTarget, options);
			if (plain && shown === "none") {
				renderer.setRenderTarget(null);
				plain();
				return;
			}
			renderer.setRenderTarget(sceneTarget);
			renderer.clear(true, true, false);
			drawScene();
			const picture =
				shown === "none"
					? sceneTarget
					: visions!.paint(shown, sceneTarget, {
							...options.view!,
							pixels: finer,
						});
			const { bloomStrength, bloomThreshold } =
				shown === "none" ? options : visionBloom[shown];

			const useBloom = bloomStrength > 0.004;
			if (useBloom) {
				downMat.uniforms.uSource!.value = picture.texture;
				downMat.uniforms.uTexel!.value.set(1 / curW, 1 / curH);
				downMat.uniforms.uThreshold!.value = bloomThreshold;
				downMat.uniforms.uPrefilter!.value = 1;
				drawPass(downMat, downs[0]!);

				downMat.uniforms.uPrefilter!.value = 0;
				for (const [i, target] of downs.slice(1).entries()) {
					const { texture, width, height } = downs[i]!;
					downMat.uniforms.uSource!.value = texture;
					downMat.uniforms.uTexel!.value.set(1 / width, 1 / height);
					drawPass(downMat, target);
				}
				let low = downs.at(-1)!;
				for (let i = ups.length - 1; i >= 0; i--) {
					upMat.uniforms.uLow!.value = low.texture;
					upMat.uniforms.uHigh!.value = downs[i]!.texture;
					upMat.uniforms.uTexel!.value.set(1 / low.width, 1 / low.height);
					low = ups[i]!;
					drawPass(upMat, low);
				}
			}

			compMat.uniforms.uScene!.value = picture.texture;
			compMat.uniforms.uBloom!.value = ups[0]!.texture;
			// (A vision has its own light.)
			const { knee, peak, glow, veil } =
				shown === "none" ? finish : shown === "manga" ? printed : calm;
			compMat.uniforms.uTone!.value.set(knee, peak, veil);
			if (finish.shade && shades) {
				const { strength, wide, reach } = finish.shade;
				const camera = shown === "none" ? options.view?.camera : undefined;
				shadeMat.uniforms.uDepth!.value = camera
					? sceneTarget.depthTexture
					: null;
				shadeMat.uniforms.uShade!.value.set(
					camera ? strength : 0,
					wide,
					reach,
					(camera?.projectionMatrix.elements[5] ?? 1) / 2,
				);
				if (camera)
					shadeMat.uniforms.uRange!.value.set(camera.near, camera.far);
				shadeMat.uniforms.uAspect!.value = curH / curW;
				drawPass(shadeMat, shades);
				compMat.uniforms.uShade!.value = shades.texture;
				compMat.uniforms.uShadeTexel!.value.set(
					1 / shades.width,
					1 / shades.height,
				);
			}
			compMat.uniforms.uBloomStrength!.value = useBloom
				? bloomStrength * glow
				: 0;
			drawPass(compMat, null);
		},
		dispose() {
			visions?.dispose();
			dropTargets();
			quad.dispose();
			downMat.dispose();
			upMat.dispose();
			shadeMat.dispose();
			compMat.dispose();
		},
	};
}

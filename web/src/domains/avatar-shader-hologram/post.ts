import {
	BufferAttribute,
	BufferGeometry,
	Color,
	HalfFloatType,
	LinearFilter,
	Mesh,
	NoBlending,
	NormalBlending,
	OrthographicCamera,
	RGBAFormat,
	Scene,
	ShaderMaterial,
	UnsignedByteType,
	Vector2,
	WebGLRenderTarget,
	type WebGLRenderer,
} from "three";
import type { AvatarShaderRenderArgs } from "../avatar-shader-core";
import { HOLO_SIGNAL_GLSL } from "./shader";

const fullscreenVertex = /* glsl */ `
varying vec2 vUv;
void main() {
	vUv = position.xy * 0.5 + 0.5;
	gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const blurFragment = /* glsl */ `
uniform sampler2D uTex;
uniform vec2 uTexelOffset;
uniform vec2 uSourceTexel;
uniform float uExtract;
varying vec2 vUv;
${HOLO_SIGNAL_GLSL}

vec4 sampleGlow(vec2 uv) {
	if (uExtract < 0.5) return texture2D(uTex, clamp(uv, 0.0, 1.0));
	// 4x4 box downsample so the raster lines of the full-resolution scene cannot beat against the quarter-resolution grid.
	vec4 tex = 0.25 * (
		texture2D(uTex, clamp(uv + uSourceTexel * vec2(-1.0, -1.0), 0.0, 1.0)) +
		texture2D(uTex, clamp(uv + uSourceTexel * vec2(1.0, -1.0), 0.0, 1.0)) +
		texture2D(uTex, clamp(uv + uSourceTexel * vec2(-1.0, 1.0), 0.0, 1.0)) +
		texture2D(uTex, clamp(uv + uSourceTexel * vec2(1.0, 1.0), 0.0, 1.0))
	);
	float cover = holoCoverage(tex.a);
	float luma = dot(tex.rgb, vec3(0.2126, 0.7152, 0.0722));
	float cyanLead = max(0.0, tex.b * 0.65 + tex.g * 0.45 - tex.r * 0.55);
	float energy = smoothstep(0.32, 0.92, max(luma, cyanLead + 0.22 * cover));
	vec3 glow = mix(vec3(0.14, 0.78, 1.0), tex.rgb, 0.35) * (0.28 * cover + 0.95 * energy);
	return vec4(glow, cover);
}

void main() {
	vec4 sum = sampleGlow(vUv) * 0.227027;
	sum += (sampleGlow(vUv + uTexelOffset * 1.384615) + sampleGlow(vUv - uTexelOffset * 1.384615)) * 0.316216;
	sum += (sampleGlow(vUv + uTexelOffset * 3.230769) + sampleGlow(vUv - uTexelOffset * 3.230769)) * 0.070270;
	gl_FragColor = sum;
}
`;

const compositeFragment = /* glsl */ `
uniform sampler2D uSceneTex;
uniform sampler2D uBloomTex;
uniform sampler2D uAuraTex;
uniform vec2 uResolution;
uniform float uTime;
uniform float uPulse;
uniform float uPixel;
uniform float uDissolve;
varying vec2 vUv;
${HOLO_SIGNAL_GLSL}

float hash12(vec2 p) {
	vec3 p3 = fract(vec3(p.xyx) * 0.1031);
	p3 += dot(p3, p3.yzx + 33.33);
	return fract((p3.x + p3.y) * p3.z);
}

vec3 linearToSrgb(vec3 c) {
	vec3 lo = c * 12.92;
	vec3 hi = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
	return mix(lo, hi, step(vec3(0.0031308), c));
}

void main() {
	vec2 texel = 1.0 / max(uResolution, vec2(1.0));
	float px = max(uPixel, 0.5);
	float frame = floor(uTime * 24.0);

	// Rare signal tears: for about three frames a few coarse slices of the whole image slip sideways.
	// A slot never tears before a fifth of it has passed, so time 0 is always clean.
	float tearClock = uTime * 0.3;
	float tearSlot = floor(tearClock);
	float tearPhase = fract(tearClock);
	float tearAt = 0.22 + 0.6 * hash12(vec2(tearSlot, 3.0));
	float tearBurst = step(0.5, hash12(vec2(tearSlot, 7.0))) * step(tearAt, tearPhase) * step(tearPhase, tearAt + 0.05);
	float tearStep = floor(uTime * 12.0);
	float sliceRow = floor(vUv.y * 26.0 + 26.0 * hash12(vec2(tearStep, 1.0)));
	float tear = tearBurst * step(0.78, hash12(vec2(sliceRow, tearStep)));
	float tearPx = tear * (hash12(vec2(sliceRow + 9.0, tearStep)) - 0.5) * 28.0 * px;
	vec2 uv = clamp(vUv + vec2(tearPx * texel.x, 0.0), 0.0, 1.0);

	vec4 core = texture2D(uSceneTex, uv);
	vec4 bloom = texture2D(uBloomTex, uv);
	vec4 aura = texture2D(uAuraTex, uv);
	float cover = holoCoverage(core.a);
	float density = holoDensity(core.a);
	float outside = 1.0 - cover;

	// Quantized thin horizontal bands for subtle silhouette-anchored glitch streaks.
	float bandCoord = gl_FragCoord.y / (2.6 * px);
	float bandY = floor(bandCoord);
	float tStep = floor(uTime * 4.5);
	float bandHash = hash12(vec2(bandY, tStep));
	float bandHash2 = hash12(vec2(bandY * 1.37 + 19.0, tStep * 0.5 + 3.0));
	float bandHash3 = hash12(vec2(bandY * 2.71 + 41.0, tStep * 0.7 + 11.0));
	float glitchActive = step(0.968, bandHash);
	float shiftPx = glitchActive * (bandHash2 - 0.5) * 10.0;

	// Chromatic split: fine along silhouette edges, wide across a torn slice.
	float coverLeft = holoCoverage(texture2D(uSceneTex, clamp(uv - vec2(texel.x * 2.5, 0.0), 0.0, 1.0)).a);
	float coverRight = holoCoverage(texture2D(uSceneTex, clamp(uv + vec2(texel.x * 2.5, 0.0), 0.0, 1.0)).a);
	float silEdge = clamp(abs(coverLeft - coverRight) + outside * step(0.03, bloom.a), 0.0, 1.0);
	float rgbPx = (1.8 + abs(shiftPx) * 0.4) * silEdge + tear * 4.0 * px;

	vec4 sampleR = texture2D(uSceneTex, clamp(uv + vec2(texel.x * rgbPx, 0.0), 0.0, 1.0));
	vec4 sampleB = texture2D(uSceneTex, clamp(uv - vec2(texel.x * rgbPx, 0.0), 0.0, 1.0));

	vec3 coreLinear = core.rgb;
	coreLinear.r = mix(coreLinear.r, max(coreLinear.r, sampleR.r * 1.06), 0.34 * silEdge);
	coreLinear.b = mix(coreLinear.b, max(coreLinear.b, sampleB.b * 1.10), 0.38 * silEdge);
	coreLinear.r = mix(coreLinear.r, sampleR.r, 0.8 * tear);
	coreLinear.b = mix(coreLinear.b, sampleB.b, 0.8 * tear);

	// Bloom fills the see-through parts of the body like lit vapour.
	coreLinear += (bloom.rgb * (0.10 + 0.26 * (1.0 - density)) + aura.rgb * 0.12 * (1.0 - density)) * cover;

	// Signal texture: per-frame flicker, a slow hum bar drifting up the frame, and fine grain.
	float flicker = 0.972 + 0.028 * hash12(vec2(frame, 5.0));
	float hum = pow(0.5 + 0.5 * sin((vUv.y * 1.7 - uTime * 0.13) * 6.2831853), 6.0);
	float grain = hash12(gl_FragCoord.xy + frame * 13.7);
	coreLinear *= flicker * (1.0 + 0.07 * hum + 0.22 * tear) * (0.965 + 0.07 * grain);

	vec3 coreSrgb = clamp(linearToSrgb(coreLinear), 0.0, 1.0);

	// Where a close-up cuts the body at the bottom edge, the projection breaks into raster strips and runs out.
	float zone = clamp(vUv.y / 0.16, 0.0, 1.0);
	float stripWave = 0.5 + 0.5 * cos((gl_FragCoord.y / (4.5 * px) - uTime * 0.5) * 6.2831853);
	float stripKeep = mix(stripWave * stripWave, 1.0, zone * zone) * smoothstep(0.0, 0.6, zone);
	float dissolve = mix(1.0, stripKeep, uDissolve);
	float glowFade = mix(1.0, smoothstep(0.0, 0.45, zone), uDissolve);

	// The body is drawn Z-buffered first and made translucent here, so inner geometry never bleeds through.
	// Light survives more than occlusion does: thin parts stay bright while the background shows through them.
	float bodyAlpha = cover * mix(0.36, 0.95, density) * dissolve;
	float bodyLight = cover * mix(0.74, 0.97, density) * dissolve;

	// Tight cyan halo plus a wide soft aura around the silhouette, both carrying the raster.
	float raster = holoRaster(gl_FragCoord.y, px, uTime);
	float haloStrength = bloom.a * outside * (0.50 + 0.14 * uPulse) + length(bloom.rgb) * outside * 0.30;
	float auraStrength = aura.a * outside * (0.20 + 0.16 * uPulse);
	float glowSignal = (0.80 + 0.20 * raster) * flicker * glowFade;
	haloStrength *= glowSignal;
	auraStrength *= glowSignal;
	vec3 haloSrgb = clamp(linearToSrgb(mix(vec3(0.12, 0.78, 1.0), bloom.rgb + vec3(0.15, 0.82, 1.0), 0.35)), 0.0, 1.0);
	vec3 auraSrgb = vec3(0.30, 0.80, 1.0);

	// Wispy, tapered outward horizontal glitch streaks anchored strictly by silhouette coverage.
	float streakDist = (10.0 + 22.0 * bandHash2) * px;
	float streakNearL = holoCoverage(texture2D(uSceneTex, clamp(uv - vec2(texel.x * streakDist * 0.35, 0.0), 0.0, 1.0)).a);
	float streakFarL = holoCoverage(texture2D(uSceneTex, clamp(uv - vec2(texel.x * streakDist, 0.0), 0.0, 1.0)).a);
	float streakNearR = holoCoverage(texture2D(uSceneTex, clamp(uv + vec2(texel.x * streakDist * 0.35, 0.0), 0.0, 1.0)).a);
	float streakFarR = holoCoverage(texture2D(uSceneTex, clamp(uv + vec2(texel.x * streakDist, 0.0), 0.0, 1.0)).a);
	float dirL = step(0.35, bandHash3);
	float dirR = step(bandHash3, 0.65);
	float taperL = dirL * (streakNearL * 0.55 + streakFarL * 0.45);
	float taperR = dirR * (streakNearR * 0.55 + streakFarR * 0.45);
	float bandInner = fract(bandCoord);
	float bandShape = smoothstep(0.15, 0.5, bandInner) * (1.0 - smoothstep(0.5, 0.85, bandInner));
	float streakMask = glitchActive * bandShape * outside * max(taperL, taperR) * 0.42 * glowFade;
	vec3 streakColor = mix(vec3(0.52, 0.94, 1.0), vec3(1.0, 0.48, 0.62), step(0.84, bandHash2) * 0.42);

	// Light motes rising through the glow and twinkling.
	vec2 moteCoord = (gl_FragCoord.xy - vec2(0.0, uTime * 11.0 * px)) / (13.0 * px);
	vec2 moteCell = floor(moteCoord);
	vec2 moteUv = fract(moteCoord) - 0.5;
	float moteRand = hash12(moteCell);
	float moteTwinkle = 0.55 + 0.45 * sin(uTime * 2.6 + moteRand * 40.0);
	float moteActive = step(0.93, moteRand) * smoothstep(0.04, 0.20, max(bloom.a, aura.a * 0.9) * outside);
	float moteDot = 1.0 - smoothstep(0.04, 0.22, length(moteUv - (vec2(hash12(moteCell + 5.1), hash12(moteCell + 9.7)) - 0.5) * 0.45));
	float sparkle = moteActive * moteDot * moteTwinkle * 0.6 * glowFade;

	float glowAlpha = clamp(haloStrength + auraStrength + streakMask + sparkle, 0.0, 0.88);
	vec3 glowPremul = haloSrgb * haloStrength + auraSrgb * auraStrength + streakColor * streakMask + vec3(0.75, 0.97, 1.0) * sparkle;

	float outA = clamp(bodyAlpha + glowAlpha * (1.0 - bodyAlpha), 0.0, 1.0);
	vec3 outRgb = coreSrgb * bodyLight + glowPremul * (1.0 - bodyAlpha);
	outRgb = min(outRgb, vec3(outA));

	gl_FragColor = vec4(outRgb, outA);
}
`;

function createFullscreenTriangle(): BufferGeometry {
	const geometry = new BufferGeometry();
	geometry.setAttribute(
		"position",
		new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3),
	);
	return geometry;
}

function createPassScene(
	geometry: BufferGeometry,
	material: ShaderMaterial,
): Scene {
	const scene = new Scene();
	const quad = new Mesh(geometry, material);
	quad.frustumCulled = false;
	scene.add(quad);
	return scene;
}

function scaled(size: number, divisor: number): number {
	return Math.max(1, Math.round(size / divisor));
}

export type HologramPost = {
	render(args: AvatarShaderRenderArgs): void;
	resize(width: number, height: number): void;
	dispose(): void;
};

type Targets = {
	scene: WebGLRenderTarget;
	/** Quarter resolution: tight halo. */
	bloomA: WebGLRenderTarget;
	bloomB: WebGLRenderTarget;
	/** Eighth resolution: wide aura blurred again from the tight halo. */
	auraA: WebGLRenderTarget;
	auraB: WebGLRenderTarget;
};

/**
 * Offscreen linear render target + quarter-res halo + eighth-res aura + composite post pass.
 * Allocated lazily only when hologram shading is active and disposed with the avatar.
 */
export function createHologramPost(): HologramPost {
	let targets: Targets | undefined;
	let quadGeo: BufferGeometry | undefined;
	let blurMat: ShaderMaterial | undefined;
	let compositeMat: ShaderMaterial | undefined;
	let blurScene: Scene | undefined;
	let compositeScene: Scene | undefined;
	let postCam: OrthographicCamera | undefined;
	let currentW = 0;
	let currentH = 0;
	const sizeVec = new Vector2();
	const prevClearColor = new Color();

	function allocate(renderer: WebGLRenderer, w: number, h: number) {
		const useHalfFloat =
			renderer.capabilities.isWebGL2 &&
			(renderer.extensions.has("EXT_color_buffer_float") ||
				renderer.extensions.has("EXT_color_buffer_half_float"));
		const type = useHalfFloat ? HalfFloatType : UnsignedByteType;
		const samples = renderer.capabilities.isWebGL2
			? Math.min(4, renderer.capabilities.maxSamples)
			: 0;
		const blurTarget = (divisor: number) =>
			new WebGLRenderTarget(scaled(w, divisor), scaled(h, divisor), {
				format: RGBAFormat,
				type,
				minFilter: LinearFilter,
				magFilter: LinearFilter,
				depthBuffer: false,
				stencilBuffer: false,
				samples: 0,
			});

		targets = {
			scene: new WebGLRenderTarget(w, h, {
				format: RGBAFormat,
				type,
				minFilter: LinearFilter,
				magFilter: LinearFilter,
				depthBuffer: true,
				stencilBuffer: false,
				samples,
			}),
			bloomA: blurTarget(4),
			bloomB: blurTarget(4),
			auraA: blurTarget(8),
			auraB: blurTarget(8),
		};

		quadGeo = createFullscreenTriangle();
		postCam = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
		blurMat = new ShaderMaterial({
			uniforms: {
				uTex: { value: null },
				uTexelOffset: { value: new Vector2() },
				uSourceTexel: { value: new Vector2() },
				uExtract: { value: 0 },
			},
			vertexShader: fullscreenVertex,
			fragmentShader: blurFragment,
			depthTest: false,
			depthWrite: false,
			blending: NoBlending,
		});
		compositeMat = new ShaderMaterial({
			uniforms: {
				uSceneTex: { value: targets.scene.texture },
				uBloomTex: { value: targets.bloomB.texture },
				uAuraTex: { value: targets.auraB.texture },
				uResolution: { value: new Vector2(w, h) },
				uTime: { value: 0 },
				uPulse: { value: 0 },
				uPixel: { value: 1 },
				uDissolve: { value: 0 },
			},
			vertexShader: fullscreenVertex,
			fragmentShader: compositeFragment,
			transparent: true,
			premultipliedAlpha: true,
			depthTest: false,
			depthWrite: false,
			blending: NoBlending,
		});
		blurScene = createPassScene(quadGeo, blurMat);
		compositeScene = createPassScene(quadGeo, compositeMat);
		currentW = w;
		currentH = h;
	}

	function resizeTargets(width: number, height: number) {
		const w = Math.max(1, Math.round(width));
		const h = Math.max(1, Math.round(height));
		if (w === currentW && h === currentH) return;
		currentW = w;
		currentH = h;
		if (!targets || !compositeMat) return;
		targets.scene.setSize(w, h);
		targets.bloomA.setSize(scaled(w, 4), scaled(h, 4));
		targets.bloomB.setSize(scaled(w, 4), scaled(h, 4));
		targets.auraA.setSize(scaled(w, 8), scaled(h, 8));
		targets.auraB.setSize(scaled(w, 8), scaled(h, 8));
		(compositeMat.uniforms.uResolution!.value as Vector2).set(w, h);
	}

	return {
		render({ renderer, scene, camera, time, pulse, zoom }) {
			renderer.getDrawingBufferSize(sizeVec);
			const w = Math.max(1, Math.round(sizeVec.x));
			const h = Math.max(1, Math.round(sizeVec.y));
			if (!targets) allocate(renderer, w, h);
			else resizeTargets(w, h);
			const t = targets!;
			const blur = blurMat!.uniforms;

			const prevTarget = renderer.getRenderTarget();
			const prevAutoClear = renderer.autoClear;
			renderer.getClearColor(prevClearColor);
			const prevClearAlpha = renderer.getClearAlpha();

			renderer.autoClear = false;
			renderer.setClearColor(0x000000, 0);

			renderer.setRenderTarget(t.scene);
			renderer.clear(true, true, false);
			renderer.render(scene, camera);

			const blurPass = (
				source: WebGLRenderTarget,
				target: WebGLRenderTarget,
				x: number,
				y: number,
				extract: boolean,
			) => {
				blur.uTex!.value = source.texture;
				(blur.uTexelOffset!.value as Vector2).set(
					(1.35 * x) / target.width,
					(1.35 * y) / target.height,
				);
				(blur.uSourceTexel!.value as Vector2).set(
					1 / source.width,
					1 / source.height,
				);
				blur.uExtract!.value = extract ? 1 : 0;
				renderer.setRenderTarget(target);
				renderer.clear(true, false, false);
				renderer.render(blurScene!, postCam!);
			};
			blurPass(t.scene, t.bloomA, 1, 0, true);
			blurPass(t.bloomA, t.bloomB, 0, 1, false);
			blurPass(t.bloomB, t.auraA, 1, 0, false);
			blurPass(t.auraA, t.auraB, 0, 1, false);

			const composite = compositeMat!.uniforms;
			composite.uTime!.value = time;
			composite.uPulse!.value = pulse;
			composite.uPixel!.value = renderer.getPixelRatio();
			// Full-body framing keeps the feet whole; close-ups dissolve at the bottom edge.
			composite.uDissolve!.value = Math.min(
				1,
				Math.max(0, (zoom - 1.15) / 0.85),
			);
			// A caller drawing the cockpit first owns the colour buffer. The
			// composite shader already outputs premultiplied colour and alpha.
			renderer.setRenderTarget(prevTarget);
			compositeMat!.blending = prevAutoClear ? NoBlending : NormalBlending;
			if (prevAutoClear) renderer.clear(true, true, false);
			renderer.render(compositeScene!, postCam!);

			renderer.autoClear = prevAutoClear;
			renderer.setClearColor(prevClearColor, prevClearAlpha);
		},
		resize(width, height) {
			if (!targets) return;
			resizeTargets(width, height);
		},
		dispose() {
			if (targets)
				for (const target of Object.values(targets)) target.dispose();
			quadGeo?.dispose();
			blurMat?.dispose();
			compositeMat?.dispose();
			targets = undefined;
			quadGeo = undefined;
			blurMat = undefined;
			compositeMat = undefined;
			blurScene = undefined;
			compositeScene = undefined;
			postCam = undefined;
			currentW = 0;
			currentH = 0;
		},
	};
}

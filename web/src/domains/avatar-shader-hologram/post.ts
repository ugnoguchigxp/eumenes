import {
	BufferAttribute,
	BufferGeometry,
	Color,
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
	WebGLRenderTarget,
	type WebGLRenderer,
} from "three";
import type { AvatarShaderRenderArgs } from "../avatar-shader-core";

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
uniform float uExtract;
varying vec2 vUv;

vec4 sampleGlow(vec2 uv) {
	vec4 tex = texture2D(uTex, clamp(uv, 0.0, 1.0));
	if (uExtract < 0.5) return tex;
	float luma = dot(tex.rgb, vec3(0.2126, 0.7152, 0.0722));
	float cyanLead = max(0.0, tex.b * 0.65 + tex.g * 0.45 - tex.r * 0.55);
	float energy = smoothstep(0.32, 0.92, max(luma, cyanLead + 0.22 * tex.a));
	vec3 glow = mix(vec3(0.14, 0.78, 1.0), tex.rgb, 0.35) * (0.28 * tex.a + 0.95 * energy);
	return vec4(glow, tex.a);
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
uniform vec2 uResolution;
uniform float uTime;
uniform float uPulse;
varying vec2 vUv;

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
	vec4 core = texture2D(uSceneTex, vUv);
	vec4 bloom = texture2D(uBloomTex, vUv);

	// Quantized thin horizontal bands for subtle silhouette-anchored glitch streaks.
	float bandCoord = vUv.y * 280.0;
	float bandY = floor(bandCoord);
	float tStep = floor(uTime * 4.5);
	float bandHash = hash12(vec2(bandY, tStep));
	float bandHash2 = hash12(vec2(bandY * 1.37 + 19.0, tStep * 0.5 + 3.0));
	float bandHash3 = hash12(vec2(bandY * 2.71 + 41.0, tStep * 0.7 + 11.0));
	float glitchActive = step(0.968, bandHash);
	float shiftPx = glitchActive * (bandHash2 - 0.5) * 10.0;

	// Subtle horizontal chromatic split confined to silhouette edges.
	float aLeft = texture2D(uSceneTex, clamp(vUv - vec2(texel.x * 2.5, 0.0), 0.0, 1.0)).a;
	float aRight = texture2D(uSceneTex, clamp(vUv + vec2(texel.x * 2.5, 0.0), 0.0, 1.0)).a;
	float silEdge = clamp(abs(aLeft - aRight) + (1.0 - core.a) * step(0.03, bloom.a), 0.0, 1.0);
	float rgbPx = (1.8 + abs(shiftPx) * 0.4) * silEdge;

	vec4 sampleR = texture2D(uSceneTex, clamp(vUv + vec2(texel.x * rgbPx, 0.0), 0.0, 1.0));
	vec4 sampleB = texture2D(uSceneTex, clamp(vUv - vec2(texel.x * rgbPx, 0.0), 0.0, 1.0));

	vec3 coreLinear = core.rgb;
	coreLinear.r = mix(coreLinear.r, max(coreLinear.r, sampleR.r * 1.06), 0.34 * silEdge);
	coreLinear.b = mix(coreLinear.b, max(coreLinear.b, sampleB.b * 1.10), 0.38 * silEdge);

	// Very fine digital scanline attenuated on bright face/eye regions.
	float coreLuma = dot(coreLinear, vec3(0.2126, 0.7152, 0.0722));
	float scanMask = 1.0 - 0.025 * (0.5 + 0.5 * sin(gl_FragCoord.y * 1.45 - uTime * 3.2)) * (1.0 - smoothstep(0.35, 0.85, coreLuma));
	coreLinear *= scanMask;

	// Gentle inner bloom lift while preserving hue.
	coreLinear += bloom.rgb * 0.12 * core.a;

	vec3 coreSrgb = clamp(linearToSrgb(coreLinear), 0.0, 1.0);

	// Whole-character translucency applied after Z-buffered rendering so inner geometry never bleeds through.
	float bottomFade = mix(0.87, 1.0, smoothstep(0.0, 0.16, vUv.y));
	float coreOpacity = core.a * (0.94 - 0.06 * silEdge) * bottomFade;

	// Outer cyan halo surrounding the character silhouette.
	float outerMask = bloom.a * (1.0 - core.a);
	float haloStrength = outerMask * (0.54 + 0.12 * uPulse) + length(bloom.rgb) * (1.0 - core.a) * 0.30;
	vec3 haloSrgb = clamp(linearToSrgb(mix(vec3(0.12, 0.78, 1.0), bloom.rgb + vec3(0.15, 0.82, 1.0), 0.35)), 0.0, 1.0);

	// Wispy, tapered outward horizontal glitch streaks anchored strictly by silhouette alpha.
	float streakDist = 10.0 + 22.0 * bandHash2;
	float aStreakNearL = texture2D(uSceneTex, clamp(vUv - vec2(texel.x * streakDist * 0.35, 0.0), 0.0, 1.0)).a;
	float aStreakFarL = texture2D(uSceneTex, clamp(vUv - vec2(texel.x * streakDist, 0.0), 0.0, 1.0)).a;
	float aStreakNearR = texture2D(uSceneTex, clamp(vUv + vec2(texel.x * streakDist * 0.35, 0.0), 0.0, 1.0)).a;
	float aStreakFarR = texture2D(uSceneTex, clamp(vUv + vec2(texel.x * streakDist, 0.0), 0.0, 1.0)).a;
	float dirL = step(0.35, bandHash3);
	float dirR = step(bandHash3, 0.65);
	float taperL = dirL * (aStreakNearL * 0.55 + aStreakFarL * 0.45);
	float taperR = dirR * (aStreakNearR * 0.55 + aStreakFarR * 0.45);
	float bandInner = fract(bandCoord);
	float bandShape = smoothstep(0.15, 0.5, bandInner) * (1.0 - smoothstep(0.5, 0.85, bandInner));
	float streakMask = glitchActive * bandShape * (1.0 - core.a) * max(taperL, taperR) * 0.42;
	vec3 streakColor = mix(vec3(0.52, 0.94, 1.0), vec3(1.0, 0.48, 0.62), step(0.84, bandHash2) * 0.42);

	// Subtle floating cyan sparkles inside the outer halo.
	vec2 moteCell = floor(gl_FragCoord.xy / 14.0);
	vec2 moteUv = fract(gl_FragCoord.xy / 14.0) - 0.5;
	float moteRand = hash12(moteCell + floor(uTime * 0.6) * 0.13);
	float moteActive = step(0.94, moteRand) * smoothstep(0.05, 0.22, outerMask);
	float moteDot = (1.0 - smoothstep(0.04, 0.22, length(moteUv - (vec2(hash12(moteCell + 5.1), hash12(moteCell + 9.7)) - 0.5) * 0.45)));
	float sparkle = moteActive * moteDot * 0.55;

	float glowAlpha = clamp(haloStrength + streakMask + sparkle, 0.0, 0.88);
	vec3 glowPremul = haloSrgb * haloStrength + streakColor * streakMask + vec3(0.75, 0.97, 1.0) * sparkle;

	float outA = clamp(coreOpacity + glowAlpha * (1.0 - coreOpacity), 0.0, 1.0);
	vec3 outRgb = coreSrgb * coreOpacity + glowPremul * (1.0 - coreOpacity);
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

export type HologramPost = {
	render(args: AvatarShaderRenderArgs): void;
	resize(width: number, height: number): void;
	dispose(): void;
};

/**
 * Offscreen linear render target + quarter-res cyan bloom + composite post pass.
 * Allocated lazily only when hologram shading is active and disposed with the avatar.
 */
export function createHologramPost(): HologramPost {
	let sceneTarget: WebGLRenderTarget | undefined;
	let bloomA: WebGLRenderTarget | undefined;
	let bloomB: WebGLRenderTarget | undefined;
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
		const bw = Math.max(1, Math.round(w / 4));
		const bh = Math.max(1, Math.round(h / 4));

		sceneTarget = new WebGLRenderTarget(w, h, {
			format: RGBAFormat,
			type,
			minFilter: LinearFilter,
			magFilter: LinearFilter,
			depthBuffer: true,
			stencilBuffer: false,
			samples,
		});
		bloomA = new WebGLRenderTarget(bw, bh, {
			format: RGBAFormat,
			type,
			minFilter: LinearFilter,
			magFilter: LinearFilter,
			depthBuffer: false,
			stencilBuffer: false,
			samples: 0,
		});
		bloomB = new WebGLRenderTarget(bw, bh, {
			format: RGBAFormat,
			type,
			minFilter: LinearFilter,
			magFilter: LinearFilter,
			depthBuffer: false,
			stencilBuffer: false,
			samples: 0,
		});

		quadGeo = createFullscreenTriangle();
		postCam = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
		blurMat = new ShaderMaterial({
			uniforms: {
				uTex: { value: null },
				uTexelOffset: { value: new Vector2() },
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
				uSceneTex: { value: sceneTarget.texture },
				uBloomTex: { value: bloomB.texture },
				uResolution: { value: new Vector2(w, h) },
				uTime: { value: 0 },
				uPulse: { value: 0 },
			},
			vertexShader: fullscreenVertex,
			fragmentShader: compositeFragment,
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
		if (!sceneTarget || !bloomA || !bloomB || !compositeMat) return;
		const bw = Math.max(1, Math.round(w / 4));
		const bh = Math.max(1, Math.round(h / 4));
		sceneTarget.setSize(w, h);
		bloomA.setSize(bw, bh);
		bloomB.setSize(bw, bh);
		(compositeMat.uniforms.uResolution!.value as Vector2).set(w, h);
	}

	return {
		render({ renderer, scene, camera, time, pulse }) {
			renderer.getDrawingBufferSize(sizeVec);
			const w = Math.max(1, Math.round(sizeVec.x));
			const h = Math.max(1, Math.round(sizeVec.y));
			if (!sceneTarget) allocate(renderer, w, h);
			else resizeTargets(w, h);

			const prevTarget = renderer.getRenderTarget();
			const prevAutoClear = renderer.autoClear;
			renderer.getClearColor(prevClearColor);
			const prevClearAlpha = renderer.getClearAlpha();

			renderer.autoClear = false;
			renderer.setClearColor(0x000000, 0);

			renderer.setRenderTarget(sceneTarget!);
			renderer.clear(true, true, false);
			renderer.render(scene, camera);

			const bw = Math.max(1, Math.round(w / 4));
			const bh = Math.max(1, Math.round(h / 4));
			blurMat!.uniforms.uTex!.value = sceneTarget!.texture;
			(blurMat!.uniforms.uTexelOffset!.value as Vector2).set(1.35 / bw, 0);
			blurMat!.uniforms.uExtract!.value = 1;
			renderer.setRenderTarget(bloomA!);
			renderer.clear(true, false, false);
			renderer.render(blurScene!, postCam!);

			blurMat!.uniforms.uTex!.value = bloomA!.texture;
			(blurMat!.uniforms.uTexelOffset!.value as Vector2).set(0, 1.35 / bh);
			blurMat!.uniforms.uExtract!.value = 0;
			renderer.setRenderTarget(bloomB!);
			renderer.clear(true, false, false);
			renderer.render(blurScene!, postCam!);

			compositeMat!.uniforms.uTime!.value = time;
			compositeMat!.uniforms.uPulse!.value = pulse;
			renderer.setRenderTarget(prevTarget);
			renderer.clear(true, true, false);
			renderer.render(compositeScene!, postCam!);

			renderer.autoClear = prevAutoClear;
			renderer.setClearColor(prevClearColor, prevClearAlpha);
		},
		resize(width, height) {
			if (!sceneTarget) return;
			resizeTargets(width, height);
		},
		dispose() {
			sceneTarget?.dispose();
			bloomA?.dispose();
			bloomB?.dispose();
			quadGeo?.dispose();
			blurMat?.dispose();
			compositeMat?.dispose();
			sceneTarget = undefined;
			bloomA = undefined;
			bloomB = undefined;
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

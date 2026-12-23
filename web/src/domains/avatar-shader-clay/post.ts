import {
	BufferAttribute,
	BufferGeometry,
	Color,
	DepthFormat,
	DepthTexture,
	HalfFloatType,
	LinearFilter,
	Mesh,
	NearestFilter,
	NoBlending,
	NormalBlending,
	OrthographicCamera,
	RGBAFormat,
	Scene,
	ShaderMaterial,
	UnsignedByteType,
	UnsignedIntType,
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

// Half-resolution dual-ring horizon contact AO in real millimetre coordinates.
const aoFragment = /* glsl */ `
uniform sampler2D uDepthTex;
uniform vec2 uResolution;
uniform vec2 uOrthoSizeMm;
uniform float uDepthRangeMm;
varying vec2 vUv;

float ign(vec2 p) {
	return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}

vec3 reconstructPosMm(vec2 uv, float depth) {
	return vec3((uv - 0.5) * uOrthoSizeMm, -depth * uDepthRangeMm);
}

// Picks the smaller gradient per axis so silhouette jumps never invent tilted normals.
vec3 reconstructNormal(vec2 uv, float cDepth, vec3 cPos, vec2 texel) {
	float dL = texture2D(uDepthTex, clamp(uv - vec2(texel.x, 0.0), 0.0, 1.0)).r;
	float dR = texture2D(uDepthTex, clamp(uv + vec2(texel.x, 0.0), 0.0, 1.0)).r;
	float dD = texture2D(uDepthTex, clamp(uv - vec2(0.0, texel.y), 0.0, 1.0)).r;
	float dU = texture2D(uDepthTex, clamp(uv + vec2(0.0, texel.y), 0.0, 1.0)).r;

	vec3 dx;
	if (dL >= 0.9999 && dR >= 0.9999) dx = vec3(1.0, 0.0, 0.0);
	else if (dL >= 0.9999) dx = reconstructPosMm(uv + vec2(texel.x, 0.0), dR) - cPos;
	else if (dR >= 0.9999) dx = cPos - reconstructPosMm(uv - vec2(texel.x, 0.0), dL);
	else dx = abs(dR - cDepth) < abs(cDepth - dL)
		? reconstructPosMm(uv + vec2(texel.x, 0.0), dR) - cPos
		: cPos - reconstructPosMm(uv - vec2(texel.x, 0.0), dL);

	vec3 dy;
	if (dD >= 0.9999 && dU >= 0.9999) dy = vec3(0.0, 1.0, 0.0);
	else if (dD >= 0.9999) dy = reconstructPosMm(uv + vec2(0.0, texel.y), dU) - cPos;
	else if (dU >= 0.9999) dy = cPos - reconstructPosMm(uv - vec2(0.0, texel.y), dD);
	else dy = abs(dU - cDepth) < abs(cDepth - dD)
		? reconstructPosMm(uv + vec2(0.0, texel.y), dU) - cPos
		: cPos - reconstructPosMm(uv - vec2(0.0, texel.y), dD);

	vec3 n = cross(dx, dy);
	float len = length(n);
	return len > 1e-6 ? n / len : vec3(0.0, 0.0, 1.0);
}

float sampleRing(
	vec2 uv,
	vec3 cPos,
	vec3 n,
	float radiusMm,
	float mmPerPx,
	float angleSeed,
	float phaseOffset,
	float biasMm,
	float stepMinMm,
	float stepMaxMm
) {
	float pxRadius = clamp(radiusMm / max(mmPerPx, 0.05), 1.5, 36.0);
	vec2 uvRadius = pxRadius / max(uResolution, vec2(1.0));
	float sum = 0.0;
	const float GOLDEN_ANGLE = 2.39996323;
	for (int i = 0; i < 12; i++) {
		float fi = float(i);
		float frac = (fi + 0.35 + phaseOffset) / 12.0;
		float theta = angleSeed + fi * GOLDEN_ANGLE;
		vec2 dir = vec2(cos(theta), sin(theta));
		vec2 sUv = uv + dir * uvRadius * sqrt(frac);
		if (sUv.x < 0.0 || sUv.x > 1.0 || sUv.y < 0.0 || sUv.y > 1.0) continue;
		float sDepth = texture2D(uDepthTex, sUv).r;
		if (sDepth >= 0.9999) continue;
		vec3 delta = reconstructPosMm(sUv, sDepth) - cPos;
		float dist = length(delta);
		if (dist < 1e-4) continue;
		float horizon = max(0.0, dot(n, delta / dist) - biasMm / max(dist, 0.5));
		float falloff = 1.0 - smoothstep(radiusMm * 0.65, radiusMm * 1.45, dist);
		float dirWeight = 0.72 + 0.58 * clamp(dir.y, -0.5, 1.0);
		float stepMask = smoothstep(stepMinMm, stepMaxMm, delta.z);
		sum += horizon * falloff * dirWeight * stepMask;
	}
	return sum / 12.0;
}

void main() {
	float cDepth = texture2D(uDepthTex, vUv).r;
	if (cDepth >= 0.9999) {
		gl_FragColor = vec4(1.0);
		return;
	}
	vec2 texel = 1.0 / max(uResolution, vec2(1.0));
	vec3 cPos = reconstructPosMm(vUv, cDepth);
	vec3 n = reconstructNormal(vUv, cDepth, cPos, texel);
	float mmPerPx = max(uOrthoSizeMm.y / max(uResolution.y, 1.0), 0.05);
	float angleSeed = ign(gl_FragCoord.xy) * 6.2831853;

	// Micro contact ring (6.5 mm): buttons, stars, collar rims, bow folds, hair strands (skip shallow <0.55 mm hollows).
	float micro = sampleRing(vUv, cPos, n, 6.5, mmPerPx, angleSeed, 0.0, 0.16, 0.55, 2.4);
	// Macro cavity ring (24.0 mm): fringe->forehead, chin->neck, bow->apron, ruffles, lapels (skip <1.4 mm hollows).
	float macro = sampleRing(vUv, cPos, n, 24.0, mmPerPx, angleSeed + 1.97, 0.15, 0.45, 1.4, 5.5);

	float occ = clamp(micro * 2.6 + macro * 2.3, 0.0, 1.0);
	float ao = pow(1.0 - occ * 0.88, 1.55);
	gl_FragColor = vec4(ao, ao, ao, 1.0);
}
`;

// Separable depth-aware bilateral blur keeping part boundaries crisp.
const bilateralFragment = /* glsl */ `
uniform sampler2D uAoTex;
uniform sampler2D uDepthTex;
uniform vec2 uTexelOffset;
uniform float uDepthRangeMm;
varying vec2 vUv;

void main() {
	float cDepth = texture2D(uDepthTex, vUv).r;
	float cAo = texture2D(uAoTex, vUv).r;
	if (cDepth >= 0.9999) {
		gl_FragColor = vec4(1.0);
		return;
	}
	float sum = cAo * 0.24;
	float wSum = 0.24;
	float weights[3];
	weights[0] = 0.20;
	weights[1] = 0.12;
	weights[2] = 0.06;

	for (int i = 1; i <= 3; i++) {
		float fi = float(i);
		float sw = weights[i - 1];
		for (int s = -1; s <= 1; s += 2) {
			vec2 nUv = clamp(vUv + uTexelOffset * (fi * float(s)), 0.0, 1.0);
			float nDepth = texture2D(uDepthTex, nUv).r;
			if (nDepth >= 0.9999) continue;
			float dzMm = abs(cDepth - nDepth) * uDepthRangeMm;
			float dw = exp(-dzMm * 0.38);
			float w = sw * dw;
			sum += texture2D(uAoTex, nUv).r * w;
			wSum += w;
		}
	}
	float outAo = sum / max(wSum, 1e-4);
	gl_FragColor = vec4(outAo, outAo, outAo, 1.0);
}
`;

// Multi-bounce coloured AO + studio filmic tone curve + strict premultiplied sRGB output.
const compositeFragment = /* glsl */ `
uniform sampler2D uSceneTex;
uniform sampler2D uAoTex;
varying vec2 vUv;

// Jimenez et al. 2016 analytical multi-bounce AO so clay shadows stay rich and warm.
vec3 clayMultiBounceAO(float ao, vec3 albedo) {
	vec3 a = 2.0404 * albedo - 0.3324;
	vec3 b = -4.7951 * albedo + 0.6417;
	vec3 c = 2.7552 * albedo + 0.6903;
	return max(vec3(ao), ((ao * a + b) * ao + c) * ao);
}

// Soft exponential shoulder: bright clay never clips hard, mid tones stay light
// and chalky; a small saturation lift offsets the shoulder's desaturation.
vec3 clayStudioGrade(vec3 x) {
	vec3 toned = vec3(1.0) - exp(-max(x, vec3(0.0)) * 1.50);
	float luma = dot(toned, vec3(0.2126, 0.7152, 0.0722));
	return clamp(mix(vec3(luma), toned, 1.12), 0.0, 1.0);
}

vec3 linearToSrgb(vec3 c) {
	vec3 lo = c * 12.92;
	vec3 hi = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
	return mix(lo, hi, step(vec3(0.0031308), c));
}

void main() {
	vec4 scene = texture2D(uSceneTex, vUv);
	float coverage = clamp(scene.a, 0.0, 1.0);
	if (coverage < 1e-4) {
		gl_FragColor = vec4(0.0);
		return;
	}
	vec3 lin = max(scene.rgb / coverage, vec3(0.0));
	float ao = clamp(texture2D(uAoTex, vUv).r, 0.35, 1.0);

	// Contact shadow takes the hue of the clay it falls on (multi-bounce), so
	// seams deepen without the brown cast that made bright skin look dirty.
	vec3 multiBounce = clayMultiBounceAO(ao, clamp(lin, 0.05, 0.88));
	float luma = max(dot(lin, vec3(0.2126, 0.7152, 0.0722)), 1e-3);
	vec3 hue = clamp(lin / luma, 0.0, 2.0);
	vec3 crease = mix(vec3(1.0), hue, 0.15 * (1.0 - ao));
	lin *= mix(vec3(1.0), multiBounce * crease, 0.75);

	vec3 toned = clayStudioGrade(lin);
	vec3 srgb = clamp(linearToSrgb(toned), 0.0, 1.0);
	gl_FragColor = vec4(srgb * coverage, coverage);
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

export type ClayPost = {
	render(args: AvatarShaderRenderArgs): void;
	resize(width: number, height: number): void;
	dispose(): void;
};

type Targets = {
	scene: WebGLRenderTarget;
	aoRaw: WebGLRenderTarget;
	aoBlurA: WebGLRenderTarget;
	aoBlurB: WebGLRenderTarget;
};

/**
 * Offscreen linear render target with resolved depth + half-res dual-ring contact SSAO
 * + bilateral blur + multi-bounce clay composite. Lazily allocated only when clay is active.
 */
export function createClayPost(): ClayPost {
	let targets: Targets | undefined;
	let quadGeo: BufferGeometry | undefined;
	let aoMat: ShaderMaterial | undefined;
	let blurMat: ShaderMaterial | undefined;
	let compositeMat: ShaderMaterial | undefined;
	let aoScene: Scene | undefined;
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
		const depthTexture = new DepthTexture(w, h, UnsignedIntType);
		depthTexture.format = DepthFormat;
		depthTexture.minFilter = NearestFilter;
		depthTexture.magFilter = NearestFilter;

		const halfTarget = () =>
			new WebGLRenderTarget(scaled(w, 2), scaled(h, 2), {
				format: RGBAFormat,
				type: UnsignedByteType,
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
				resolveDepthBuffer: true,
				depthTexture,
				samples,
			}),
			aoRaw: halfTarget(),
			aoBlurA: halfTarget(),
			aoBlurB: halfTarget(),
		};

		quadGeo = createFullscreenTriangle();
		postCam = new OrthographicCamera(-1, 1, 1, -1, 0, 1);

		aoMat = new ShaderMaterial({
			uniforms: {
				uDepthTex: { value: depthTexture },
				uResolution: { value: new Vector2(scaled(w, 2), scaled(h, 2)) },
				uOrthoSizeMm: { value: new Vector2(1000, 1000) },
				uDepthRangeMm: { value: 5000 },
			},
			vertexShader: fullscreenVertex,
			fragmentShader: aoFragment,
			depthTest: false,
			depthWrite: false,
			blending: NoBlending,
		});
		blurMat = new ShaderMaterial({
			uniforms: {
				uAoTex: { value: targets.aoRaw.texture },
				uDepthTex: { value: depthTexture },
				uTexelOffset: { value: new Vector2() },
				uDepthRangeMm: { value: 5000 },
			},
			vertexShader: fullscreenVertex,
			fragmentShader: bilateralFragment,
			depthTest: false,
			depthWrite: false,
			blending: NoBlending,
		});
		compositeMat = new ShaderMaterial({
			uniforms: {
				uSceneTex: { value: targets.scene.texture },
				uAoTex: { value: targets.aoBlurB.texture },
			},
			vertexShader: fullscreenVertex,
			fragmentShader: compositeFragment,
			transparent: true,
			premultipliedAlpha: true,
			depthTest: false,
			depthWrite: false,
			blending: NoBlending,
		});

		aoScene = createPassScene(quadGeo, aoMat);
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
		if (!targets || !aoMat) return;
		targets.scene.setSize(w, h);
		const hw = scaled(w, 2);
		const hh = scaled(h, 2);
		targets.aoRaw.setSize(hw, hh);
		targets.aoBlurA.setSize(hw, hh);
		targets.aoBlurB.setSize(hw, hh);
		(aoMat.uniforms.uResolution!.value as Vector2).set(hw, hh);
	}

	return {
		render({ renderer, scene, camera }) {
			renderer.getDrawingBufferSize(sizeVec);
			const w = Math.max(1, Math.round(sizeVec.x));
			const h = Math.max(1, Math.round(sizeVec.y));
			if (!targets) allocate(renderer, w, h);
			else resizeTargets(w, h);
			const t = targets!;

			let orthoWidthMm = 1200;
			let orthoHeightMm = 1200;
			let depthRangeMm = 5000;
			if (camera instanceof OrthographicCamera) {
				orthoWidthMm = Math.abs(camera.right - camera.left) * 1000;
				orthoHeightMm = Math.abs(camera.top - camera.bottom) * 1000;
				depthRangeMm = Math.max(1, (camera.far - camera.near) * 1000);
			}
			(aoMat!.uniforms.uOrthoSizeMm!.value as Vector2).set(
				orthoWidthMm,
				orthoHeightMm,
			);
			aoMat!.uniforms.uDepthRangeMm!.value = depthRangeMm;
			blurMat!.uniforms.uDepthRangeMm!.value = depthRangeMm;

			const prevTarget = renderer.getRenderTarget();
			const prevAutoClear = renderer.autoClear;
			renderer.getClearColor(prevClearColor);
			const prevClearAlpha = renderer.getClearAlpha();

			renderer.autoClear = false;
			renderer.setClearColor(0x000000, 0);

			// 1. Render linear clay scene + resolved depth.
			renderer.setRenderTarget(t.scene);
			renderer.clear(true, true, false);
			renderer.render(scene, camera);

			// 2. Half-res dual-ring contact AO.
			renderer.setRenderTarget(t.aoRaw);
			renderer.clear(true, false, false);
			renderer.render(aoScene!, postCam!);

			// 3. Depth-aware separable bilateral blur (H then V).
			const hw = t.aoBlurA.width;
			const hh = t.aoBlurA.height;
			blurMat!.uniforms.uAoTex!.value = t.aoRaw.texture;
			(blurMat!.uniforms.uTexelOffset!.value as Vector2).set(0.85 / hw, 0);
			renderer.setRenderTarget(t.aoBlurA);
			renderer.clear(true, false, false);
			renderer.render(blurScene!, postCam!);

			blurMat!.uniforms.uAoTex!.value = t.aoBlurA.texture;
			(blurMat!.uniforms.uTexelOffset!.value as Vector2).set(0, 0.85 / hh);
			renderer.setRenderTarget(t.aoBlurB);
			renderer.clear(true, false, false);
			renderer.render(blurScene!, postCam!);

			// 4. Composite multi-bounce coloured AO + filmic studio tone into output.
			// A caller drawing the cockpit first owns the colour buffer.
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
			if (targets) {
				targets.scene.depthTexture?.dispose();
				for (const target of Object.values(targets)) target.dispose();
			}
			quadGeo?.dispose();
			aoMat?.dispose();
			blurMat?.dispose();
			compositeMat?.dispose();
			targets = undefined;
			quadGeo = undefined;
			aoMat = undefined;
			blurMat = undefined;
			compositeMat = undefined;
			aoScene = undefined;
			blurScene = undefined;
			compositeScene = undefined;
			postCam = undefined;
			currentW = 0;
			currentH = 0;
		},
	};
}

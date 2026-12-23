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
	WebGLRenderTarget,
	type WebGLRenderer,
} from "three";

export type BackdropPostOptions = {
	bloomStrength: number;
	bloomThreshold: number;
};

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

const compositeFragment = /* glsl */ `
uniform sampler2D uScene;
uniform sampler2D uBloom;
uniform float uBloomStrength;
varying vec2 vUv;

vec3 filmTone(vec3 x) {
	const float knee = 0.58;
	const float ceiling = 0.91;
	const float span = ceiling - knee;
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
	vec3 bloom = uBloomStrength > 0.004 ? texture2D(uBloom, vUv).rgb : vec3(0.0);
	vec3 col = filmTone(max(base + bloom * uBloomStrength, vec3(0.0)));
	// Purely spatial dither keeps reduced-motion frames byte-identical.
	col += (ign(gl_FragCoord.xy) - 0.5) / 255.0;
	gl_FragColor = vec4(clamp(col, 0.0, 0.95), 1.0);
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
 * MSAA/HalfFloat scene target (with clean fallback), 2-level Dual Kawase selective bloom,
 * C1 filmic soft-shoulder tone curve rolling off below 0.91, and spatial-only IGN dithering.
 */
export function createBackdropPost(renderer: WebGLRenderer) {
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
		uniforms: {
			uScene: { value: null },
			uBloom: { value: null },
			uBloomStrength: { value: 0 },
		},
	});

	const mesh = new Mesh(quad, compMat);
	mesh.frustumCulled = false;
	passScene.add(mesh);

	let sceneTarget: WebGLRenderTarget | null = null;
	let bloomA: WebGLRenderTarget | null = null;
	let bloomB: WebGLRenderTarget | null = null;
	let bloomUp: WebGLRenderTarget | null = null;
	let curW = 0;
	let curH = 0;

	function dropTargets() {
		sceneTarget?.dispose();
		bloomA?.dispose();
		bloomB?.dispose();
		bloomUp?.dispose();
		sceneTarget = bloomA = bloomB = bloomUp = null;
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
			const aw = Math.max(1, Math.ceil(pw / 4));
			const ah = Math.max(1, Math.ceil(ph / 4));
			const bw = Math.max(1, Math.ceil(pw / 8));
			const bh = Math.max(1, Math.ceil(ph / 8));
			const ba = makeTarget(aw, ah, attempt.half, 0, false);
			const bb = makeTarget(bw, bh, attempt.half, 0, false);
			const bu = makeTarget(aw, ah, attempt.half, 0, false);
			if (
				isTargetComplete(renderer, st) &&
				isTargetComplete(renderer, ba) &&
				isTargetComplete(renderer, bb) &&
				isTargetComplete(renderer, bu)
			) {
				useHalfFloat = attempt.half;
				useSamples = attempt.samples;
				sceneTarget = st;
				bloomA = ba;
				bloomB = bb;
				bloomUp = bu;
				curW = pw;
				curH = ph;
				usable = true;
				return;
			}
			st.dispose();
			ba.dispose();
			bb.dispose();
			bu.dispose();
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

	return {
		resize(width: number, height: number, pixels: number) {
			const pw = Math.max(1, Math.round(width * pixels));
			const ph = Math.max(1, Math.round(height * pixels));
			if (pw === curW && ph === curH && sceneTarget) return;
			allocate(pw, ph);
		},
		render(drawScene: () => void, options: BackdropPostOptions) {
			if (!usable || !sceneTarget || !bloomA || !bloomB || !bloomUp) {
				renderer.setRenderTarget(null);
				drawScene();
				return;
			}
			renderer.setRenderTarget(sceneTarget);
			renderer.clear(true, true, false);
			drawScene();

			const useBloom = options.bloomStrength > 0.004;
			if (useBloom) {
				downMat.uniforms.uSource!.value = sceneTarget.texture;
				downMat.uniforms.uTexel!.value.set(1 / curW, 1 / curH);
				downMat.uniforms.uThreshold!.value = options.bloomThreshold;
				downMat.uniforms.uPrefilter!.value = 1;
				drawPass(downMat, bloomA);

				downMat.uniforms.uSource!.value = bloomA.texture;
				downMat.uniforms.uTexel!.value.set(1 / bloomA.width, 1 / bloomA.height);
				downMat.uniforms.uPrefilter!.value = 0;
				drawPass(downMat, bloomB);

				upMat.uniforms.uLow!.value = bloomB.texture;
				upMat.uniforms.uHigh!.value = bloomA.texture;
				upMat.uniforms.uTexel!.value.set(1 / bloomB.width, 1 / bloomB.height);
				drawPass(upMat, bloomUp);
			}

			compMat.uniforms.uScene!.value = sceneTarget.texture;
			compMat.uniforms.uBloom!.value = bloomUp.texture;
			compMat.uniforms.uBloomStrength!.value = useBloom
				? options.bloomStrength
				: 0;
			drawPass(compMat, null);
		},
		dispose() {
			dropTargets();
			quad.dispose();
			downMat.dispose();
			upMat.dispose();
			compMat.dispose();
		},
	};
}

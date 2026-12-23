import {
	BufferAttribute,
	BufferGeometry,
	Camera,
	CustomBlending,
	GLSL3,
	HalfFloatType,
	LinearFilter,
	Mesh,
	NoBlending,
	OneFactor,
	RawShaderMaterial,
	RedFormat,
	Scene,
	Vector2,
	Vector3,
	WebGLRenderTarget,
	type WebGLRenderer,
} from "three";
import { REPEAT, type Water } from "../../../parts/waters/kinds";
import { createSceneWaters } from "../../../parts/waters/three";
import { waveGlsl } from "../../../parts/waters/waves";

/**
 * The open sea on a fair day, as it lies over the diver: waves up to some 25 metres long and 0.8 high.
 * (The shared open sea runs under a gale: its light breaks up into grains a few metres down.)
 */
export const swell = {
	wind: { speed: 8, fetch: 40000, angle: 0.5 },
	chop: 1.1,
	cascades: [
		{
			size: REPEAT / 64,
			turn: [1, 0, 1],
			from: 1e9,
			to: 2,
			reach: 1800,
			lit: 1,
		},
		{
			size: REPEAT / 400,
			turn: [3, 4, 5],
			from: 2,
			to: 0.32,
			reach: 500,
			lit: 0.6,
		},
	],
	reach: { near: 450, low: 0.5, far: 1800 },
	ripples: { to: 0.05, calm: 0.008, gust: 0.012 },
	gusts: [23, 61],
	absorbs: [0.33, 0.058, 0.028],
	deep: [0.0016, 0.011, 0.034],
	clear: 60,
	caustics: { cells: [1531, 1201], pace: 1, bright: 1.6, sinks: 12 },
} satisfies Water;

/** The depths the webs are worked out for; between two of them they are blended. */
const LEVELS = [2, 5, 12, 30] as const;
/** Texels along a side of one level's picture; the four lie two by two in one texture. */
const TILE = 1024;
const f = (x: number) => x.toFixed(6);

/** A square of the surface whose light is followed down: finer near the eye, wider for the rest. */
type Window = {
	/** Metres along a side, the grid's cells along it, and the metres its middle lies ahead of the eye. */
	span: number;
	cells: number;
	ahead: number;
	/** It moves on in steps of whole texels and cells, so that its lines do not crawl. */
	step: number;
};
const NEARBY: Window = { span: 24, cells: 320, ahead: 7, step: 24 / 64 };
const FARTHER: Window = { span: 64, cells: 256, ahead: 19, step: 0.25 };
/** The finer web gives way to the wider one over these metres from the eye. */
const HANDOVER = [5, 17] as const;

/**
 * `causticAt(world)`: how much of the sunlight comes to a place under water, 1 on the average: the
 * waves gather it in moving lines. Needs uEye and uSunWater.
 */
export const websGlsl = /* glsl */ `
uniform sampler2D uWebNear;
uniform sampler2D uWebFar;
/** Each level's corner on the surface, the finer web's first. */
uniform vec2 uWebAt[${LEVELS.length * 2}];
uniform float uWebs;
float webTap(sampler2D web, vec2 uv, int level) {
	// Eased between the texels: near by, one of them covers many of the picture's.
	vec2 p = clamp(uv, vec2(${f(2.5 / TILE)}), vec2(${f(1 - 2.5 / TILE)})) * ${f(TILE)} - 0.5;
	vec2 i = floor(p);
	vec2 e = p - i;
	e = e * e * e * (e * (e * 6.0 - 15.0) + 10.0);
	return textureLod(web, ((i + e + 0.5) / ${f(TILE)} + vec2(float(level % 2), float(level / 2))) * 0.5, 0.0).r;
}
float webInside(vec2 uv, float edge) {
	vec2 e = smoothstep(vec2(0.0), vec2(edge), uv) * (1.0 - smoothstep(vec2(1.0 - edge), vec2(1.0), uv));
	return e.x * e.y;
}
float causticAt(vec3 world) {
	float d = -world.y;
	if (uWebs < 0.01 || d < 0.3) return 1.0;
	float level = clamp(log(d / ${f(LEVELS[0])}) / ${f(Math.log(LEVELS[3] / LEVELS[0]) / 3)}, 0.0, 2.999);
	int k = int(level);
	float t = level - float(k);
	vec2 above = world.xz + uSunWater.xz / uSunWater.y * d;
	float close = 1.0 - smoothstep(${f(HANDOVER[0])}, ${f(HANDOVER[1])}, length(world.xz - uEye.xz));
	float web = 0.0;
	for (int j = 0; j < 2; j++) {
		vec2 uv = (above - uWebAt[${LEVELS.length} + k + j]) / ${f(FARTHER.span)};
		float c = mix(1.0, webTap(uWebFar, uv, k + j), webInside(uv, 0.06));
		if (close > 0.0) {
			uv = (above - uWebAt[k + j]) / ${f(NEARBY.span)};
			float w = close * webInside(uv, 0.1);
			if (w > 0.0) c = mix(c, webTap(uWebNear, uv, k + j), w);
		}
		web += c * (j == 0 ? 1.0 - t : t);
	}
	return 1.0 + uWebs * (web - 1.0);
}
`;

/** The slope of the swell at p, none of its waves shorter than `cut` metres. */
export const swellGlsl = /* glsl */ `
${waveGlsl(swell)}
vec2 slopeTap(sampler2D slopes, vec2 uv, float lod) {
	// Smooth between the texels, so that the light bent by it has no corners.
	float size = float(textureSize(slopes, int(lod)).x);
	vec2 p = uv * size - 0.5;
	vec2 i = floor(p);
	vec2 t = p - i;
	vec2 s = 1.0 - t;
	vec2 w0 = s * s * s / 6.0;
	vec2 w1 = 2.0 / 3.0 - t * t * (2.0 - t) * 0.5;
	vec2 w3 = t * t * t / 6.0;
	vec2 g0 = w0 + w1;
	vec2 g1 = 1.0 - g0;
	vec2 a = (i - 0.5 + w1 / g0) / size;
	vec2 b = (i + 1.5 + w3 / g1) / size;
	return g0.y * (g0.x * textureLod(slopes, a, lod).xy + g1.x * textureLod(slopes, vec2(b.x, a.y), lod).xy)
		+ g1.y * (g0.x * textureLod(slopes, vec2(a.x, b.y), lod).xy + g1.x * textureLod(slopes, b, lod).xy);
}
vec2 swellSlope(vec2 p, float cut) {
	return ${swell.cascades
		.map(({ size, from }, i) => {
			const texel = size / 128;
			const read = `patchBack${i}(slopeTap(uSlope${i}, patchAt${i}(p), floor(log2(max(cut * ${f(0.5 / texel)}, 1.0)))))`;
			return from > 1e6 ? read : `(cut < ${f(from)} ? ${read} : vec2(0.0))`;
		})
		.join("\n\t\t+ ")};
}
`;

const precision = /* glsl */ `
precision highp float;
precision highp int;
precision highp sampler2D;
`;
const full = /* glsl */ `${precision}
void main() {
	gl_Position = vec4(float((gl_VertexID & 1) * 4 - 1), float((gl_VertexID & 2) * 2 - 1), 0.0, 1.0);
}
`;

/** A mesh that has nothing but its count: its shader works from the vertex's number. */
function bare(count: number, material: RawShaderMaterial, index?: Uint32Array) {
	const geometry = new BufferGeometry();
	if (index) geometry.setIndex(new BufferAttribute(index, 1));
	geometry.setDrawRange(0, count);
	const mesh = new Mesh(geometry, material);
	mesh.frustumCulled = false;
	const scene = new Scene();
	scene.matrixWorldAutoUpdate = false;
	scene.add(mesh);
	return {
		scene,
		dispose() {
			geometry.dispose();
			material.dispose();
		},
	};
}
/** One triangle over the whole picture. */
export const fullPass = (
	fragmentShader: string,
	uniforms: Record<string, { value: unknown }>,
) =>
	bare(
		3,
		new RawShaderMaterial({
			glslVersion: GLSL3,
			vertexShader: full,
			fragmentShader: `${precision}precision highp sampler2DShadow;\n${fragmentShader}`,
			uniforms,
			blending: NoBlending,
			depthTest: false,
			depthWrite: false,
		}),
	);

/** The squares of a grid of `cells` places a side, two triangles each. */
function squares(cells: number) {
	const index = new Uint32Array((cells - 1) ** 2 * 6);
	let k = 0;
	for (let y = 0; y < cells - 1; y++)
		for (let x = 0; x < cells - 1; x++) {
			const i = y * cells + x;
			index.set([i, i + 1, i + cells, i + 1, i + cells + 1, i + cells], k);
			k += 6;
		}
	return index;
}

/**
 * The webs of light the waves throw on what is under them. A grid on the surface is drawn as far
 * down as each level, every corner moved to where the light bent there arrives: where the grid is
 * drawn together the light is stronger by as much as its squares have shrunk.
 */
export function createLightWebs(renderer: WebGLRenderer) {
	const waters = createSceneWaters(renderer);
	const camera = new Camera();
	const target = () =>
		new WebGLRenderTarget(TILE * 2, TILE * 2, {
			format: RedFormat,
			type: HalfFloatType,
			minFilter: LinearFilter,
			magFilter: LinearFilter,
			depthBuffer: false,
			stencilBuffer: false,
		});
	const rough = target();
	const shared = {
		uSunAir: { value: new Vector3(0, 1, 0) },
		uCorner: { value: new Vector2() },
		uDepth: { value: 2 },
		uFrom: { value: rough.texture },
		uDir: { value: new Vector2() },
	};
	const windows = [NEARBY, FARTHER].map((window) => ({
		window,
		target: target(),
		grid: bare(
			(window.cells - 1) ** 2 * 6,
			new RawShaderMaterial({
				glslVersion: GLSL3,
				uniforms: { ...waters.uniforms(swell), ...shared },
				vertexShader: `${precision}
uniform vec3 uSunAir;
uniform vec2 uCorner;
uniform float uDepth;
out vec2 vOld;
${swellGlsl}
void main() {
	const int n = ${window.cells};
	vec2 at = (vec2(gl_VertexID % n, gl_VertexID / n) + 0.5) * ${f(window.span / window.cells)};
	// Waves shorter than five of its cells the grid cannot hold.
	vec2 g = swellSlope(uCorner + at, ${f((5 * window.span) / window.cells)});
	vec3 bent = refract(-uSunAir, normalize(vec3(-g.x, 1.0, -g.y)), 1.0 / 1.33);
	vec3 still = refract(-uSunAir, vec3(0.0, 1.0, 0.0), 1.0 / 1.33);
	vOld = at;
	vec2 now = at + (bent.xz / -bent.y - still.xz / -still.y) * uDepth;
	gl_Position = vec4(now * ${f(2 / window.span)} - 1.0, 0.0, 1.0);
}
`,
				fragmentShader: `${precision}
in vec2 vOld;
out vec4 light;
void main() {
	vec2 a = dFdx(vOld);
	vec2 b = dFdy(vOld);
	light = vec4(min(abs(a.x * b.y - a.y * b.x) * ${f((TILE / window.span) ** 2)}, 24.0));
}
`,
				blending: CustomBlending,
				blendSrc: OneFactor,
				blendDst: OneFactor,
				depthTest: false,
				depthWrite: false,
				// (Folded over, the grid shows its back.)
				side: 2,
			}),
			squares(window.cells),
		),
	}));
	const soften = fullPass(
		/* glsl */ `
uniform sampler2D uFrom;
uniform vec2 uDir;
out vec4 light;
void main() {
	vec2 low = floor(gl_FragCoord.xy / ${f(TILE)}) * ${f(TILE)} + 0.5;
	vec2 high = low + ${f(TILE - 1)};
	const float w[3] = float[3](6.0, 4.0, 1.0);
	float s = 0.0;
	for (int i = -2; i <= 2; i++)
		s += w[abs(i)] * texelFetch(uFrom, ivec2(clamp(gl_FragCoord.xy + uDir * float(i), low, high)), 0).r;
	light = vec4(s / 16.0);
}
`,
		shared,
	);
	const uniforms = {
		uWebNear: { value: windows[0]!.target.texture },
		uWebFar: { value: windows[1]!.target.texture },
		uWebAt: { value: LEVELS.flatMap(() => [new Vector2(), new Vector2()]) },
		uWebs: { value: 0 },
	};
	const pass = (to: WebGLRenderTarget, scene: Scene) => {
		renderer.setRenderTarget(to);
		renderer.render(scene, camera);
	};
	return {
		uniforms,
		/** Moves the swell on to `time`. */
		move: (time: number) => waters.move(swell, time),
		/**
		 * Draws the webs round the eye, looking `way`, for what lies between the depths `top` and
		 * `bottom`; `on` 0: none. Without `far` the web of the far window stays as it was.
		 */
		draw(at: {
			eye: Vector3;
			way: Vector3;
			sunAir: readonly number[];
			sunWater: readonly number[];
			top: number;
			bottom: number;
			on: number;
			far: boolean;
		}) {
			const on = at.sunAir[1]! > 0.03 ? at.on : 0;
			const first = uniforms.uWebs.value === 0;
			uniforms.uWebs.value = on < 0.01 ? 0 : on;
			if (on < 0.01) return;
			const before = renderer.getRenderTarget();
			const { autoClear } = renderer;
			renderer.autoClear = false;
			shared.uSunAir.value
				.set(at.sunAir[0]!, at.sunAir[1]!, at.sunAir[2]!)
				.normalize();
			const flat = Math.hypot(at.way.x, at.way.z) || 1;
			windows.forEach(({ window, target: own, grid }, w) => {
				if (w > 0 && !at.far && !first) return;
				own.viewport.set(0, 0, TILE * 2, TILE * 2);
				own.scissorTest = false;
				renderer.setRenderTarget(own);
				renderer.clear(true, false, false);
				LEVELS.forEach((depth, k) => {
					// Only the levels that something in sight is blended from.
					if ((LEVELS[k + 1] ?? Infinity) < at.top) return;
					if (k > 0 && LEVELS[k - 1]! > at.bottom) return;
					const corner = uniforms.uWebAt.value[w * LEVELS.length + k]!;
					const place = (eye: number, way: number, sun: number) =>
						Math.round(
							(eye +
								(way / flat) * window.ahead +
								(sun / at.sunWater[1]!) * depth -
								window.span / 2) /
								window.step,
						) * window.step;
					corner.set(
						place(at.eye.x, at.way.x, at.sunWater[0]!),
						place(at.eye.z, at.way.z, at.sunWater[2]!),
					);
					shared.uCorner.value.copy(corner);
					shared.uDepth.value = depth;
					const [x, y] = [(k % 2) * TILE, (k >> 1) * TILE];
					own.viewport.set(x, y, TILE, TILE);
					own.scissor.set(x, y, TILE, TILE);
					own.scissorTest = true;
					pass(own, grid.scene);
				});
				own.viewport.set(0, 0, TILE * 2, TILE * 2);
				own.scissorTest = false;
				// Softened along, and across on the way back.
				shared.uFrom.value = own.texture;
				shared.uDir.value.set(1, 0);
				pass(rough, soften.scene);
				shared.uFrom.value = rough.texture;
				shared.uDir.value.set(0, 1);
				pass(own, soften.scene);
			});
			renderer.setRenderTarget(before);
			renderer.autoClear = autoClear;
		},
		dispose() {
			for (const { target: own, grid } of windows) {
				own.dispose();
				grid.dispose();
			}
			rough.dispose();
			soften.dispose();
			waters.dispose();
		},
	};
}

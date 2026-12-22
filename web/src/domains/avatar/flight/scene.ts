import { ICE_HIGH, PATCH, createIceMesh } from "./ice-mesh";
import { cloudUniforms, createClouds } from "../clouds/march";
import { fullVertex, type CloudLayer } from "../clouds/volume";
import {
	createRangeTextures,
	rangeUniforms,
	type RangeTextures,
} from "../mountains";
import type { Atmosphere } from "../train/sky";
import { cloudLayers, wisps } from "./cloud-layers";
import type { FlightPose } from "./course";
import { flightCountries, type FlightCountry } from "./environment";
import {
	createDesertTextures,
	desertUniforms,
	type DesertTextures,
} from "./dunes";
import {
	TILE,
	desertOasis,
	desertRocks,
	footing,
	groundReady,
	desertAt,
	isles,
	plans,
	setDesert,
	setIsle,
	setMassif,
	stock,
} from "./ground";
import { ISLES_HIGH, isleStock } from "./isles";
import {
	FFT_SIZE,
	SEA_CHOP,
	SEA_PERIOD,
	butterflyFragment,
	cascades,
	evolveFragment,
	resolveFragment,
	seaFoam,
	spectrumOf,
} from "./ocean";
import { oasesAround } from "./oasis";
import {
	PALMS_SEEN,
	SHADED,
	createPalms,
	palmFragment,
	palmVertex,
	shadeFragment,
	shadeVertex,
} from "./palms";
import { sunOf } from "./sun";
import { FROTH_SIZE, frothPattern } from "./foam";
import {
	MAP_SIZE,
	MAP_SPAN,
	RING_FAR,
	rings,
	air,
	brightFragment,
	kawaseFragment,
	mapFragment,
	groundFragment,
	iceFragment,
	iceVertex,
	groundVertex,
	postFragment,
	skyFragment,
	skyVertex,
} from "./shaders";

/** Past this the ground has gone into the sky (inside the coarsest ring's square). */
const FAR = RING_FAR * 0.94;
/** A tall view, so that the ground below shows under the figure. */
const VIEW = (52 * Math.PI) / 180;

/**
 * Each country's air: how far one sees through the haze low down and how fast it thins upwards,
 * its tint, the haze on the horizon, the glare round the sun, how pale the sky is and how
 * deep its blue (the clean air over the sea), how strong the sun, the heat's shimmer, and the
 * picture's exposure and warmth.
 */
type Air = {
	visibility: number;
	thins: number;
	from: number;
	tint: [number, number, number];
	haze: number;
	glare: number;
	pale: number;
	blue: number;
	sun: number;
	heat: number;
	exposure: number;
	grade: [number, number, number];
};
const airs: Record<FlightCountry, Air> = {
	clouds: {
		visibility: 30000,
		thins: 1800,
		from: -600,
		tint: [1, 1, 1.02],
		haze: 0.3,
		glare: 0.5,
		pale: 0,
		blue: 0,
		sun: 1,
		heat: 0,
		exposure: 1.05,
		grade: [1, 1, 1],
	},
	ocean: {
		visibility: 26000,
		thins: 900,
		from: 0,
		tint: [0.97, 1, 1.03],
		haze: 0.3,
		glare: 0.6,
		pale: 0,
		blue: 0.45,
		sun: 1,
		heat: 0,
		exposure: 1.1,
		grade: [1, 1, 1],
	},
	desert: {
		visibility: 14000,
		thins: 650,
		from: 0,
		tint: [1.07, 0.98, 0.86],
		haze: 0.45,
		glare: 1,
		pale: 0.04,
		blue: 0.3,
		sun: 1.25,
		heat: 1,
		exposure: 0.92,
		grade: [1.05, 1, 0.94],
	},
	glacier: {
		visibility: 15000,
		thins: 1500,
		from: -300,
		tint: [0.9, 0.98, 1.08],
		haze: 0.55,
		glare: 0.6,
		pale: 0.38,
		blue: -0.25,
		sun: 0.85,
		heat: 0,
		exposure: 1,
		grade: [0.92, 1, 1.09],
	},
};

const airUniforms = [
	"uSunDir",
	"uSunColour",
	"uSunStrength",
	"uSkyTop",
	"uHorizon",
	"uSkyAmbient",
	"uGroundAmbient",
	"uNight",
	"uHazeTint",
	"uHaze",
	"uGlare",
	"uFog",
] as const;
/** The country's mountains, or its islands', for a program that draws them, on units 9 and 10. */
function setRange(
	range: RangeTextures,
	at: Program["at"],
	land: FlightCountry,
	{ tile, x, z }: FlightPose,
) {
	if (land === "desert") return;
	const standing = land === "ocean" ? isles : plans[land];
	range.set(at, standing, x, z, tile[0] * TILE, tile[1] * TILE, 9);
}
const groundUniforms = [
	"uViewProj",
	"uCam",
	"uRing",
	"uPatch",
	"uInner",
	"uFar",
	"uNoiseTile",
	"uTime",
	"uHeight",
	"uMapCentre",
	"uMapShift",
	"uMirror",
	"uWater",
	"uReflection",
	"uScreen",
	...rangeUniforms,
	...desertUniforms,
	"uOases",
	"uShade",
	"uShadeAt",
	"uGroveAt",
	...cascades.flatMap((_, i) => [`uShift${i}`, `uSlope${i}`]),
	"uFroth",
	...airUniforms,
	...cloudUniforms,
] as const;

type Program = {
	program: WebGLProgram;
	at: Record<string, WebGLUniformLocation | null>;
};

/** A program sent off to compile and link, not yet asked whether it did: that waits for it. */
type Started = { program: WebGLProgram; shaders: WebGLShader[] };

function start(
	gl: WebGL2RenderingContext,
	vertex: string,
	fragment: string,
): Started {
	const program = gl.createProgram();
	if (!program) throw new Error("Flight unavailable");
	const shaders = (
		[
			[gl.VERTEX_SHADER, vertex],
			[gl.FRAGMENT_SHADER, fragment],
		] as const
	).map(([type, source]) => {
		const shader = gl.createShader(type);
		if (!shader) throw new Error("Flight unavailable");
		gl.shaderSource(shader, source);
		gl.compileShader(shader);
		gl.attachShader(program, shader);
		return shader;
	});
	gl.linkProgram(program);
	return { program, shaders };
}

/** Waits for a started program and says why when it failed. */
function finish(
	gl: WebGL2RenderingContext,
	{ program, shaders }: Started,
	uniforms: readonly string[],
): Program {
	const linked = gl.getProgramParameter(program, gl.LINK_STATUS);
	const log = linked
		? ""
		: shaders.map((shader) => gl.getShaderInfoLog(shader)).join("\n") ||
			gl.getProgramInfoLog(program);
	for (const shader of shaders) gl.deleteShader(shader);
	if (!linked) {
		gl.deleteProgram(program);
		throw new Error(`Flight unavailable: ${log || "program did not link"}`);
	}
	const at: Program["at"] = {};
	for (const name of uniforms) at[name] = gl.getUniformLocation(program, name);
	return { program, at };
}

/** A ring's grid is cut into BLOCKS × BLOCKS squares, so the parts out of sight are not drawn. */
const BLOCKS = 8;

/**
 * One ring's grid: (2·half + 1)² points in whole steps from the centre; its triangles, then
 * the same ring's triangles over every other point, for the mirrored ground. Both run square by
 * square (row of squares by row), each square's triangles together: `fineCount` and
 * `coarseCount` are one square's.
 */
function grid(half: number) {
	const side = half * 2 + 1;
	const points = new Float32Array(side * side * 2);
	for (let j = 0; j < side; j++)
		for (let i = 0; i < side; i++)
			points.set([i - half, j - half], (j * side + i) * 2);
	const cells = half * 2;
	const block = cells / BLOCKS;
	const fineCount = block * block * 6;
	const coarseCount = (block / 2) * (block / 2) * 6;
	const indices = new Uint16Array((fineCount + coarseCount) * BLOCKS * BLOCKS);
	let k = 0;
	for (const step of [1, 2])
		for (let bj = 0; bj < BLOCKS; bj++)
			for (let bi = 0; bi < BLOCKS; bi++)
				for (let j = bj * block; j < (bj + 1) * block; j += step)
					for (let i = bi * block; i < (bi + 1) * block; i += step) {
						const a = j * side + i;
						const b = a + step;
						const c = a + side * step;
						const d = c + step;
						// Every cell split along the same diagonal, a to d, as the rings' shapes are matched.
						indices.set([a, c, d, a, d, b], k);
						k += 6;
					}
	return { points, indices, fineCount, coarseCount };
}

/**
 * The lowest and highest each land's ground and sea come, metres, with room to spare (sampled
 * from heightAt over many tiles, then widened by the unseen detail and a fifth).
 */
const groundSpan: Record<FlightCountry, readonly [number, number]> = {
	clouds: [-340, 3000],
	ocean: [-30, ISLES_HIGH],
	desert: [-50, 230],
	glacier: [0, 3600],
};

/**
 * Whether a box, given relative to the eye, lies wholly out of the picture `m` (column-major,
 * from eye-relative metres to clip space): all its corners behind the eye, or past one edge.
 */
export function outOfSight(
	m: Float32Array,
	x0: number,
	x1: number,
	y0: number,
	y1: number,
	z0: number,
	z1: number,
) {
	let left = 0;
	let right = 0;
	let below = 0;
	let above = 0;
	let behind = 0;
	for (let n = 0; n < 8; n++) {
		const x = n & 1 ? x1 : x0;
		const y = n & 2 ? y1 : y0;
		const z = n & 4 ? z1 : z0;
		const cx = m[0]! * x + m[4]! * y + m[8]! * z + m[12]!;
		const cy = m[1]! * x + m[5]! * y + m[9]! * z + m[13]!;
		const cw = m[3]! * x + m[7]! * y + m[11]! * z + m[15]!;
		if (cw <= 0) behind++;
		if (cx < -cw) left++;
		if (cx > cw) right++;
		if (cy < -cw) below++;
		if (cy > cw) above++;
	}
	return (
		behind === 8 || left === 8 || right === 8 || below === 8 || above === 8
	);
}

/** Rotation from the world to the eye (rows: right, up, back), for yaw, pitch and roll. */
function eyeBasis(yaw: number, pitch: number, roll: number) {
	const forward = [
		Math.sin(yaw) * Math.cos(pitch),
		Math.sin(pitch),
		-Math.cos(yaw) * Math.cos(pitch),
	];
	const flatRight = [Math.cos(yaw), 0, Math.sin(yaw)];
	// Up, square to forward and the level right.
	const up0 = [
		flatRight[1]! * forward[2]! - flatRight[2]! * forward[1]!,
		flatRight[2]! * forward[0]! - flatRight[0]! * forward[2]!,
		flatRight[0]! * forward[1]! - flatRight[1]! * forward[0]!,
	];
	const c = Math.cos(roll);
	const s = Math.sin(roll);
	// Rolling right: the right wing dips, the up leans to the right.
	const right = flatRight.map((r, i) => r * c - up0[i]! * s);
	const up = up0.map((u, i) => u * c + flatRight[i]! * s);
	return { right, up, forward };
}

/** The sky's colours come for the screen; the drawing works in linear light. */
const linear = (c: readonly number[]) =>
	c.map((v) => Math.max(0, v) ** 2.2) as [number, number, number];

export type FlightScene = ReturnType<typeof createFlightScene>;

/**
 * The flight drawn with WebGL2 alone: rings of ground shaped in the vertex shader around the eye
 * (each fixed to the world's grid, so nothing swims), the country's own surface worked out per
 * pixel, and the sky behind, into a multisampled picture in linear light; then the clouds, marched
 * through at half the size; then both put together and brought to the screen's range.
 */
export function createFlightScene(canvas: HTMLCanvasElement) {
	const context = canvas.getContext("webgl2", {
		antialias: false,
		alpha: false,
		depth: false,
		stencil: false,
		powerPreference: "high-performance",
		preserveDrawingBuffer: false,
	});
	if (!context) throw new Error("Flight unavailable");
	const gl: WebGL2RenderingContext = context;
	if (!gl.getExtension("EXT_color_buffer_float"))
		throw new Error("Flight unavailable: no float pictures");
	// Every country's program is sent off at once (in parallel where the browser can), so going
	// over to another country later finds it ready instead of stopping the page to compile it.
	gl.getExtension("KHR_parallel_shader_compile");
	const started = new Map<string, Started>(
		flightCountries.flatMap((land) => [
			[land, start(gl, groundVertex(land), groundFragment(land))],
			[`${land} map`, start(gl, fullVertex, mapFragment(land))],
		]),
	);
	started.set("ice", start(gl, iceVertex, iceFragment));
	const iceMesh = createIceMesh(gl, FAR);
	started.set("palms", start(gl, palmVertex, palmFragment));
	started.set("palms' shade", start(gl, shadeVertex, shadeFragment));
	const palms = createPalms(gl);
	const programs = new Map<string, Program>();
	const programOf = (name: string, uniforms: readonly string[]) => {
		let program = programs.get(name);
		if (!program) {
			program = finish(gl, started.get(name)!, uniforms);
			started.delete(name);
			programs.set(name, program);
		}
		return program;
	};
	const groundOf = (land: FlightCountry) => programOf(land, groundUniforms);
	const mapOf = (land: FlightCountry) =>
		programOf(`${land} map`, [
			"uMapStart",
			"uMapFrom",
			"uNoiseTile",
			"uOases",
			...rangeUniforms,
			...desertUniforms,
		]);
	const sky = finish(gl, start(gl, skyVertex, skyFragment), [
		"uSkyRay",
		"uCam",
		...airUniforms,
		...cloudUniforms,
	]);
	const clouds = createClouds(gl, { air, airUniforms });
	const bright = finish(gl, start(gl, fullVertex, brightFragment), [
		"uScene",
		"uClouds",
		"uClouded",
	]);
	const kawase = finish(gl, start(gl, fullVertex, kawaseFragment), ["uSource"]);
	const post = finish(gl, start(gl, fullVertex, postFragment), [
		"uScene",
		"uClouds",
		"uGlow1",
		"uGlow2",
		"uGlow3",
		"uClouded",
		"uSkyRay",
		"uSunDir",
		"uSunColour",
		"uSunStrength",
		"uNight",
		"uSunAt",
		"uHeat",
		"uTime",
		"uExposure",
		"uGrade",
	]);
	/** The rings' grids, one for each fineness the countries use. */
	const grids = new Map(
		[...new Set(Object.values(rings).map(({ half }) => half))].map((half) => {
			const { points, indices, fineCount, coarseCount } = grid(half);
			const vao = gl.createVertexArray();
			gl.bindVertexArray(vao);
			const vertexBuffer = gl.createBuffer();
			gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
			gl.bufferData(gl.ARRAY_BUFFER, points, gl.STATIC_DRAW);
			gl.enableVertexAttribArray(0);
			gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
			const indexBuffer = gl.createBuffer();
			gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
			gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
			gl.bindVertexArray(null);
			return [
				half,
				{ vao, vertexBuffer, indexBuffer, fineCount, coarseCount },
			] as const;
		}),
	);
	const empty = gl.createVertexArray();

	/**
	 * The wind's sea (./ocean.ts), made the first time the ocean is drawn: each patch's starting
	 * spectrum; two pairs of float pictures the FFT passes go back and forth between; and each
	 * patch's fields for drawing, with their smaller levels, the shift in two that take turns so
	 * the foam can be carried on from the last picture; and the pattern the foam tears into.
	 */
	type Sea = {
		froth: WebGLTexture;
		starts: WebGLTexture[];
		work: { textures: WebGLTexture[]; frame: WebGLFramebuffer }[];
		shifts: WebGLTexture[][];
		slopes: WebGLTexture[];
		frames: WebGLFramebuffer[][];
		evolve: Program;
		pass: Program;
		resolve: Program;
		turn: number;
		last: number;
	};
	let sea: Sea | undefined;
	// The sea's programs are put to the driver now with the others, and taken the first time.
	const seaStarted = {
		evolve: start(gl, fullVertex, evolveFragment),
		pass: start(gl, fullVertex, butterflyFragment),
		resolve: start(gl, fullVertex, resolveFragment),
	};
	const anisotropy = gl.getExtension("EXT_texture_filter_anisotropic");
	const seaTexture = (format: number, levels: number, size = FFT_SIZE) => {
		const texture = gl.createTexture();
		gl.bindTexture(gl.TEXTURE_2D, texture);
		gl.texStorage2D(gl.TEXTURE_2D, levels, format, size, size);
		const filtered = levels > 1;
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
		gl.texParameteri(
			gl.TEXTURE_2D,
			gl.TEXTURE_MIN_FILTER,
			filtered ? gl.LINEAR_MIPMAP_LINEAR : gl.NEAREST,
		);
		gl.texParameteri(
			gl.TEXTURE_2D,
			gl.TEXTURE_MAG_FILTER,
			filtered ? gl.LINEAR : gl.NEAREST,
		);
		if (filtered && anisotropy)
			gl.texParameterf(
				gl.TEXTURE_2D,
				anisotropy.TEXTURE_MAX_ANISOTROPY_EXT,
				Math.min(
					8,
					gl.getParameter(anisotropy.MAX_TEXTURE_MAX_ANISOTROPY_EXT) as number,
				),
			);
		return texture;
	};
	const frameOf = (textures: WebGLTexture[]) => {
		const frame = gl.createFramebuffer();
		gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
		textures.forEach((texture, i) =>
			gl.framebufferTexture2D(
				gl.FRAMEBUFFER,
				gl.COLOR_ATTACHMENT0 + i,
				gl.TEXTURE_2D,
				texture,
				0,
			),
		);
		gl.drawBuffers(textures.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
		return frame;
	};
	function makeSea(): Sea {
		const levels = Math.log2(FFT_SIZE) + 1;
		const starts = cascades.map((cascade, i) => {
			const texture = seaTexture(gl.RGBA32F, 1);
			gl.texSubImage2D(
				gl.TEXTURE_2D,
				0,
				0,
				0,
				FFT_SIZE,
				FFT_SIZE,
				gl.RGBA,
				gl.FLOAT,
				spectrumOf(cascade, 7919 * (i + 1)),
			);
			return texture;
		});
		const work = [0, 1].map(() => {
			const textures = [seaTexture(gl.RGBA32F, 1), seaTexture(gl.RGBA32F, 1)];
			return { textures, frame: frameOf(textures) };
		});
		const shifts = cascades.map(() => [
			seaTexture(gl.RGBA16F, levels),
			seaTexture(gl.RGBA16F, levels),
		]);
		const slopes = cascades.map(() => seaTexture(gl.RGBA16F, levels));
		const frames = cascades.map((_, i) =>
			[0, 1].map((turn) => frameOf([shifts[i]![turn]!, slopes[i]!])),
		);
		// The foam starts with none.
		for (const pair of frames)
			for (const frame of pair) {
				gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
				gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
			}
		gl.bindFramebuffer(gl.FRAMEBUFFER, null);
		const froth = seaTexture(gl.RG8, Math.log2(FROTH_SIZE) + 1, FROTH_SIZE);
		gl.texSubImage2D(
			gl.TEXTURE_2D,
			0,
			0,
			0,
			FROTH_SIZE,
			FROTH_SIZE,
			gl.RG,
			gl.UNSIGNED_BYTE,
			frothPattern(),
		);
		gl.generateMipmap(gl.TEXTURE_2D);
		return {
			froth,
			starts,
			work,
			shifts,
			slopes,
			frames,
			evolve: finish(gl, seaStarted.evolve, ["uStart", "uSize", "uTime"]),
			pass: finish(gl, seaStarted.pass, ["uA", "uB", "uSpan", "uAcross"]),
			resolve: finish(gl, seaStarted.resolve, [
				"uA",
				"uB",
				"uFoam",
				"uFade",
				"uAdd",
				"uBias",
				"uChop",
			]),
			turn: 0,
			last: Number.NaN,
		};
	}
	/** Moves the wind's sea on to `seconds`. */
	function moveSea(seconds: number) {
		sea ??= makeSea();
		const { last } = sea;
		// Come upon anew, it already has the foam of the waves that broke before: gathered over the
		// last few seconds at once, so that the first picture (and a still one) shows it.
		if (!(seconds >= last && seconds - last < seaFoam.lasts))
			for (let back = seaFoam.lasts * 2; back > 0; back -= 0.25)
				stepSea(sea, seconds - back, 0.25);
		stepSea(sea, seconds, Math.min(0.25, Math.max(0, seconds - last) || 0));
	}
	/** For each patch, the sea at `seconds`, back from the frequencies, and its fields; its foam `step` seconds on. */
	function stepSea(s: Sea, seconds: number, step: number) {
		s.last = seconds;
		s.turn = 1 - s.turn;
		gl.disable(gl.DEPTH_TEST);
		gl.disable(gl.CULL_FACE);
		gl.bindVertexArray(empty);
		gl.viewport(0, 0, FFT_SIZE, FFT_SIZE);
		const bind = (unit: number, texture: WebGLTexture) => {
			gl.activeTexture(gl.TEXTURE0 + unit);
			gl.bindTexture(gl.TEXTURE_2D, texture);
		};
		cascades.forEach((cascade, i) => {
			gl.bindFramebuffer(gl.FRAMEBUFFER, s.work[0]!.frame);
			gl.useProgram(s.evolve.program);
			bind(0, s.starts[i]!);
			gl.uniform1i(s.evolve.at.uStart!, 0);
			gl.uniform1f(s.evolve.at.uSize!, cascade.size);
			gl.uniform1f(s.evolve.at.uTime!, seconds % SEA_PERIOD);
			gl.drawArrays(gl.TRIANGLES, 0, 3);
			gl.useProgram(s.pass.program);
			gl.uniform1i(s.pass.at.uA!, 0);
			gl.uniform1i(s.pass.at.uB!, 1);
			let from = 0;
			for (const across of [1, 0])
				for (let span = 1; span < FFT_SIZE; span *= 2) {
					gl.bindFramebuffer(gl.FRAMEBUFFER, s.work[1 - from]!.frame);
					bind(0, s.work[from]!.textures[0]!);
					bind(1, s.work[from]!.textures[1]!);
					gl.uniform1i(s.pass.at.uSpan!, span);
					gl.uniform1i(s.pass.at.uAcross!, across);
					gl.drawArrays(gl.TRIANGLES, 0, 3);
					from = 1 - from;
				}
			gl.bindFramebuffer(gl.FRAMEBUFFER, s.frames[i]![s.turn]!);
			gl.useProgram(s.resolve.program);
			bind(0, s.work[from]!.textures[0]!);
			bind(1, s.work[from]!.textures[1]!);
			bind(2, s.shifts[i]![1 - s.turn]!);
			gl.uniform1i(s.resolve.at.uA!, 0);
			gl.uniform1i(s.resolve.at.uB!, 1);
			gl.uniform1i(s.resolve.at.uFoam!, 2);
			gl.uniform1f(s.resolve.at.uFade!, Math.exp(-step / seaFoam.lasts));
			gl.uniform1f(s.resolve.at.uAdd!, step * seaFoam.gathers);
			gl.uniform1f(s.resolve.at.uBias!, cascade.breaks);
			gl.uniform1f(s.resolve.at.uChop!, SEA_CHOP);
			gl.drawArrays(gl.TRIANGLES, 0, 3);
			for (const texture of [s.shifts[i]![s.turn]!, s.slopes[i]!]) {
				gl.bindTexture(gl.TEXTURE_2D, texture);
				gl.generateMipmap(gl.TEXTURE_2D);
			}
		});
		gl.activeTexture(gl.TEXTURE0);
		gl.bindFramebuffer(gl.FRAMEBUFFER, null);
	}
	/** The sea's fields for the ground's program, on units 4 and up, and the foam's pattern on 11. */
	function setSea(at: Program["at"]) {
		if (!sea || !at.uShift0) return;
		cascades.forEach((_, i) => {
			gl.activeTexture(gl.TEXTURE4 + i * 2);
			gl.bindTexture(gl.TEXTURE_2D, sea!.shifts[i]![sea!.turn]!);
			gl.uniform1i(at[`uShift${i}`]!, 4 + i * 2);
			gl.activeTexture(gl.TEXTURE5 + i * 2);
			gl.bindTexture(gl.TEXTURE_2D, sea!.slopes[i]!);
			gl.uniform1i(at[`uSlope${i}`]!, 5 + i * 2);
		});
		gl.activeTexture(gl.TEXTURE11);
		gl.bindTexture(gl.TEXTURE_2D, sea.froth);
		gl.uniform1i(at.uFroth!, 11);
		gl.activeTexture(gl.TEXTURE0);
	}
	function dropSea() {
		if (!sea) {
			for (const { program, shaders } of Object.values(seaStarted)) {
				for (const shader of shaders) gl.deleteShader(shader);
				gl.deleteProgram(program);
			}
			return;
		}
		for (const texture of [
			sea.froth,
			...sea.starts,
			...sea.work.flatMap((w) => w.textures),
			...sea.shifts.flat(),
			...sea.slopes,
		])
			gl.deleteTexture(texture);
		for (const frame of [...sea.work.map((w) => w.frame), ...sea.frames.flat()])
			gl.deleteFramebuffer(frame);
		for (const program of [sea.evolve, sea.pass, sea.resolve])
			gl.deleteProgram(program.program);
		sea = undefined;
	}

	const range = createRangeTextures(gl, stock, anisotropy, setMassif);
	const drowned = createRangeTextures(gl, isleStock, anisotropy, setIsle);
	const dunes = createDesertTextures(gl, anisotropy, setDesert);
	/** What a country's ground is made of, off the page's thread, before it can be drawn. */
	const groundsOf: Record<FlightCountry, RangeTextures | DesertTextures> = {
		clouds: range,
		glacier: range,
		ocean: drowned,
		desert: dunes,
	};
	/** The desert for a program that draws it, on units 9 to 12. */
	function setDunes(at: Program["at"], { tile, x, z }: FlightPose) {
		const from = [tile[0] * TILE, tile[1] * TILE] as const;
		dunes.set(at, desertRocks(), x, z, ...from, 9);
		gl.uniform4fv(
			at.uOases!,
			oasesAround(desertOasis, from[0] + x, from[1] + z, ...from).data,
		);
	}

	// The pictures drawn into: multisampled, then resolved for the later passes to read.
	const samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES) as number);
	const msColour = gl.createRenderbuffer();
	const msDepth = gl.createRenderbuffer();
	const msFrame = gl.createFramebuffer();
	const sceneTexture = gl.createTexture();
	const sceneFrame = gl.createFramebuffer();
	const reflectTexture = gl.createTexture();
	const reflectDepth = gl.createRenderbuffer();
	const reflectFrame = gl.createFramebuffer();
	/** The glow: what is bright, at half the size, then softened at a quarter, an eighth and a sixteenth. */
	const glows = Array.from({ length: 4 }, () => ({
		texture: gl.createTexture(),
		frame: gl.createFramebuffer(),
		width: 1,
		height: 1,
	}));
	let width = 1;
	let height = 1;
	let cloudWidth = 1;
	let cloudHeight = 1;
	function targets() {
		gl.bindRenderbuffer(gl.RENDERBUFFER, msColour);
		gl.renderbufferStorageMultisample(
			gl.RENDERBUFFER,
			samples,
			gl.RGBA16F,
			width,
			height,
		);
		gl.bindRenderbuffer(gl.RENDERBUFFER, msDepth);
		gl.renderbufferStorageMultisample(
			gl.RENDERBUFFER,
			samples,
			gl.DEPTH_COMPONENT24,
			width,
			height,
		);
		gl.bindFramebuffer(gl.FRAMEBUFFER, msFrame);
		gl.framebufferRenderbuffer(
			gl.FRAMEBUFFER,
			gl.COLOR_ATTACHMENT0,
			gl.RENDERBUFFER,
			msColour,
		);
		gl.framebufferRenderbuffer(
			gl.FRAMEBUFFER,
			gl.DEPTH_ATTACHMENT,
			gl.RENDERBUFFER,
			msDepth,
		);
		const picture = (
			texture: WebGLTexture | null,
			frame: WebGLFramebuffer | null,
			w: number,
			h: number,
		) => {
			gl.bindTexture(gl.TEXTURE_2D, texture);
			gl.texImage2D(
				gl.TEXTURE_2D,
				0,
				gl.RGBA16F,
				w,
				h,
				0,
				gl.RGBA,
				gl.HALF_FLOAT,
				null,
			);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
			gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
			gl.framebufferTexture2D(
				gl.FRAMEBUFFER,
				gl.COLOR_ATTACHMENT0,
				gl.TEXTURE_2D,
				texture,
				0,
			);
		};
		picture(sceneTexture, sceneFrame, width, height);
		clouds.resize(width, height);
		picture(reflectTexture, reflectFrame, cloudWidth, cloudHeight);
		glows.forEach((glow, i) => {
			glow.width = Math.max(1, Math.ceil(width / 2 ** (i + 1)));
			glow.height = Math.max(1, Math.ceil(height / 2 ** (i + 1)));
			picture(glow.texture, glow.frame, glow.width, glow.height);
		});
		gl.bindFramebuffer(gl.FRAMEBUFFER, reflectFrame);
		gl.bindRenderbuffer(gl.RENDERBUFFER, reflectDepth);
		gl.renderbufferStorage(
			gl.RENDERBUFFER,
			gl.DEPTH_COMPONENT24,
			cloudWidth,
			cloudHeight,
		);
		gl.framebufferRenderbuffer(
			gl.FRAMEBUFFER,
			gl.DEPTH_ATTACHMENT,
			gl.RENDERBUFFER,
			reflectDepth,
		);
		gl.bindFramebuffer(gl.FRAMEBUFFER, null);
	}
	targets();
	// The height map the shadows are found in, drawn round the eye each frame.
	const heightMap = gl.createTexture();
	gl.bindTexture(gl.TEXTURE_2D, heightMap);
	gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R16F, MAP_SIZE, MAP_SIZE);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
	const mapFrame = gl.createFramebuffer();
	/**
	 * What the height map holds: the country, and the texel (counted in the world, not the tile)
	 * the eye was over. Only the strips the eye has come within reach of since are drawn.
	 */
	let mapDrawn: { land: FlightCountry; at: [number, number] } | undefined;
	gl.bindFramebuffer(gl.FRAMEBUFFER, mapFrame);
	gl.framebufferTexture2D(
		gl.FRAMEBUFFER,
		gl.COLOR_ATTACHMENT0,
		gl.TEXTURE_2D,
		heightMap,
		0,
	);
	gl.bindFramebuffer(gl.FRAMEBUFFER, null);
	const viewProj = new Float32Array(16);
	const skyRay = new Float32Array(16);
	const mirrorRay = new Float32Array(16);

	function setAir(
		at: Program["at"],
		light: Atmosphere,
		land: FlightCountry,
		sunDir: readonly number[],
	) {
		const own = airs[land];
		// Deeper blue: each colour moved away from its own grey.
		const deeper = (c: number[], by: number) => {
			const grey = 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
			return c.map((v) => Math.max(0, grey + (v - grey) * (1 + by)));
		};
		const horizon = deeper(linear(light.horizon), own.blue * 0.35);
		const top = deeper(
			linear(light.skyTop).map(
				(c, i) => c + (horizon[i]! * own.tint[i]! - c) * own.pale,
			),
			own.blue,
		);
		gl.uniform3fv(at.uSunDir!, sunDir);
		gl.uniform3fv(at.uSunColour!, linear(light.sunColour));
		gl.uniform1f(at.uSunStrength!, light.sunStrength * own.sun);
		gl.uniform3fv(at.uSkyTop!, top);
		gl.uniform3fv(at.uHorizon!, horizon);
		gl.uniform3fv(at.uSkyAmbient!, linear(light.skyAmbient));
		gl.uniform3fv(at.uGroundAmbient!, linear(light.groundAmbient));
		gl.uniform1f(at.uNight!, light.night);
		gl.uniform3fv(at.uHazeTint!, own.tint);
		gl.uniform1f(at.uHaze!, own.haze);
		gl.uniform1f(at.uGlare!, own.glare);
		gl.uniform3f(at.uFog!, 1 / own.visibility, 1 / own.thins, own.from);
	}

	/** Which clouds stand over the country, and where the flight is in them. */
	const cloudsOf = (layer: CloudLayer, { tile, drift }: FlightPose) => ({
		layer,
		origin: [tile[0] * TILE, tile[1] * TILE] as const,
		drift,
	});

	return {
		/** Has the country's mountains or dunes made, if they are not yet: some seconds' work, off the page's thread. */
		raise(done: () => void, failed: () => void, land: FlightCountry) {
			groundsOf[land].make(done, failed);
		},
		/** Whether this country can be drawn: its mountains or dunes are made. */
		ready: (land: FlightCountry) => groundReady(land) && groundsOf[land].whole,
		/** `pixels`: device pixels per CSS pixel. */
		resize(cssWidth: number, cssHeight: number, pixels: number) {
			width = Math.max(1, Math.round(cssWidth * pixels));
			height = Math.max(1, Math.round(cssHeight * pixels));
			cloudWidth = Math.max(1, Math.ceil(width / 2));
			cloudHeight = Math.max(1, Math.ceil(height / 2));
			canvas.width = width;
			canvas.height = height;
			if (!gl.isContextLost()) targets();
		},
		draw(
			land: FlightCountry,
			pose: FlightPose,
			light: Atmosphere,
			seconds: number,
		) {
			if (gl.isContextLost()) return;
			const aspect = width / height;
			const tanY = Math.tan(VIEW / 2);
			const tanX = tanY * aspect;
			const { right, up, forward } = eyeBasis(pose.yaw, pose.pitch, pose.roll);
			const sunDir = sunOf(light.sun, pose.centre, land);
			const near = 2;
			const far = FAR * 1.6;
			// Projection × rotation, column-major; the eye sits at the origin.
			const a = (far + near) / (near - far);
			const b = (2 * far * near) / (near - far);
			for (let col = 0; col < 3; col++) {
				viewProj[col * 4] = right[col]! / tanX;
				viewProj[col * 4 + 1] = up[col]! / tanY;
				viewProj[col * 4 + 2] = -forward[col]! * a;
				viewProj[col * 4 + 3] = forward[col]!;
			}
			viewProj[12] = 0;
			viewProj[13] = 0;
			viewProj[14] = b;
			viewProj[15] = 0;
			for (let i = 0; i < 3; i++) {
				skyRay[i] = right[i]! * tanX;
				skyRay[4 + i] = up[i]! * tanY;
				skyRay[8 + i] = forward[i]!;
			}
			// The height map, its texels fixed to the world so the shadows do not swim. It wraps round,
			// so as the eye moves only the strips coming into reach are drawn: a little each frame,
			// never the whole map at once (which would make every few frames slow, a stutter).
			const texel = MAP_SPAN / MAP_SIZE;
			const perTile = TILE / texel;
			const over: [number, number] = [
				Math.round(pose.x / texel) + pose.tile[0] * perTile,
				Math.round(pose.z / texel) + pose.tile[1] * perTile,
			];
			const mapCentre = [
				(over[0] - pose.tile[0] * perTile) * texel,
				(over[1] - pose.tile[1] * perTile) * texel,
			] as const;
			const wrap = (n: number, m: number) => ((n % m) + m) % m;
			const mapShift = [
				wrap(pose.tile[0] * TILE, MAP_SPAN),
				wrap(pose.tile[1] * TILE, MAP_SPAN),
			] as const;
			const last = mapDrawn?.land === land ? mapDrawn.at : undefined;
			const whole =
				!last ||
				Math.abs(over[0] - last[0]) >= MAP_SIZE ||
				Math.abs(over[1] - last[1]) >= MAP_SIZE;
			if (whole || over[0] !== last![0] || over[1] !== last![1]) {
				const map = mapOf(land);
				gl.bindFramebuffer(gl.FRAMEBUFFER, mapFrame);
				gl.viewport(0, 0, MAP_SIZE, MAP_SIZE);
				gl.disable(gl.DEPTH_TEST);
				gl.useProgram(map.program);
				const start = [over[0] - MAP_SIZE / 2, over[1] - MAP_SIZE / 2];
				gl.uniform2i(
					map.at.uMapStart!,
					wrap(start[0]!, MAP_SIZE),
					wrap(start[1]!, MAP_SIZE),
				);
				gl.uniform2i(
					map.at.uMapFrom!,
					start[0]! - pose.tile[0] * perTile,
					start[1]! - pose.tile[1] * perTile,
				);
				gl.uniform2i(map.at.uNoiseTile!, pose.tile[0], pose.tile[1]);
				setRange(land === "ocean" ? drowned : range, map.at, land, pose);
				if (land === "desert") setDunes(map.at, pose);
				gl.bindVertexArray(empty);
				if (whole) gl.drawArrays(gl.TRIANGLES, 0, 3);
				else {
					// The texels (counted in the world) newly in reach along one axis, drawn where they
					// wrap to: one or two strips.
					gl.enable(gl.SCISSOR_TEST);
					const strip = (axis: 0 | 1, from: number, count: number) => {
						let first = wrap(from, MAP_SIZE);
						let left = count;
						while (left > 0) {
							const n = Math.min(left, MAP_SIZE - first);
							if (axis === 0) gl.scissor(first, 0, n, MAP_SIZE);
							else gl.scissor(0, first, MAP_SIZE, n);
							gl.drawArrays(gl.TRIANGLES, 0, 3);
							left -= n;
							first = 0;
						}
					};
					for (const axis of [0, 1] as const) {
						const moved = over[axis] - last![axis];
						if (moved > 0) strip(axis, last![axis] + MAP_SIZE / 2, moved);
						else if (moved < 0) strip(axis, over[axis] - MAP_SIZE / 2, -moved);
					}
					gl.disable(gl.SCISSOR_TEST);
				}
				mapDrawn = { land, at: over };
			}

			if (land === "ocean") moveSea(seconds);
			// (The lakes under the clouds are seen from high up: the sky alone in them is enough.)
			const water = land === "glacier" ? footing.glacier.water : undefined;
			if (land === "glacier") iceMesh.follow(pose.x, pose.z, pose.tile);
			/** The nearest oasis, and how far off it is. */
			const from = [pose.tile[0] * TILE, pose.tile[1] * TILE] as const;
			const oasis =
				land === "desert"
					? oasesAround(
							desertOasis,
							from[0] + pose.x,
							from[1] + pose.z,
							...from,
						).near[0]
					: undefined;
			const toOasis = oasis
				? Math.hypot(oasis.x - from[0] - pose.x, oasis.z - from[1] - pose.z)
				: Number.POSITIVE_INFINITY;
			if (oasis && toOasis < PALMS_SEEN) {
				palms.plant(oasis, desertAt);
				if (toOasis < SHADED) {
					const shade = programOf("palms' shade", ["uSunDir"]);
					palms.shadow(shade.program, shade.at.uSunDir!, sunDir);
				}
			}
			const ground = groundOf(land);
			const at = ground.at;
			/** The ground and the sky; mirrored, as seen in the water, coarser and smaller. */
			const paint = (mirror: boolean) => {
				gl.enable(gl.DEPTH_TEST);
				gl.depthFunc(gl.LEQUAL);
				gl.depthMask(true);
				gl.enable(gl.CULL_FACE);
				gl.cullFace(mirror ? gl.FRONT : gl.BACK);
				gl.frontFace(gl.CCW);
				gl.clearColor(0, 0, 0, 1);
				gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
				/** What the ground's program and the ice's both take. */
				const place = (at: Program["at"]) => {
					setAir(at, light, land, sunDir);
					const layer = cloudLayers[land];
					if (layer) clouds.set(at, cloudsOf(layer, pose));
					gl.uniformMatrix4fv(at.uViewProj!, false, viewProj);
					gl.uniform3f(at.uCam!, pose.x, pose.y, pose.z);
					gl.uniform1f(at.uFar!, FAR);
					gl.uniform2i(at.uNoiseTile!, pose.tile[0], pose.tile[1]);
					gl.uniform2fv(at.uMapCentre!, mapCentre);
					gl.uniform2fv(at.uMapShift!, mapShift);
					gl.uniform1f(at.uMirror!, mirror ? 1 : 0);
					gl.uniform1f(at.uWater!, water ?? -1e5);
					gl.activeTexture(gl.TEXTURE3);
					gl.bindTexture(gl.TEXTURE_2D, heightMap);
					gl.uniform1i(at.uHeight!, 3);
				};
				if (land === "glacier") {
					// The ice first: it hides much of the ground, which then need not be coloured.
					const ice = programOf("ice", groundUniforms);
					gl.useProgram(ice.program);
					place(ice.at);
					gl.disable(gl.CULL_FACE);
					const top = mirror ? water! + 10 : water! + ICE_HIGH;
					const foot = mirror ? water! - ICE_HIGH : water! - 10;
					iceMesh.draw(
						(x, z) =>
							!outOfSight(
								viewProj,
								x - pose.x,
								x + PATCH - pose.x,
								foot - pose.y,
								top - pose.y,
								z - pose.z,
								z + PATCH - pose.z,
							),
						(x, z) => gl.uniform2f(ice.at.uPatch!, x, z),
					);
					gl.enable(gl.CULL_FACE);
				}
				gl.useProgram(ground.program);
				place(at);
				setRange(land === "ocean" ? drowned : range, at, land, pose);
				if (land === "desert") {
					setDunes(at, pose);
					gl.activeTexture(gl.TEXTURE13);
					gl.bindTexture(gl.TEXTURE_2D, palms.shade);
					gl.uniform1i(at.uShade!, 13);
					gl.uniform3f(
						at.uShadeAt!,
						(oasis?.x ?? 0) - from[0],
						(oasis?.z ?? 0) - from[1],
						Math.min(1, Math.max(0, (SHADED - toOasis) / 800)),
					);
				}
				if (at.uTime) gl.uniform1f(at.uTime, seconds);
				if (land === "ocean") setSea(at);
				if (at.uReflection) {
					gl.activeTexture(gl.TEXTURE4);
					gl.bindTexture(gl.TEXTURE_2D, mirror ? null : reflectTexture);
					gl.uniform1i(at.uReflection, 4);
					gl.uniform2f(at.uScreen!, width, height);
				}
				gl.activeTexture(gl.TEXTURE0);
				const { reach, half } = rings[land];
				const { vao, fineCount, coarseCount } = grids.get(half)!;
				gl.bindVertexArray(vao);
				let inner = [1, 1, -1, -1];
				for (let ring = 0; reach * 2 ** ring <= RING_FAR; ring++) {
					const spacing = (reach / half) * 2 ** ring;
					const snap = spacing * 2;
					const cx = Math.floor(pose.x / snap) * snap;
					const cz = Math.floor(pose.z / snap) * snap;
					gl.uniform3f(at.uRing!, cx, cz, spacing);
					gl.uniform4fv(at.uInner!, inner);
					// Only the squares in sight: none behind the eye or off to the sides. Seen in the
					// water, the ground stands upside down about the water's level.
					const size = ((half * 2) / BLOCKS) * spacing;
					const margin = spacing * 2;
					const span = groundSpan[land];
					const [low, high] = mirror
						? [2 * water! - span[1], 2 * water! - span[0]]
						: span;
					const count = mirror ? coarseCount : fineCount;
					const first = mirror ? fineCount * BLOCKS * BLOCKS : 0;
					for (let b = 0; b < BLOCKS * BLOCKS; b++) {
						const x0 = cx - half * spacing + (b % BLOCKS) * size - pose.x;
						const z0 =
							cz - half * spacing + Math.floor(b / BLOCKS) * size - pose.z;
						if (
							outOfSight(
								viewProj,
								x0 - margin,
								x0 + size + margin,
								low - pose.y,
								high - pose.y,
								z0 - margin,
								z0 + size + margin,
							)
						)
							continue;
						gl.drawElements(
							gl.TRIANGLES,
							count,
							gl.UNSIGNED_SHORT,
							(first + b * count) * 2,
						);
					}
					// The next ring leaves this one's square to it, all but a thin band along the edge,
					// where the two lie on the same shape (the last twentieth, ./shaders.ts): no pixel falls
					// between them, not even on a steep face seen along its slope.
					const edge = (half - (half - 2) * 0.05) * spacing;
					inner = [cx - edge, cz - edge, cx + edge, cz + edge];
				}
				gl.disable(gl.CULL_FACE);
				if (oasis && toOasis < PALMS_SEEN) {
					const palm = programOf("palms", groundUniforms);
					gl.useProgram(palm.program);
					place(palm.at);
					gl.uniform2f(palm.at.uGroveAt!, oasis.x - from[0], oasis.z - from[1]);
					palms.draw(toOasis);
				}
				// The sky only where no ground was drawn.
				gl.depthMask(false);
				gl.useProgram(sky.program);
				setAir(sky.at, light, land, sunDir);
				clouds.set(sky.at, cloudsOf(cloudLayers[land] ?? wisps, pose));
				// Where there are clouds, their own pass draws the high ones too.
				if (cloudLayers[land]) gl.uniform1f(sky.at.uCirrus!, 0);
				gl.uniform3f(sky.at.uCam!, pose.x, pose.y, pose.z);
				if (mirror) {
					mirrorRay.set(skyRay);
					for (const i of [1, 5, 9]) mirrorRay[i] = -mirrorRay[i]!;
				}
				gl.uniformMatrix4fv(
					sky.at.uSkyRay!,
					false,
					mirror ? mirrorRay : skyRay,
				);
				gl.bindVertexArray(empty);
				gl.drawArrays(gl.TRIANGLES, 0, 3);
				gl.depthMask(true);
			};
			if (water !== undefined && pose.y > water) {
				gl.bindFramebuffer(gl.FRAMEBUFFER, reflectFrame);
				gl.viewport(0, 0, cloudWidth, cloudHeight);
				paint(true);
			}
			gl.bindFramebuffer(gl.FRAMEBUFFER, msFrame);
			gl.viewport(0, 0, width, height);
			paint(false);
			gl.disable(gl.DEPTH_TEST);

			gl.bindFramebuffer(gl.READ_FRAMEBUFFER, msFrame);
			gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, sceneFrame);
			gl.blitFramebuffer(
				0,
				0,
				width,
				height,
				0,
				0,
				width,
				height,
				gl.COLOR_BUFFER_BIT,
				gl.NEAREST,
			);
			gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);

			const layer = cloudLayers[land];
			const clouded = layer !== undefined;
			if (layer) {
				clouds.draw({
					...cloudsOf(layer, pose),
					ray: skyRay,
					eye: [pose.x, pose.y, pose.z],
					visibility: airs[land].visibility,
					scene: sceneTexture,
					light: (at) => setAir(at, light, land, sunDir),
				});
				gl.bindVertexArray(empty);
			}

			// The glow.
			gl.bindFramebuffer(gl.FRAMEBUFFER, glows[0]!.frame);
			gl.viewport(0, 0, glows[0]!.width, glows[0]!.height);
			gl.useProgram(bright.program);
			gl.activeTexture(gl.TEXTURE1);
			gl.bindTexture(gl.TEXTURE_2D, clouds.texture);
			gl.uniform1i(bright.at.uClouds!, 1);
			gl.activeTexture(gl.TEXTURE0);
			gl.bindTexture(gl.TEXTURE_2D, sceneTexture);
			gl.uniform1i(bright.at.uScene!, 0);
			gl.uniform1i(bright.at.uClouded!, clouded ? 1 : 0);
			gl.drawArrays(gl.TRIANGLES, 0, 3);
			gl.useProgram(kawase.program);
			gl.uniform1i(kawase.at.uSource!, 0);
			for (let i = 1; i < glows.length; i++) {
				gl.bindFramebuffer(gl.FRAMEBUFFER, glows[i]!.frame);
				gl.viewport(0, 0, glows[i]!.width, glows[i]!.height);
				gl.bindTexture(gl.TEXTURE_2D, glows[i - 1]!.texture);
				gl.drawArrays(gl.TRIANGLES, 0, 3);
			}

			gl.bindFramebuffer(gl.FRAMEBUFFER, null);
			gl.viewport(0, 0, width, height);
			gl.useProgram(post.program);
			glows.slice(1).forEach((glow, i) => {
				gl.activeTexture(gl.TEXTURE2 + i);
				gl.bindTexture(gl.TEXTURE_2D, glow.texture);
				gl.uniform1i(post.at[`uGlow${i + 1}`]!, 2 + i);
			});
			gl.activeTexture(gl.TEXTURE0);
			gl.bindTexture(gl.TEXTURE_2D, sceneTexture);
			gl.uniform1i(post.at.uScene!, 0);
			gl.activeTexture(gl.TEXTURE1);
			gl.bindTexture(gl.TEXTURE_2D, clouds.texture);
			gl.uniform1i(post.at.uClouds!, 1);
			gl.activeTexture(gl.TEXTURE0);
			gl.uniform1i(post.at.uClouded!, clouded ? 1 : 0);
			gl.uniformMatrix4fv(post.at.uSkyRay!, false, skyRay);
			gl.uniform3fv(post.at.uSunDir!, sunDir);
			gl.uniform3fv(post.at.uSunColour!, linear(light.sunColour));
			gl.uniform1f(post.at.uSunStrength!, light.sunStrength * airs[land].sun);
			gl.uniform1f(post.at.uNight!, light.night);
			// The sun in the picture: its direction through the projection.
			const [sx, sy, sz] = sunDir;
			const cw = viewProj[3]! * sx + viewProj[7]! * sy + viewProj[11]! * sz;
			const cx = viewProj[0]! * sx + viewProj[4]! * sy + viewProj[8]! * sz;
			const cy = viewProj[1]! * sx + viewProj[5]! * sy + viewProj[9]! * sz;
			gl.uniform3f(
				post.at.uSunAt!,
				cw > 0 ? (cx / cw) * 0.5 + 0.5 : 0,
				cw > 0 ? (cy / cw) * 0.5 + 0.5 : 0,
				cw > 0 && sy > -0.02 ? 1 : 0,
			);
			gl.uniform1f(
				post.at.uHeat!,
				airs[land].heat * Math.max(0, Math.min(1, sy * 3)),
			);
			gl.uniform1f(post.at.uTime!, seconds);
			gl.uniform1f(post.at.uExposure!, airs[land].exposure);
			gl.uniform3fv(post.at.uGrade!, airs[land].grade);
			gl.drawArrays(gl.TRIANGLES, 0, 3);
			gl.bindVertexArray(null);
		},
		loseContext() {
			gl.getExtension("WEBGL_lose_context")?.loseContext();
		},
		dispose() {
			for (const ground of [range, drowned, dunes]) ground.stop();
			if (gl.isContextLost()) return;
			for (const ground of [range, drowned, dunes]) ground.dispose();
			palms.dispose();
			iceMesh.dispose();
			for (const program of programs.values())
				gl.deleteProgram(program.program);
			for (const { program, shaders } of started.values()) {
				for (const shader of shaders) gl.deleteShader(shader);
				gl.deleteProgram(program);
			}
			clouds.dispose();
			for (const program of [sky, bright, kawase, post])
				gl.deleteProgram(program.program);
			for (const glow of glows) {
				gl.deleteTexture(glow.texture);
				gl.deleteFramebuffer(glow.frame);
			}
			for (const { vao, vertexBuffer, indexBuffer } of grids.values()) {
				gl.deleteBuffer(vertexBuffer);
				gl.deleteBuffer(indexBuffer);
				gl.deleteVertexArray(vao);
			}
			gl.deleteVertexArray(empty);
			dropSea();
			gl.deleteTexture(sceneTexture);
			gl.deleteTexture(heightMap);
			gl.deleteTexture(reflectTexture);
			gl.deleteRenderbuffer(reflectDepth);
			gl.deleteFramebuffer(reflectFrame);
			gl.deleteFramebuffer(mapFrame);
			gl.deleteRenderbuffer(msColour);
			gl.deleteRenderbuffer(msDepth);
			for (const frame of [msFrame, sceneFrame]) gl.deleteFramebuffer(frame);
		},
	};
}

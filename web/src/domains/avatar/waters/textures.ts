import { finish, start, type Program } from "../backdrop-gl";
import { FROTH_SIZE, frothPattern } from "./foam";
import { waterKinds, type Water } from "./kinds";
import {
	FFT_SIZE,
	PERIOD,
	butterflyFragment,
	evolveFragment,
	resolveFragment,
	spectrumOf,
} from "./waves";

/** The most patches any water has. */
const patches = Math.max(
	...Object.values(waterKinds).map(({ cascades }) => cascades.length),
);
/** What a program holding ./light.ts or `waveGlsl` asks for; `set` gives it. */
export const waterUniforms: readonly string[] = [
	...Array.from({ length: patches }, (_, i) => [
		`uShift${i}`,
		`uSlope${i}`,
	]).flat(),
	"uFroth",
];

/** One triangle over the whole picture. */
const vertex = /* glsl */ `#version 300 es
void main() {
	gl_Position = vec4(float((gl_VertexID & 1) * 4 - 1), float((gl_VertexID & 2) * 2 - 1), 0.0, 1.0);
}
`;

/**
 * One kind of water on the graphics card: each patch's starting spectrum, and its fields for
 * drawing, with their smaller levels, the shift in two that take turns so the foam can be carried
 * on from the last picture; and, where it foams, the pattern the foam tears into.
 */
type Body = {
	starts: WebGLTexture[];
	shifts: WebGLTexture[][];
	slopes: WebGLTexture[];
	frames: WebGLFramebuffer[][];
	froth: WebGLTexture | undefined;
	turn: number;
	last: number;
};

/**
 * The waves of any kinds of water (./kinds.ts), for a WebGL2 context that can draw into float
 * pictures: each kind made the first time it is moved, however far off. Moving one leaves its own program and
 * vertex array bound, texture units 0, 1 and 2, the small viewport it draws into, and depth test,
 * culling and blending off; the target is the page's again.
 */
export function createWaters(
	gl: WebGL2RenderingContext,
	anisotropy: EXT_texture_filter_anisotropic | null,
) {
	// The programs are put to the driver now, and taken the first time.
	const started = {
		evolve: start(gl, vertex, evolveFragment),
		pass: start(gl, vertex, butterflyFragment),
		resolve: start(gl, vertex, resolveFragment),
	};
	/** The programs, and two pairs of float pictures the FFT passes go back and forth between. */
	let works:
		| {
				evolve: Program;
				pass: Program;
				resolve: Program;
				sides: { textures: WebGLTexture[]; frame: WebGLFramebuffer }[];
		  }
		| undefined;
	const bodies = new Map<Water, Body>();
	const empty = gl.createVertexArray();

	const picture = (format: number, levels: number, size = FFT_SIZE) => {
		const texture = gl.createTexture();
		gl.bindTexture(gl.TEXTURE_2D, texture);
		gl.texStorage2D(gl.TEXTURE_2D, levels, format, size, size);
		const filtered = levels > 1;
		for (const [name, value] of [
			[gl.TEXTURE_WRAP_S, gl.REPEAT],
			[gl.TEXTURE_WRAP_T, gl.REPEAT],
			[gl.TEXTURE_MIN_FILTER, filtered ? gl.LINEAR_MIPMAP_LINEAR : gl.NEAREST],
			[gl.TEXTURE_MAG_FILTER, filtered ? gl.LINEAR : gl.NEAREST],
		] as const)
			gl.texParameteri(gl.TEXTURE_2D, name, value);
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
	const makeWorks = () => ({
		evolve: finish(gl, started.evolve, ["uStart", "uSize", "uTime"]),
		pass: finish(gl, started.pass, ["uA", "uB", "uSpan", "uAcross"]),
		resolve: finish(gl, started.resolve, [
			"uA",
			"uB",
			"uFoam",
			"uFade",
			"uAdd",
			"uBias",
			"uChop",
		]),
		sides: [0, 1].map(() => {
			const textures = [picture(gl.RGBA32F, 1), picture(gl.RGBA32F, 1)];
			return { textures, frame: frameOf(textures) };
		}),
	});
	function makeBody(water: Water): Body {
		const { cascades } = water;
		const levels = Math.log2(FFT_SIZE) + 1;
		const starts = cascades.map((cascade, i) => {
			const texture = picture(gl.RGBA32F, 1);
			gl.texSubImage2D(
				gl.TEXTURE_2D,
				0,
				0,
				0,
				FFT_SIZE,
				FFT_SIZE,
				gl.RGBA,
				gl.FLOAT,
				spectrumOf(water, cascade, 7919 * (i + 1)),
			);
			return texture;
		});
		const shifts = cascades.map(() => [
			picture(gl.RGBA16F, levels),
			picture(gl.RGBA16F, levels),
		]);
		const slopes = cascades.map(() => picture(gl.RGBA16F, levels));
		const frames = cascades.map((_, i) =>
			[0, 1].map((turn) => frameOf([shifts[i]![turn]!, slopes[i]!])),
		);
		// The foam starts with none.
		for (const frame of frames.flat()) {
			gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
			gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
		}
		let froth: WebGLTexture | undefined;
		if (water.foam) {
			froth = picture(gl.RG8, Math.log2(FROTH_SIZE) + 1, FROTH_SIZE);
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
		}
		gl.bindFramebuffer(gl.FRAMEBUFFER, null);
		return {
			starts,
			shifts,
			slopes,
			frames,
			froth,
			turn: 0,
			last: Number.NaN,
		};
	}
	const bind = (unit: number, texture: WebGLTexture) => {
		gl.activeTexture(gl.TEXTURE0 + unit);
		gl.bindTexture(gl.TEXTURE_2D, texture);
	};
	/** For each patch, the water at `seconds`, back from the frequencies, and its fields; its foam `step` seconds on. */
	function advance(water: Water, body: Body, seconds: number, step: number) {
		const { evolve, pass, resolve, sides } = (works ??= makeWorks());
		body.last = seconds;
		body.turn = 1 - body.turn;
		gl.disable(gl.DEPTH_TEST);
		gl.disable(gl.CULL_FACE);
		gl.disable(gl.BLEND);
		gl.bindVertexArray(empty);
		gl.viewport(0, 0, FFT_SIZE, FFT_SIZE);
		water.cascades.forEach((cascade, i) => {
			gl.bindFramebuffer(gl.FRAMEBUFFER, sides[0]!.frame);
			gl.useProgram(evolve.program);
			bind(0, body.starts[i]!);
			gl.uniform1i(evolve.at.uStart!, 0);
			gl.uniform1f(evolve.at.uSize!, cascade.size);
			gl.uniform1f(evolve.at.uTime!, seconds % PERIOD);
			gl.drawArrays(gl.TRIANGLES, 0, 3);
			gl.useProgram(pass.program);
			gl.uniform1i(pass.at.uA!, 0);
			gl.uniform1i(pass.at.uB!, 1);
			let from = 0;
			for (const across of [1, 0])
				for (let span = 1; span < FFT_SIZE; span *= 2) {
					gl.bindFramebuffer(gl.FRAMEBUFFER, sides[1 - from]!.frame);
					bind(0, sides[from]!.textures[0]!);
					bind(1, sides[from]!.textures[1]!);
					gl.uniform1i(pass.at.uSpan!, span);
					gl.uniform1i(pass.at.uAcross!, across);
					gl.drawArrays(gl.TRIANGLES, 0, 3);
					from = 1 - from;
				}
			gl.bindFramebuffer(gl.FRAMEBUFFER, body.frames[i]![body.turn]!);
			gl.useProgram(resolve.program);
			bind(0, sides[from]!.textures[0]!);
			bind(1, sides[from]!.textures[1]!);
			bind(2, body.shifts[i]![1 - body.turn]!);
			gl.uniform1i(resolve.at.uA!, 0);
			gl.uniform1i(resolve.at.uB!, 1);
			gl.uniform1i(resolve.at.uFoam!, 2);
			gl.uniform1f(
				resolve.at.uFade!,
				water.foam ? Math.exp(-step / water.foam.lasts) : 0,
			);
			gl.uniform1f(resolve.at.uAdd!, step * (water.foam?.gathers ?? 0));
			gl.uniform1f(resolve.at.uBias!, cascade.breaks ?? 0);
			gl.uniform1f(resolve.at.uChop!, water.chop);
			gl.drawArrays(gl.TRIANGLES, 0, 3);
			for (const texture of [body.shifts[i]![body.turn]!, body.slopes[i]!]) {
				gl.bindTexture(gl.TEXTURE_2D, texture);
				gl.generateMipmap(gl.TEXTURE_2D);
			}
		});
		gl.activeTexture(gl.TEXTURE0);
		gl.bindFramebuffer(gl.FRAMEBUFFER, null);
	}

	return {
		/**
		 * Moves the water on to `seconds`, and says whether it drew anything for that. `away`:
		 * metres from the eye to the nearest of it (Infinity: there is none). Past the reach of its
		 * longest-seen waves it shows none and they stand still, but the foam's pattern is there for
		 * the surf on its shores.
		 */
		move(water: Water, seconds: number, away = 0) {
			if (away === Number.POSITIVE_INFINITY) return false;
			let body = bodies.get(water);
			const made = !body;
			if (!body) bodies.set(water, (body = makeBody(water)));
			if (away > Math.max(...water.cascades.map(({ reach }) => reach)))
				return made;
			const { last } = body;
			const { foam } = water;
			// Come upon anew, it already has the foam of the waves that broke before: gathered over the
			// last few seconds at once, so that the first picture (and a still one) shows it.
			if (foam && !(seconds >= last && seconds - last < foam.lasts))
				for (let back = foam.lasts * 2; back > 0; back -= 0.25)
					advance(water, body, seconds - back, 0.25);
			advance(
				water,
				body,
				seconds,
				Math.min(0.25, Math.max(0, seconds - last) || 0),
			);
			return true;
		},
		/** The water's fields as they stand now, by the names of `waterUniforms`; none before it is first moved. */
		fields(water: Water) {
			const body = bodies.get(water);
			if (!body) return {};
			const { shifts, slopes, froth, turn } = body;
			return Object.fromEntries([
				...shifts.flatMap((shift, i) => [
					[`uShift${i}`, shift[turn]!],
					[`uSlope${i}`, slopes[i]!],
				]),
				...(froth ? [["uFroth", froth]] : []),
			]) as Record<string, WebGLTexture>;
		},
		/** The water's fields for the program in use: its waves on `unit` and the ones after it, two a patch, and the foam's pattern on `frothUnit`. */
		set(at: Program["at"], water: Water, unit: number, frothUnit: number) {
			const body = bodies.get(water);
			water.cascades.forEach((_, i) => {
				gl.uniform1i(at[`uShift${i}`] ?? null, unit + i * 2);
				gl.uniform1i(at[`uSlope${i}`] ?? null, unit + i * 2 + 1);
				if (!body) return;
				bind(unit + i * 2, body.shifts[i]![body.turn]!);
				bind(unit + i * 2 + 1, body.slopes[i]!);
			});
			gl.uniform1i(at.uFroth ?? null, frothUnit);
			if (body?.froth) bind(frothUnit, body.froth);
			gl.activeTexture(gl.TEXTURE0);
		},
		dispose() {
			if (works)
				for (const { program } of [works.evolve, works.pass, works.resolve])
					gl.deleteProgram(program);
			else
				for (const { program, shaders } of Object.values(started)) {
					for (const shader of shaders) gl.deleteShader(shader);
					gl.deleteProgram(program);
				}
			for (const { textures, frame } of works?.sides ?? []) {
				for (const texture of textures) gl.deleteTexture(texture);
				gl.deleteFramebuffer(frame);
			}
			for (const body of bodies.values()) {
				for (const texture of [
					...body.starts,
					...body.shifts.flat(),
					...body.slopes,
				])
					gl.deleteTexture(texture);
				if (body.froth) gl.deleteTexture(body.froth);
				for (const frame of body.frames.flat()) gl.deleteFramebuffer(frame);
			}
			bodies.clear();
			gl.deleteVertexArray(empty);
		},
	};
}

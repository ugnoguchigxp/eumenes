/** What the layers drawn behind the figure share: building a WebGL program and a repeatable random. */

export type Program = {
	program: WebGLProgram;
	at: Record<string, WebGLUniformLocation | null>;
};

function compile(gl: WebGLRenderingContext, type: number, source: string) {
	const shader = gl.createShader(type);
	if (!shader) throw new Error("Backdrop unavailable");
	gl.shaderSource(shader, source);
	gl.compileShader(shader);
	if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
		// Say why: a shader that does not compile would otherwise fail as a silent blank.
		const log = gl.getShaderInfoLog(shader);
		gl.deleteShader(shader);
		throw new Error(`Backdrop unavailable: ${log || "shader did not compile"}`);
	}
	return shader;
}

/** `attributes` are given in the order of the slots they are read from. */
export function build(
	gl: WebGLRenderingContext,
	vertex: string,
	fragment: string,
	attributes: string[],
	uniforms: string[],
): Program {
	const program = gl.createProgram();
	if (!program) throw new Error("Backdrop unavailable");
	const shaders = [
		compile(gl, gl.VERTEX_SHADER, vertex),
		compile(gl, gl.FRAGMENT_SHADER, fragment),
	];
	for (const shader of shaders) gl.attachShader(program, shader);
	attributes.forEach((name, slot) =>
		gl.bindAttribLocation(program, slot, name),
	);
	gl.linkProgram(program);
	for (const shader of shaders) gl.deleteShader(shader);
	if (!gl.getProgramParameter(program, gl.LINK_STATUS))
		throw new Error(
			`Backdrop unavailable: ${gl.getProgramInfoLog(program) || "program did not link"}`,
		);
	const at: Program["at"] = {};
	for (const name of uniforms) at[name] = gl.getUniformLocation(program, name);
	return { program, at };
}

/** A program sent off to compile and link, not yet asked whether it did: that waits for it. */
export type Started = { program: WebGLProgram; shaders: WebGLShader[] };

export function start(
	gl: WebGL2RenderingContext,
	vertex: string,
	fragment: string,
): Started {
	const program = gl.createProgram();
	if (!program) throw new Error("Backdrop unavailable");
	const shaders = (
		[
			[gl.VERTEX_SHADER, vertex],
			[gl.FRAGMENT_SHADER, fragment],
		] as const
	).map(([type, source]) => {
		const shader = gl.createShader(type);
		if (!shader) throw new Error("Backdrop unavailable");
		gl.shaderSource(shader, source);
		gl.compileShader(shader);
		gl.attachShader(program, shader);
		return shader;
	});
	gl.linkProgram(program);
	return { program, shaders };
}

/** Waits for a started program and says why when it failed. */
export function finish(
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
		throw new Error(`Backdrop unavailable: ${log || "program did not link"}`);
	}
	const at: Program["at"] = {};
	for (const name of uniforms) at[name] = gl.getUniformLocation(program, name);
	return { program, at };
}

/**
 * A program sent off now, and waited for when it is first drawn with (`now`): until then the card
 * makes it beside the page's own work.
 */
export function buildLater(
	gl: WebGL2RenderingContext,
	vertexSource: string,
	fragmentSource: string,
	uniforms: readonly string[],
) {
	const started = start(gl, vertexSource, fragmentSource);
	let program: Program | undefined;
	return {
		get now() {
			return (program ??= finish(gl, started, uniforms));
		},
		dispose() {
			if (!program)
				for (const shader of started.shaders) gl.deleteShader(shader);
			gl.deleteProgram(started.program);
		},
	};
}

/** The same numbers for the same seed, each from 0 up to 1. */
export function createRandom(seed: number) {
	let state = seed >>> 0;
	return () => {
		state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
		return state / 4294967296;
	};
}

/** A texture and the frame that draws into it. */
export type Picture = {
	texture: WebGLTexture | null;
	frame: WebGLFramebuffer | null;
	width: number;
	height: number;
};
/** A picture to draw into and read again, of half floats unless told otherwise; its frame is left bound. */
export function createPicture(
	gl: WebGL2RenderingContext,
	width: number,
	height: number,
	kind: GLenum = gl.RGBA16F,
	filter: GLenum = gl.LINEAR,
): Picture {
	const texture = gl.createTexture();
	const frame = gl.createFramebuffer();
	gl.bindTexture(gl.TEXTURE_2D, texture);
	gl.texStorage2D(gl.TEXTURE_2D, 1, kind, width, height);
	for (const [name, value] of [
		[gl.TEXTURE_MIN_FILTER, filter],
		[gl.TEXTURE_MAG_FILTER, filter],
		[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
		[gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
	] as const)
		gl.texParameteri(gl.TEXTURE_2D, name, value);
	gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
	gl.framebufferTexture2D(
		gl.FRAMEBUFFER,
		gl.COLOR_ATTACHMENT0,
		gl.TEXTURE_2D,
		texture,
		0,
	);
	return { texture, frame, width, height };
}
export function deletePictures(
	gl: WebGL2RenderingContext,
	gone: readonly (Picture | undefined)[],
) {
	for (const one of gone) {
		gl.deleteTexture(one?.texture ?? null);
		gl.deleteFramebuffer(one?.frame ?? null);
	}
}

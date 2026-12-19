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

/** The same numbers for the same seed, each from 0 up to 1. */
export function createRandom(seed: number) {
	let state = seed >>> 0;
	return () => {
		state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
		return state / 4294967296;
	};
}

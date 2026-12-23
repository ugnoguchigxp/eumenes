import {
	finish,
	start,
	type Program,
	type Started,
} from "../../parts/backdrop-gl";

/**
 * The flight's programs by name. Every country's is sent off at once (in parallel where the browser
 * can), so going over to another country later finds it ready instead of stopping the page to
 * compile it.
 */
export function createPrograms(gl: WebGL2RenderingContext) {
	gl.getExtension("KHR_parallel_shader_compile");
	const started = new Map<string, Started>();
	const finished = new Map<string, Program>();
	return {
		start(name: string, vertex: string, fragment: string) {
			started.set(name, start(gl, vertex, fragment));
		},
		/** A program sent off before, waited for the first time it is asked for. */
		of(name: string, uniforms: readonly string[]) {
			let program = finished.get(name);
			if (!program) {
				program = finish(gl, started.get(name)!, uniforms);
				started.delete(name);
				finished.set(name, program);
			}
			return program;
		},
		dispose() {
			for (const { program } of finished.values()) gl.deleteProgram(program);
			for (const { program, shaders } of started.values()) {
				for (const shader of shaders) gl.deleteShader(shader);
				gl.deleteProgram(program);
			}
		},
	};
}
export type Programs = ReturnType<typeof createPrograms>;

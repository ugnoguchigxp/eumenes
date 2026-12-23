import {
	BufferGeometry,
	GLSL3,
	Float32BufferAttribute,
	Mesh,
	NoBlending,
	NormalBlending,
	OrthographicCamera,
	Scene,
	ShaderMaterial,
	type IUniform,
	type WebGLRenderer,
	type WebGLRenderTarget,
} from "three";

const vertex = /* glsl */ `
varying vec2 vUv;
void main() {
	vUv = position.xy * 0.5 + 0.5;
	gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

/**
 * Pictures painted over the whole of a target by a fragment shader, all of the same uniforms. One that
 * does not write gl_FragColor has an output of its own.
 */
export function createBoards(
	renderer: WebGLRenderer,
	uniforms: Record<string, IUniform>,
) {
	const triangle = new BufferGeometry();
	triangle.setAttribute(
		"position",
		new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3),
	);
	const flat = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
	const boards = new Map<string, { scene: Scene; material: ShaderMaterial }>();
	/** A picture's own board, made the first time it is asked for. */
	function boardOf(body: string) {
		let board = boards.get(body);
		if (!board) {
			const material = new ShaderMaterial({
				uniforms,
				vertexShader: vertex,
				fragmentShader: body,
				glslVersion: body.includes("gl_FragColor") ? null : GLSL3,
				depthTest: false,
				depthWrite: false,
				blending: NoBlending,
			});
			const mesh = new Mesh(triangle, material);
			mesh.frustumCulled = false;
			const scene = new Scene();
			scene.add(mesh);
			boards.set(body, (board = { scene, material }));
		}
		return board;
	}
	return {
		/** `over`: laid over what is there, its light already less by what it does not cover. */
		draw(body: string, onto: WebGLRenderTarget | null, over = false) {
			const { scene, material } = boardOf(body);
			material.transparent = material.premultipliedAlpha = over;
			material.blending = over ? NormalBlending : NoBlending;
			renderer.setRenderTarget(onto);
			renderer.render(scene, flat);
		},
		dispose() {
			for (const { material } of boards.values()) material.dispose();
			triangle.dispose();
		},
	};
}

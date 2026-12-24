import {
	DoubleSide,
	FrontSide,
	GLSL3,
	LinearFilter,
	LinearMipmapLinearFilter,
	Mesh,
	NearestFilter,
	NoBlending,
	OrthographicCamera,
	PlaneGeometry,
	Scene,
	ShaderMaterial,
	Vector2,
	Vector4,
	type BufferGeometry,
	type DataArrayTexture,
	type DataTexture,
	type WebGLRenderer,
	WebGLRenderTarget,
} from "three";
import { onlyPrepares } from "../compile-ahead";
import type { TreeModel } from "./mesh";
import {
	IMPOSTOR_CELL_H,
	IMPOSTOR_CELL_W,
	IMPOSTOR_COLS,
	IMPOSTOR_H,
	IMPOSTOR_PAD,
	IMPOSTOR_W,
	impostorBakeFragment,
	impostorBakeVertex,
} from "./shaders";

const VIEW_ANGLES = [0, Math.PI / 2, Math.PI, (Math.PI * 3) / 2] as const;
/** A view is painted this many times as large each way as it is kept: so its edges, leaf against leaf too, are smooth. */
const LARGER = 3;

const shrinkVertex = /* glsl */ `
void main() {
	gl_Position = vec4(position.xy * 2.0, 0.0, 1.0);
}
`;
/** Each place of a cell from its LARGER by LARGER of the large picture: colours as much as they cover, and what most of it is. */
const shrinkFragment = /* glsl */ `
precision highp float;
uniform sampler2D uAlbedo;
uniform sampler2D uNormal;
uniform vec2 uCorner;
layout(location = 0) out vec4 gAlbedo;
layout(location = 1) out vec4 gNormal;
void main() {
	ivec2 at = ivec2(gl_FragCoord.xy - uCorner) * ${LARGER};
	vec4 colour = vec4(0.0);
	vec3 normal = vec3(0.0);
	vec2 leaf = vec2(0.0);
	vec2 bark = vec2(0.0);
	for (int y = 0; y < ${LARGER}; y++)
		for (int x = 0; x < ${LARGER}; x++) {
			vec4 one = texelFetch(uAlbedo, at + ivec2(x, y), 0);
			if (one.a < 0.5) continue;
			vec4 n = texelFetch(uNormal, at + ivec2(x, y), 0);
			colour += vec4(one.rgb, 1.0);
			normal += n.rgb;
			if (n.a > 0.52) leaf += vec2(n.a, 1.0);
			else bark += vec2(n.a, 1.0);
		}
	const float share = 1.0 / ${(LARGER * LARGER).toFixed(1)};
	gAlbedo = colour * share;
	vec2 most = leaf.y >= bark.y ? leaf : bark;
	gNormal = vec4(normal, most.x / max(most.y, 1.0) * colour.a) * share;
}
`;

/**
 * Bakes 4 cardinal views (0, 90, 180, 270 deg) of the base models into a padded 2048x1024
 * 2-attachment MRT sheet (Albedo + LocalNormal/Lit/Kind): each once it is there, and again when its season's phase changes.
 */
export function createImpostorBaker(
	renderer: WebGLRenderer,
	/** How many models there may be. */
	most: number,
	speciesData: DataTexture,
	sprayTex: DataTexture,
	barkTex: DataArrayTexture,
	/** So many times the sheet's size each way. */
	finer = 1,
) {
	const [sheetW, sheetH] = [IMPOSTOR_W * finer, IMPOSTOR_H * finer];
	const target = new WebGLRenderTarget(sheetW, sheetH, {
		count: 2,
		samples: 0,
		depthBuffer: false,
	});
	const albedoTex = target.textures[0]!;
	const normalTex = target.textures[1]!;
	for (const tex of [albedoTex, normalTex]) {
		tex.generateMipmaps = true;
		tex.minFilter = LinearMipmapLinearFilter;
		tex.magFilter = LinearFilter;
	}
	const [wide, high] = [IMPOSTOR_CELL_W, IMPOSTOR_CELL_H].map(
		(side) => finer * (side - 2 * IMPOSTOR_PAD),
	) as [number, number];
	/** One view at a time, before it is shrunk into its cell. */
	const large = new WebGLRenderTarget(wide * LARGER, high * LARGER, {
		count: 2,
		samples: 0,
		depthBuffer: true,
		minFilter: NearestFilter,
		magFilter: NearestFilter,
		generateMipmaps: false,
	});
	const corner = new Vector2();
	const shrinkMat = new ShaderMaterial({
		glslVersion: GLSL3,
		uniforms: {
			uAlbedo: { value: large.textures[0] },
			uNormal: { value: large.textures[1] },
			uCorner: { value: corner },
		},
		vertexShader: shrinkVertex,
		fragmentShader: shrinkFragment,
		depthTest: false,
		depthWrite: false,
		blending: NoBlending,
	});
	const shrinking = new Scene();
	const sheetQuad = new Mesh(new PlaneGeometry(1, 1), shrinkMat);
	sheetQuad.frustumCulled = false;
	shrinking.add(sheetQuad);
	const flat = new OrthographicCamera(-1, 1, 1, -1, 0, 1);

	const modelUniform = { value: 0 };
	const sharedUniforms = {
		uModelId: modelUniform,
		uSpeciesData: { value: speciesData },
		uSprays: { value: sprayTex },
		uBarkTex: { value: barkTex },
	};
	const bakeBarkMat = new ShaderMaterial({
		glslVersion: GLSL3,
		uniforms: sharedUniforms,
		vertexShader: impostorBakeVertex,
		fragmentShader: impostorBakeFragment,
		side: FrontSide,
	});
	const bakeFoliageMat = new ShaderMaterial({
		glslVersion: GLSL3,
		uniforms: sharedUniforms,
		vertexShader: impostorBakeVertex,
		fragmentShader: impostorBakeFragment,
		side: DoubleSide,
	});

	const scene = new Scene();
	/** Of each model half its width and its height as they fill its cells, and its own height; all 0 until it is there. */
	const frames = Array.from({ length: most }, () => new Vector4());
	const entries = new Map<number, ReturnType<typeof enter>>();
	function enter(m: number, bark: BufferGeometry, foliage: BufferGeometry) {
		const { x: halfW, y: height } = frames[m]!;
		const meshes = [
			new Mesh(bark, bakeBarkMat),
			new Mesh(foliage, bakeFoliageMat),
		] as const;
		for (const mesh of meshes) {
			mesh.frustumCulled = false;
			mesh.visible = false;
			scene.add(mesh);
		}
		return {
			meshes,
			camera: new OrthographicCamera(-halfW, halfW, height, 0, -50, 50),
			/** The phase it is painted in. */
			painted: "",
		};
	}

	/** Paints the models whose phase in `phases` is another than when they were last painted. */
	function bake(phases: readonly string[], hasFoliage: readonly boolean[]) {
		const due = [...entries].filter(([m, e]) => e.painted !== phases[m]);
		if (!due.length) return;
		const beforeTarget = renderer.getRenderTarget();
		const beforeClearAlpha = renderer.getClearAlpha();
		renderer.setClearAlpha(0);
		target.scissorTest = true;
		for (const [k, [m, entry]] of due.entries()) {
			// (While all is only prepared nothing is painted: it is still to do.)
			if (!onlyPrepares(renderer)) entry.painted = phases[m]!;
			modelUniform.value = m;
			const [bark, foliage] = entry.meshes;
			bark.visible = true;
			foliage.visible = hasFoliage[m]!;
			for (let v = 0; v < VIEW_ANGLES.length; v++) {
				const cellIdx = m * 4 + v;
				const col = cellIdx % IMPOSTOR_COLS;
				const row = Math.floor(cellIdx / IMPOSTOR_COLS);
				corner.set(
					finer * (col * IMPOSTOR_CELL_W + IMPOSTOR_PAD),
					finer * (row * IMPOSTOR_CELL_H + IMPOSTOR_PAD),
				);
				target.viewport.set(corner.x, corner.y, wide, high);
				target.scissor.copy(target.viewport);
				const a = VIEW_ANGLES[v]!;
				entry.camera.position.set(Math.sin(a) * 20, 0, Math.cos(a) * 20);
				entry.camera.lookAt(0, 0, 0);
				entry.camera.updateMatrixWorld();
				renderer.setRenderTarget(large);
				renderer.clear(true, true, false);
				renderer.render(scene, entry.camera);
				// (The smaller sizes are of the whole sheet: made once, after the last.)
				const last = k === due.length - 1 && v === VIEW_ANGLES.length - 1;
				for (const tex of target.textures) tex.generateMipmaps = last;
				renderer.setRenderTarget(target);
				renderer.render(shrinking, flat);
			}
			bark.visible = false;
			foliage.visible = false;
		}
		target.scissorTest = false;
		target.viewport.set(0, 0, sheetW, sheetH);
		renderer.setRenderTarget(beforeTarget);
		renderer.setClearAlpha(beforeClearAlpha);
	}

	return {
		albedoTex,
		normalTex,
		frames,
		add(
			m: number,
			model: TreeModel,
			bark: BufferGeometry,
			foliage: BufferGeometry,
		) {
			const { half, height } = model;
			const [halfW, high] = [
				Math.max(half * 1.08, 1),
				Math.max(height * 1.05, 1),
			];
			frames[m]!.set(halfW, high, height, 0);
			entries.set(m, enter(m, bark, foliage));
		},
		bake,
		dispose() {
			bakeBarkMat.dispose();
			bakeFoliageMat.dispose();
			shrinkMat.dispose();
			sheetQuad.geometry.dispose();
			large.dispose();
			target.dispose();
		},
	};
}

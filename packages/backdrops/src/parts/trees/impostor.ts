import {
	DoubleSide,
	FrontSide,
	GLSL3,
	LinearFilter,
	LinearMipmapLinearFilter,
	Mesh,
	OrthographicCamera,
	Scene,
	ShaderMaterial,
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
) {
	const target = new WebGLRenderTarget(IMPOSTOR_W, IMPOSTOR_H, {
		count: 2,
		samples: 0,
		depthBuffer: true,
	});
	const albedoTex = target.textures[0]!;
	const normalTex = target.textures[1]!;
	for (const tex of [albedoTex, normalTex]) {
		tex.generateMipmaps = true;
		tex.minFilter = LinearMipmapLinearFilter;
		tex.magFilter = LinearFilter;
	}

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
		for (const [m, entry] of due) {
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
				const cell = [
					col * IMPOSTOR_CELL_W + IMPOSTOR_PAD,
					row * IMPOSTOR_CELL_H + IMPOSTOR_PAD,
					IMPOSTOR_CELL_W - 2 * IMPOSTOR_PAD,
					IMPOSTOR_CELL_H - 2 * IMPOSTOR_PAD,
				] as const;
				target.viewport.set(...cell);
				target.scissor.set(...cell);
				const a = VIEW_ANGLES[v]!;
				entry.camera.position.set(Math.sin(a) * 20, 0, Math.cos(a) * 20);
				entry.camera.lookAt(0, 0, 0);
				entry.camera.updateMatrixWorld();
				renderer.setRenderTarget(target);
				renderer.clear(true, true, false);
				renderer.render(scene, entry.camera);
			}
			bark.visible = false;
			foliage.visible = false;
		}
		target.scissorTest = false;
		target.viewport.set(0, 0, IMPOSTOR_W, IMPOSTOR_H);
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
			target.dispose();
		},
	};
}

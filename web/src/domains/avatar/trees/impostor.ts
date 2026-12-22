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

export type ImpostorBaker = ReturnType<typeof createImpostorBaker>;

/**
 * Bakes 4 cardinal views (0, 90, 180, 270 deg) of every base model into a padded 2048x1024
 * 2-attachment MRT sheet (Albedo + LocalNormal/Lit/Kind). Only rebakes when season phase changes.
 */
export function createImpostorBaker(
	renderer: WebGLRenderer,
	models: readonly TreeModel[],
	barkGeos: readonly BufferGeometry[],
	foliageGeos: readonly BufferGeometry[],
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
	const entries = models.map((model, i) => {
		const bark = new Mesh(barkGeos[i], bakeBarkMat);
		const foliage = new Mesh(foliageGeos[i], bakeFoliageMat);
		bark.frustumCulled = false;
		foliage.frustumCulled = false;
		bark.visible = false;
		foliage.visible = false;
		scene.add(bark, foliage);
		const halfW = Math.max(model.half * 1.08, 1.0);
		const height = Math.max(model.height * 1.05, 1.0);
		const camera = new OrthographicCamera(-halfW, halfW, height, 0, -50, 50);
		return {
			bark,
			foliage,
			camera,
			frame: new Vector4(halfW, height, 0, 0),
		};
	});

	let lastKey = "";

	function bake(seasonKey: string, hasFoliage: readonly boolean[]) {
		if (seasonKey === lastKey) return;
		lastKey = seasonKey;
		const beforeTarget = renderer.getRenderTarget();
		const beforeClearAlpha = renderer.getClearAlpha();
		renderer.setRenderTarget(target);
		renderer.setClearAlpha(0);
		renderer.clear(true, true, false);
		target.scissorTest = true;

		for (let m = 0; m < entries.length; m++) {
			const entry = entries[m]!;
			modelUniform.value = m;
			entry.bark.visible = true;
			entry.foliage.visible = hasFoliage[m]!;
			for (let v = 0; v < VIEW_ANGLES.length; v++) {
				const cellIdx = m * 4 + v;
				const col = cellIdx % IMPOSTOR_COLS;
				const row = Math.floor(cellIdx / IMPOSTOR_COLS);
				target.viewport.set(
					col * IMPOSTOR_CELL_W + IMPOSTOR_PAD,
					row * IMPOSTOR_CELL_H + IMPOSTOR_PAD,
					IMPOSTOR_CELL_W - 2 * IMPOSTOR_PAD,
					IMPOSTOR_CELL_H - 2 * IMPOSTOR_PAD,
				);
				target.scissor.set(
					col * IMPOSTOR_CELL_W + IMPOSTOR_PAD,
					row * IMPOSTOR_CELL_H + IMPOSTOR_PAD,
					IMPOSTOR_CELL_W - 2 * IMPOSTOR_PAD,
					IMPOSTOR_CELL_H - 2 * IMPOSTOR_PAD,
				);
				const a = VIEW_ANGLES[v]!;
				entry.camera.position.set(Math.sin(a) * 20, 0, Math.cos(a) * 20);
				entry.camera.lookAt(0, 0, 0);
				entry.camera.updateMatrixWorld();
				renderer.setRenderTarget(target);
				renderer.render(scene, entry.camera);
			}
			entry.bark.visible = false;
			entry.foliage.visible = false;
		}
		target.scissorTest = false;
		target.viewport.set(0, 0, IMPOSTOR_W, IMPOSTOR_H);
		renderer.setRenderTarget(beforeTarget);
		renderer.setClearAlpha(beforeClearAlpha);
	}

	return {
		albedoTex,
		normalTex,
		frames: entries.map((e) => e.frame),
		bake,
		dispose() {
			bakeBarkMat.dispose();
			bakeFoliageMat.dispose();
			target.dispose();
		},
	};
}

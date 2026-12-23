import {
	BoxGeometry,
	Group,
	Mesh,
	MeshBasicMaterial,
	MeshPhysicalMaterial,
	OrthographicCamera,
	Scene,
	ShaderLib,
	Vector2,
	type WebGLRenderer,
} from "three";
import { expect, test, vi } from "bun:test";
import {
	DEFAULT_AVATAR_SHADER_ID,
	createAvatarShading,
	type AvatarShaderPlugin,
} from "../../avatar-shader-core";
import { clayAvatarShader } from "../index";
import { clayAccent } from "../shader";

const restoreStandard: AvatarShaderPlugin = {
	id: DEFAULT_AVATAR_SHADER_ID,
	label: "標準",
	createSession({ materials }) {
		return {
			activate() {
				for (const [material, original] of materials) {
					material.defines = original.defines;
					material.onBeforeCompile = original.onBeforeCompile;
					material.needsUpdate = true;
				}
			},
			deactivate() {},
		};
	},
};

function compile(material: MeshPhysicalMaterial) {
	const shader = {
		defines: { ...material.defines },
		vertexShader: ShaderLib.physical.vertexShader,
		fragmentShader: ShaderLib.physical.fragmentShader,
		uniforms: {},
	};
	material.onBeforeCompile(
		shader as Parameters<MeshPhysicalMaterial["onBeforeCompile"]>[0],
		{} as WebGLRenderer,
	);
	return shader;
}

test("clay shader classifies materials, injects analytical 3D noise and axes, and restores standard", () => {
	const root = new Group();
	const maidSkin = new MeshPhysicalMaterial({ name: "skin" });
	const midnightSkin = new MeshPhysicalMaterial({ name: "肌" });
	const iris = new MeshPhysicalMaterial({ name: "deep_Iris" });
	const hair = new MeshPhysicalMaterial({ name: "hair_Lustre" });
	const cloth = new MeshPhysicalMaterial({ name: "navy_GatheredSleeve" });
	const gold = new MeshPhysicalMaterial({ name: "gold" });
	const gem = new MeshPhysicalMaterial({ name: "gem" });
	const detail = new MeshPhysicalMaterial({ name: "Seam • tea" });
	const originalDefines = maidSkin.defines;
	const originalCompile = maidSkin.onBeforeCompile;

	root.add(
		new Mesh(undefined, [
			maidSkin,
			midnightSkin,
			iris,
			hair,
			cloth,
			gold,
			gem,
			detail,
		]),
	);

	expect(clayAccent.test("gold")).toBe(true);
	expect(clayAccent.test("gem")).toBe(true);
	expect(clayAccent.test("Buckle • brass")).toBe(true);
	expect(clayAccent.test("navy_GatheredSleeve")).toBe(false);

	const setShading = createAvatarShading(root, [
		restoreStandard,
		clayAvatarShader,
	]);
	setShading("clay");
	setShading("clay");

	expect(maidSkin.defines).toMatchObject({
		AVATAR_CLAY: 1,
		AVATAR_PART_MAID_SKIN: 1,
	});
	expect(midnightSkin.defines).toMatchObject({
		AVATAR_CLAY: 1,
		AVATAR_PART_SKIN: 1,
	});
	expect(iris.defines).toMatchObject({
		AVATAR_CLAY: 1,
		AVATAR_PART_EYE: 1,
	});
	expect(hair.defines).toMatchObject({
		AVATAR_CLAY: 1,
		AVATAR_PART_HAIR: 1,
	});
	expect(cloth.defines).toMatchObject({
		AVATAR_CLAY: 1,
	});
	expect(gold.defines).toMatchObject({
		AVATAR_CLAY: 1,
		CLAY_ACCENT: 1,
	});
	expect(gem.defines).toMatchObject({
		AVATAR_CLAY: 1,
		CLAY_ACCENT: 1,
	});
	expect(detail.defines).toMatchObject({
		AVATAR_CLAY: 1,
		AVATAR_PART_DETAIL: 1,
	});

	const skinShader = compile(maidSkin);
	expect(skinShader.vertexShader).toMatch(
		/vBindPos = position \* 1000\.0;[\s\S]*#include <skinning_vertex>/,
	);
	expect(skinShader.vertexShader).toContain("varying vec3 vClayAxisX;");
	expect(skinShader.vertexShader).toContain("varying vec3 vClayAxisY;");
	expect(skinShader.vertexShader).toContain("vClayAxisX = normalMatrix *");
	expect(skinShader.vertexShader).toContain("vNose = smoothstep");
	expect(skinShader.fragmentShader).toContain("clayNoiseGrad(");
	expect(skinShader.fragmentShader).toContain("getShadowMask()");
	expect(skinShader.fragmentShader).toContain("uniform float uAvatarPulse;");
	expect(skinShader.fragmentShader).toContain("uniform float uAvatarWarmth;");
	expect(skinShader.fragmentShader).not.toContain(
		"#include <lights_physical_fragment>",
	);

	const clothShader = compile(cloth);
	expect(clothShader.vertexShader).not.toContain("vNose = smoothstep");
	expect(clothShader.fragmentShader).toContain("clayNoiseGrad(");

	setShading.setMood(0.7, 0.35);
	expect(
		(skinShader.uniforms as Record<string, { value: number }>).uAvatarPulse
			?.value,
	).toBe(0.7);
	expect(
		(skinShader.uniforms as Record<string, { value: number }>).uAvatarWarmth
			?.value,
	).toBe(0.35);

	const shadow = setShading.footShadow(
		{ rx: 10, ry: 2, x: 50, feet: 90, bgColor: null },
		"clay",
	);
	expect(shadow).toContain("radial-gradient(");

	setShading("standard");
	expect(maidSkin.defines).toBe(originalDefines);
	expect(maidSkin.onBeforeCompile).toBe(originalCompile);
});

test("clay warps and lights unlit face paint with the clay and restores it afterwards", () => {
	const root = new Group();
	const face = new MeshPhysicalMaterial({ name: "Porcelain • skin" });
	const iris = new MeshBasicMaterial({ name: "Iris • hand-coloured sapphire" });
	const lip = new MeshBasicMaterial({ name: "Lip • soft vermilion" });
	const hair = new MeshPhysicalMaterial({ name: "Hair • contour" });
	const blush = new MeshPhysicalMaterial({ name: "Blush • feather" });
	const originalDefines = lip.defines;
	const originalCompile = lip.onBeforeCompile;
	const geometry = new BoxGeometry(0.1, 0.1, 0.1);
	root.add(new Mesh(geometry, [face, iris, lip, hair, blush]));
	const setShading = createAvatarShading(root, [
		restoreStandard,
		clayAvatarShader,
	]);
	setShading("clay");
	expect(iris.defines).toMatchObject({ AVATAR_CLAY: 1, CLAY_PAINT_EYE: 1 });
	expect(lip.defines).toMatchObject({ AVATAR_CLAY: 1 });
	expect(lip.defines).not.toHaveProperty("CLAY_PAINT_EYE");
	// Hair locks swell into one mass; the face and everything on it swell together.
	expect(hair.defines).toMatchObject({ CLAY_SWELL_MM: "6.00" });
	expect(face.defines).toMatchObject({ CLAY_SWELL_MM: "1.00" });
	expect(lip.defines).toMatchObject({ CLAY_SWELL_MM: "1.00" });
	expect(blush.defines).toMatchObject({
		CLAY_SWELL_MM: "1.00",
		AVATAR_PART_SKIN_ACCENT: 1,
		// The cheeks draw their own blush lines in place of the GLB strokes.
		AVATAR_BLUSH_STROKE: 1,
	});
	expect(blush.defines).not.toHaveProperty("AVATAR_PART_HAIR");
	expect(compile(blush).fragmentShader).toMatch(
		/#ifdef AVATAR_BLUSH_STROKE\s*\/\/[^\n]*\n\s*discard;/,
	);
	expect(compile(face).fragmentShader).toContain("float blushLines = 0.0;");
	// A box's corner vertices share one smoothed normal, so its faces stay closed.
	const smoothed = geometry.getAttribute("aClayNormal");
	expect(smoothed.count).toBe(geometry.getAttribute("position").count);
	expect(Math.abs(smoothed.getX(0))).toBeCloseTo(1 / Math.sqrt(3), 5);

	const shader = {
		defines: { ...lip.defines },
		vertexShader: ShaderLib.basic.vertexShader,
		fragmentShader: ShaderLib.basic.fragmentShader,
		uniforms: {},
	};
	lip.onBeforeCompile(
		shader as Parameters<MeshBasicMaterial["onBeforeCompile"]>[0],
		{} as WebGLRenderer,
	);
	// The face and its paint share one warp of the bind pose, so they stay aligned.
	expect(shader.vertexShader).toContain(
		"transformed += clayLumps(position * 1000.0) * 0.001;",
	);
	expect(compile(face).vertexShader).toContain(
		"transformed += clayLumps(position * 1000.0) * 0.001;",
	);
	expect(shader.vertexShader).toContain("vClayPaintNormal = normalMatrix *");
	expect(shader.vertexShader).toContain(
		"transformed += aClayNormal * (float(CLAY_SWELL_MM) * 0.001);",
	);
	expect(shader.fragmentShader).toContain("outgoingLight *= vec3(0.48 + 0.07");
	expect(shader.fragmentShader).toContain("#include <opaque_fragment>");

	setShading("standard");
	expect(geometry.getAttribute("aClayNormal")).toBeUndefined();
	expect(lip.defines).toBe(originalDefines);
	expect(lip.onBeforeCompile).toBe(originalCompile);
});

test("clay post-processing allocates contact SSAO passes lazily on render and disposes cleanly", () => {
	const root = new Group();
	root.add(new Mesh(undefined, new MeshPhysicalMaterial({ name: "navy" })));
	const scene = new Scene();
	const camera = new OrthographicCamera(-0.6, 0.6, 0.6, -0.6, 0.01, 5);

	let activeTarget: unknown = null;
	const renderer = {
		capabilities: { isWebGL2: true, maxSamples: 4 },
		extensions: { has: () => true },
		autoClear: true,
		getDrawingBufferSize: vi.fn((v: Vector2) => v.set(800, 600)),
		getRenderTarget: vi.fn(() => activeTarget),
		setRenderTarget: vi.fn((t: unknown) => {
			activeTarget = t;
		}),
		getClearColor: vi.fn((c: { setHex: (h: number) => void }) => c.setHex(0)),
		getClearAlpha: vi.fn(() => 0),
		setClearColor: vi.fn(),
		clear: vi.fn(),
		render: vi.fn(),
	} as unknown as WebGLRenderer;

	const setShading = createAvatarShading(root, [
		restoreStandard,
		clayAvatarShader,
	]);
	setShading("clay");
	setShading.render({
		renderer,
		scene,
		camera,
		time: 1.0,
		pulse: 0.2,
		warmth: 0.1,
		zoom: 2.6,
	});

	// 1 linear scene + 1 half-res contact AO + 2 bilateral blur passes + 1 composite pass.
	expect(renderer.render).toHaveBeenCalledTimes(5);
	expect(activeTarget).toBeNull();
	const calls = vi.mocked(renderer.setRenderTarget).mock.calls;
	const sizes = calls.map(
		([target]) => target && [target.width, target.height],
	);
	expect(sizes).toEqual([[800, 600], [400, 300], [400, 300], [400, 300], null]);
	const sceneTarget = calls[0]?.[0];
	expect(sceneTarget?.resolveDepthBuffer).toBe(true);
	expect(sceneTarget?.depthTexture).toBeDefined();

	// Over a cockpit drawn before it the picture is laid on top: only its own targets are cleared.
	const clearedOutput = () =>
		vi
			.mocked(renderer.clear)
			.mock.invocationCallOrder.some(
				(order) =>
					order >
					vi.mocked(renderer.setRenderTarget).mock.invocationCallOrder.at(-1)!,
			);
	expect(clearedOutput()).toBe(true);
	renderer.autoClear = false;
	setShading.render({
		renderer,
		scene,
		camera,
		time: 1,
		pulse: 0,
		warmth: 0,
		zoom: 1,
	});
	expect(clearedOutput()).toBe(false);
	expect(renderer.autoClear).toBe(false);

	setShading.resize(1000, 800);
	setShading.dispose();
	expect(() => setShading.dispose()).not.toThrow();
});

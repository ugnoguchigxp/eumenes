import * as T from "three";
import { expect, test } from "bun:test";
import { createStudioLighting } from "./studioLighting";

function setup(avatar: boolean) {
	const renderer = {
		toneMapping: T.NoToneMapping,
		toneMappingExposure: 1,
		shadowMap: { enabled: false, type: T.PCFShadowMap, autoUpdate: true },
		capabilities: { maxTextureSize: 4096 },
	} as T.WebGLRenderer;
	const scene = new T.Scene();
	const rig = avatar
		? createStudioLighting(renderer, scene, "y", 768, "avatar")
		: createStudioLighting(renderer, scene);
	rig.enable(true);
	rig.fit(new T.Box3(new T.Vector3(-1, -1, -1), new T.Vector3(1, 1, 1)));
	const panels: T.RectAreaLight[] = [];
	scene.traverseVisible((node) => {
		if (node instanceof T.RectAreaLight) panels.push(node);
	});
	const key = scene.getObjectByProperty(
		"type",
		"DirectionalLight",
	) as T.DirectionalLight;
	const ambient = scene.getObjectByProperty(
		"type",
		"HemisphereLight",
	) as T.HemisphereLight;
	return { renderer, rig, key, ambient, panels };
}

test("avatar lighting keeps one 768px shadow and three area lights", () => {
	const { renderer, rig, key, panels } = setup(true);
	expect(panels).toHaveLength(3);
	expect(renderer.toneMappingExposure).toBe(0.91);
	expect(key.castShadow).toBe(true);
	expect(key.shadow.mapSize.toArray()).toEqual([768, 768]);
	expect(key.shadow.radius).toBe(2.7);
	expect(key.shadow.intensity).toBe(0.91);
	rig.dispose();
	expect(renderer.toneMappingExposure).toBe(1);
	expect(renderer.shadowMap.enabled).toBe(false);
});

test("reflected light follows just the current colour and resets exactly", () => {
	const { ambient, rig } = setup(true);
	const colors = () => [ambient.color.toArray(), ambient.groundColor.toArray()];
	const initial = colors();
	rig.setBackgroundColor("#0033ff");
	const blue = colors();
	expect(blue).not.toEqual(initial);
	rig.setBackgroundColor("#ff3300");
	expect(colors()).not.toEqual(blue);
	rig.setBackgroundColor("#0033ff");
	expect(colors()).toEqual(blue);
	rig.setBackgroundColor(null);
	expect(colors()).toEqual(initial);
	rig.dispose();
});

test("regular viewers retain the studio lights and shadow settings", () => {
	const { renderer, rig, key, panels } = setup(false);
	expect(panels.map((lamp) => lamp.intensity)).toEqual([17, 9, 24, 24, 6.1]);
	expect(renderer.toneMappingExposure).toBe(1.335);
	expect(key.shadow.mapSize.toArray()).toEqual([2048, 2048]);
	expect(key.shadow.radius).toBe(4.6);
	expect(key.shadow.intensity).toBe(1);
	rig.dispose();
});

test("prepare configures STUDIO_SHADOW_LIFT per preset and patches physical fragment shader", () => {
	const makeRenderer = () =>
		({
			toneMapping: T.NoToneMapping,
			toneMappingExposure: 1,
			shadowMap: { enabled: false, type: T.PCFShadowMap, autoUpdate: true },
			capabilities: { maxTextureSize: 4096, getMaxAnisotropy: () => 8 },
		}) as unknown as T.WebGLRenderer;

	const avatarMat = new T.MeshPhysicalMaterial({ name: "navy" });
	const studioMat = new T.MeshPhysicalMaterial({ name: "navy" });
	const avatarRig = createStudioLighting(
		makeRenderer(),
		new T.Scene(),
		"y",
		768,
		"avatar",
	);
	const studioRig = createStudioLighting(makeRenderer(), new T.Scene());

	avatarRig.prepare(new T.Mesh(undefined, avatarMat));
	studioRig.prepare(new T.Mesh(undefined, studioMat));

	expect(avatarMat.defines).toMatchObject({
		STUDIO_DARK_CONTRAST: 0,
		STUDIO_SHADOW_LIFT: 0.28,
		STUDIO_AVATAR_RIM: 1,
	});
	expect(studioMat.defines).toMatchObject({
		STUDIO_DARK_CONTRAST: 0.3,
		STUDIO_SHADOW_LIFT: 0,
		STUDIO_AVATAR_RIM: 0,
	});

	const shader = {
		defines: { ...avatarMat.defines },
		vertexShader: T.ShaderLib.physical.vertexShader,
		fragmentShader: T.ShaderLib.physical.fragmentShader,
		uniforms: {},
	};
	avatarMat.onBeforeCompile(
		shader as Parameters<T.MeshPhysicalMaterial["onBeforeCompile"]>[0],
		makeRenderer(),
	);
	expect(shader.fragmentShader).toContain("STUDIO_SHADOW_LIFT");
	expect(shader.fragmentShader).toContain("STUDIO_AVATAR_RIM");
	expect(shader.fragmentShader).toContain(
		"clamp(1.0 - abs(dot(normal, geometryViewDir)), 0.0, 1.0)",
	);
	expect(shader.fragmentShader).toContain("darkRegion");

	avatarRig.dispose();
	studioRig.dispose();
});

test("avatar rig protects emissive eyes, tints fill/rim lights, focuses shadow, and resets cleanly", () => {
	const makeRenderer = () =>
		({
			toneMapping: T.NoToneMapping,
			toneMappingExposure: 1,
			shadowMap: { enabled: false, type: T.PCFShadowMap, autoUpdate: true },
			capabilities: { maxTextureSize: 4096, getMaxAnisotropy: () => 8 },
		}) as unknown as T.WebGLRenderer;

	const scene = new T.Scene();
	const rig = createStudioLighting(makeRenderer(), scene, "y", 768, "avatar");
	rig.enable(true);
	rig.fit(new T.Box3(new T.Vector3(-1, -1, -1), new T.Vector3(1, 1, 1)));

	const iris = new T.MeshPhysicalMaterial({ name: "deep_Iris" });
	const cloth = new T.MeshPhysicalMaterial({ name: "navy" });
	rig.prepare(new T.Mesh(undefined, [iris, cloth]));
	expect(iris.defines).toHaveProperty("STUDIO_AVATAR_EYE", 1);
	expect(cloth.defines).toHaveProperty("STUDIO_AVATAR_EYE", 0);

	const compiled = {
		defines: { ...iris.defines },
		vertexShader: T.ShaderLib.physical.vertexShader,
		fragmentShader: T.ShaderLib.physical.fragmentShader,
		uniforms: {} as Record<string, { value: unknown }>,
	};
	iris.onBeforeCompile(
		compiled as unknown as Parameters<
			T.MeshPhysicalMaterial["onBeforeCompile"]
		>[0],
		makeRenderer(),
	);
	expect(compiled.fragmentShader).toContain("totalEmissiveRadiance");
	expect(compiled.fragmentShader).toContain("studioEnv");
	expect(compiled.fragmentShader).toContain("catchLight");
	expect(compiled.uniforms.uAvatarTint).toBeDefined();

	const panels: T.RectAreaLight[] = [];
	scene.traverseVisible((node) => {
		if (node instanceof T.RectAreaLight) panels.push(node);
	});
	const panelColors = () => panels.map((p) => p.color.toArray());
	const initialPanels = panelColors();
	rig.setBackgroundColor("#ff6600");
	expect(panelColors()).not.toEqual(initialPanels);
	rig.setBackgroundColor(null);
	expect(panelColors()).toEqual(initialPanels);

	const key = scene.getObjectByProperty(
		"type",
		"DirectionalLight",
	) as T.DirectionalLight;
	const fullTop = key.shadow.camera.top;
	const fullBias = key.shadow.normalBias;
	rig.focusShadow(new T.Vector3(0, 0.5, 0), 0.4);
	expect(key.shadow.camera.top).toBeLessThan(fullTop);
	expect(key.shadow.normalBias).toBeCloseTo(fullBias);
	rig.focusShadow(null);
	expect(key.shadow.camera.top).toBeCloseTo(fullTop);
	expect(key.shadow.normalBias).toBeCloseTo(fullBias);

	rig.setMood(0.7, 0.5);
	expect(rig.getLightingState().pulse).toBe(0.7);

	rig.dispose();
});

test("the ribbons' light tints the avatar a little, on top of the background colour, and leaves exactly", () => {
	const { ambient, rig, panels } = setup(true);
	const colors = () => [
		ambient.color.toArray(),
		ambient.groundColor.toArray(),
		rig.getLightingState().ambientGround.toArray(),
		...panels.map((lamp) => lamp.color.toArray()),
	];
	const initial = colors();
	expect(rig.setBackdropGlow(null)).toBe(false);
	expect(rig.setBackdropGlow([1, 0.85, 0.3, 0.75])).toBe(true);
	const lit = colors();
	expect(lit).not.toEqual(initial);
	// The same light, or a step too small to see, is not applied again.
	expect(rig.setBackdropGlow([1, 0.85, 0.3, 0.75])).toBe(false);
	expect(rig.setBackdropGlow([1, 0.851, 0.3, 0.751])).toBe(false);
	// A fainter light of the same colour moves the lights less.
	expect(rig.setBackdropGlow([1, 0.85, 0.3, 0.2])).toBe(true);
	const faint = colors();
	const green = (state: number[][]) => state[1]![1]!;
	expect(Math.abs(green(faint) - green(initial))).toBeLessThan(
		Math.abs(green(lit) - green(initial)),
	);
	// The background colour and the ribbons' light are kept apart: either one can go alone.
	rig.setBackgroundColor("#0033ff");
	const both = colors();
	expect(rig.setBackdropGlow(null)).toBe(true);
	rig.setBackgroundColor(null);
	expect(colors()).toEqual(initial);
	rig.setBackgroundColor("#0033ff");
	expect(rig.setBackdropGlow([1, 0.85, 0.3, 0.2])).toBe(true);
	expect(colors()).toEqual(both);
	rig.dispose();

	// The regular 3D viewer has no avatar behind it to light.
	const viewer = setup(false);
	const before = viewer.ambient.groundColor.toArray();
	viewer.rig.setBackdropGlow([1, 0, 0, 1]);
	expect(viewer.ambient.groundColor.toArray()).toEqual(before);
	viewer.rig.dispose();
});

test("extended 8-element backdrop light steers key, dims in darkness, tints shadow, and updates floor shadow", () => {
	const { rig, key, panels } = setup(true);
	const initialKeyX = key.position.x;
	const initialKeyPower = key.intensity;
	const mainPanel = panels[0]!;
	const initialMainPower = mainPanel.intensity;
	const initialShadow = rig.getBackdropShadow();
	expect(initialShadow).toMatchObject({ strength: 1, shiftX: 0 });

	expect(rig.setBackdropGlow([0.2, 0.4, 0.8, 0.6, 0.8, 0.2, 0.75, 0])).toBe(
		true,
	);
	expect(key.position.x).toBeGreaterThan(initialKeyX);
	expect(key.intensity).toBeLessThan(initialKeyPower);
	expect(mainPanel.intensity).toBeLessThan(initialMainPower);
	const deep = rig.getBackdropShadow();
	expect(deep.strength).toBe(0);
	expect(deep.shiftX).toBeCloseTo(-0.8);
	expect(deep.tint).not.toBe(initialShadow.tint);

	expect(rig.setBackdropGlow(null)).toBe(true);
	expect(key.position.x).toBeCloseTo(initialKeyX);
	expect(key.intensity).toBeCloseTo(initialKeyPower);
	expect(mainPanel.intensity).toBeCloseTo(initialMainPower);
	expect(rig.getBackdropShadow()).toEqual(initialShadow);
	rig.dispose();
});

import {
	Group,
	Mesh,
	MeshPhysicalMaterial,
	ShaderLib,
	type WebGLRenderer,
} from "three";
import { expect, test } from "vitest";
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

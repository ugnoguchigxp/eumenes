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
import { impressionistAvatarShader } from "../index";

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

test("impressionist shader patches ShaderLib.physical with bind-space dabs, UV shift, mood uniforms, and no anime ink", () => {
	const root = new Group();
	const skin = new MeshPhysicalMaterial({ name: "skin" });
	const iris = new MeshPhysicalMaterial({ name: "deep_Iris" });
	const sleeve = new MeshPhysicalMaterial({ name: "navy" });
	const hair = new MeshPhysicalMaterial({ name: "hair_Lustre" });
	const gold = new MeshPhysicalMaterial({ name: "gold" });
	const originalDefines = skin.defines;
	const originalCompile = skin.onBeforeCompile;
	root.add(new Mesh(undefined, [skin, iris, sleeve, hair, gold]));

	const setShading = createAvatarShading(root, [
		restoreStandard,
		impressionistAvatarShader,
	]);
	setShading("impressionist");
	setShading("impressionist");

	expect(skin.defines).toMatchObject({
		AVATAR_IMPRESSIONIST: 1,
		AVATAR_PART_MAID_SKIN: 1,
	});
	expect(iris.defines).toMatchObject({
		AVATAR_IMPRESSIONIST: 1,
		AVATAR_PART_EYE: 1,
	});
	expect(hair.defines).toMatchObject({
		AVATAR_IMPRESSIONIST: 1,
		AVATAR_PART_HAIR: 1,
	});
	expect(gold.defines).toMatchObject({
		AVATAR_IMPRESSIONIST: 1,
		IMPRESSIONIST_ACCENT_HARD: 1,
	});
	expect(sleeve.defines).toHaveProperty("AVATAR_IMPRESSIONIST", 1);
	expect(sleeve.defines).not.toHaveProperty("IMPRESSIONIST_ACCENT_HARD");

	const skinShader = compile(skin);
	expect(skinShader.vertexShader).toMatch(
		/vBindNormal = length\(objectNormal\)[\s\S]*#include <skinning_vertex>/,
	);
	expect(skinShader.vertexShader).toMatch(
		/vBindPos = position \* 1000\.0;[\s\S]*#include <skinning_vertex>/,
	);
	expect(skinShader.vertexShader).toContain("vNose = smoothstep");
	expect(skinShader.fragmentShader).toContain("impStroke2D(");
	expect(skinShader.fragmentShader).toContain("impDab(");
	expect(skinShader.fragmentShader).toContain("impUvShift(vBindPos)");
	expect(skinShader.fragmentShader).toContain("IMPRESSIONIST_ACCENT_HARD");
	expect(skinShader.fragmentShader).toContain(
		"#if defined(AVATAR_PART_EYE) || defined(AVATAR_PART_SKIN_ACCENT)",
	);
	expect(skinShader.fragmentShader).toContain("#ifdef USE_MAP");
	expect(skinShader.fragmentShader).toContain("#include <colorspace_fragment>");
	expect(skinShader.fragmentShader).not.toContain(
		"#include <lights_physical_fragment>",
	);
	expect(skinShader.fragmentShader).not.toContain("vec3 ink =");

	setShading.setMood(0.6, 0.35);
	expect(
		(skinShader.uniforms as Record<string, { value: number }>).uAvatarPulse
			?.value,
	).toBe(0.6);
	expect(
		(skinShader.uniforms as Record<string, { value: number }>).uAvatarWarmth
			?.value,
	).toBe(0.35);

	setShading("standard");
	expect(skin.defines).toBe(originalDefines);
	expect(skin.onBeforeCompile).toBe(originalCompile);
});

test("impressionist footShadow produces a cool lavender shadow", () => {
	const shadow = impressionistAvatarShader.footShadow!({
		rx: 10,
		ry: 2,
		x: 50,
		feet: 90,
		bgColor: null,
		strength: 1,
	});
	expect(shadow).toContain("10.8% 2.24%");
	expect(shadow).toContain("#221e36");
});

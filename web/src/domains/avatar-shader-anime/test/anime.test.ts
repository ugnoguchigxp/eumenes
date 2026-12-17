import {
	Group,
	Mesh,
	MeshBasicMaterial,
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
import { animeAvatarShader } from "../index";

const restoreOriginal: AvatarShaderPlugin = {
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

test("anime shading switches each shared physical material once and restores the studio shader", () => {
	const root = new Group();
	const skin = new MeshPhysicalMaterial({ name: "skin" });
	const other = new MeshPhysicalMaterial({
		name: "Midnight  |  continuous complexion",
	});
	const iris = new MeshPhysicalMaterial({ name: "deep_Iris" });
	const cloth = new MeshPhysicalMaterial({ name: "navy" });
	const unlit = new MeshBasicMaterial();
	skin.defines = { ...skin.defines, STUDIO_DARK_CONTRAST: 0 };
	const studio = skin.onBeforeCompile;
	const originalKey = skin.customProgramCacheKey();
	const initial = skin.version;
	const untouched = unlit.version;
	root.add(
		new Mesh(undefined, skin),
		new Mesh(undefined, [skin, other, iris, cloth, unlit]),
	);
	const setShading = createAvatarShading(root, [
		restoreOriginal,
		animeAvatarShader,
	]);
	setShading("standard");
	expect(skin.version).toBe(initial);
	setShading("anime");
	setShading("anime");
	expect(skin.version).toBe(initial + 1);
	expect(skin.customProgramCacheKey()).not.toBe(originalKey);
	expect(skin.defines).toMatchObject({
		AVATAR_ANIME: 1,
		AVATAR_PART_MAID_SKIN: 1,
		STUDIO_DARK_CONTRAST: 0,
	});
	expect(other.defines).toHaveProperty("AVATAR_PART_SKIN", 1);
	expect(other.defines).not.toHaveProperty("AVATAR_PART_MAID_SKIN");
	expect(iris.defines).toHaveProperty("AVATAR_PART_EYE", 1);
	expect(cloth.onBeforeCompile).toBe(skin.onBeforeCompile);
	expect(cloth.defines).not.toHaveProperty("AVATAR_PART_SKIN");
	expect(unlit.version).toBe(untouched);
	setShading("standard");
	expect(skin.version).toBe(initial + 2);
	expect(skin.onBeforeCompile).toBe(studio);
	expect(skin.defines).not.toHaveProperty("AVATAR_PART_MAID_SKIN");
	expect(other.defines).not.toHaveProperty("AVATAR_PART_SKIN");
	expect(iris.defines).not.toHaveProperty("AVATAR_PART_EYE");
	expect(skin.defines).toHaveProperty("STUDIO_DARK_CONTRAST", 0);
});

test("anime onBeforeCompile patches ShaderLib.physical cleanly and strips unused PBR passes", () => {
	const skin = new MeshPhysicalMaterial({ name: "skin" });
	const hair = new MeshPhysicalMaterial({ name: "hair_Lustre" });
	const setShading = createAvatarShading(new Mesh(undefined, [skin, hair]), [
		restoreOriginal,
		animeAvatarShader,
	]);
	setShading("anime");
	const shader = compile(skin);
	const hairShader = compile(hair);

	expect(shader.vertexShader).toContain("varying float vNose;");
	expect(shader.vertexShader).toContain(
		"vNose = smoothstep(0.101, 0.107, position.z);",
	);
	expect(shader.fragmentShader).toContain("varying float vNose;");
	expect(shader.fragmentShader).toContain(
		"#if defined(AVATAR_PART_SKIN) || defined(AVATAR_PART_MAID_SKIN)",
	);
	expect(shader.fragmentShader).toContain("#if NUM_DIR_LIGHTS > 0");
	expect(shader.fragmentShader).toContain("#if NUM_HEMI_LIGHTS > 0");
	expect(shader.fragmentShader).toContain("#include <roughnessmap_fragment>");
	expect(shader.fragmentShader).toContain("#include <colorspace_fragment>");
	expect(shader.fragmentShader).toContain("AVATAR_PART_SKIN_ACCENT");
	expect(shader.fragmentShader).toContain("float peak = max3(paint);");
	expect(shader.fragmentShader).not.toContain(
		"#include <lights_physical_fragment>",
	);
	expect(shader.fragmentShader).not.toContain(
		"#include <lights_fragment_begin>",
	);
	expect(shader.fragmentShader).not.toContain("sheenSpecularDirect");
	expect(shader.fragmentShader).not.toContain("clearcoatSpecularDirect");
	expect(shader.fragmentShader).toContain("sssBand");
	expect(shader.fragmentShader).toContain("animeRimColor");
	expect(shader.fragmentShader).toContain("vec3 ink =");
	expect(hairShader.vertexShader).toContain("vBindPos = position * 1000.0;");
	expect(hairShader.fragmentShader).toContain("bandPos");
});

test("anime footShadow uses expected tint and radii", () => {
	const shadow = animeAvatarShader.footShadow!({
		rx: 10,
		ry: 2,
		x: 50,
		feet: 90,
		bgColor: null,
		strength: 1,
	});
	expect(shadow).toContain("9.6% 1.92%");
	expect(shadow).toContain("#161228");
	expect(shadow).toContain("transparent 64%");
});

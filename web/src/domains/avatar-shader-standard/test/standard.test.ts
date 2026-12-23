import { Group, Mesh, MeshBasicMaterial, MeshPhysicalMaterial } from "three";
import { expect, test } from "bun:test";
import {
	createAvatarShading,
	type AvatarShaderPlugin,
} from "../../avatar-shader-core";
import { standardAvatarShader } from "../index";

test("standardAvatarShader restores original studio defines and onBeforeCompile without touching unlit materials", () => {
	const root = new Group();
	const skin = new MeshPhysicalMaterial({ name: "skin" });
	const unlit = new MeshBasicMaterial();
	skin.defines = { ...skin.defines, STUDIO_DARK_CONTRAST: 0 };
	const studio = skin.onBeforeCompile;
	const originalKey = skin.customProgramCacheKey();
	const initialVersion = skin.version;
	const untouchedVersion = unlit.version;
	root.add(new Mesh(undefined, [skin, unlit]));

	const mockCustom: AvatarShaderPlugin = {
		id: "mock",
		label: "モック",
		createSession({ materials }) {
			return {
				activate() {
					for (const [material] of materials) {
						material.defines = { ...material.defines, MOCK_SHADER: 1 };
						material.onBeforeCompile = () => {};
						material.needsUpdate = true;
					}
				},
				deactivate() {},
			};
		},
	};

	const setShading = createAvatarShading(root, [
		standardAvatarShader,
		mockCustom,
	]);
	setShading("standard");
	expect(skin.version).toBe(initialVersion);

	setShading("mock");
	expect(skin.version).toBe(initialVersion + 1);
	expect(skin.defines).toHaveProperty("MOCK_SHADER", 1);

	setShading("standard");
	expect(skin.version).toBe(initialVersion + 2);
	expect(skin.onBeforeCompile).toBe(studio);
	expect(skin.customProgramCacheKey()).toBe(originalKey);
	expect(skin.defines).not.toHaveProperty("MOCK_SHADER");
	expect(skin.defines).toHaveProperty("STUDIO_DARK_CONTRAST", 0);
	expect(unlit.version).toBe(untouchedVersion);
});

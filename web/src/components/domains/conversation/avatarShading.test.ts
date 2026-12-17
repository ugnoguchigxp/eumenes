import { Group, Mesh, MeshPhysicalMaterial, MeshBasicMaterial } from "three";
import { expect, test } from "vitest";
import { createAvatarShading } from "./avatarShading";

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
	const setAnime = createAvatarShading(root);
	setAnime(false);
	expect(skin.version).toBe(initial);
	setAnime(true);
	setAnime(true);
	expect(skin.version).toBe(initial + 1);
	expect(skin.customProgramCacheKey()).not.toBe(originalKey);
	expect(skin.defines).toMatchObject({
		ANIME_MAID_SKIN: 1,
		STUDIO_DARK_CONTRAST: 0,
	});
	expect(other.defines).toHaveProperty("ANIME_SKIN", 1);
	expect(other.defines).not.toHaveProperty("ANIME_MAID_SKIN");
	expect(iris.defines).toHaveProperty("ANIME_EYE", 1);
	expect(cloth.onBeforeCompile).toBe(skin.onBeforeCompile);
	expect(cloth.defines).not.toHaveProperty("ANIME_SKIN");
	expect(unlit.version).toBe(untouched);
	setAnime(false);
	expect(skin.version).toBe(initial + 2);
	expect(skin.onBeforeCompile).toBe(studio);
	expect(skin.defines).not.toHaveProperty("ANIME_MAID_SKIN");
	expect(other.defines).not.toHaveProperty("ANIME_SKIN");
	expect(iris.defines).not.toHaveProperty("ANIME_EYE");
	expect(skin.defines).toHaveProperty("STUDIO_DARK_CONTRAST", 0);
});

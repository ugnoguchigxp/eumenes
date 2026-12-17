import {
	Bone,
	BoxGeometry,
	Group,
	Mesh,
	MeshPhysicalMaterial,
	ShaderLib,
	ShaderMaterial,
	Skeleton,
	SkinnedMesh,
	type WebGLRenderer,
} from "three";
import { expect, test, vi } from "vitest";
import {
	DEFAULT_AVATAR_SHADER_ID,
	createAvatarShading,
	type AvatarShaderPlugin,
} from "../../avatar-shader-core";
import { mangaAvatarShader } from "../index";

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

test("manga shader patches ShaderLib.physical with halftone, hatching, selective eyes, and mood uniforms", () => {
	const root = new Group();
	const skin = new MeshPhysicalMaterial({ name: "skin" });
	const iris = new MeshPhysicalMaterial({ name: "deep_Iris" });
	const spark = new MeshPhysicalMaterial({ name: "snow" });
	const sclera = new MeshPhysicalMaterial({ name: "snow_Sclera" });
	const lash = new MeshPhysicalMaterial({ name: "lashes_Velvet" });
	const hair = new MeshPhysicalMaterial({ name: "hair_Lustre" });
	const originalDefines = skin.defines;
	const originalCompile = skin.onBeforeCompile;
	root.add(new Mesh(undefined, [skin, iris, spark, sclera, lash, hair]));

	const setShading = createAvatarShading(root, [
		restoreStandard,
		mangaAvatarShader,
	]);
	setShading("manga");
	setShading("manga");

	expect(skin.defines).toMatchObject({
		AVATAR_MANGA: 1,
		AVATAR_PART_MAID_SKIN: 1,
	});
	expect(iris.defines).toMatchObject({
		AVATAR_MANGA: 1,
		AVATAR_PART_EYE: 1,
		MANGA_COLOR_EYE: 1,
	});
	expect(spark.defines).toMatchObject({
		AVATAR_MANGA: 1,
		AVATAR_PART_EYE: 1,
		MANGA_SPARK: 1,
	});
	expect(sclera.defines).toMatchObject({
		AVATAR_MANGA: 1,
		AVATAR_PART_EYE: 1,
		MANGA_WHITE_EYE: 1,
	});
	expect(lash.defines).toMatchObject({
		AVATAR_MANGA: 1,
		AVATAR_PART_SKIN_ACCENT: 1,
		MANGA_INK_ACCENT: 1,
	});
	expect(hair.defines).toMatchObject({
		AVATAR_MANGA: 1,
		AVATAR_PART_HAIR: 1,
	});

	const irisShader = compile(iris);
	expect(irisShader.fragmentShader).not.toContain("min3(");
	expect(irisShader.fragmentShader).toContain("min(base.r");

	const skinShader = compile(skin);
	expect(skinShader.vertexShader).toMatch(
		/vBindPos = position \* 1000\.0;[\s\S]*#include <skinning_vertex>/,
	);
	expect(skinShader.vertexShader).toContain("vNose = smoothstep");
	expect(skinShader.fragmentShader).toContain("mangaHalftone(");
	expect(skinShader.fragmentShader).toContain("mangaHatch(");
	expect(skinShader.fragmentShader).toContain("uMangaAnchor");
	expect(skinShader.fragmentShader).toContain("#ifdef MANGA_COLOR_EYE");
	expect(skinShader.fragmentShader).not.toContain(
		"#include <lights_physical_fragment>",
	);

	setShading.setMood(0.75, 0.4);
	expect(
		(skinShader.uniforms as Record<string, { value: number }>).uAvatarPulse
			?.value,
	).toBe(0.75);
	expect(
		(skinShader.uniforms as Record<string, { value: number }>).uAvatarWarmth
			?.value,
	).toBe(0.4);

	setShading("standard");
	expect(skin.defines).toBe(originalDefines);
	expect(skin.onBeforeCompile).toBe(originalCompile);
});

test("manga clones shared gold/champ only for chest brooch and tiebar, restoring originals on deactivate", () => {
	const root = new Group();
	const gold = new MeshPhysicalMaterial({ name: "gold" });
	const brooch = new Mesh(undefined, gold);
	brooch.name = "BroochLight";
	const tieBar = new Mesh(undefined, gold);
	tieBar.name = "TieBar_125";
	const hairPin = new Mesh(undefined, gold);
	hairPin.name = "NovaFrame";
	root.add(brooch, tieBar, hairPin);

	const setShading = createAvatarShading(root, [
		restoreStandard,
		mangaAvatarShader,
	]);
	setShading("manga");

	expect(brooch.material).not.toBe(gold);
	expect(tieBar.material).not.toBe(gold);
	expect(brooch.material).toBe(tieBar.material);
	expect(hairPin.material).toBe(gold);
	expect((brooch.material as MeshPhysicalMaterial).defines).toMatchObject({
		AVATAR_MANGA: 1,
		MANGA_COLOR_ACCENT: 1,
	});
	expect(gold.defines).not.toHaveProperty("MANGA_COLOR_ACCENT");

	setShading("standard");
	expect(brooch.material).toBe(gold);
	expect(tieBar.material).toBe(gold);
	expect(hairPin.material).toBe(gold);
});

test("manga attaches BackSide outline hulls to eligible skinned meshes and cleans up on dispose", () => {
	const root = new Group();
	const skeleton = new Skeleton([new Bone()]);
	function part(meshName: string, materialName: string) {
		const mesh = new SkinnedMesh(
			new BoxGeometry(),
			new MeshPhysicalMaterial({ name: materialName }),
		);
		mesh.name = meshName;
		mesh.bind(skeleton);
		root.add(mesh);
		return mesh;
	}

	const bodice = part("Bodice", "navy_Navy");
	const face = part("Face • Quad surface", "skin");
	const iris = part("IrisL", "deep_Iris");
	const lashes = part("Lashes", "lashes_Velvet");
	const seam = part("Apron • topstitch", "Seam • tea");
	bodice.morphTargetInfluences = [0.3];

	const setShading = createAvatarShading(root, [
		restoreStandard,
		mangaAvatarShader,
	]);
	setShading("manga");

	expect(iris.children).toHaveLength(0);
	expect(lashes.children).toHaveLength(0);
	expect(seam.children).toHaveLength(0);
	expect(face.children).toHaveLength(1);
	// bodice is the first SkinnedMesh, so it hosts both the frame tracker and its outline layer.
	expect(bodice.children).toHaveLength(2);

	const layer = bodice.children.find((child) => child instanceof Mesh);
	if (!(layer instanceof Mesh && layer.material instanceof ShaderMaterial)) {
		throw new Error("Missing manga outline layer");
	}
	expect(layer.type).toBe("Mesh");
	expect(layer.geometry.attributes.aOutlineNormal).toBeDefined();
	expect(layer.geometry.attributes.position).toBe(
		bodice.geometry.attributes.position,
	);
	expect(layer.geometry.index).toBe(bodice.geometry.index);
	expect(layer.morphTargetInfluences).toBe(bodice.morphTargetInfluences);
	expect(layer.material.uniforms.boneTexture?.value).toBe(skeleton.boneTexture);
	expect(layer.material.depthWrite).toBe(false);
	expect(layer.renderOrder).toBe(1);
	expect(layer.castShadow).toBe(false);

	const geometryDisposed = vi.fn();
	const materialDisposed = vi.fn();
	layer.geometry.addEventListener("dispose", geometryDisposed);
	layer.material.addEventListener("dispose", materialDisposed);

	setShading("standard");
	expect(layer.visible).toBe(false);
	setShading("manga");
	expect(layer.visible).toBe(true);

	bodice.geometry.dispose();
	expect(geometryDisposed).toHaveBeenCalledTimes(1);
	expect(materialDisposed).toHaveBeenCalledTimes(1);
	expect(bodice.children).toHaveLength(0);

	// Regression check: disposeObject()-style traversal must not fail when tracker/outlines detach.
	expect(() => {
		root.traverse((node) => {
			if (node instanceof Mesh) node.geometry.dispose();
		});
	}).not.toThrow();

	skeleton.dispose();
});

test("manga footShadow produces a crisp sumi-ink radial shadow", () => {
	const shadow = mangaAvatarShader.footShadow!({
		rx: 10,
		ry: 2,
		x: 50,
		feet: 90,
		bgColor: null,
		strength: 1,
	});
	expect(shadow).toContain("#14151a");
	expect(shadow).toContain("1.88%");
});

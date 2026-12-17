import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
	Group,
	Mesh,
	MeshBasicMaterial,
	MeshPhysicalMaterial,
	ShaderLib,
	WebGLRenderer,
} from "three";
import { expect, test } from "vitest";
import { animePart, createAvatarShading } from "./avatarShading";

function parseGlbJsonAndBin(file: string) {
	const buf = readFileSync(resolve(process.cwd(), file));
	const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
	const jsonSize = view.getUint32(12, true);
	const doc = JSON.parse(buf.subarray(20, 20 + jsonSize).toString("utf8")) as {
		materials: Array<{ name: string }>;
		meshes: Array<{
			name: string;
			primitives: Array<{
				material?: number;
				attributes: Record<string, number>;
			}>;
		}>;
		accessors: Array<{
			bufferView: number;
			componentType: number;
			count: number;
			type: string;
			byteOffset?: number;
		}>;
		bufferViews: Array<{ byteOffset?: number; byteStride?: number }>;
	};
	const binOffset = 28 + jsonSize;
	return { doc, bin: buf.subarray(binOffset) };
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
	const setShading = createAvatarShading(root);
	setShading("standard");
	expect(skin.version).toBe(initial);
	setShading("anime");
	setShading("anime");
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
	setShading("standard");
	expect(skin.version).toBe(initial + 2);
	expect(skin.onBeforeCompile).toBe(studio);
	expect(skin.defines).not.toHaveProperty("ANIME_MAID_SKIN");
	expect(other.defines).not.toHaveProperty("ANIME_SKIN");
	expect(iris.defines).not.toHaveProperty("ANIME_EYE");
	expect(skin.defines).toHaveProperty("STUDIO_DARK_CONTRAST", 0);
});

test("animePart classifies skin, eye, hair, detail, and default materials across both avatars", () => {
	expect(animePart("skin")).toBe("ANIME_MAID_SKIN");
	expect(animePart("肌")).toBe("ANIME_SKIN");
	expect(animePart("Midnight  |  continuous complexion")).toBe("ANIME_SKIN");
	expect(animePart("Auricle  |  soft cartilage")).toBe("ANIME_SKIN");
	expect(animePart("rimskin")).toBe("ANIME_SKIN_ACCENT");
	expect(animePart("Dew • soft rose")).toBe("ANIME_SKIN_ACCENT");
	expect(animePart("Rosé • Smile")).toBe("ANIME_SKIN_ACCENT");
	expect(animePart("nail")).toBe("ANIME_SKIN_ACCENT");

	expect(animePart("deep_Iris")).toBe("ANIME_EYE");
	expect(animePart("snow_Sclera")).toBe("ANIME_EYE");
	expect(animePart("Eyes  |  smoke blue.001")).toBe("ANIME_EYE");
	expect(animePart("snow")).toBe("ANIME_EYE");
	expect(animePart("ice")).toBe("ANIME_EYE");
	expect(animePart("Enamel  |  internal arch")).toBe("ANIME_EYE");

	expect(animePart("hair_Lustre")).toBe("ANIME_HAIR");
	expect(animePart("tea")).toBe("ANIME_HAIR");
	expect(animePart("brown")).toBe("ANIME_HAIR");
	expect(animePart("Brushed hair   |   00")).toBe("ANIME_HAIR");
	expect(animePart("Groom   |   crown and nape")).toBe("ANIME_HAIR");
	expect(animePart("Underlayer  |  espresso")).toBe("ANIME_HAIR");
	expect(animePart("Sienna • strand")).toBe("ANIME_HAIR");

	expect(animePart("Seam • tea")).toBe("ANIME_DETAIL");
	expect(animePart("Pressed seam  |  charcoal")).toBe("ANIME_DETAIL");
	expect(animePart("Sash • rolled edge")).toBe("ANIME_DETAIL");
	expect(animePart("Bow • woven edge")).toBe("ANIME_DETAIL");
	expect(animePart("Patent • welt")).toBe("ANIME_DETAIL");

	expect(animePart("gold")).toBeUndefined();
	expect(animePart("navy")).toBeUndefined();
	expect(animePart("navy_Navy")).toBeUndefined();
});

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

test("plush anchors fibres before animation, isolates iris stitches and restores other modes", () => {
	const skin = new MeshPhysicalMaterial({ name: "skin" });
	const iris = new MeshPhysicalMaterial({ name: "deep_Iris" });
	const white = new MeshPhysicalMaterial({ name: "snow_Sclera" });
	const original = skin.defines;
	const studio = skin.onBeforeCompile;
	const setShading = createAvatarShading(
		new Mesh(undefined, [skin, iris, white]),
	);
	setShading("anime");
	const anime = compile(skin);
	const version = skin.version;
	setShading("plush");
	setShading("plush");
	expect(skin.version).toBe(version + 1);
	expect(skin.defines).toMatchObject({ ANIME_MAID_SKIN: 1, AVATAR_PLUSH: 1 });
	expect(iris.defines).toMatchObject({ ANIME_EYE: 1, PLUSH_IRIS: 1 });
	expect(white.defines).not.toHaveProperty("PLUSH_IRIS");
	const plush = compile(skin);
	expect(plush.vertexShader).toMatch(
		/vFabric = position \* 1000\.0;[\s\S]*#include <skinning_vertex>/,
	);
	expect(plush.vertexShader).toContain("vNose = smoothstep");
	expect(plush.fragmentShader).toContain("plushNoise");
	expect(plush.fragmentShader).toContain("getShadowMask()");
	expect(plush.fragmentShader).not.toContain(
		"#include <lights_physical_fragment>",
	);
	expect(anime.fragmentShader).not.toContain("plushNoise");
	setShading("anime");
	expect(compile(skin)).toEqual(anime);
	expect(iris.defines).not.toHaveProperty("PLUSH_IRIS");
	setShading("plush");
	setShading(undefined);
	expect(skin.defines).toBe(original);
	expect(skin.onBeforeCompile).toBe(studio);
});

test("anime onBeforeCompile patches ShaderLib.physical cleanly and strips unused PBR passes", () => {
	const skin = new MeshPhysicalMaterial({ name: "skin" });
	const setShading = createAvatarShading(new Mesh(undefined, skin));
	setShading("anime");
	const shader = compile(skin);

	expect(shader.vertexShader).toContain("varying float vNose;");
	expect(shader.vertexShader).toContain(
		"vNose = smoothstep(0.101, 0.107, position.z);",
	);
	expect(shader.fragmentShader).toContain("varying float vNose;");
	expect(shader.fragmentShader).toContain(
		"#if defined(ANIME_SKIN) || defined(ANIME_MAID_SKIN)",
	);
	expect(shader.fragmentShader).toContain("#if NUM_DIR_LIGHTS > 0");
	expect(shader.fragmentShader).toContain("#if NUM_HEMI_LIGHTS > 0");
	expect(shader.fragmentShader).toContain("#include <roughnessmap_fragment>");
	expect(shader.fragmentShader).toContain("#include <colorspace_fragment>");
	expect(shader.fragmentShader).toContain("ANIME_SKIN_ACCENT");
	expect(shader.fragmentShader).toContain("float peak = max3(paint);");
	expect(shader.fragmentShader).not.toContain(
		"#include <lights_physical_fragment>",
	);
	expect(shader.fragmentShader).not.toContain(
		"#include <lights_fragment_begin>",
	);
	expect(shader.fragmentShader).not.toContain("sheenSpecularDirect");
	expect(shader.fragmentShader).not.toContain("clearcoatSpecularDirect");
});

test("bundled GLBs satisfy nose-threshold and material-classification invariants", () => {
	const { doc: maid, bin: maidBin } = parseGlbJsonAndBin(
		"web/public/avatars/maid.glb",
	);
	const skinIds = new Set(
		maid.materials
			.map((m, i) => (m.name === "skin" ? i : -1))
			.filter((i) => i >= 0),
	);
	expect(skinIds.size).toBeGreaterThan(0);

	let faceNoseVerts = 0;
	for (const mesh of maid.meshes) {
		for (const prim of mesh.primitives) {
			if (prim.material === undefined || !skinIds.has(prim.material)) continue;
			const acc = maid.accessors[prim.attributes.POSITION!]!;
			const bv = maid.bufferViews[acc.bufferView]!;
			const base = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
			const stride = bv.byteStride ?? 12;
			const view = new DataView(
				maidBin.buffer,
				maidBin.byteOffset + base,
				acc.count * stride,
			);
			let over = 0;
			for (let i = 0; i < acc.count; i++) {
				if (view.getFloat32(i * stride + 8, true) > 0.101) over++;
			}
			if (mesh.name.startsWith("Face")) faceNoseVerts += over;
			else expect(over).toBe(0);
		}
	}
	expect(faceNoseVerts).toBeGreaterThan(0);

	const { doc: midnight } = parseGlbJsonAndBin(
		"web/public/avatars/midnight.glb",
	);
	for (const doc of [maid, midnight]) {
		for (const m of doc.materials) {
			if (
				/(Auricle|rimskin|Dew|Rosé|snow|ice|Enamel|Brushed hair|Groom|_Lustre|• strand)|^nail$/.test(
					m.name,
				)
			) {
				expect(animePart(m.name)).toBeDefined();
			}
		}
	}
});

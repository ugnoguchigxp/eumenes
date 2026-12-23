import {
	Bone,
	BoxGeometry,
	Group,
	LineSegments,
	Mesh,
	MeshBasicMaterial,
	MeshPhysicalMaterial,
	ShaderLib,
	ShaderMaterial,
	Skeleton,
	SkinnedMesh,
	type WebGLRenderer,
} from "three";
import { expect, test, vi } from "bun:test";
import {
	DEFAULT_AVATAR_SHADER_ID,
	createAvatarShading,
	type AvatarShaderPlugin,
} from "../../avatar-shader-core";
import { mangaAvatarShader, mangaVisionShader } from "../index";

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

test("manga shader patches ShaderLib.physical with halftone, hatching, black-and-white eyes, and mood uniforms", () => {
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
		MANGA_IRIS: 1,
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
	expect(skinShader.fragmentShader).toContain("#ifdef MANGA_IRIS");
	expect(skinShader.fragmentShader).not.toContain("MANGA_COLOR");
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

test("manga draws gold accents and unlit face paint in black and white, restoring the paint afterwards", () => {
	const root = new Group();
	const gold = new MeshPhysicalMaterial({ name: "Gold • vermeil" });
	const brooch = new Mesh(undefined, gold);
	brooch.name = "BroochLight";
	const iris = new MeshBasicMaterial({ name: "Iris • hand-coloured sapphire" });
	const lip = new MeshBasicMaterial({ name: "Lip • soft vermilion" });
	const sclera = new MeshBasicMaterial({ name: "Sclera • gradient" });
	const mouth = new MeshPhysicalMaterial({ name: "31  |  Mouth seam" });
	const originalDefines = lip.defines;
	const originalCompile = lip.onBeforeCompile;
	// A 10 cm box stands in for the iris: its bind-pose height is -50..50 mm.
	root.add(
		brooch,
		new Mesh(new BoxGeometry(0.1, 0.1, 0.1), iris),
		new Mesh(undefined, [lip, sclera, mouth]),
	);

	const setShading = createAvatarShading(root, [
		restoreStandard,
		mangaAvatarShader,
	]);
	setShading("manga");

	// The brooch keeps its own material and takes the ordinary screentone path.
	expect(brooch.material).toBe(gold);
	expect(gold.defines).toMatchObject({ AVATAR_MANGA: 1 });
	expect(compile(gold).fragmentShader).not.toContain("vividGold");
	// The iris is drawn from ink at its top to paper at its bottom.
	expect(iris.defines).toMatchObject({
		AVATAR_MANGA: 1,
		MANGA_IRIS: 1,
		MANGA_IRIS_BOTTOM_MM: "-50.000",
		MANGA_IRIS_TOP_MM: "50.000",
	});
	expect(sclera.defines).toMatchObject({ MANGA_WHITE_EYE: 1 });
	// batler's reddish mouth line is solid ink, not toned by its brightness.
	expect(mouth.defines).toMatchObject({ MANGA_MOUTH_LINE: 1 });
	expect(mouth.defines).not.toHaveProperty("MANGA_INK_ACCENT");
	expect(sclera.defines).not.toHaveProperty("MANGA_IRIS");
	expect(lip.defines).not.toHaveProperty("MANGA_IRIS");
	expect(lip.defines).not.toHaveProperty("MANGA_WHITE_EYE");

	const shader = {
		defines: { ...lip.defines },
		vertexShader: ShaderLib.basic.vertexShader,
		fragmentShader: ShaderLib.basic.fragmentShader,
		uniforms: {} as Record<string, unknown>,
	};
	lip.onBeforeCompile(
		shader as unknown as Parameters<MeshBasicMaterial["onBeforeCompile"]>[0],
		{} as WebGLRenderer,
	);
	expect(shader.vertexShader).toContain("vBindPos = position * 1000.0;");
	expect(shader.fragmentShader).toContain(
		"mangaDrawnIris(gl_FragCoord.xy, vBindPos, paintLuma)",
	);
	expect(shader.fragmentShader).toContain("#include <opaque_fragment>");
	expect(shader.fragmentShader).not.toContain(
		"#include <tonemapping_fragment>",
	);
	expect(shader.uniforms).toHaveProperty("uMangaAnchor");

	setShading("standard");
	expect(lip.defines).toBe(originalDefines);
	expect(lip.onBeforeCompile).toBe(originalCompile);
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

test("manga draws blush as fine pencil lines across the cheeks in place of the GLB strokes", () => {
	const root = new Group();
	const skeleton = new Skeleton([new Bone()]);
	const material = new MeshPhysicalMaterial({ name: "Blush • feather" });
	const strokes = new SkinnedMesh(new BoxGeometry(), material);
	strokes.bind(skeleton);
	root.add(strokes);
	const setShading = createAvatarShading(root, [
		restoreStandard,
		mangaAvatarShader,
	]);
	setShading("manga");
	expect(
		strokes.children.filter((child) => child instanceof Mesh),
	).toHaveLength(0);
	expect(material.defines).toMatchObject({ AVATAR_BLUSH_STROKE: 1 });
	const fragment = compile(material).fragmentShader;
	expect(fragment).toMatch(
		/#elif defined\(AVATAR_BLUSH_STROKE\)\s*\/\/[^\n]*\n\s*discard;[\s\S]*#elif defined\(AVATAR_PART_HAIR\)/,
	);
	expect(fragment).toContain("float blushLines = 0.0;");
	expect(fragment).toContain("mix(PAPER, INK, 0.72), blushLines * 0.85");
	setShading.dispose();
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

/** A figure of one skinned part, beside a console with an unlit screen and a glow. */
function aboard() {
	const skeleton = new Skeleton([new Bone()]);
	const cloth = new MeshPhysicalMaterial({ name: "navy_Navy" });
	const bodice = new SkinnedMesh(new BoxGeometry(), cloth);
	bodice.name = "Bodice";
	bodice.bind(skeleton);
	const panel = new MeshPhysicalMaterial({ name: "console" });
	const screen = new MeshBasicMaterial({ name: "screen" });
	const glow = new MeshBasicMaterial({ name: "glow", transparent: true });
	const props = [panel, screen, glow].map(
		(material) => new Mesh(new BoxGeometry(), material),
	);
	const prop = new Group().add(...props);
	return {
		bodice,
		console: props[0]!,
		cloth,
		panel,
		screen,
		glow,
		model: new Group().add(bodice),
		prop,
	};
}
const layersOf = (mesh: Mesh) =>
	mesh.children.filter(
		(child): child is Mesh<BoxGeometry, ShaderMaterial> =>
			child instanceof Mesh && child.material instanceof ShaderMaterial,
	);

test("as a vision, manga draws the ship as well, and gives all of it back to the next shading", () => {
	const ship = aboard();
	const { console: desk, cloth, panel, screen, glow, model, prop } = ship;
	const all = [cloth, panel, screen, glow];
	const before = all.map((m) => [m.defines, m.onBeforeCompile]);
	const setShading = createAvatarShading(
		model,
		[restoreStandard, mangaAvatarShader, mangaVisionShader],
		undefined,
		[prop],
	);
	expect(setShading.resolve("vision-manga").whole).toBe(true);
	expect(setShading.resolve("manga").whole).toBeUndefined();
	const creases = () =>
		desk.children.filter((child) => child instanceof LineSegments);

	setShading("vision-manga");
	for (const material of all)
		expect(material.defines, material.name).toMatchObject({ AVATAR_MANGA: 1 });
	expect(panel.defines).toHaveProperty("MANGA_PROP");
	expect(cloth.defines).not.toHaveProperty("MANGA_PROP");
	expect(creases().map(({ visible }) => visible)).toEqual([true]);

	// The shading of that name leaves the ship to its own colours.
	setShading("manga");
	expect(cloth.defines).toMatchObject({ AVATAR_MANGA: 1 });
	expect([panel, screen, glow].map((m) => m.onBeforeCompile)).toEqual(
		before.slice(1).map(([, compile]) => compile as never),
	);
	expect(creases().map(({ visible }) => visible)).toEqual([false]);

	setShading("standard");
	expect(all.map((m) => [m.defines, m.onBeforeCompile])).toEqual(before);
	setShading.dispose();
	expect(creases()).toEqual([]);
});

test("as a vision, the figure has a white edge outside the pen's outline, and as a shading none", async () => {
	const { bodice, model } = aboard();
	const setShading = createAvatarShading(model, [
		restoreStandard,
		mangaAvatarShader,
		mangaVisionShader,
	]);
	setShading("manga");
	const [own, ...none] = layersOf(bodice);
	expect(none).toEqual([]);
	expect(own!.material.defines).not.toHaveProperty("MANGA_EDGE");

	await setShading.prepare("vision-manga");
	setShading("vision-manga");
	const shown = layersOf(bodice).filter(({ visible }) => visible);
	expect(own!.visible).toBe(false);
	const [edge, pen] = shown.sort((a, b) => a.renderOrder - b.renderOrder);
	expect(shown).toHaveLength(2);
	expect(edge!.material.defines).toHaveProperty("MANGA_EDGE");
	expect(edge!.material.uniforms.uOutlineWidth!.value).toBeGreaterThan(
		pen!.material.uniforms.uOutlineWidth!.value,
	);
	expect(pen!.material.uniforms.uOutlineWidth!.value).toBe(
		own!.material.uniforms.uOutlineWidth!.value,
	);
	setShading.dispose();
});

test("whichever of the two was first, the dots keep to the figure: both ways of drawing it go by the same place", () => {
	const { cloth, model } = aboard();
	const setShading = createAvatarShading(model, [
		restoreStandard,
		mangaAvatarShader,
		mangaVisionShader,
	]);
	const placesIn = (id: string) => {
		setShading(id);
		const { uniforms } = compile(cloth) as {
			uniforms: Record<string, unknown>;
		};
		return ["uMangaAnchor", "uMangaPixelsPerMm", "uMangaViewport"].map(
			(name) => uniforms[name],
		);
	};
	const first = placesIn("manga");
	expect(first).not.toContain(undefined);
	for (const [i, place] of placesIn("vision-manga").entries())
		expect(place).toBe(first[i]);
	setShading.dispose();
	// Another figure has its own.
	const other = aboard();
	const another = createAvatarShading(other.model, [
		restoreStandard,
		mangaVisionShader,
	]);
	another("vision-manga");
	expect(
		(compile(other.cloth).uniforms as Record<string, unknown>).uMangaAnchor,
	).not.toBe(first[0]);
	another.dispose();
});

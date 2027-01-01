import {
	BoxGeometry,
	Group,
	Mesh,
	MeshBasicMaterial,
	MeshPhysicalMaterial,
	OrthographicCamera,
	Scene,
	ShaderLib,
	type Material,
	type WebGLRenderer,
} from "three";
import { expect, test, vi } from "bun:test";
import {
	DEFAULT_AVATAR_SHADER_ID,
	createAvatarShading,
	type AvatarShaderPlugin,
} from "../../avatar-shader-core";
import { visionAvatarShaders, visionShaderId } from "../index";

const standard: AvatarShaderPlugin = {
	id: DEFAULT_AVATAR_SHADER_ID,
	label: "標準",
	createSession({ materials }) {
		return {
			activate() {
				for (const [material, original] of materials) {
					material.defines = original.defines;
					material.onBeforeCompile = original.onBeforeCompile;
				}
			},
			deactivate() {},
		};
	},
};
const plugins = [standard, ...visionAvatarShaders];

function compile(material: Material) {
	const lib =
		ShaderLib[material instanceof MeshBasicMaterial ? "basic" : "physical"];
	const shader = {
		defines: { ...material.defines },
		vertexShader: lib.vertexShader,
		fragmentShader: lib.fragmentShader,
		uniforms: {} as Record<string, unknown>,
	};
	material.onBeforeCompile(shader as never, {} as WebGLRenderer);
	return shader;
}

/** A figure whose eyes are painted without light, beside a console with a lamp of the same kind. */
function stage() {
	const cloth = new MeshPhysicalMaterial({ name: "navy_GatheredSleeve" });
	const eye = new MeshBasicMaterial({ name: "Iris • hand-coloured sapphire" });
	const mouth = new MeshBasicMaterial({ name: "Lip edge • muted rosewood" });
	const console_ = new MeshPhysicalMaterial({ name: "console" });
	const lamp = new MeshBasicMaterial({ name: "lamp", transparent: true });
	const mesh = (material: Material) =>
		new Mesh(new BoxGeometry(0.1, 0.1, 0.1), material);
	const model = new Group().add(mesh(cloth), mesh(eye), mesh(mouth));
	const prop = new Group().add(mesh(console_), mesh(lamp));
	return { cloth, eye, mouth, console_, lamp, model, prop };
}

test("there is a shader for each vision that the figure has no shading of its own for", () => {
	expect(visionAvatarShaders.map(({ id }) => id)).toEqual([
		visionShaderId("wireframe"),
		visionShaderId("code"),
		visionShaderId("pixel"),
		visionShaderId("voxel"),
		visionShaderId("rust"),
		visionShaderId("metal"),
		visionShaderId("flame"),
		visionShaderId("water"),
		visionShaderId("earth"),
		visionShaderId("wind"),
		visionShaderId("thunder"),
		visionShaderId("dark"),
		visionShaderId("light"),
	]);
	expect(visionAvatarShaders.every(({ whole }) => whole)).toBe(true);
	expect(visionShaderId("manga")).toBe("vision-manga");
});

test("a vision dresses lit and unlit materials of the figure and its props, and gives all of them back", async () => {
	const { cloth, eye, mouth, console_, lamp, model, prop } = stage();
	const all = [cloth, eye, mouth, console_, lamp];
	const before = all.map((m) => [
		m.defines,
		m.onBeforeCompile,
		m.polygonOffset,
	]);
	const shade = createAvatarShading(model, plugins, undefined, [prop]);
	for (const { id } of visionAvatarShaders) {
		// Rust lies on the materials as they are (below).
		if (id === visionShaderId("rust")) continue;
		shade(id);
		// The voxel figure is a statue of its own: till it is built nothing is dressed, and then only what is still seen.
		const statue = id === visionShaderId("voxel");
		if (statue) {
			expect(all.map((m) => m.onBeforeCompile)).toEqual(
				before.map(([, compile]) => compile as never),
			);
			await shade.prepare(id);
		}
		for (const material of statue ? [lamp] : all) {
			const { fragmentShader, vertexShader } = compile(material);
			if (id === visionShaderId("metal")) {
				expect(fragmentShader).toContain("alloyLit(");
				if (material instanceof MeshBasicMaterial) {
					expect(vertexShader).toContain("vMetalPoint = mvPosition.xyz");
					expect(fragmentShader).toContain("cross(dFdx(point),dFdy(point))");
				} else expect(fragmentShader).toContain("facing = normal");
			} else
				expect(vertexShader, material.name).toContain("vBindNormal = normal");
			expect(fragmentShader, material.name).toContain("diffuseColor.rgb");
			expect(fragmentShader).not.toContain("#include <tonemapping_fragment>");
			expect("VISION_UNLIT" in material.defines!, material.name).toBe(
				material instanceof MeshBasicMaterial,
			);
		}
		if (statue) {
			expect(cloth.onBeforeCompile).toBe(before[0]![1] as never);
			continue;
		}
		expect(eye.defines).toHaveProperty("AVATAR_PART_EYE");
		// The mouth is read by its light and shade, and the eyes are not.
		expect(mouth.defines).toHaveProperty("VISION_MOUTH");
		expect(eye.defines).not.toHaveProperty("VISION_MOUTH");
		if (id !== visionShaderId("metal"))
			expect(mouth.defines).toHaveProperty("VISION_STROKE");
		expect(cloth.defines).not.toHaveProperty("VISION_STROKE");
	}
	shade();
	expect(
		all.map((m) => [m.defines, m.onBeforeCompile, m.polygonOffset]),
	).toEqual(before);
});

test("rust lies on what is lit, in the light it always has, spares the eyes and is gone without a trace", () => {
	const { cloth, eye, mouth, console_, lamp, model, prop } = stage();
	const glass = new MeshPhysicalMaterial({ name: "Iris • glass" });
	model.add(new Mesh(new BoxGeometry(0.1, 0.1, 0.1), glass));
	const all = [cloth, eye, mouth, console_, lamp, glass];
	// The studio's own grade, as the figure's materials have it.
	const grade: Material["onBeforeCompile"] = (shader) => {
		shader.fragmentShader += "// graded";
	};
	cloth.onBeforeCompile = grade;
	const state = () =>
		all.map((m) => [
			m.defines,
			m.onBeforeCompile,
			m.customProgramCacheKey(),
			m.alphaTest,
			m.blending,
		]);
	const before = state();
	const shade = createAvatarShading(model, plugins, undefined, [prop]);
	const id = visionShaderId("rust");
	// Straight from another vision too: nothing of that one stays under the rust.
	shade(visionShaderId("code"));
	shade(id);
	for (const material of [cloth, console_]) {
		const { fragmentShader } = compile(material);
		expect(fragmentShader, material.name).toContain("Corroded corroded");
		expect(fragmentShader).toContain("totalEmissiveRadiance *= whole");
		expect(fragmentShader).toContain("#include <tonemapping_fragment>");
		expect(fragmentShader).not.toContain("vCodeColour");
	}
	expect(compile(cloth).fragmentShader).toContain("// graded");
	expect(compile(console_).fragmentShader).not.toContain("// graded");
	// Or three.js would give one the other's program.
	expect(cloth.customProgramCacheKey()).not.toBe(
		console_.customProgramCacheKey(),
	);
	for (const material of [eye, mouth, lamp, glass])
		expect(compile(material).fragmentShader, material.name).not.toContain(
			"Corroded",
		);
	shade();
	expect(state()).toEqual(before);
	shade(id);
	shade.dispose();
	expect(state()).toEqual(before);
});

test("the light on the ground is the vision's own, mere lines throw none, and dots and cubes the usual shadow", () => {
	const shade = createAvatarShading(new Group(), plugins);
	const at = { rx: 10, ry: 2, x: 50, feet: 90, bgColor: null };
	expect(shade.footShadow(at, visionShaderId("wireframe"))).toBe("none");
	for (const vision of ["code", "flame", "thunder", "light"] as const)
		expect(shade.footShadow(at, visionShaderId(vision))).toContain(
			"radial-gradient",
		);
	for (const vision of [
		"pixel",
		"voxel",
		"rust",
		"metal",
		"water",
		"earth",
		"wind",
		"dark",
	] as const)
		expect(shade.footShadow(at, visionShaderId(vision))).toBe(
			shade.footShadow(at),
		);
});

test("the wireframe shows its lines only while the figure is drawn", async () => {
	const { model, prop } = stage();
	model.updateMatrixWorld();
	const shade = createAvatarShading(model, plugins, undefined, [prop]);
	const id = visionShaderId("wireframe");
	const lines = () => {
		const all: Mesh[] = [];
		for (const root of [model, prop])
			root.traverse((node) => {
				if (node instanceof Mesh && node.geometry.hasAttribute("aOn"))
					all.push(node);
			});
		return all;
	};
	await shade.prepare(id);
	shade(id);
	const seen: boolean[] = [];
	const renderer = {
		getPixelRatio: () => 1,
		render: vi.fn(() => seen.push(...lines().map((line) => line.visible))),
	} as unknown as WebGLRenderer;
	shade.render({
		renderer,
		scene: new Scene().add(model),
		camera: new OrthographicCamera(),
		time: 0,
		pulse: 0,
		warmth: 0,
		zoom: 1,
	});
	// The cloth, the console and its lamp: neither the eye nor the mouth.
	expect(seen).toEqual([true, true, true]);
	expect(lines().some((line) => line.visible)).toBe(false);
	shade.dispose();
	expect(lines()).toEqual([]);
});

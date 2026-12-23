import {
	BoxGeometry,
	Group,
	Mesh,
	MeshBasicMaterial,
	MeshPhysicalMaterial,
	OrthographicCamera,
	Scene,
	ShaderLib,
	SphereGeometry,
	Vector2,
	type BufferGeometry,
	type Material,
	type Object3D,
	type WebGLRenderer,
} from "three";
import { expect, test, vi } from "bun:test";
import {
	DEFAULT_AVATAR_SHADER_ID,
	createAvatarShading,
	type AvatarShaderPlugin,
} from "../../avatar-shader-core";
import { visionAvatarShaders, visionShaderId } from "../index";
import { createWires } from "../wires";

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

test("there is a shader for the visions the figure takes part in: it does not burn, and a manga draws it by its own", () => {
	expect(visionAvatarShaders.map(({ id }) => id)).toEqual([
		visionShaderId("wireframe"),
		visionShaderId("code"),
		visionShaderId("pixel"),
		visionShaderId("voxel"),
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
		expect(mouth.defines).toHaveProperty("VISION_STROKE");
		expect(cloth.defines).not.toHaveProperty("VISION_STROKE");
	}
	shade();
	expect(
		all.map((m) => [m.defines, m.onBeforeCompile, m.polygonOffset]),
	).toEqual(before);
});

test("the light on the ground is the vision's own, mere lines throw none, and dots and cubes the usual shadow", () => {
	const shade = createAvatarShading(new Group(), plugins);
	const at = { rx: 10, ry: 2, x: 50, feet: 90, bgColor: null };
	expect(shade.footShadow(at, visionShaderId("wireframe"))).toBe("none");
	expect(shade.footShadow(at, visionShaderId("code"))).toContain(
		"radial-gradient",
	);
	for (const vision of ["pixel", "voxel"] as const)
		expect(shade.footShadow(at, visionShaderId(vision))).toBe(
			shade.footShadow(at),
		);
});

const linesOf = (root: Object3D) => {
	const lines: Mesh[] = [];
	root.traverse((node) => {
		if (node instanceof Mesh && (node.material as MeshBasicMaterial).wireframe)
			lines.push(node);
	});
	return lines;
};

test("the lines are far fewer triangles over the figure's own corners, and move with its face", async () => {
	const dense: BufferGeometry = new SphereGeometry(0.12, 200, 200);
	dense.morphAttributes.position = [dense.getAttribute("position").clone()];
	const head = new Mesh(dense, new MeshPhysicalMaterial({ name: "head" }));
	const eye = new Mesh(
		new SphereGeometry(0.01),
		new MeshBasicMaterial({ name: "Iris • blue" }),
	);
	const lip = new Mesh(
		new SphereGeometry(0.01),
		new MeshBasicMaterial({ name: "Lip • red" }),
	);
	const plate = new Mesh(new BoxGeometry(1, 1, 1), new MeshPhysicalMaterial());
	const root = new Group().add(head, eye, lip, plate);
	root.updateMatrixWorld();
	const pose = new Map();
	root.traverse((node) => pose.set(node, { matrix: node.matrixWorld }));
	// What came later, as other visions' own do, has none.
	root.add(new Mesh(new BoxGeometry(), new MeshPhysicalMaterial()));
	const wires = createWires([root], pose);
	await wires.prepare();
	const [face, iris, box, ...more] = linesOf(root);
	// None over the mouth: it is read by its light and shade.
	expect(more).toEqual([]);
	expect(iris!.parent).toBe(eye);
	expect(face!.parent).toBe(head);
	expect(face!.geometry.getAttribute("position")).toBe(
		dense.getAttribute("position"),
	);
	expect(face!.morphTargetInfluences).toBe(head.morphTargetInfluences);
	const triangles = (mesh: Mesh) =>
		(mesh.geometry as BufferGeometry).index!.count / 3;
	expect(triangles(face!)).toBeGreaterThan(100);
	expect(triangles(face!)).toBeLessThan(triangles(head) / 50);
	// What is made of a few large faces keeps them all.
	expect(triangles(box!)).toBe(12);
	wires.show(400);
	const clear = (mesh: Mesh) => (mesh.material as MeshBasicMaterial).opacity;
	const near = clear(face!);
	expect(face!.visible).toBe(true);
	// The eyes' finer ones grow faint sooner.
	expect(clear(iris!)).toBeLessThan(near);
	wires.show(60);
	expect(clear(face!)).toBeLessThan(near / 2);
	wires.hide();
	expect(face!.visible).toBe(false);
	wires.dispose();
	expect(linesOf(root)).toEqual([]);
});

test("the wireframe shows its lines only while the figure is drawn", async () => {
	const { model } = stage();
	model.updateMatrixWorld();
	const shade = createAvatarShading(model, plugins);
	const id = visionShaderId("wireframe");
	await shade.prepare(id);
	shade(id);
	const seen: boolean[] = [];
	const renderer = {
		getPixelRatio: () => 1,
		getSize: (size: Vector2) => size.set(800, 600),
		render: vi.fn(() => seen.push(...linesOf(model).map((l) => l.visible))),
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
	expect(seen).toEqual([true, true]);
	expect(linesOf(model).some((l) => l.visible)).toBe(false);
	shade.dispose();
});

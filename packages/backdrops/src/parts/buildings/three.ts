import {
	BoxGeometry,
	BufferGeometry,
	CylinderGeometry,
	DoubleSide,
	Float32BufferAttribute,
	Group,
	InstancedBufferGeometry,
	InstancedInterleavedBuffer,
	InterleavedBufferAttribute,
	Mesh,
	ShaderMaterial,
	type IUniform,
} from "three";
import type { ShadowMap } from "../sun-shadows";
import {
	buildingFragment,
	buildingShadowFragment,
	buildingShadowVertex,
	buildingVertex,
	openAir,
	type Surroundings,
} from "./glsl";
import { Kind, shapes, STRIDE, Wall, type Shape } from "./writer";

type Values = Float32Array | readonly number[];
/** Buildings that stand: `group` for the scene, `casters` for the shadows' map (see createSunShadows). */
export type Town = { group: Group; casters: Group };

/** A unit box, prism and cylinder standing on y = 0. */
function unitShapes(): Record<Shape, BufferGeometry> {
	const box = new BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
	const prism = new BufferGeometry();
	// A gable roof: ridge along x, the slopes facing +z and -z, ends closed.
	const v = [
		[-0.5, 0, 0.5],
		[0.5, 0, 0.5],
		[0.5, 1, 0],
		[-0.5, 1, 0],
		[0.5, 0, -0.5],
		[-0.5, 0, -0.5],
		[-0.5, 1, 0],
		[0.5, 1, 0],
		[-0.5, 0, -0.5],
		[-0.5, 0, 0.5],
		[-0.5, 1, 0],
		[0.5, 0, 0.5],
		[0.5, 0, -0.5],
		[0.5, 1, 0],
	];
	const index = [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7, 8, 9, 10, 11, 12, 13];
	prism.setAttribute("position", new Float32BufferAttribute(v.flat(), 3));
	prism.setIndex(index);
	const flat = prism.toNonIndexed();
	flat.computeVertexNormals();
	prism.dispose();
	const cylinder = new CylinderGeometry(0.5, 0.5, 1, 20, 1).translate(
		0,
		0.5,
		0,
	);
	return { box, prism: flat, cylinder };
}

/**
 * Buildings for a three.js scene, drawn in the land's light (../climate). `uniforms` holds that
 * light, the sky's map and the shadows' values; `shadow` is the map they are looked up in;
 * `surroundings`, see ./glsl.ts.
 */
export function createSceneBuildings(options: {
	uniforms: Record<string, IUniform>;
	shadow: ShadowMap;
	surroundings?: Surroundings;
}) {
	const units = unitShapes();
	const fragmentShader = buildingFragment(
		options.shadow,
		options.surroundings ?? openAir,
	);
	const material = (defines: Record<string, string>, more = {}) =>
		new ShaderMaterial({
			uniforms: options.uniforms,
			defines,
			vertexShader: buildingVertex,
			fragmentShader,
			...more,
		});
	const solid: Record<Shape, ShaderMaterial> = {
		box: material({}),
		prism: material({ PRISM: "1" }),
		cylinder: material({ CYLINDER: "1" }),
	};
	const clearGlass = material(
		{ CLEAR_GLASS: "1" },
		{ transparent: true, depthWrite: false, side: DoubleSide },
	);
	const dark = (defines: Record<string, string>) =>
		new ShaderMaterial({
			defines,
			vertexShader: buildingShadowVertex,
			fragmentShader: buildingShadowFragment,
			side: DoubleSide,
		});
	const plainDark = dark({});
	const cast: Record<Shape, ShaderMaterial> = {
		box: plainDark,
		prism: dark({ PRISM: "1" }),
		cylinder: plainDark,
	};

	/** Boxes, roofs or cylinders as one draw with any material that reads their numbers (./writer.ts). */
	function instanced(shape: Shape, values: Values, material: ShaderMaterial) {
		const geometry = new InstancedBufferGeometry();
		const unit = units[shape];
		if (unit.index) geometry.setIndex(unit.index.clone());
		for (const name of ["position", "normal"])
			geometry.setAttribute(name, unit.getAttribute(name).clone());
		const buffer = new InstancedInterleavedBuffer(
			Float32Array.from(values),
			STRIDE,
		);
		["aAt", "aSize", "aLook", "aGrid", "aTurn"].forEach((name, i) =>
			geometry.setAttribute(
				name,
				new InterleavedBufferAttribute(buffer, i < 4 ? 4 : 2, i * 4),
			),
		);
		geometry.instanceCount = values.length / STRIDE;
		const mesh = new Mesh(geometry, material);
		mesh.frustumCulled = false;
		return mesh;
	}
	const towns = new Set<Town>();
	function clear(town: Town) {
		for (const mesh of town.group.children) (mesh as Mesh).geometry.dispose();
		for (const each of [town.group, town.casters]) {
			each.clear();
			each.removeFromParent();
		}
		towns.delete(town);
	}
	return {
		instanced,
		/** What has been written (createWriter) as a town, to be moved with its casters, but not turned. */
		build(values: Record<Shape, Values>): Town {
			const town = { group: new Group(), casters: new Group() };
			towns.add(town);
			for (const shape of shapes) {
				const [opaque, clear] =
					shape === "box" ? sorted(values.box, isClear) : [values[shape], []];
				if (opaque.length) {
					const mesh = instanced(shape, opaque, solid[shape]);
					const caster = new Mesh(mesh.geometry, cast[shape]);
					caster.frustumCulled = false;
					town.group.add(mesh);
					town.casters.add(caster);
				}
				if (clear.length) {
					const mesh = instanced(shape, clear, clearGlass);
					mesh.renderOrder = 2;
					town.group.add(mesh);
				}
			}
			return town;
		},
		clear,
		dispose() {
			for (const town of towns) clear(town);
			for (const unit of Object.values(units)) unit.dispose();
			for (const each of [
				...Object.values(solid),
				...Object.values(cast),
				clearGlass,
			])
				each.dispose();
		},
	};
}
export type SceneBuildings = ReturnType<typeof createSceneBuildings>;

const isClear = (kind: number, flags: number) =>
	kind === Kind.glass && (flags & Wall.clear) !== 0;
/** The boxes a test of their kind and flags lets by, and before them the others. */
export function sorted(
	values: Values,
	test: (kind: number, flags: number) => boolean,
): [others: number[], chosen: number[]] {
	const others: number[] = [];
	const chosen: number[] = [];
	for (let i = 0; i < values.length; i += STRIDE) {
		const to = test(values[i + 7]!, Math.round(values[i + 15]!))
			? chosen
			: others;
		for (let k = 0; k < STRIDE; k++) to.push(values[i + k]!);
	}
	return [others, chosen];
}

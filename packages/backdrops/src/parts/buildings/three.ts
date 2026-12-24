import {
	BoxGeometry,
	BufferGeometry,
	CanvasTexture,
	CustomBlending,
	CylinderGeometry,
	DataTexture,
	DoubleSide,
	Float32BufferAttribute,
	Group,
	InstancedBufferGeometry,
	InstancedInterleavedBuffer,
	InterleavedBufferAttribute,
	LinearMipmapLinearFilter,
	Mesh,
	OneFactor,
	OneMinusSrcAlphaFactor,
	ShaderMaterial,
	Vector3,
	Vector4,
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
import { designRects, signFragment, signVertex } from "./sign-glsl";
import { drawSigns, SHEET } from "./sign-sheet";
import { schemes, Sign } from "./signs";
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

/** The signs' sheet as a texture; a plain one where nothing can be drawn (outside a page). */
function signSheet() {
	const canvas =
		typeof document === "undefined" ? null : document.createElement("canvas");
	const g = canvas?.getContext("2d");
	if (!canvas || !g) {
		const plain = new DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
		plain.needsUpdate = true;
		return plain;
	}
	[canvas.width, canvas.height] = SHEET;
	drawSigns(g);
	const sheet = new CanvasTexture(canvas);
	sheet.minFilter = LinearMipmapLinearFilter;
	// Signs that stand out from a wall are seen from far aside.
	sheet.anisotropy = 8;
	return sheet;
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
	const sheet = signSheet();
	const signUniforms = {
		...options.uniforms,
		uSigns: { value: sheet },
		uDesigns: { value: designRects.map((rect) => new Vector4(...rect)) },
		uAccents: { value: schemes.map(({ accent }) => new Vector3(...accent)) },
		uTints: { value: schemes.map(({ tint }) => new Vector3(...tint)) },
	};
	const sign = (defines: Record<string, string>, more = {}) =>
		new ShaderMaterial({
			uniforms: signUniforms,
			defines,
			vertexShader: signVertex,
			fragmentShader: signFragment(options.shadow),
			...more,
		});
	const boards = sign({ BOARDS: "1" });
	/** Letters cover what is behind them, light is added to it. */
	const films = sign(
		{},
		{
			transparent: true,
			depthWrite: false,
			blending: CustomBlending,
			blendSrc: OneFactor,
			blendDst: OneMinusSrcAlphaFactor,
		},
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
			const put = (
				shape: Shape,
				list: Values,
				material: ShaderMaterial,
				casts: boolean,
				order = 0,
			) => {
				if (!list.length) return;
				const mesh = instanced(shape, list, material);
				mesh.renderOrder = order;
				town.group.add(mesh);
				if (!casts) return;
				const caster = new Mesh(mesh.geometry, cast[shape]);
				caster.frustumCulled = false;
				town.casters.add(caster);
			};
			for (const shape of shapes) {
				if (shape !== "box") {
					put(shape, values[shape], solid[shape], true);
					continue;
				}
				const [solids, clear] = sorted(values.box, isClear);
				const [rest, film] = sorted(solids, isFilm);
				const [walls, board] = sorted(rest, isBoard);
				put(shape, walls, solid.box, true);
				put(shape, board, boards, true);
				put(shape, film, films, false, 1);
				put(shape, clear, clearGlass, false, 2);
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
				boards,
				films,
				sheet,
			])
				each.dispose();
		},
	};
}
export type SceneBuildings = ReturnType<typeof createSceneBuildings>;

const isClear = (kind: number, flags: number) =>
	kind === Kind.glass && (flags & Wall.clear) !== 0;
const isBoard = (kind: number) => kind === Kind.sign;
const isFilm = (kind: number, flags: number) =>
	kind === Kind.glow || (kind === Kind.sign && (flags & Sign.cut) !== 0);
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

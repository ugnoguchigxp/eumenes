import {
	InstancedBufferGeometry,
	InstancedInterleavedBuffer,
	InterleavedBufferAttribute,
	Mesh,
	ShaderMaterial,
	type IUniform,
} from "three";
import { casterFragment } from "./box-glsl";
import {
	BLOCK,
	propNames,
	type Block,
	type PropName,
	type PropPlace,
} from "./kinds";
import type { PropShape, PropShapes } from "./load";
import { propFragment, propVertex } from "./prop-glsl";

/** Numbers to one thing: its place and turn, its scale and `s`, its paint and `u`. */
const STRIDE = 12;
/** Metres from the eye to where the plainer shapes begin. */
const NEAR = 58;
/** So many of one kind at the most. */
const MOST = 480;

/** The modelled things of the blocks round the eye, all of one kind in one drawing. */
export function createSceneProps(
	shapes: PropShapes,
	uniforms: Record<string, IUniform>,
) {
	const material = new ShaderMaterial({
		uniforms,
		vertexShader: propVertex,
		fragmentShader: propFragment,
	});
	const shadow = new ShaderMaterial({
		vertexShader: propVertex,
		fragmentShader: casterFragment,
	});
	/** One kind near by or far off: its shape, and a row for each that stands there. */
	const drawing = (name: PropName, distance: keyof PropShape) => {
		const shape = shapes[name][distance];
		const geometry = new InstancedBufferGeometry();
		geometry.setIndex(shape.index);
		for (const attribute of ["position", "normal", "aPaint", "aLook"])
			geometry.setAttribute(attribute, shape.getAttribute(attribute));
		const rows = new InstancedInterleavedBuffer(
			new Float32Array(MOST * STRIDE),
			STRIDE,
		);
		["aPlace", "aScale", "aTint"].forEach((attribute, i) =>
			geometry.setAttribute(
				attribute,
				new InterleavedBufferAttribute(rows, 4, i * 4),
			),
		);
		const mesh = new Mesh(geometry, material);
		mesh.frustumCulled = false;
		const caster = new Mesh(geometry, shadow);
		caster.frustumCulled = false;
		return { name, distance, geometry, rows, mesh, caster };
	};
	const drawn = propNames.flatMap((name) =>
		(["near", "far"] as const).map((distance) => drawing(name, distance)),
	);
	const row = (
		{ at, turn, size, tint, s, u }: PropPlace,
		[x, z]: readonly [number, number],
	) => [at[0] + x, at[1], at[2] + z, turn, ...size, s, ...tint, u];

	return {
		meshes: drawn.map(({ mesh }) => mesh),
		casters: drawn
			.filter(({ distance }) => distance === "near")
			.map(({ caster }) => caster),
		/** Puts out what stands along `blocks`, seen from `here` metres on; places count from `base`. */
		put(
			blocks: Iterable<Block>,
			here: number,
			base: readonly [number, number],
		) {
			const values = new Map<string, number[]>();
			for (const { index, origin, props } of blocks) {
				const middle = (index + 0.5) * BLOCK;
				const distance = Math.abs(middle - here) < NEAR ? "near" : "far";
				const from = [origin[0] - base[0], origin[1] - base[1]] as const;
				for (const place of props) {
					const key = `${place.name}_${distance}`;
					const list = values.get(key) ?? [];
					list.push(...row(place, from));
					values.set(key, list);
				}
			}
			for (const { name, distance, geometry, rows, mesh, caster } of drawn) {
				const list = values.get(`${name}_${distance}`) ?? [];
				const count = Math.min(MOST, list.length / STRIDE);
				mesh.visible = caster.visible = count > 0;
				geometry.instanceCount = count;
				rows.set(list.slice(0, count * STRIDE));
				rows.needsUpdate = true;
			}
		},
		dispose() {
			for (const { geometry } of drawn) geometry.dispose();
			for (const { near, far } of Object.values(shapes)) {
				near.dispose();
				far.dispose();
			}
			material.dispose();
			shadow.dispose();
		},
	};
}

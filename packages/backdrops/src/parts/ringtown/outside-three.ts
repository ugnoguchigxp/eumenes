import {
	BoxGeometry,
	BufferGeometry,
	CylinderGeometry,
	Float32BufferAttribute,
	InstancedBufferGeometry,
	InstancedInterleavedBuffer,
	InterleavedBufferAttribute,
	Mesh,
	ShaderMaterial,
	Vector2,
	Vector3,
	type IUniform,
} from "three";
import { instanced, rowsOf, type Company, type Seen } from "../megacity/town";
import { STRIDE } from "../megacity/kinds";
import { AREA, AREAS, RING, SPIN, type District, type RingRoad } from "./kinds";
import { ROW, outsideOf } from "./outside";
import {
	backdropFragment,
	backdropVertex,
	outsideFragment,
	outsideVertex,
	paneFragment,
} from "./outside-glsl";
import type { RingBlock } from "./planting";
import { SUNWARD } from "./sunlight-glsl";
import { ringVertex } from "./wall-glsl";

/** Metres of the ring behind the eye and before it that are drawn: what is further on stands higher than one ever looks. */
const BEHIND = 2 * AREA;
const AHEAD = 1440;
const PARTS = Math.ceil((BEHIND + AHEAD) / AREA) + 1;

/** `rows` (./outside.ts) by the area they stand in, twice round, and where each area's begin. */
function sorted(rows: readonly number[]) {
	const areas: number[][] = Array.from({ length: AREAS }, () => []);
	for (let i = 0; i < rows.length; i += ROW)
		areas[Math.floor((((rows[i]! % RING) + RING) % RING) / AREA)]!.push(
			...rows.slice(i, i + ROW),
		);
	const starts = [0];
	for (const area of [...areas, ...areas])
		starts.push(starts.at(-1)! + area.length);
	return { all: Float32Array.from([...areas, ...areas].flat()), starts };
}
/** `unit` in as many places as `most` numbers say (./outside.ts). */
export function placed(unit: BufferGeometry, most: number) {
	const geometry = new InstancedBufferGeometry();
	geometry.setIndex(unit.index!.clone());
	for (const name of ["position", "normal"])
		geometry.setAttribute(name, unit.getAttribute(name).clone());
	const buffer = new InstancedInterleavedBuffer(new Float32Array(most), ROW);
	["aSpot", "aSize", "aTint"].forEach((name, i) =>
		geometry.setAttribute(
			name,
			new InterleavedBufferAttribute(buffer, 4, i * 4),
		),
	);
	return { geometry, buffer };
}
/** A way among the stars as the ring sees it that has turned so far. */
export const turned = (
	[x, y, z]: readonly [number, number, number],
	by: number,
) => {
	const [c, s] = [Math.cos(by), Math.sin(by)];
	return [x * c + y * s, y * c - x * s, z] as const;
};
/** The ways to the sun and to the planet, for the shaders. */
export function skyward() {
	const [sunward, earthward] = [new Vector3(), new Vector3()];
	return {
		uniforms: {
			uSunward: { value: sunward },
			uEarthward: { value: earthward },
		},
		/** Once the ring's frame has turned so far. */
		turn(by: number) {
			sunward.set(...turned(SUNWARD, by)).normalize();
			earthward.set(...turned([0.6, 0, 0.8], by));
		},
	};
}
/** What the rows of ./outside.ts look like. */
export const outsideLook = (
	uniforms: Record<string, IUniform>,
	defines: Record<string, number>,
) =>
	new ShaderMaterial({
		uniforms,
		vertexShader: outsideVertex,
		fragmentShader: outsideFragment,
		defines,
	});
/** The stars, the sun, the planet and the moon, wherever nothing else has been drawn. */
export function createBackdrop(uniforms: Record<string, IUniform>) {
	const triangle = new BufferGeometry();
	triangle.setAttribute(
		"position",
		new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3),
	);
	const mesh = new Mesh(
		triangle,
		new ShaderMaterial({
			uniforms,
			vertexShader: backdropVertex,
			fragmentShader: backdropFragment,
			depthWrite: false,
		}),
	);
	mesh.renderOrder = 4;
	mesh.frustumCulled = false;
	return mesh;
}

/**
 * What is beyond the glass: the ring's outside, the planet, the moon and the stars.
 * The ring stands still for one who walks in it; the sun goes round once in every turn.
 * `uniforms` are the town's, with `uRing` and `uRoom` (./three.ts).
 */
export function createOutside(
	uniforms: Record<string, IUniform>,
	/** The town's own unit box, for the panes. */
	unit: BufferGeometry,
	first: RingRoad,
): Company<District> & { stand(s: number, clock: number): void } {
	const [stand, axis] = [{ value: 0 }, { value: new Vector2() }];
	const sky = skyward();
	const own = {
		...uniforms,
		uStand: stand,
		uAxis: axis,
		...sky.uniforms,
	};
	const shapes = [
		{
			list: "boxes",
			unit: new BoxGeometry(1, 1, 1).translate(0, 0.5, 0),
			defines: {},
		},
		{
			list: "rounds",
			unit: new CylinderGeometry(0.5, 0.5, 1, 20).translate(0, 0.5, 0),
			defines: { ROUND: 1 },
		},
	] as const;
	const meshes = shapes.map(({ defines }) => {
		const mesh = new Mesh(new BufferGeometry(), outsideLook(own, defines));
		// (Most of it is hidden by the rooms: they are drawn first.)
		mesh.renderOrder = 3;
		return mesh;
	});
	let laid: {
		all: Float32Array;
		starts: number[];
		geometry: InstancedBufferGeometry;
		buffer: InstancedInterleavedBuffer;
	}[] = [];
	let drawn = -1;
	const lay = (road: RingRoad) => {
		const rows = outsideOf(road);
		laid = shapes.map(({ list, unit }, i) => {
			const { all, starts } = sorted(rows[list]);
			const most = Math.max(
				...Array.from(
					{ length: AREAS },
					(_, a) => starts[a + PARTS]! - starts[a]!,
				),
			);
			const { geometry, buffer } = placed(unit, most);
			meshes[i]!.geometry.dispose();
			meshes[i]!.geometry = geometry;
			return { all, starts, geometry, buffer };
		});
		drawn = -1;
	};
	/** Only what lies before the eye goes to be drawn: anew with every area one comes to. */
	const draw = (area: number) => {
		if (area === drawn) return;
		drawn = area;
		for (const { all, starts, geometry, buffer } of laid) {
			const rows = all.subarray(starts[area], starts[area + PARTS]);
			buffer.set(rows);
			buffer.needsUpdate = true;
			geometry.instanceCount = rows.length / ROW;
		}
	};
	lay(first);
	const backdrop = createBackdrop(own);
	const panes = new Mesh(
		new BufferGeometry(),
		new ShaderMaterial({
			uniforms: own,
			vertexShader: ringVertex,
			fragmentShader: paneFragment,
			transparent: true,
			depthWrite: false,
		}),
	);
	panes.renderOrder = 6;
	/** The panes' numbers: one list that is written anew as one walks. */
	let glass = rowsOf([]);
	const objects = [...meshes, backdrop, panes];
	for (const object of objects) object.frustumCulled = false;
	return {
		objects,
		along: (road) => lay(road as RingRoad),
		put(blocks: readonly RingBlock[], { base }: Seen) {
			const from = blocks[0]?.origin ?? [0, 0];
			const rows = blocks.flatMap(({ origin, panes }) =>
				panes.map((value, i) =>
					i % STRIDE === 0 ? value + origin[0] - from[0] : value,
				),
			);
			panes.visible = rows.length > 0;
			if (!panes.visible) return;
			if (rows.length > glass.array.length) {
				panes.geometry.dispose();
				glass = rowsOf([...rows, ...rows]);
				panes.geometry = instanced(unit, glass);
			}
			glass.set(rows);
			glass.needsUpdate = true;
			(panes.geometry as InstancedBufferGeometry).instanceCount =
				rows.length / STRIDE;
			panes.position.set(from[0] - base[0], 0, from[1] - base[1]);
		},
		/** Before each picture: how far along the way the eye is, `clock` seconds on. */
		stand(s, clock) {
			stand.value = ((s % RING) + RING) % RING;
			draw(Math.floor(((stand.value - BEHIND + RING) % RING) / AREA));
			const { x, y, z } = uniforms.uRing!.value as Vector3;
			axis.value.set(x, y + z);
			sky.turn(clock * SPIN + (stand.value / RING) * 2 * Math.PI);
		},
		dispose() {
			for (const { unit } of shapes) unit.dispose();
			for (const { geometry, material } of objects) {
				geometry.dispose();
				material.dispose();
			}
		},
	};
}

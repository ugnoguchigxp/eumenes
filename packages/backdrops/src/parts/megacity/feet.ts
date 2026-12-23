import {
	AddEquation,
	BufferAttribute,
	CustomBlending,
	DoubleSide,
	InstancedBufferGeometry,
	InstancedInterleavedBuffer,
	InterleavedBufferAttribute,
	Mesh,
	OneFactor,
	OneMinusSrcAlphaFactor,
	ShaderMaterial,
	type IUniform,
} from "three";
import { feetFragment, feetVertex } from "./feet-glsl";
import type { Block, Foot, PropName, Tint } from "./kinds";

const STRIDE = 11;
const MOST = 160;
/** How wide, deep and high a prop is on the ground, how far its middle is before its own place (0 if not said), and its colour from afar. */
export type Standing = {
	size: readonly [width: number, depth: number, height: number];
	off?: number;
	tint: Tint;
};
/** The city's props that stand on the ground. */
const cityStanding: Partial<Record<PropName, Standing>> = {
	lamp: { size: [0.34, 0.34, 5], off: 0, tint: [0.1, 0.09, 0.1] },
	vending: { size: [1, 0.55, 1.83], off: 0.28, tint: [0.36, 0.4, 0.42] },
	stall: { size: [3.2, 1.7, 2.6], off: 0.85, tint: [0.32, 0.23, 0.15] },
	bin: { size: [0.7, 0.6, 1.05], off: 0.3, tint: [0.11, 0.09, 0.08] },
	table: { size: [0.5, 0.5, 0.72], off: 0, tint: [0.16, 0.14, 0.12] },
	stool: { size: [0.36, 0.36, 0.6], off: 0, tint: [0.16, 0.12, 0.11] },
};

/** The dark at the feet of what stands in the blocks near by, and its image in the wet ground. */
export function createFeet(
	uniforms: Record<string, IUniform>,
	standing: Readonly<Record<string, Standing | undefined>> = cityStanding,
) {
	const geometry = new InstancedBufferGeometry();
	const corners = [0, 1].flatMap((which) =>
		[-0.5, 0.5].flatMap((y) => [-0.5, 0.5].flatMap((x) => [x, y, which])),
	);
	geometry.setAttribute(
		"position",
		new BufferAttribute(Float32Array.from(corners), 3),
	);
	geometry.setIndex([0, 1, 2, 2, 1, 3, 4, 5, 6, 6, 5, 7]);
	const rows = new InstancedInterleavedBuffer(
		new Float32Array(MOST * STRIDE),
		STRIDE,
	);
	["aPlace", "aSize", "aTint"].forEach((name, i) =>
		geometry.setAttribute(
			name,
			new InterleavedBufferAttribute(rows, i < 2 ? 4 : 3, i * 4),
		),
	);
	const material = new ShaderMaterial({
		uniforms,
		vertexShader: feetVertex,
		fragmentShader: feetFragment,
		transparent: true,
		depthWrite: false,
		side: DoubleSide,
		polygonOffset: true,
		polygonOffsetFactor: -1,
		polygonOffsetUnits: -2,
		blending: CustomBlending,
		blendEquation: AddEquation,
		blendSrc: OneFactor,
		blendDst: OneMinusSrcAlphaFactor,
	});
	const mesh = new Mesh(geometry, material);
	mesh.frustumCulled = false;
	mesh.renderOrder = 10;
	return {
		mesh,
		/** `eye` in the world; places count from `base`. */
		put(
			blocks: Iterable<Block>,
			eye: readonly [x: number, z: number],
			base: readonly [number, number],
		) {
			const found: { away: number; row: number[] }[] = [];
			for (const { origin, props, feet } of blocks) {
				const add = ({ at, turn, size, s, tint }: Foot) => {
					const x = origin[0] + at[0];
					const z = origin[1] + at[2];
					found.push({
						away: Math.hypot(x - eye[0], z - eye[1]),
						row: [x - base[0], at[1], z - base[1], turn, ...size, s, ...tint],
					});
				};
				feet.forEach(add);
				for (const { name, at, turn, size, s } of props) {
					const foot = standing[name];
					if (!foot) continue;
					const [w, d, h] = foot.size;
					const off = (foot.off ?? 0) * size[2];
					add({
						at: [
							at[0] + Math.sin(turn) * off,
							at[1],
							at[2] + Math.cos(turn) * off,
						],
						turn,
						size: [w * size[0], d * size[2], h * size[1]],
						s,
						tint: foot.tint,
					});
				}
			}
			const near = found.sort((a, b) => a.away - b.away).slice(0, MOST);
			rows.set(near.flatMap(({ row }) => row));
			rows.needsUpdate = true;
			geometry.instanceCount = near.length;
			mesh.visible = near.length > 0;
		},
		dispose() {
			geometry.dispose();
			material.dispose();
		},
	};
}

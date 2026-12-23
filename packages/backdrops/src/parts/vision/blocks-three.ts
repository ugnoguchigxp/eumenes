import {
	HalfFloatType,
	Matrix3,
	NearestFilter,
	RGBAFormat,
	Vector2,
	Vector3,
	WebGLRenderTarget,
	type Texture,
} from "three";
import { blocksOf, leastCube, type Blocky } from "./blocks";
import type { createBoards } from "./boards";
import { inverse, type Sight } from "./fire";
import { blockSteps } from "./picture";

/** From how far aside and above cubes are looked at where there is no perspective. */
const lean = [-0.14, 0.24] as const;
/** How wide its cubes are else, about, in the page's pixels. */
const figureWide = 6;
/** What is told of a thing by itself, unlike a landscape. */
export type Figure = {
	/** How large its cubes are, in metres, where it is seen as large however far off: else they go by that. */
	cube: number;
	/** How much slighter a step in depth makes an outline. */
	keen: number;
	/** It is seen as large however far off; how deep its middle is then. */
	level: boolean;
	middle: number;
};

/** The small pictures that dots and cubes are painted from (./blocks.ts), made anew for every picture. */
export function createBlocks() {
	const uniforms = {
		uGathered: { value: null as Texture | null },
		uPlanes: { value: null as Texture | null },
		uBlock: { value: new Vector2(1, 1) },
		uCube: { value: 1 },
		uSize: { value: 0 },
		uLeast: { value: leastCube },
		uLevel: { value: 0 },
		uKeen: { value: 1 },
		uLean: { value: new Vector3() },
		uOut: { value: new Matrix3() },
		uInto: { value: new Matrix3() },
	};
	let made: WebGLRenderTarget[] = [];
	function rest() {
		for (const one of made) one.dispose();
		made = [];
	}
	return {
		/** To be among those of the boards that `gather` is given. */
		uniforms,
		/** `host` says what there is to see (./picture.ts), `out` from where: as a Sight has it. */
		gather(
			vision: Blocky,
			host: string,
			boards: ReturnType<typeof createBoards>,
			{ width, height }: { width: number; height: number },
			pixels: number,
			out: Sight["out"],
			figure?: Figure,
		) {
			const { block, size, cube } = blocksOf(vision, width, height, pixels);
			const steps = blockSteps[vision];
			if (
				made.length !== steps.length ||
				made[0]!.width !== size[0] ||
				made[0]!.height !== size[1]
			) {
				rest();
				made = steps.map(
					() =>
						new WebGLRenderTarget(...size, {
							type: HalfFloatType,
							format: RGBAFormat,
							minFilter: NearestFilter,
							magFilter: NearestFilter,
							depthBuffer: false,
						}),
				);
			}
			uniforms.uBlock.value.fromArray(block);
			uniforms.uCube.value = figure ? figureWide * pixels : cube;
			uniforms.uSize.value = figure?.level ? figure.cube : 0;
			uniforms.uLeast.value = figure ? -20 : leastCube;
			uniforms.uLevel.value = figure?.level ? 1 : 0;
			uniforms.uKeen.value = figure?.keen ?? 1;
			uniforms.uLean.value.set(...lean, figure?.level ? figure.middle : 0);
			uniforms.uOut.value.fromArray(out);
			uniforms.uInto.value.fromArray(inverse(out));
			const names = [uniforms.uGathered, uniforms.uPlanes];
			// None of them reads what it is drawn onto.
			for (const name of names) name.value = null;
			for (const [i, step] of steps.entries()) {
				boards.draw(
					`${host}${step}void main() {\n\tgl_FragColor = vision(vUv);\n}\n`,
					made[i]!,
				);
				names[i]!.value = made[i]!.texture;
			}
		},
		/** Gives them back. */
		rest,
	};
}

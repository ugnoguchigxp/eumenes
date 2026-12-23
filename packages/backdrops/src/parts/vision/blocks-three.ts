import {
	BufferGeometry,
	Camera,
	DataTexture,
	GLSL3,
	HalfFloatType,
	Matrix3,
	NearestFilter,
	NoBlending,
	Points,
	RGBAFormat,
	RGBAIntegerFormat,
	Scene,
	ShaderMaterial,
	UnsignedIntType,
	Vector2,
	Vector3,
	WebGLRenderTarget,
	type Texture,
	type WebGLRenderer,
} from "three";
import {
	blocksOf,
	firstTurns,
	keepCubes,
	knownWide,
	leastCube,
	nextEra,
	pastOf,
	stillKnown,
	type Blocky,
} from "./blocks";
import type { createBoards } from "./boards";
import { inverse, type Sight } from "./fire";
import { blockSteps, cubesStep } from "./picture";

/** What is told of a thing by itself, unlike a landscape. */
export type Figure = {
	/** How much slighter a step in depth makes an outline. */
	keen: number;
	/** It is seen as large however far off. */
	level: boolean;
};

const small = {
	minFilter: NearestFilter,
	magFilter: NearestFilter,
	depthBuffer: false,
} as const;
/** A picture of cubes, each told in four whole numbers. */
const cubesIn = (width: number, height: number) =>
	new WebGLRenderTarget(width, height, {
		...small,
		type: UnsignedIntType,
		format: RGBAIntegerFormat,
		internalFormat: "RGBA32UI",
	});

/**
 * No cube at all, for as long as there is no picture of them: a shader that reads whole numbers
 * cannot be drawn with the empty picture three.js has for all others.
 */
function createNoCubes() {
	const none = new DataTexture(
		new Uint32Array(4),
		1,
		1,
		RGBAIntegerFormat,
		UnsignedIntType,
	);
	none.internalFormat = "RGBA32UI";
	none.needsUpdate = true;
	return none;
}

/** What keeps the cubes: a table of all that are known, and the picture of them before this one. */
function createKept(renderer: WebGLRenderer, none: Texture) {
	const uniforms = {
		uCubes: { value: none },
		/** Which picture this is. */
		uCount: { value: 0 },
	};
	const material = new ShaderMaterial({
		uniforms,
		vertexShader: keepCubes.vertex,
		fragmentShader: keepCubes.fragment,
		glslVersion: GLSL3,
		depthTest: false,
		depthWrite: false,
		blending: NoBlending,
	});
	const points = new Points(new BufferGeometry(), material);
	points.frustumCulled = false;
	const scene = new Scene().add(points);
	const camera = new Camera();
	let made:
		| {
				known: WebGLRenderTarget;
				now: WebGLRenderTarget;
				last: WebGLRenderTarget;
		  }
		| undefined;
	function rest() {
		if (made) for (const one of Object.values(made)) one.dispose();
		made = undefined;
		uniforms.uCubes.value = none;
	}
	return {
		/** Ready for the next picture. */
		turned(width: number, height: number) {
			if (made?.now.width !== width || made.now.height !== height) {
				rest();
				made = {
					known: cubesIn(knownWide, knownWide),
					now: cubesIn(width, height),
					last: cubesIn(width, height),
				};
				// They are read before anything is drawn onto them.
				for (const one of Object.values(made)) renderer.initRenderTarget(one);
			}
			const { known, now, last } = made;
			return (made = { known, now: last, last: now });
		},
		/** Puts those of this picture down in the table. */
		keep(
			{ known, now }: { known: WebGLRenderTarget; now: WebGLRenderTarget },
			count: number,
		) {
			uniforms.uCount.value = count;
			uniforms.uCubes.value = now.texture;
			points.geometry.setDrawRange(0, 2 * now.width * now.height);
			const { autoClear } = renderer;
			renderer.autoClear = false;
			renderer.setRenderTarget(known);
			renderer.render(scene, camera);
			renderer.autoClear = autoClear;
		},
		rest,
		dispose() {
			rest();
			material.dispose();
			points.geometry.dispose();
		},
	};
}

/** The small pictures that dots and cubes are painted from (./blocks.ts), made anew for every picture. */
export function createBlocks(renderer: WebGLRenderer) {
	const none = createNoCubes();
	const uniforms = {
		uGathered: { value: null as Texture | null },
		uPlanes: { value: null as Texture | null },
		uBlock: { value: new Vector2(1, 1) },
		uCube: { value: 1 },
		uLevel: { value: 0 },
		uKeen: { value: 1 },
		uOut: { value: new Matrix3() },
		uInto: { value: new Matrix3() },
		uCubes: { value: none as Texture },
		uKnown: { value: none as Texture },
		uBefore: { value: none as Texture },
		uEra: { value: 1 },
		uLeast: { value: leastCube },
		uCount: { value: 0 },
		uPast: { value: new Vector3() },
	};
	const kept = createKept(renderer, none);
	/** When the last picture was, and from where. */
	let last: { clock: number; eye: readonly number[] } | undefined;
	let shown: Blocky | undefined;
	let made: WebGLRenderTarget[] = [];
	function rest() {
		for (const one of made) one.dispose();
		made = [];
		kept.rest();
		for (const name of [uniforms.uCubes, uniforms.uKnown, uniforms.uBefore])
			name.value = none;
		last = undefined;
	}
	return {
		/** To be among those of the boards that `gather` is given. */
		uniforms,
		/** `host` says what there is to see (./picture.ts), `sight` from where, `clock` when. */
		gather(
			vision: Blocky,
			host: string,
			boards: ReturnType<typeof createBoards>,
			{ width, height }: { width: number; height: number },
			pixels: number,
			sight: Sight,
			clock: number,
			figure?: Figure,
		) {
			const { block, size, cube } = blocksOf(vision, width, height, pixels);
			const steps = blockSteps[vision];
			if (
				made[0]?.width !== size[0] ||
				made[0].height !== size[1] ||
				shown !== vision
			) {
				rest();
				shown = vision;
				made = steps.map(
					() =>
						new WebGLRenderTarget(...size, {
							...small,
							type: HalfFloatType,
							format: RGBAFormat,
						}),
				);
			}
			uniforms.uBlock.value.fromArray(block);
			uniforms.uCube.value = cube;
			uniforms.uLevel.value = figure?.level ? 1 : 0;
			uniforms.uKeen.value = figure?.keen ?? 1;
			uniforms.uOut.value.fromArray(sight.out);
			uniforms.uInto.value.fromArray(inverse(sight.out));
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
			if (vision !== "voxel") return;
			const known = stillKnown(clock, last?.clock);
			const eye = [...sight.eye];
			uniforms.uPast.value.fromArray(
				known && last ? pastOf(eye, last.eye, clock - last.clock) : [0, 0, 0],
			);
			last = { clock, eye };
			if (!known) uniforms.uEra.value = nextEra(uniforms.uEra.value);
			for (let turn = known ? 1 : firstTurns; turn > 0; turn--) {
				const pictures = kept.turned(...size);
				uniforms.uCount.value = (uniforms.uCount.value + 1) % 65536;
				uniforms.uKnown.value = pictures.known.texture;
				uniforms.uBefore.value = pictures.last.texture;
				boards.draw(host + cubesStep, pictures.now);
				uniforms.uCubes.value = pictures.now.texture;
				kept.keep(pictures, uniforms.uCount.value);
			}
		},
		/** Gives them back. */
		rest,
		dispose() {
			kept.dispose();
			none.dispose();
		},
	};
}

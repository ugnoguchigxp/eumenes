import {
	HalfFloatType,
	LinearFilter,
	Matrix3,
	Mesh,
	NoBlending,
	RGBAFormat,
	RawShaderMaterial,
	GLSL3,
	Vector2,
	Vector3,
	Vector4,
	WebGLCubeRenderTarget,
	type BufferGeometry,
	type Data3DTexture,
	type Camera,
	type WebGLRenderer,
	Scene,
} from "three";
import type { SpaceCamera, Vec3 } from "./camera";
import { createPlane } from "./passes";
import { skyBakeFragment, skyFragment, skyVertex } from "./sky-shaders";
import { CLOUD_COUNT, type StarSystem } from "./systems";

/** The sky's faces, and a coarse one that shows while the first is still being worked out. */
const FACE = 1024;
const COARSE = 256;
/** This many rows of it a frame, inside the tunnel: all six faces are done in 48 frames. */
const ROWS = 128;
/** The coarse sky gives way to the fine one over this many frames. */
const turning = 10;

/** The way each face of a cube looks, as the graphics card reads it: right, up and out of the face. */
const faces = [
	[0, 0, -1, 0, -1, 0, 1, 0, 0],
	[0, 0, 1, 0, -1, 0, -1, 0, 0],
	[1, 0, 0, 0, 0, 1, 0, 1, 0],
	[1, 0, 0, 0, 0, -1, 0, -1, 0],
	[1, 0, 0, 0, -1, 0, 0, 0, 1],
	[-1, 0, 0, 0, -1, 0, 0, 0, -1],
].map((columns) => new Matrix3().fromArray(columns));

const picture = (size: number) =>
	new WebGLCubeRenderTarget(size, {
		type: HalfFloatType,
		format: RGBAFormat,
		minFilter: LinearFilter,
		magFilter: LinearFilter,
		generateMipmaps: false,
		depthBuffer: false,
	});

/**
 * The sky behind everything. Each system's is worked out once into the six faces of a cube, a strip
 * a frame while the tunnel hides it, and from then on only looked at.
 */
export function createSky(
	renderer: WebGLRenderer,
	geometry: BufferGeometry,
	grain: Data3DTexture,
	camera: Camera,
) {
	const fine = picture(FACE);
	let coarse: WebGLCubeRenderTarget | undefined = picture(COARSE);
	const material = new RawShaderMaterial({
		glslVersion: GLSL3,
		vertexShader: skyVertex,
		fragmentShader: skyBakeFragment,
		uniforms: {
			grain: { value: grain },
			face: { value: faces[0] },
			seed: { value: 0 },
			pole: { value: new Vector4() },
			band: { value: new Vector2() },
			sunward: { value: new Vector3() },
			sunColour: { value: new Vector4() },
			towards: {
				value: Array.from({ length: CLOUD_COUNT }, () => new Vector4()),
			},
			emission: {
				value: Array.from({ length: CLOUD_COUNT }, () => new Vector4()),
			},
			reflection: {
				value: Array.from({ length: CLOUD_COUNT }, () => new Vector4()),
			},
		},
		depthTest: false,
		depthWrite: false,
		blending: NoBlending,
	});
	const easel = new Scene();
	const board = new Mesh(geometry, material);
	board.frustumCulled = false;
	easel.add(board);
	const plane = createPlane(
		geometry,
		0,
		skyFragment,
		{
			grain: { value: grain },
			before: { value: coarse.texture },
			after: { value: fine.texture },
			turned: { value: 0 },
			view: { value: new Vector2(1, 0) },
			focal: { value: 1 },
		},
		"replace",
	);
	let painted = -1;
	/** Rows of the fine sky done so far, over all six faces. */
	let done = 0;
	let begun = false;
	let mixed = 0;

	function describe(system: StarSystem, sunward: Vec3) {
		const { sky, sun, showpiece } = system;
		const at = material.uniforms;
		at.seed!.value = sky.seed;
		at.pole!.value.set(...sky.band.pole, sky.band.width);
		at.band!.value.set(sky.band.glow, sky.band.dust);
		at.sunward!.value.set(...sunward);
		// A showpiece stands alone: its light throws no glow on dust.
		at.sunColour!.value.set(
			...sun.colour,
			showpiece ? 0 : sky.dustGlow * sun.halo ** 0.5,
		);
		for (let i = 0; i < CLOUD_COUNT; i++) {
			const cloud = sky.clouds[i];
			at.emission!.value[i].set(0, 0, 0, 0);
			if (!cloud) continue;
			at.towards!.value[i].set(...cloud.towards, cloud.reach);
			at.emission!.value[i].set(...cloud.emission, cloud.density);
			at.reflection!.value[i].set(...cloud.reflection, cloud.filaments);
		}
	}
	/** Works out some rows of one face. */
	function paint(
		target: WebGLCubeRenderTarget,
		face: number,
		from: number,
		rows: number,
	) {
		material.uniforms.face!.value = faces[face];
		target.scissorTest = true;
		target.scissor.set(0, from, target.width, rows);
		target.viewport.set(0, 0, target.width, target.height);
		renderer.setRenderTarget(target, face);
		renderer.render(easel, camera);
		renderer.setRenderTarget(null);
	}
	const whole = FACE * 6;

	return {
		mesh: plane.mesh,
		material,
		/** The whole sky, for what mirrors it. */
		picture: fine.texture,
		/**
		 * Brings the sky on for this frame. `covered`: the tunnel hides it, so that a new system's
		 * may take the place of the old. `still`: there is no later frame, all of it is needed now.
		 */
		follow(
			system: StarSystem,
			sunward: Vec3,
			covered: boolean,
			still: boolean,
		) {
			const { turned } = plane.uniforms;
			if (system.index !== painted) {
				// The old sky shows until the tunnel is whole.
				if (begun && !covered && !still) return;
				painted = system.index;
				describe(system, sunward);
				done = 0;
				mixed = begun ? 1 : 0;
				if (!begun && coarse && !still)
					for (let face = 0; face < 6; face++) paint(coarse, face, 0, COARSE);
				begun = true;
			}
			for (
				let rows = still || (covered && done > whole - ROWS * 2) ? whole : ROWS;
				rows > 0 && done < whole;
				rows -= ROWS, done += ROWS
			)
				paint(fine, Math.floor(done / FACE), done % FACE, ROWS);
			if (done >= whole && mixed < 1)
				mixed = still ? 1 : Math.min(1, mixed + 1 / turning);
			turned!.value = mixed;
			if (mixed >= 1 && coarse) {
				coarse.dispose();
				coarse = undefined;
				plane.uniforms.before!.value = fine.texture;
			}
		},
		view(camera: SpaceCamera) {
			plane.uniforms.aspect.value = camera.aspect;
			plane.uniforms.focal!.value = camera.focal;
			plane.uniforms.view!.value.set(
				Math.cos(camera.pitch),
				Math.sin(camera.pitch),
			);
		},
		dispose() {
			fine.dispose();
			coarse?.dispose();
			material.dispose();
			plane.dispose();
		},
	};
}

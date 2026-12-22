import {
	ClampToEdgeWrapping,
	LinearFilter,
	LinearMipmapLinearFilter,
	Mesh,
	NoBlending,
	RGBAFormat,
	RawShaderMaterial,
	RepeatWrapping,
	Scene,
	UnsignedByteType,
	Vector2,
	Vector3,
	Vector4,
	WebGLRenderTarget,
	type BufferGeometry,
	type Camera,
	type WebGLRenderer,
} from "three";
import { skinFragment, skinVertex } from "./skin-shader";
import {
	WORLD_COUNT,
	worldKinds,
	type StarSystem,
	type World,
} from "./systems";

/** This many places of a picture are painted a frame, so that no frame waits long for it. */
const STRIP = 262144;
/** The painted picture is at least and at most this wide; it is half as high. */
const skinWidths = [256, 4096] as const;
/** An area lower than this has not been laid out yet: nothing is painted for it. */
const lowestArea = 16;
/** Worlds whose pictures were finished in plain view come in over this many frames. */
const fadeFrames = 10;

/**
 * A world's painted ground, and where people live the lights of its towns at night, painted at
 * the same size.
 */
export type Skin = {
	ground: WebGLRenderTarget;
	lamps: WebGLRenderTarget | null;
	width: number;
};

/** One empty picture, twice as wide as it is high, that can be painted into. */
function canvas(width: number) {
	return new WebGLRenderTarget(width, width / 2, {
		type: UnsignedByteType,
		format: RGBAFormat,
		minFilter: LinearMipmapLinearFilter,
		magFilter: LinearFilter,
		// Round the world the picture meets itself; at the poles it ends.
		wrapS: RepeatWrapping,
		wrapT: ClampToEdgeWrapping,
		anisotropy: 4,
		// The coarser copies are made once, when the last strip is painted.
		generateMipmaps: false,
		depthBuffer: false,
	});
}

/** An empty picture for one world, as fine as the world is large on the screen. */
function stretch(world: World, shown: number, height: number): Skin {
	// One step of the picture for each pixel, where the world faces the viewer.
	const wanted = shown * height * Math.PI;
	let width: number = skinWidths[0];
	while (width < wanted * 0.8 && width < skinWidths[1]) width *= 2;
	return {
		ground: canvas(width),
		lamps: world.towns ? canvas(width) : null,
		width,
	};
}

/** The painted surfaces of the worlds of one system: a picture for each, laid round its ball. */
export function createSkins(
	renderer: WebGLRenderer,
	plane: BufferGeometry,
	camera: Camera,
) {
	const material = new RawShaderMaterial({
		vertexShader: skinVertex,
		fragmentShader: skinFragment,
		uniforms: {
			kind: { value: 0 },
			paintA: { value: new Vector3() },
			paintB: { value: new Vector3() },
			paintC: { value: new Vector3() },
			paintD: { value: new Vector3() },
			shapeA: { value: new Vector4() },
			shapeB: { value: new Vector4() },
			shapeC: { value: new Vector2() },
			towns: { value: new Vector2() },
		},
		depthTest: false,
		depthWrite: false,
		blending: NoBlending,
	});
	const easel = new Scene();
	const board = new Mesh(plane, material);
	board.frustumCulled = false;
	easel.add(board);
	let painted: StarSystem | undefined;
	/** The height of the area the pictures were sized for. */
	let sized = 0;
	/** The pictures on show, and those being painted to take their place. */
	let shown: Skin[] = [];
	let fresh: Skin[] | undefined;
	/** The strips still to paint: which world, from which row, and whether of its lights. */
	let waiting: { slot: number; from: number; rows: number; lights: boolean }[] =
		[];
	/** How far the worlds have come into view since their pictures were finished: 0 to 1. */
	let fade = 1;
	const discard = (skins: Skin[]) => {
		for (const skin of skins) {
			skin.ground.dispose();
			skin.lamps?.dispose();
		}
	};

	/** New pictures for this system, every strip of them waiting to be painted. */
	function begin(system: StarSystem, sizes: readonly number[], height: number) {
		if (fresh) discard(fresh);
		painted = system;
		sized = height;
		fresh = system.worlds
			.slice(0, WORLD_COUNT)
			.map((world, slot) => stretch(world, sizes[slot]!, height));
		waiting = fresh.flatMap(({ lamps, width }, slot) => {
			const rows = Math.min(width / 2, STRIP / width);
			return [false, ...(lamps ? [true] : [])].flatMap((lights) =>
				Array.from({ length: width / 2 / rows }, (_, strip) => ({
					slot,
					from: strip * rows,
					rows,
					lights,
				})),
			);
		});
	}

	/** Paints one strip of one world's surface, or of its lights, into its picture. */
	function paint({ slot, from, rows, lights }: (typeof waiting)[number]) {
		const world = painted!.worlds[slot]!;
		const skin = fresh![slot]!;
		const target = lights ? skin.lamps! : skin.ground;
		const { shape } = world;
		const at = material.uniforms;
		at.kind!.value = worldKinds.indexOf(world.kind);
		at.paintA!.value.set(...world.paint[0]);
		at.paintB!.value.set(...world.paint[1]);
		at.paintC!.value.set(...world.paint[2]);
		at.paintD!.value.set(...world.paint[3]);
		at.shapeA!.value.set(shape.scale, shape.warp, shape.level, shape.rough);
		at.shapeB!.value.set(shape.bands, shape.twist, shape.storms, shape.craters);
		at.shapeC!.value.set(shape.caps, world.seed);
		at.towns!.value.set(world.towns?.amount ?? 0, lights ? 1 : 0);
		target.scissorTest = true;
		target.scissor.set(0, from, target.width, rows);
		target.texture.generateMipmaps = from + rows >= target.height;
		renderer.setRenderTarget(target);
		renderer.render(easel, camera);
		renderer.setRenderTarget(null);
	}

	return {
		material,
		/** The pictures of the world in this place of the system; none where there are none yet. */
		of: (slot: number) => shown[slot],
		/** How much of the worlds shows: they come in softly when their pictures were finished in plain view. */
		get fade() {
			return fade;
		},
		/**
		 * Keeps the pictures those of this system, painting a strip or two a frame. The tunnel hides
		 * the sky while a new system's are painted; where the worlds are to show before their
		 * pictures are finished (the first system) they come in once they are. With `hurry`
		 * everything is painted at once: a still picture has no later frame. `sizes`: how large each
		 * world shows, in half heights; `height`: of the area in pixels.
		 */
		follow(
			system: StarSystem,
			sizes: readonly number[],
			height: number,
			showing: boolean,
			hurry: boolean,
		) {
			if (height < lowestArea) return;
			// The same system may come as a new object, its worlds placed for another shape of the
			// area: their surfaces are the same, and the pictures stay.
			if (
				system.index !== painted?.index ||
				system.worlds.length !== painted.worlds.length ||
				system.composition !== painted.composition
			) {
				discard(shown);
				shown = [];
				fade = 1;
				begin(system, sizes, height);
			}
			// An area that has grown much since shows the pictures too coarse: finer ones are
			// painted while the old stay on show.
			else if (!fresh && height > sized * 1.5) begin(system, sizes, height);
			painted = system;
			fade = hurry ? 1 : Math.min(1, fade + 1 / fadeFrames);
			if (!fresh) return;
			for (
				let strips = hurry ? waiting.length : showing ? 2 : 1;
				strips > 0 && waiting.length;
				strips--
			)
				paint(waiting.shift()!);
			if (waiting.length) return;
			if (showing && !hurry && !shown.length) fade = 0;
			discard(shown);
			shown = fresh;
			fresh = undefined;
		},
		dispose() {
			discard(shown);
			if (fresh) discard(fresh);
			material.dispose();
		},
	};
}

import {
	DepthFormat,
	DepthTexture,
	LinearFilter,
	Matrix3,
	Matrix4,
	NearestFilter,
	OrthographicCamera,
	RGBAFormat,
	UnsignedIntType,
	Vector2,
	Vector3,
	WebGLRenderTarget,
	type PerspectiveCamera,
	type WebGLRenderer,
} from "three";
import { drawAhead } from "../compile-ahead";
import { blockSight, isBlocky } from "./blocks";
import { createBlocks, type Figure } from "./blocks-three";
import { createBoards } from "./boards";
import { metreIn } from "./fire";
import { createFire } from "./fire-three";
import type { Vision } from "./kinds";
import { isSketched } from "./manga";
import { createSketch } from "./manga-three";
import {
	burningFigure,
	eyeParts,
	figureFuel,
	fuelPicture,
	sketchPicture,
	visionPictures,
} from "./picture";

type Shown = Exclude<Vision, "none">;

/** Where the picture was drawn from, for painting it anew. */
export type VisionView = {
	camera: PerspectiveCamera | OrthographicCamera;
	/** The eye in the world, in metres, where the scene's own origin moves; the camera's place otherwise. */
	eye?: ArrayLike<number>;
	/** Seconds; the same for as long as the picture is to stand still. */
	clock: number;
	/** The picture's pixels to one of the page's; 1 if not said. */
	pixels?: number;
	/** How much of what has no depth of its own is outlined: on the sky, and on things. */
	painted?: readonly [number, number];
	/** Of a thing by itself; `away`: how far off it stands, in metres, for a fire on it. */
	figure?: Omit<Figure, "level"> & { away?: number };
};

/** The picture's depth back into places. */
const host = /* glsl */ `
varying vec2 vUv;
uniform sampler2D uScene;
uniform highp sampler2D uDepth;
uniform vec2 uRange;
uniform mat4 uUnproject;
uniform mat3 uAxes;
${blockSight}
`;
const whole = /* glsl */ `${host}
bool openAt(vec2 uv) {
	return texture2D(uDepth, uv).r >= 0.9999999;
}
vec3 reachAt(vec2 uv) {
	float z = uRange.x * uRange.y / (uRange.y - texture2D(uDepth, uv).r * (uRange.y - uRange.x));
	vec4 ray = uUnproject * vec4(uv * 2.0 - 1.0, 1.0, 1.0);
	return uAxes * (ray.xyz / -ray.z * z);
}
vec3 shownAt(vec2 uv) {
	return clamp(texture2D(uScene, uv).rgb, 0.0, 1.0);
}
`;
/** Of a thing by itself, with nothing round it. */
const apart = /* glsl */ `${host}
bool openAt(vec2 uv) {
	// Where something else would hide it, it has depth but no colour.
	return texture2D(uDepth, uv).r >= 0.9999999 || texture2D(uScene, uv).a < 0.3;
}
vec3 reachAt(vec2 uv) {
	float d = texture2D(uDepth, uv).r;
	float z = mix(uRange.x * uRange.y / (uRange.y - d * (uRange.y - uRange.x)), mix(uRange.x, uRange.y, d), uLevel);
	return uOut * vec3((uv * 2.0 - 1.0) * mix(z, 1.0, uLevel), z);
}
vec3 shownAt(vec2 uv) {
	vec4 c = texture2D(uScene, uv);
	return clamp(c.rgb / max(c.a, 0.01), 0.0, 1.0);
}
#define COVERS_AT(uv) texture2D(uScene, uv).a
`;
const paint = /* glsl */ `
void main() {
	gl_FragColor = vec4(vision(vUv), 1.0);
}
`;
const paintApart = /* glsl */ `
void main() {
	vec3 colour = vision(vUv);
	gl_FragColor = vec4(colour * covers, covers);
}
`;
/** For what is not shown: all four channels say something. */
const keep = /* glsl */ `
void main() {
	gl_FragColor = vision(vUv);
}
`;

/** A picture's own depth, to be read back once it is drawn. */
export function depthOf(width: number, height: number) {
	const depth = new DepthTexture(width, height, UnsignedIntType);
	depth.format = DepthFormat;
	depth.minFilter = depth.magFilter = NearestFilter;
	return depth;
}

/**
 * Paints a finished picture and its depth anew, in one of the visions (./kinds.ts). `alone`: the
 * picture is of a thing by itself, to be laid over others; of a "figure" the flames go round it, and
 * what is behind it is seen.
 */
export function createVisionPass(
	renderer: WebGLRenderer,
	alone: boolean | "figure" = false,
) {
	const burning = alone === "figure";
	const fire = createFire(renderer, burning);
	const host = fire.reach + (alone ? apart : whole);
	const blocks = createBlocks(renderer);
	const sketch = createSketch(renderer);
	const uniforms = {
		...fire.uniforms,
		...blocks.uniforms,
		...sketch.uniforms,
		uScene: { value: null as WebGLRenderTarget["texture"] | null },
		uDepth: { value: null as DepthTexture | null },
		uRange: { value: new Vector2(1, 2) },
		uUnproject: { value: new Matrix4() },
		uAxes: { value: new Matrix3() },
		uTexel: { value: new Vector2(1, 1) },
		uAngle: { value: 0.001 },
		uPixels: { value: 1 },
		uLow: { value: new Vector3() },
		uHigh: { value: new Vector3() },
		uAhead: { value: new Vector3(0, 0, -1) },
		uTurn: { value: 0 },
		uPainted: { value: new Vector2() },
		uWide: { value: 900 },
	};
	const boards = createBoards(renderer, uniforms);
	let full: WebGLRenderTarget | undefined;
	/** Of the size and the kind of what is painted anew: not every card draws onto half floats. */
	function pictureOf({ width, height, texture: { type } }: WebGLRenderTarget) {
		if (full?.width === width && full.height === height) return full;
		full?.dispose();
		return (full = new WebGLRenderTarget(width, height, {
			type,
			format: RGBAFormat,
			minFilter: LinearFilter,
			magFilter: LinearFilter,
			depthBuffer: false,
		}));
	}
	function drop() {
		full?.dispose();
		full = undefined;
		fire.rest();
		blocks.rest();
		sketch.rest();
	}
	const ahead = new Vector3();
	const axes = new Matrix4();
	const out = new Matrix3();
	const lens = new Matrix3();
	let current: Vision = "none";
	let pending: Vision = "none";
	let disposed = false;

	function paintAs(
		vision: Shown,
		source: WebGLRenderTarget,
		{ camera, eye, clock, painted, pixels = 1, figure }: VisionView,
	) {
		const picture = pictureOf(source);
		const u = uniforms;
		u.uScene.value = source.texture;
		u.uDepth.value = source.depthTexture;
		u.uRange.value.set(camera.near, camera.far);
		u.uUnproject.value.copy(camera.projectionMatrixInverse);
		u.uAxes.value.setFromMatrix4(axes.extractRotation(camera.matrixWorld));
		u.uTexel.value.set(1 / source.width, 1 / source.height);
		u.uAngle.value = 2 / (camera.projectionMatrix.elements[5]! * source.height);
		camera.getWorldDirection(ahead);
		const eyeNow = eye ?? camera.position.toArray();
		const level = camera instanceof OrthographicCamera;
		const at = eyeParts(eyeNow, ahead.toArray());
		u.uLow.value.fromArray(at.low);
		u.uHigh.value.fromArray(at.high);
		u.uTurn.value = at.turn;
		u.uAhead.value.copy(ahead);
		u.uMoment.value = clock;
		u.uPixels.value = Math.max(1, pixels);
		u.uPainted.value.set(...(painted ?? ([0, 0] as const)));
		// Out through the lens, then along the camera's own axes.
		const e = camera.projectionMatrix.elements;
		const [aside, up] = level ? [0, 0] : [e[8]! / e[0]!, e[9]! / e[5]!];
		lens.set(1 / e[0]!, 0, aside, 0, 1 / e[5]!, up, 0, 0, -1);
		const sight = {
			out: out.multiplyMatrices(u.uAxes.value, lens).toArray(),
			eye: Array.from(eyeNow),
		};
		// Every vision of a thing by itself reaches its places by it, not only dots and cubes.
		u.uOut.value.fromArray(sight.out);
		u.uLevel.value = figure && level ? 1 : 0;
		if (vision === "flame") {
			const away = figure?.away ?? 1;
			fire.burn(
				source,
				clock,
				// Seen as large however far off, it goes by in the picture as if it were a metre away.
				level ? { ...sight, eye: sight.eye.map((v) => v * away) } : sight,
				(onto) =>
					boards.draw(host + (burning ? figureFuel : fuelPicture) + keep, onto),
				burning ? metreIn(sight) / (level ? 1 : away) : undefined,
			);
		} else if (pending !== "flame") fire.rest();
		if (isBlocky(vision))
			blocks.gather(
				vision,
				host,
				boards,
				source,
				u.uPixels.value,
				sight,
				clock,
				figure && { ...figure, level },
			);
		else if (!isBlocky(pending)) blocks.rest();
		if (isSketched(vision))
			sketch.draw(source, clock, sight, (onto) =>
				boards.draw(host + sketchPicture + keep, onto),
			);
		else if (!isSketched(pending)) sketch.rest();
		boards.draw(
			host +
				(burning && vision === "flame"
					? burningFigure
					: visionPictures[vision]) +
				(alone ? paintApart : paint),
			picture,
		);
		return picture;
	}

	return {
		/**
		 * The vision to draw now. A newly chosen one waits until the card has its programs, and the
		 * one before it stays; a still picture has nothing to hold up and shows it at once.
		 */
		turnTo(
			next: Vision,
			still: boolean,
			source: WebGLRenderTarget,
			view: VisionView,
		): Vision {
			if (next === current) {
				pending = next;
				// Also what a vision left behind that was given up while it was made ready.
				if (next === "none") drop();
				return current;
			}
			if (next === "none" || still) current = pending = next;
			else if (pending !== next) {
				pending = next;
				void drawAhead(renderer, () => paintAs(next, source, view)).then(() => {
					if (!disposed && pending === next) current = next;
				});
			}
			if (next === "none") drop();
			return current;
		},
		/** `source`, which keeps its depth (depthOf), painted anew. */
		paint: paintAs,
		/** Gives its pictures back; they are made again when next drawn. */
		rest: drop,
		dispose() {
			disposed = true;
			drop();
			fire.dispose();
			blocks.dispose();
			sketch.dispose();
			boards.dispose();
		},
	};
}

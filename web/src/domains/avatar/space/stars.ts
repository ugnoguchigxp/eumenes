import {
	BufferAttribute,
	BufferGeometry,
	GLSL3,
	InstancedBufferAttribute,
	InstancedBufferGeometry,
	LineSegments,
	Mesh,
	Points,
	RawShaderMaterial,
	Vector2,
	Vector3,
	Vector4,
} from "three";
import { createRandom } from "../backdrop-gl";
import { ahead, type SpaceCamera } from "./camera";
import { laying, precision } from "./passes";
import type { StarSystem } from "./systems";
import { STAR_DEPTH, type SpaceFrame } from "./voyage";

const STARS = 60000;
/** Stars that stretch into streaks at speed: a box of them streams past the viewer. */
const STREAKS = 4200;
/** Shorter streaks than this are not drawn. */
const shortest = 0.5;
/** Grains of dust that drift by while coasting, and half as many again where nothing stands near. */
const DUST = 900;
const DUST_FAR = 1350;
/** The dust lies in a slab this deep that comes round again; the voyage's box is so many of them. */
const dustDepth = STAR_DEPTH / 30;
const dustNear = 31;

const starVertex = `${precision}
in vec3 towards;
in vec4 look;
uniform vec2 view;
uniform vec2 lens;
uniform float pixels;
uniform float shows;
uniform vec4 pole;
out vec4 shade;
out float soft;
void main() {
	vec3 v = vec3(towards.x, towards.y * view.x - towards.z * view.y, towards.z * view.x + towards.y * view.y);
	gl_Position = vec4(v.xy * lens, 0.0, v.z);
	// More of them shine in the band of the galaxy.
	float across = dot(towards, pole.xyz) / pole.w;
	float bright = look.w * (0.75 + 0.9 * exp(-across * across));
	float size = 1.25 + 2.3 * smoothstep(0.25, 1.3, bright);
	gl_PointSize = v.z > 0.0 ? size * pixels : 0.0;
	soft = size;
	shade = vec4(look.rgb * (0.17 + 1.15 * bright), 0.0) * shows;
	if (v.z <= 0.0) gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
}`;
const starFragment = `${precision}
in vec4 shade;
in float soft;
out vec4 result;
void main() {
	float away = length(gl_PointCoord - 0.5);
	result = shade * (1.0 - smoothstep(0.12, 0.5, away));
}`;

/** The head and the tail of a star's streak: they run out of the point ahead. */
const streakVertex = `${precision}
in vec4 star;
in float tail;
uniform float travel;
uniform float streak;
uniform float warp;
uniform vec2 lens;
uniform vec2 ahead;
out vec4 shade;
void main() {
	float depth = mod(star.z - travel, ${STAR_DEPTH}.0);
	float part = depth / ${STAR_DEPTH}.0;
	gl_Position = vec4(ahead + star.xy / (depth + 1.0 + tail * streak) * lens, 0.0, 1.0);
	// A star comes out of the dark far away and is gone before it reaches the viewer.
	float show = (1.0 - smoothstep(0.9, 1.0, part)) * smoothstep(0.0, 0.03, part);
	float bright = (0.3 + 0.7 * star.w * star.w) * (1.0 - 0.5 * part);
	vec3 warm = mix(vec3(0.75, 0.82, 1.0), vec3(1.0, 0.9, 0.78), fract(star.w * 7.3));
	shade = vec4(mix(warm, vec3(0.72, 0.82, 1.0), warp), 0.0)
		* bright * show * (0.86 - 0.73 * tail) * smoothstep(0.02, 0.35, warp);
}`;
const streakFragment = `${precision}
in vec4 shade;
out vec4 result;
void main() { result = shade; }`;

/** A grain of dust: a soft speck, drawn out along its way by as far as it moves in one frame. */
const dustVertex = `${precision}
in vec2 corner;
in vec4 grainAt;
uniform float travel;
uniform float step_;
uniform vec2 ahead;
uniform float aspect;
uniform float height;
uniform vec4 tint;
out vec2 q;
out float light;
flat out float drawn;
void main() {
	float depth = mod(grainAt.z - travel, ${dustDepth.toFixed(1)});
	float part = depth / ${dustDepth.toFixed(1)};
	depth += ${dustNear.toFixed(1)};
	vec2 off = grainAt.xy * 1.7320508 / depth;
	float away = max(length(off), 0.0001);
	vec2 along = off / away;
	float pixel = 2.0 / height;
	// Nearer ones are a little larger; all are small and dim beside the stars.
	float radius = (0.75 + 0.55 * (1.0 - part) + 0.35 * grainAt.w) * pixel;
	float moved = away * step_ / depth;
	drawn = 0.5 * max(0.0, moved - pixel) / radius;
	vec2 spot = ahead + off + (along * corner.x * (drawn + 1.0) + vec2(-along.y, along.x) * corner.y) * radius;
	q = corner * vec2(drawn + 1.0, 1.0);
	light = tint.a * (0.5 + 0.5 * grainAt.w)
		* smoothstep(0.0, 0.12, part) * (1.0 - smoothstep(0.8, 1.0, part));
	gl_Position = vec4(spot / vec2(aspect, 1.0), 0.0, 1.0);
}`;
const dustFragment = `${precision}
in vec2 q;
in float light;
flat in float drawn;
uniform vec4 tint;
out vec4 result;
void main() {
	vec2 p = vec2(max(0.0, abs(q.x) - drawn), q.y);
	result = vec4(tint.rgb * light * (1.0 - smoothstep(0.35, 1.0, length(p))), 0.0);
}`;

/** The colour of a star's light by its heat, calmed: from pale orange to pale blue. */
const heats = [
	[1, 0.72, 0.52],
	[1, 0.84, 0.68],
	[1, 0.94, 0.85],
	[0.95, 0.96, 1],
	[0.8, 0.88, 1],
	[0.69, 0.8, 1],
] as const;

function starField() {
	const random = createRandom(23);
	const towards = new Float32Array(STARS * 3);
	const look = new Float32Array(STARS * 4);
	for (let i = 0; i < STARS; i++) {
		const z = random() * 2 - 1;
		const a = random() * Math.PI * 2;
		const flat = Math.sqrt(1 - z * z);
		towards.set([flat * Math.cos(a), flat * Math.sin(a), z], i * 3);
		const heat = heats[Math.min(5, Math.floor(random() ** 0.8 * 6))]!;
		// Many are faint and few are bright.
		look.set([...heat, random() ** 6], i * 4);
	}
	const geometry = new BufferGeometry();
	geometry.setAttribute("towards", new BufferAttribute(towards, 3));
	geometry.setAttribute("look", new BufferAttribute(look, 4));
	geometry.setDrawRange(0, STARS);
	return geometry;
}

function streakField() {
	const random = createRandom(23);
	const stars = new Float32Array(STREAKS * 8);
	const tails = new Float32Array(STREAKS * 2);
	for (let i = 0; i < STREAKS; i++) {
		const star = [
			(random() * 2 - 1) * STAR_DEPTH * 0.9,
			(random() * 2 - 1) * STAR_DEPTH * 0.9,
			random() * STAR_DEPTH,
			random(),
		];
		stars.set([...star, ...star], i * 8);
		tails[i * 2 + 1] = 1;
	}
	const geometry = new BufferGeometry();
	geometry.setAttribute("star", new BufferAttribute(stars, 4));
	geometry.setAttribute("tail", new BufferAttribute(tails, 1));
	geometry.setDrawRange(0, STREAKS * 2);
	return geometry;
}

function dustField(plane: BufferGeometry) {
	const random = createRandom(71);
	const grains = new Float32Array(DUST_FAR * 4);
	for (let i = 0; i < DUST_FAR; i++)
		grains.set(
			[
				(random() * 2 - 1) * 92,
				(random() * 2 - 1) * 58,
				random() * dustDepth,
				random(),
			],
			i * 4,
		);
	const geometry = new InstancedBufferGeometry();
	geometry.setAttribute("corner", plane.getAttribute("corner"));
	geometry.setIndex(plane.index);
	geometry.setAttribute("grainAt", new InstancedBufferAttribute(grains, 4));
	return geometry;
}

/**
 * The stars, which stand still however far the viewer coasts; the streaks they turn into at speed;
 * and the grains of dust that stream out of the point ahead and show that the viewer moves.
 */
export function createStars(plane: BufferGeometry) {
	const raw = (
		vertexShader: string,
		fragmentShader: string,
		uniforms: object,
	) =>
		new RawShaderMaterial({
			glslVersion: GLSL3,
			vertexShader,
			fragmentShader,
			uniforms: uniforms as RawShaderMaterial["uniforms"],
			...laying("add"),
		});
	const fixed = raw(starVertex, starFragment, {
		view: { value: new Vector2(1, 0) },
		lens: { value: new Vector2() },
		pixels: { value: 1 },
		shows: { value: 1 },
		pole: { value: new Vector4(0, 1, 0, 1) },
	});
	const rushing = raw(streakVertex, streakFragment, {
		travel: { value: 0 },
		streak: { value: 0 },
		warp: { value: 0 },
		lens: { value: new Vector2() },
		ahead: { value: new Vector2() },
	});
	const drifting = raw(dustVertex, dustFragment, {
		travel: { value: 0 },
		step_: { value: 0 },
		ahead: { value: new Vector2() },
		aspect: { value: 1 },
		height: { value: 1 },
		tint: { value: new Vector4() },
	});
	const points = new Points(starField(), fixed);
	const streaks = new LineSegments(streakField(), rushing);
	const dust = new Mesh(dustField(plane), drifting);
	points.renderOrder = 1;
	streaks.renderOrder = 2;
	dust.renderOrder = 8;
	const meshes = [points, streaks, dust];
	for (const mesh of meshes) mesh.frustumCulled = false;
	const calm = new Vector3();
	return {
		meshes,
		draw(
			frame: SpaceFrame,
			system: StarSystem,
			camera: SpaceCamera,
			height: number,
			ratio: number,
		) {
			const { aspect, focal, pitch } = camera;
			const [x, y] = ahead(camera);
			// At speed the streaks take the still stars' place.
			fixed.uniforms.shows!.value = 1 - Math.min(1, frame.warp * 1.6);
			points.visible = fixed.uniforms.shows!.value > 0 && frame.tunnel < 1;
			fixed.uniforms.view!.value.set(Math.cos(pitch), Math.sin(pitch));
			fixed.uniforms.lens!.value.set(focal / aspect, focal);
			fixed.uniforms.pixels!.value = ratio;
			fixed.uniforms.pole!.value.set(
				...system.sky.band.pole,
				system.sky.band.width,
			);
			streaks.visible = frame.streak >= shortest && frame.tunnel < 1;
			rushing.uniforms.travel!.value = frame.travel;
			rushing.uniforms.streak!.value = frame.streak;
			rushing.uniforms.warp!.value = frame.warp;
			rushing.uniforms.lens!.value.set(Math.sqrt(3) / aspect, Math.sqrt(3));
			rushing.uniforms.ahead!.value.set(x / aspect, y);
			// Nothing drifts past a viewer who stands still, nor past a showpiece.
			const shows = 1 - Math.min(1, frame.warp * 5);
			dust.visible = frame.moving && shows > 0 && !system.showpiece;
			dust.geometry.instanceCount =
				system.composition === "far" ? DUST_FAR : DUST;
			drifting.uniforms.travel!.value = frame.travel % dustDepth;
			drifting.uniforms.step_!.value = 5 / 24;
			drifting.uniforms.ahead!.value.set(x, y);
			drifting.uniforms.aspect!.value = aspect;
			drifting.uniforms.height!.value = height;
			calm
				.set(...system.sun.colour)
				.multiplyScalar(0.7)
				.addScalar(0.2);
			drifting.uniforms.tint!.value.set(calm.x, calm.y, calm.z, 0.3 * shows);
		},
		dispose() {
			for (const mesh of meshes) {
				mesh.geometry.dispose();
				mesh.material.dispose();
			}
		},
	};
}

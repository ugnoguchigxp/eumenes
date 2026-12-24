import {
	DynamicDrawUsage,
	GLSL3,
	InstancedBufferAttribute,
	InstancedBufferGeometry,
	Mesh,
	RawShaderMaterial,
	Vector3,
	type BufferGeometry,
	type Data3DTexture,
} from "three";
import { ahead, toView, unit, type SpaceCamera, type Vec3 } from "./camera";
import {
	DEBRIS_COUNT,
	DEBRIS_FAR,
	DEBRIS_STRIDE,
	FLOCK_COUNT,
	flock,
} from "./debris";
import { grainChunk, laying, precision } from "./passes";
import type { StarSystem } from "./systems";
import type { SpaceFrame } from "./voyage";

/** A piece of debris is drawn out by how far it moves in this many seconds. */
const shutter = 1 / 90;
const longestSmear = 1.6;
/** The pieces that come by now and then, and those of a flock beside them. */
const MOST = DEBRIS_COUNT + FLOCK_COUNT;
/** How far the pieces' own space lies behind the screen, in half heights. */
const lens = Math.sqrt(3);

const vertex = `${precision}
in vec2 corner;
in vec4 spot;
in vec2 along;
in vec4 body;
in vec3 tint;
uniform float aspect;
out vec2 q;
flat out vec4 own;
flat out vec3 paint;
flat out vec2 way;
flat out float size;
void main() {
	// In the piece's own radii: along its way, where it is drawn out, and across.
	q = corner * vec2(1.0 + spot.w, 1.0);
	own = body;
	paint = tint;
	way = along;
	size = spot.z;
	vec2 offset = (along * q.x + vec2(-along.y, along.x) * q.y) * spot.z;
	gl_Position = vec4((spot.xy + offset) / vec2(aspect, 1.0), 0.0, 1.0);
}`;

/** A rock with an outline and a surface of its own, lit by the star and drawn out by its speed. */
const fragment = `${precision}
in vec2 q;
flat in vec4 own;
flat in vec3 paint;
flat in vec2 way;
flat in float size;
uniform vec3 light;
uniform float height;
out vec4 result;
${grainChunk}
void main() {
	// Every place along the streak has seen the piece pass.
	vec2 p = vec2(q.x - clamp(q.x, -own.x, own.x), q.y);
	float c = cos(own.y);
	float s = sin(own.y);
	vec2 r = vec2(c * p.x + s * p.y, c * p.y - s * p.x);
	float far = length(r);
	float soft = min(0.5, 3.0 / (size * height));
	float rim = 0.5 + 0.45 * noise(vec3(r / max(far, 0.0001) * 1.7, own.z));
	float inside = 1.0 - smoothstep(rim - soft, rim, far);
	float rise = sqrt(max(0.0, 1.0 - far * far / (rim * rim)));
	vec3 dents = grains(vec3(r * 3.0, own.z + 7.0)).gba - 0.5;
	vec3 fine = grains(vec3(r * 8.0, own.z + 13.0)).gba - 0.5;
	vec3 n = normalize(vec3(r / rim + dents.xy * 1.1 + fine.xy * 0.6, rise + 0.2));
	// Back from the piece's own turning to the way it flies, and from there to the screen.
	n.xy = vec2(c * n.x - s * n.y, s * n.x + c * n.y);
	n.xy = vec2(way.x * n.x - way.y * n.y, way.y * n.x + way.x * n.y);
	float day = max(dot(n, light), 0.0);
	vec3 colour = paint * (0.7 + 0.6 * noise(vec3(r * 5.0, own.z + 3.0))) * (0.012 + 1.05 * day);
	float solid = inside * own.w / (1.0 + own.x * 0.7);
	result = vec4(colour * solid, solid);
}`;

/** The debris sweeping by, in front of the worlds: all its pieces in one draw. */
export function createRocks(plane: BufferGeometry, grain: Data3DTexture) {
	const geometry = new InstancedBufferGeometry();
	geometry.setAttribute("corner", plane.getAttribute("corner"));
	geometry.setIndex(plane.index);
	const attribute = (name: string, width: number) => {
		const made = new InstancedBufferAttribute(
			new Float32Array(MOST * width),
			width,
		);
		made.setUsage(DynamicDrawUsage);
		geometry.setAttribute(name, made);
		return made;
	};
	const spots = attribute("spot", 4);
	const ways = attribute("along", 2);
	const bodies = attribute("body", 4);
	const tints = attribute("tint", 3);
	const material = new RawShaderMaterial({
		glslVersion: GLSL3,
		vertexShader: vertex,
		fragmentShader: fragment,
		uniforms: {
			grain: { value: grain },
			aspect: { value: 1 },
			height: { value: 1 },
			light: { value: new Vector3() },
		},
		...laying("cover"),
	});
	const mesh = new Mesh(geometry, material);
	mesh.frustumCulled = false;
	mesh.renderOrder = 5;
	const pieces = new Float32Array(MOST * DEBRIS_STRIDE);
	return {
		mesh,
		/** `towardsSun`: which way the star lies. */
		draw(
			frame: SpaceFrame,
			system: StarSystem,
			view: SpaceCamera,
			towardsSun: Vec3,
			sunlight: Vec3,
			height: number,
			/** A flock that is passing. */
			passing: { since: number; seed: number } | null,
		) {
			// At speed the stars' streaks take over: the pieces are gone before the jump.
			const shows = 1 - frame.warp * 3;
			// A showpiece stands alone: nothing sweeps past it.
			mesh.visible = false;
			if (shows <= 0 || system.showpiece) return;
			pieces.set(frame.debris.subarray(0, frame.pieces * DEBRIS_STRIDE));
			const count = passing
				? flock(passing.seed, passing.since, pieces, frame.pieces)
				: frame.pieces;
			if (!count) return;
			mesh.visible = true;
			const [middleX, middleY] = ahead(view);
			for (let piece = 0; piece < count; piece++) {
				const o = piece * DEBRIS_STRIDE;
				const far = pieces[o + 2]!;
				const reach = lens / far;
				const x = pieces[o]! * reach;
				const y = pieces[o + 1]! * reach;
				const radius = pieces[o + 3]! * reach;
				const away = Math.hypot(x, y) || 1;
				// The nearer it is, the faster it sweeps outwards and the longer it is drawn out.
				const smear = Math.min(
					longestSmear,
					(((away * pieces[o + 9]!) / far) * shutter) / radius,
				);
				spots.setXYZW(piece, middleX + x, middleY + y, radius, smear);
				ways.setXY(piece, x / away, y / away);
				bodies.setXYZW(
					piece,
					smear,
					pieces[o + 4]!,
					pieces[o + 5]!,
					// It comes into sight out of the distance and does not start as a dot.
					shows * Math.min(1, (DEBRIS_FAR - far) / (DEBRIS_FAR * 0.4)),
				);
				tints.setXYZ(
					piece,
					pieces[o + 6]! * sunlight[0],
					pieces[o + 7]! * sunlight[1],
					pieces[o + 8]! * sunlight[2],
				);
			}
			for (const attribute of [spots, ways, bodies, tints])
				attribute.needsUpdate = true;
			geometry.instanceCount = count;
			const [x, y, z] = toView(view, unit(towardsSun));
			material.uniforms.light!.value.set(x, y, -z);
			material.uniforms.aspect!.value = view.aspect;
			material.uniforms.height!.value = height;
		},
		dispose() {
			geometry.dispose();
			material.dispose();
		},
	};
}

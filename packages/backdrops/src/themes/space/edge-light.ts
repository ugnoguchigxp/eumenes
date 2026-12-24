import {
	Vector3,
	Vector4,
	type BufferGeometry,
	type Data3DTexture,
} from "three";
import type { SpaceCamera, Vec3 } from "./camera";
import { MIDDLE, shown, type Layout } from "./layout";
import { createPlane, grainChunk } from "./passes";
import type { StarSystem } from "./systems";

/** Nothing of it is brighter than this, however much light comes together. */
const BRIGHTEST = 0.93;
/** How far the rays reach from the star, and how thick the lit air stands over the edge, in half heights. */
const REACH = 0.36;
const THICK = 0.05;

/**
 * The light of a star that looks over the edge of its world: rays in every direction from the part
 * of it that is seen, over the dark face as well, and the air along the edge, red below and blue
 * above. Laid over what is there so that nothing is ever white.
 */
const fragment = `
// The star: its middle, radius, and how strong its rays are. The world: middle, radius, its air's light.
uniform vec4 star;
uniform vec4 world;
// Where the rays come from, how far they reach, and how much of all this shows.
uniform vec4 heart;
uniform vec3 colour;
uniform vec3 high;
uniform float clock;
uniform float own;
uniform float aspect_;
${grainChunk}
void main() {
	vec3 light = vec3(0.0);
	vec2 off = at - world.xy;
	float far = length(off);
	vec2 up = off / max(far, 0.0001);
	// How far along the edge from the star: 0 beside it, pi across from it.
	float along = acos(clamp(dot(up, normalize(star.xy - world.xy)), -1.0, 1.0));
	float h = (far - world.z) / (${THICK.toFixed(3)} * (0.55 + 0.6 * exp(-along * 1.6)));
	if (world.w > 0.0 && h > -0.8 && h < 4.0) {
		// Low down the light has come through the most air: only red is left. High up it is blue.
		vec3 low = mix(colour, vec3(0.88, 0.45, 0.26), 0.8);
		vec3 band = low * 0.95 * exp(-square((h - 0.06) / 0.2))
			+ mix(colour, vec3(0.9, 0.86, 0.86), 0.6) * 0.85 * exp(-square((h - 0.46) / 0.3))
			+ high * 1.05 * exp(-square((h - 1.1) / 0.5));
		light += band * world.w * (0.5 * exp(-along * 0.7) + 0.5 * exp(-along * 2.4))
			* (0.86 + 0.28 * noise(vec3(up * 9.0, own + clock * 0.01)));
	}
	vec2 v = at - heart.xy;
	float away = length(v);
	if (star.w > 0.0 && away < heart.z * 1.25) {
		vec2 way = v / max(away, 0.0001);
		float broad = noise(vec3(way * 6.0, own + clock * 0.012));
		float fine = noise(vec3(way * 15.0, own + 9.0 - clock * 0.016));
		float part = away / (heart.z * (0.62 + 0.46 * smoothstep(0.22, 0.78, broad)));
		float ray = exp(-part * part * 3.0) * (1.0 - smoothstep(0.85, 1.1, part));
		ray *= mix(1.0, 0.42 + 1.05 * smoothstep(0.28, 0.72, fine), smoothstep(0.06, 0.34, part));
		// White-hot within, and towards their ends as red as the evening.
		vec3 hot = mix(colour, vec3(1.0, 0.95, 0.9), 0.45);
		vec3 deep = mix(colour * colour, vec3(0.62, 0.3, 0.2), 0.66);
		light += star.w * (mix(hot, deep, smoothstep(0.05, 0.62, part)) * ray * 0.8
			+ hot * 1.5 * exp(-square(away / (star.z * 1.15))));
	}
	// Faint where the figure stands.
	light *= 0.16 + 0.84 * smoothstep(${(MIDDLE - 0.03).toFixed(2)}, ${(MIDDLE + 0.1).toFixed(2)}, abs(at.x) / aspect_);
	light = (1.0 - exp(-light * 1.25)) * ${BRIGHTEST.toFixed(2)};
	float most = max(max(light.r, light.g), light.b) / ${BRIGHTEST.toFixed(2)};
	result = vec4(light, most) * heart.w;
}`;

/** The high air at the edge of night, a third of it grey. */
const evening = [0.37, 0.36, 0.72] as const;

const smooth = (from: number, to: number, value: number) => {
	const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
	return t * t * (3 - 2 * t);
};
type Ball = { x: number; y: number; r: number };

/**
 * How a star stands to the edge of the world before it. `gap`: how far its middle is outside the
 * edge, in its own radii: -1 is just hidden, 1 just clear. `bare`: the share of its light that
 * comes past the edge. The rays are strongest while a part of it is hidden.
 */
export function peeking(star: Ball, world: Ball) {
	const gap =
		(Math.hypot(star.x - world.x, star.y - world.y) - world.r) / star.r;
	return {
		gap,
		bare: smooth(-1, 1, gap),
		rays: smooth(-1.05, -0.45, gap) * (1 - 0.85 * smooth(0.7, 4, gap)),
		air: smooth(-7, -1, gap) * (1 - 0.8 * smooth(1, 7, gap)),
	};
}

/** The star and its own world as they show from here, where the star is to pass its edge; else null. */
export function atEdge(
	system: StarSystem,
	layout: Layout,
	view: SpaceCamera,
	from: Vec3,
) {
	if (!layout.edge) return null;
	const own = system.worlds.findIndex((world) => world.role === "main");
	const star = shown(view, layout.sun, from);
	const world = shown(view, layout.worlds[own]!, from);
	return star && world ? { star, world, ...peeking(star, world) } : null;
}

/** The star's light on what is near the viewer: less of it comes there while its world hides the star. */
export function dimmed(light: Vec3, edge: ReturnType<typeof atEdge>): Vec3 {
	const share = edge ? 0.3 + 0.7 * edge.bare : 1;
	return [light[0] * share, light[1] * share, light[2] * share];
}

/** The light round a star that rises or sets behind its world, laid over that world. */
export function createEdgeLight(
	geometry: BufferGeometry,
	grain: Data3DTexture,
) {
	// Over every world, behind all that passes near by.
	const { mesh, uniforms, put, dispose } = createPlane(
		geometry,
		4.7,
		fragment,
		{
			grain: { value: grain },
			star: { value: new Vector4() },
			world: { value: new Vector4() },
			heart: { value: new Vector4() },
			colour: { value: new Vector3() },
			high: { value: new Vector3() },
			clock: { value: 0 },
			own: { value: 0 },
			aspect_: { value: 1 },
		},
	);
	const tint = new Vector3();
	return {
		mesh,
		draw(
			system: StarSystem,
			seen: ReturnType<typeof atEdge>,
			view: SpaceCamera,
			clock: number,
			present: number,
		) {
			mesh.visible = false;
			if (!seen || present <= 0) return;
			const { star, world, gap, rays, air } = seen;
			// The rays come from the middle of what is seen of the star.
			const hidden = (1 - Math.min(1, Math.max(-1, gap))) / 2;
			const far = Math.hypot(star.x - world.x, star.y - world.y);
			const out = (hidden * star.r) / far;
			const x = star.x + (star.x - world.x) * out;
			const y = star.y + (star.y - world.y) * out;
			const reach = REACH * Math.min(1, Math.max(0.6, view.aspect));
			const above = system.worlds.find((one) => one.role === "main")!.air;
			// The whole edge where there is air to be lit, else only round the star.
			const wide = above ? world.r + THICK * 5 : 0;
			const left = Math.min(x - reach * 1.25, above ? world.x - wide : x);
			const right = Math.max(x + reach * 1.25, above ? world.x + wide : x);
			const low = Math.min(y - reach * 1.25, above ? world.y - wide : y);
			const top = Math.max(y + reach * 1.25, above ? world.y + wide : y);
			put(
				(left + right) / 2,
				(low + top) / 2,
				(right - left) / 2,
				(top - low) / 2,
				view.aspect,
			);
			uniforms.star!.value.set(star.x, star.y, star.r, rays);
			uniforms.world!.value.set(world.x, world.y, world.r, above ? air : 0);
			uniforms.heart!.value.set(x, y, reach, present);
			uniforms.colour!.value.set(...system.sun.colour);
			// A calm blue with something of this air's own colour.
			tint.set(...(above?.colour ?? evening));
			uniforms.high!.value.set(...evening).lerp(tint, 0.35);
			uniforms.clock!.value = clock;
			uniforms.own!.value = system.sky.seed;
			uniforms.aspect_!.value = view.aspect;
		},
		dispose,
	};
}

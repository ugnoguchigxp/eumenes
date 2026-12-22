import {
	Vector2,
	Vector3,
	Vector4,
	type BufferGeometry,
	type Data3DTexture,
} from "three";
import { project, shownRadius, type SpaceCamera, type Vec3 } from "./camera";
import type { Layout } from "./layout";
import { createPlane, grainChunk } from "./passes";
import type { StarSystem } from "./systems";

/** The light round a star is worked out this far from it, in half heights. */
const reach = 1.35;

/**
 * The system's star: a seething face darker towards its edge, the light that swells round it, and
 * four thin spikes, as a telescope shows a bright star. A red dwarf flares slowly; a neutron star
 * has a faint nebula and two streams of particles that turn with it. None of them flickers.
 */
const sunFragment = `
uniform vec4 body;
uniform vec3 colour;
uniform vec4 look;
uniform vec2 own;
uniform float clock;
${grainChunk}
void main() {
	vec2 from = at - body.xy;
	float size = body.z;
	float present = body.w;
	float away = length(from);
	float kind = look.x;
	float flare = kind > 0.5 && kind < 1.5
		? 0.82 + 0.3 * (0.5 + 0.5 * sin(clock * 0.06 + look.y)) : 1.0;
	float inside = away / size;
	float height = sqrt(max(0.0, 1.0 - inside * inside));
	// Its face: cells that well up and sink, larger dark patches, and the edge a third as bright.
	vec3 n = vec3(from / size, height);
	float cells = 1.0 - abs(2.0 * noise(n * 26.0 + own.x + vec3(0.0, 0.0, clock * 0.12)) - 1.0);
	cells = mix(cells, 1.0 - abs(2.0 * noise(n * 51.0 + own.x + vec3(0.0, clock * 0.17, 0.0)) - 1.0), 0.4);
	float patches = fbm(n * 4.0 + own.x + vec3(clock * 0.012, 0.0, 0.0));
	// Too small to tell them apart the cells are not drawn: they would only shimmer.
	float seen = smoothstep(0.05, 0.13, size);
	float face = (0.42 + 0.58 * pow(height, 0.55))
		* mix(1.0, (0.8 + 0.26 * cells) * (0.84 + 0.26 * smoothstep(0.3, 0.6, patches)), seen);
	float disc = 1.0 - smoothstep(size * (1.0 - 0.05 * (1.0 - seen)) - body.z * 0.03, size * 1.02 + 0.0012, away);
	float rays = 0.7 + 0.3 * noise(vec3(from / max(away, 0.0001) * 2.5, clock * 0.03 + own.x));
	float swell = 0.6 * exp(-away * away / (size * size * 4.0));
	float fall = 1.0 - smoothstep(0.55, ${reach.toFixed(2)}, away);
	float glow = size * 1.7 / (away + size * 1.2) * exp(-away * 1.25) * rays * fall;
	float c = cos(own.y);
	float s = sin(own.y);
	vec2 arm = abs(vec2(c * from.x + s * from.y, c * from.y - s * from.x)) / size;
	// Large and near, the star is seen whole: no spikes then.
	float spikes = (exp(-arm.x * 9.0 - arm.y * 0.16) + exp(-arm.y * 9.0 - arm.x * 0.16))
		* (1.0 - smoothstep(0.09, 0.16, size)) * fall;
	// Hotter and paler in its middle, its own colour towards the edge.
	vec3 hot = mix(colour * colour * 1.15, mix(colour, vec3(1.0), 0.5), pow(height, 0.8));
	vec3 light = hot * disc * face * mix(1.7, 2.1, seen)
		+ colour * (1.0 - exp(-((swell + glow) * look.w + spikes * 0.45))) * (1.0 - disc);
	if (kind > 2.5) {
		float nebula = exp(-away * away / 0.012)
			* (0.45 + 0.55 * fbm(vec3(from * 9.0, clock * 0.02 + own.x)));
		light += colour * nebula * 0.16;
		float ba = look.y + clock * look.z;
		float bc = cos(ba);
		float bs = sin(ba);
		vec2 beamAt = vec2(bc * from.x + bs * from.y, bc * from.y - bs * from.x);
		float along = abs(beamAt.x);
		// The stream widens a little as it leaves, and each grain runs outward.
		float width = 0.01 + along * 0.05;
		float grains_ = 0.22 + 0.5 * noise(vec3(
			beamAt.x * 16.0 - sign(beamAt.x) * clock * 1.1, beamAt.y * 60.0, own.x * 7.0));
		float beam = exp(-pow(beamAt.y / width, 2.0)) * exp(-along * 5.0) * (1.0 - smoothstep(0.3, 0.5, along));
		light += colour * grains_ * beam * 1.2;
	}
	result = vec4(light * flare * present, disc * present);
}`;

const kinds = {
	star: 0,
	"red-dwarf": 1,
	"white-dwarf": 2,
	"neutron-star": 3,
	"black-hole": 0,
};

export function createSun(geometry: BufferGeometry, grain: Data3DTexture) {
	const plane = createPlane(geometry, 3, sunFragment, {
		grain: { value: grain },
		body: { value: new Vector4() },
		colour: { value: new Vector3() },
		look: { value: new Vector4() },
		own: { value: new Vector2() },
		clock: { value: 0 },
	});
	return {
		mesh: plane.mesh,
		draw(
			system: StarSystem,
			layout: Layout,
			camera: SpaceCamera,
			from: Vec3,
			clock: number,
			present: number,
		) {
			const { sun, showpiece, sky } = system;
			const { at, radius } = layout.sun;
			const way: Vec3 = [at[0] - from[0], at[1] - from[1], at[2] - from[2]];
			const spot = project(camera, way);
			plane.mesh.visible = false;
			if (showpiece || !spot || present <= 0) return;
			const size = shownRadius(camera.focal, radius, Math.hypot(...way));
			plane.put(spot.x, spot.y, reach, reach, camera.aspect);
			const { body, colour, look, own } = plane.uniforms;
			body!.value.set(spot.x, spot.y, size, present);
			colour!.value.set(...sun.colour);
			look!.value.set(kinds[sun.kind], sun.tilt, sun.spin, sun.halo);
			own!.value.set(sky.seed, sky.seed * 2.7);
			plane.uniforms.clock!.value = clock;
		},
		dispose: plane.dispose,
	};
}

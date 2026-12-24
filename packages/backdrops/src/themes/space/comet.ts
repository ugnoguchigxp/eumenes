import {
	Vector2,
	Vector4,
	type BufferGeometry,
	type Data3DTexture,
} from "three";
import {
	minus,
	project,
	shownRadius,
	type SpaceCamera,
	type Vec3,
} from "./camera";
import { tailWay, type Extras } from "./extras";
import { MIDDLE } from "./layout";
import { createPlane, grainChunk } from "./passes";

/** Behind the figure its light stays below this. */
const dimmest = 45 / 255;

/**
 * A comet: a head in a round haze of its gas; a straight blue tail of ions, blown away from the star
 * in threads; and a broader pale one of dust, which lags behind and bends.
 */
const cometFragment = `
uniform vec4 head;
uniform vec2 way;
uniform vec4 tails;
uniform float own;
uniform float clock;
${grainChunk}
void main() {
	vec2 from = at - head.xy;
	float along = dot(from, way);
	float across = dot(from, vec2(-way.y, way.x));
	float away = length(from);
	float size = head.z;
	vec3 light = vec3(0.0);
	// The gas round it, and the head itself.
	light += vec3(0.52, 0.66, 0.6) * 0.5 * exp(-square(away / (size * 2.1)));
	light += vec3(0.5, 0.62, 0.62) * 0.2 * exp(-away / (size * 2.6));
	light += vec3(0.92, 0.9, 0.84) * 0.55 * exp(-square(away / (size * 0.62)));
	if (along > -size) {
		// Ions: narrow, streaming off along the way in threads that travel outwards.
		float part = max(along, 0.0) / tails.x;
		float wide = size * 0.6 + 0.045 * max(along, 0.0);
		float side = across / wide;
		float threads = 0.35 + 0.9 * noise(vec3(side * 2.6 + own, along * 2.2 - clock * 0.012, own))
			* (0.6 + 0.8 * noise(vec3(side * 7.0, along * 5.0 - clock * 0.02, own + 9.0)));
		light += vec3(0.4, 0.55, 0.78) * 0.62 * threads * exp(-side * side)
			* exp(-part * 1.7) * (1.0 - smoothstep(0.6, 1.0, part)) * smoothstep(-size, size, along);
		// Dust: it lags behind more and more, thin along its inner side and frayed along the outer.
		float far = away / tails.y;
		float turn = atan(across, along) / tails.z;
		float middle = 0.25 + 0.75 * far;
		float off = (turn - middle) / (0.34 + 0.22 * smoothstep(0.0, 0.25, far));
		float bands = 0.75 + 0.5 * noise(vec3(turn * 5.0 + own, far * 1.6, own + 3.0));
		light += vec3(0.76, 0.69, 0.55) * 0.42 * bands * exp(-off * off)
			* exp(-far * 1.5) * (1.0 - smoothstep(0.55, 1.0, far)) * smoothstep(size * 0.4, size * 2.4, away);
	}
	// Behind the figure it is no more than a breath of light.
	float beside = smoothstep(${MIDDLE.toFixed(2)}, ${(MIDDLE + 0.14).toFixed(2)}, abs(at.x) / aspect_);
	float peak = max(max(light.r, light.g), max(light.b, 0.0001));
	float most = ${dimmest.toFixed(4)};
	light *= mix(most * (1.0 - exp(-peak / most)) / peak, 1.0, beside);
	light *= min(1.0, 0.92 / peak);
	result = vec4(light * head.w, 0.0);
}`;

export function createComet(geometry: BufferGeometry, grain: Data3DTexture) {
	const plane = createPlane(
		geometry,
		3.5,
		cometFragment.replace(
			"uniform vec4 head;",
			"uniform vec4 head;\nuniform float aspect_;",
		),
		{
			grain: { value: grain },
			head: { value: new Vector4() },
			way: { value: new Vector2() },
			tails: { value: new Vector4() },
			own: { value: 0 },
			clock: { value: 0 },
			aspect_: { value: 1 },
		},
		"add",
	);
	return {
		mesh: plane.mesh,
		draw(
			comet: Extras["comet"],
			sun: Vec3,
			view: SpaceCamera,
			from: Vec3,
			clock: number,
			present: number,
		) {
			plane.mesh.visible = false;
			if (!comet || present <= 0) return;
			const { extra } = comet;
			const at = minus(comet.at, from);
			const spot = project(view, at);
			if (!spot) return;
			const size = shownRadius(view.focal, comet.size, Math.hypot(...at));
			// Coming nearer all of it grows alike.
			const grown = size / extra.head;
			const way = tailWay(view, at, minus(sun, from));
			const reach = Math.max(extra.ion, extra.dust) * grown;
			// The rectangle holds the tails and the haze round the head.
			const pad = size * 8 + 0.08 * grown;
			const middle = [
				spot.x + (way[0] * reach) / 2,
				spot.y + (way[1] * reach) / 2,
			];
			const swing = Math.abs(extra.bend) * 1.6 * extra.dust * grown;
			plane.put(
				middle[0]!,
				middle[1]!,
				(Math.abs(way[0]) * reach) / 2 + pad + swing * Math.abs(way[1]),
				(Math.abs(way[1]) * reach) / 2 + pad + swing * Math.abs(way[0]),
				view.aspect,
			);
			const { head, way: towards, tails } = plane.uniforms;
			head!.value.set(spot.x, spot.y, size, present);
			towards!.value.set(...way);
			tails!.value.set(extra.ion * grown, extra.dust * grown, extra.bend, 0);
			plane.uniforms.own!.value = extra.seed;
			plane.uniforms.clock!.value = clock;
			plane.uniforms.aspect_!.value = view.aspect;
		},
		dispose: plane.dispose,
	};
}

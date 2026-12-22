import {
	HalfFloatType,
	LinearFilter,
	Mesh,
	Scene,
	Vector2,
	WebGLRenderTarget,
	type BufferGeometry,
	type Camera,
	type Data3DTexture,
	type WebGLRenderer,
} from "three";
import { ahead, type SpaceCamera } from "./camera";
import { createPlane, grainChunk } from "./passes";
import type { SpaceFrame } from "./voyage";

/**
 * The tunnel between two systems: the viewer rushes along a pipe of glowing threads and cloud.
 * Each ray is followed outwards through the wall in sixteen steps, so that near threads pass in
 * front of far ones; far down the pipe everything sinks into deep blue.
 */
const tunnelFragment = `
uniform vec2 middle;
uniform float focal;
uniform float clock;
${grainChunk}
// Threads where the noise passes its middle, as thin as they can be without breaking up into dots:
// pixel is how much of the noise one pixel spans.
float threads_(float n, float pixel) {
	float thin = clamp(0.62 / pixel, 2.0, 24.0);
	return pow(max(0.0, 1.0 - abs(2.0 * n - 1.0)), thin) * min(1.0, 0.25 + thin / 16.0);
}
void main() {
	vec2 q = at - middle;
	float off = length(q) + 0.0001;
	vec2 way = q / off;
	float steep = focal / off;
	float pixel = 2.0 * fwidth(at.y) / off;
	vec3 light = vec3(0.0);
	float through = 1.0;
	// The bends of the pipe bring other light: now more violet, now more green.
	vec3 mood = mix(vec3(0.34, 0.3, 0.62), vec3(0.16, 0.42, 0.5), noise(vec3(way * 0.9 + 5.0, clock * 0.21)));
	for (int i = 0; i < 16; i++) {
		// Pipe within pipe, from the inside outwards, each with threads of its own; the same way out
		// is a longer way along near the middle.
		float out_ = 0.75 + (float(i) + 0.5) * 0.11;
		float along = out_ * steep;
		float run = along + clock * 17.0;
		// The pipe winds a little: the threads are not straight.
		float wind = 0.12 * sin(run * 0.03) + 0.1 * sin(run * 0.017 + 2.0);
		vec2 round_ = vec2(way.x * cos(wind) - way.y * sin(wind), way.x * sin(wind) + way.y * cos(wind));
		vec3 p = vec3(round_ * out_ + float(i) * 1.37, 0.0);
		float cloud = noise(vec3(round_ * out_ * 2.6, run * 0.06)) * 0.65
			+ noise(vec3(round_ * out_ * 6.1 + 9.0, run * 0.11)) * 0.35;
		float threads = threads_(noise(vec3(p.xy * 9.0 + 3.0, run * 0.034)), pixel * out_ * 9.0)
			+ 0.6 * threads_(noise(vec3(p.xy * 19.0 + 21.0, run * 0.045)), pixel * out_ * 19.0);
		float wall = smoothstep(0.7, 1.1, out_) * (1.0 - smoothstep(1.9, 2.55, out_));
		float body = smoothstep(0.42, 0.8, cloud);
		// The farther, the bluer and dimmer.
		float sunk = exp(-along * 0.028);
		vec3 tint = mix(vec3(0.04, 0.09, 0.26), mix(mood, vec3(0.62, 0.74, 0.88), threads), sunk);
		float dense = wall * (0.085 * body + 0.66 * threads * (0.15 + 0.85 * body)) * (0.3 + 0.7 * sunk);
		light += through * tint * dense * 0.55;
		through *= exp(-wall * body * 0.14);
	}
	vec3 colour = vec3(0.008, 0.016, 0.042) + light;
	// The far end: a small soft light, never white.
	colour += vec3(0.32, 0.44, 0.66) * (0.5 * exp(-off * off * 60.0) + 0.22 * exp(-off * 4.5));
	result = vec4(min(colour, vec3(0.9)), 1.0);
}`;

const layFragment = `
uniform sampler2D source;
uniform float shows;
void main() {
	result = vec4(texture(source, uv * 0.5 + 0.5).rgb, 1.0) * shows;
}`;

/** Worked out at half the area's width and height, and laid over everything outside the ship. */
export function createTunnel(
	renderer: WebGLRenderer,
	geometry: BufferGeometry,
	grain: Data3DTexture,
	camera: Camera,
) {
	const easel = new Scene();
	const walls = createPlane(
		geometry,
		0,
		tunnelFragment,
		{
			grain: { value: grain },
			middle: { value: new Vector2() },
			focal: { value: 1 },
			clock: { value: 0 },
		},
		"replace",
	);
	easel.add(walls.mesh as Mesh);
	const target = new WebGLRenderTarget(1, 1, {
		type: HalfFloatType,
		minFilter: LinearFilter,
		magFilter: LinearFilter,
		generateMipmaps: false,
		depthBuffer: false,
	});
	const lay = createPlane(geometry, 9, layFragment, {
		source: { value: target.texture },
		shows: { value: 0 },
	});
	return {
		mesh: lay.mesh,
		materials: [walls.mesh.material],
		draw(frame: SpaceFrame, view: SpaceCamera, width: number, height: number) {
			lay.mesh.visible = frame.tunnel > 0;
			if (!lay.mesh.visible) return;
			target.setSize(
				Math.max(1, Math.ceil(width / 2)),
				Math.max(1, Math.ceil(height / 2)),
			);
			walls.uniforms.aspect.value = view.aspect;
			walls.uniforms.middle!.value.set(...ahead(view));
			walls.uniforms.focal!.value = view.focal;
			// The stay in the system begins with the tunnel: a clock that never turns back inside it.
			walls.uniforms.clock!.value = frame.age;
			renderer.setRenderTarget(target);
			renderer.render(easel, camera);
			renderer.setRenderTarget(null);
			lay.uniforms.shows!.value = frame.tunnel;
		},
		dispose() {
			target.dispose();
			walls.dispose();
			lay.dispose();
		},
	};
}

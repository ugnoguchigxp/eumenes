import {
	Color,
	Mesh,
	NormalBlending,
	type PerspectiveCamera,
	PlaneGeometry,
	Scene,
	ShaderMaterial,
	type WebGLRenderer,
} from "three";
import type { Atmosphere } from "./sky";

/**
 * Rain and snow seen through the window, and raindrops on its glass, laid over the picture in one
 * pass. A drop on glass shows the scene upside down: dark ground in its top half, bright sky in
 * its bottom half, so it is drawn from those two colours without reading the picture back, which
 * keeps the window free of a second full-size image.
 */
const vertex = /* glsl */ `
varying vec2 vUv;
void main() {
	vUv = position.xy * 0.5 + 0.5;
	gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;
const fragment = /* glsl */ `
uniform float uAspect;
uniform float uTime;
uniform float uRain;
uniform float uSnow;
uniform float uDrops;
uniform vec3 uLight;
uniform vec3 uSky;
uniform vec3 uGround;
varying vec2 vUv;
float hash(vec2 p) {
	p = fract(p * vec2(0.3183, 0.3679) + vec2(0.71, 0.113));
	p *= 17.0;
	return fract(p.x * p.y * (p.x + p.y));
}
/** Falling rain: thin slanted lines, the near ones longer and faster. */
float streaks(vec2 uv) {
	float sum = 0.0;
	for (int i = 0; i < 3; i++) {
		float layer = float(i);
		vec2 q = vec2(uv.x * uAspect + uv.y * 0.35, uv.y);
		q *= vec2(70.0 + layer * 40.0, 3.5 + layer * 2.0);
		q.y += uTime * (5.0 + layer * 2.5);
		q.x += layer * 13.7;
		vec2 id = floor(q);
		vec2 f = fract(q);
		float on = step(hash(id + layer * 7.1), 0.12 + 0.3 * uRain);
		float at = 0.2 + 0.6 * hash(id.yx + 3.3);
		float line = 1.0 - smoothstep(0.0, 0.09, abs(f.x - at));
		line *= smoothstep(0.0, 0.5, f.y) * (1.0 - smoothstep(0.6, 1.0, f.y));
		sum += on * line * (0.45 - layer * 0.1);
	}
	return sum * uRain;
}
/** Falling snow: soft flakes drifting down and back past the window, near ones large and quick. */
float flakes(vec2 uv) {
	float sum = 0.0;
	for (int i = 0; i < 4; i++) {
		float layer = float(i);
		float scale = 26.0 - layer * 5.5;
		vec2 q = vec2(uv.x * uAspect, uv.y) * scale;
		q.y += uTime * (0.9 + 0.5 * (3.0 - layer));
		q.x += uTime * (1.2 + 1.6 * (3.0 - layer)) + layer * 5.3;
		vec2 id = floor(q);
		vec2 f = fract(q);
		vec2 centre = vec2(hash(id + 1.7), hash(id + 9.2)) * 0.6 + 0.2;
		centre.x += 0.15 * sin(uTime * 1.3 + hash(id) * 6.28);
		float r = 0.06 + 0.06 * hash(id + 4.4) + layer * 0.02;
		float flake = 1.0 - smoothstep(r * 0.3, r, length(f - centre));
		sum += flake * step(hash(id + layer * 3.1), 0.35 + 0.4 * uSnow) * (0.55 + layer * 0.12);
	}
	return min(sum, 1.0) * uSnow;
}
void main() {
	vec2 uv = vUv;
	vec3 colour = vec3(0.0);
	float alpha = 0.0;
	// Rain outside: pale lines, lit by the day.
	float rain = streaks(uv);
	colour += uLight * 1.1 * rain;
	alpha += rain * 0.5;
	float snow = flakes(uv);
	colour = mix(colour, vec3(0.9, 0.91, 0.94) * uLight, snow);
	alpha = max(alpha, snow * 0.9);
	// Drops on the glass, pushed back along the window by the train's speed.
	vec2 p = vec2(uv.x * uAspect, uv.y) / 0.06;
	vec2 id = floor(p);
	vec2 f = fract(p) - 0.5;
	float h = hash(id);
	float life = fract(uTime * 0.08 + h * 7.0);
	vec2 centre = (vec2(hash(id + 2.1), hash(id + 5.3)) - 0.5) * 0.5;
	float runner = step(0.82, hash(id + 8.8));
	centre += vec2(-0.9, -0.25) * runner * life * life;
	float r = (0.06 + 0.22 * pow(hash(id + 6.6), 2.0)) * smoothstep(0.0, 0.15, life) * (1.0 - smoothstep(0.85, 1.0, life));
	vec2 d = (f - centre) / max(r, 1e-3);
	float l = length(d * vec2(1.0, 1.15));
	float drop = (1.0 - smoothstep(0.82, 1.0, l)) * step(h, uDrops);
	// Upside down inside the drop: ground above, sky below; a dark rim and a glint.
	vec3 inside = mix(uSky, uGround, smoothstep(-0.6, 0.6, d.y)) * 0.95;
	float rim = smoothstep(0.55, 0.95, l);
	inside *= 1.0 - 0.45 * rim;
	float glint = (1.0 - smoothstep(0.0, 0.35, length(d - vec2(-0.35, 0.4)))) * 0.5;
	inside += uLight * glint;
	colour = mix(colour, inside, drop);
	alpha = max(alpha, drop * 0.85);
	if (alpha < 0.003) discard;
	gl_FragColor = vec4(colour / max(alpha, 1e-3), alpha);
}
`;

export function createWeather(renderer: WebGLRenderer) {
	const uniforms = {
		uAspect: { value: 1 },
		uTime: { value: 0 },
		uRain: { value: 0 },
		uSnow: { value: 0 },
		uDrops: { value: 0 },
		uLight: { value: new Color() },
		uSky: { value: new Color() },
		uGround: { value: new Color() },
	};
	const material = new ShaderMaterial({
		uniforms,
		vertexShader: vertex,
		fragmentShader: fragment,
		transparent: true,
		blending: NormalBlending,
		depthTest: false,
		depthWrite: false,
	});
	const quad = new Mesh(new PlaneGeometry(2, 2), material);
	quad.frustumCulled = false;
	const grey = new Color();
	const overlay = new Scene();
	overlay.add(quad);
	return {
		resize(width: number, height: number, _pixels: number) {
			uniforms.uAspect.value = width / Math.max(1, height);
		},
		/** The picture, then whatever falls past the window and clings to it. */
		render(
			scene: Scene,
			camera: PerspectiveCamera,
			light: Atmosphere,
			clock: number,
			_distance: number,
		) {
			renderer.autoClear = true;
			renderer.render(scene, camera);
			// Drops gather in drizzle and in rain, never in snow.
			const drops = Math.min(1, light.rain * 1.6) * 0.35;
			if (light.rain < 0.01 && light.snow < 0.01 && drops < 0.01) return;
			uniforms.uTime.value = clock % 1e4;
			uniforms.uRain.value = light.rain;
			uniforms.uSnow.value = light.snow;
			uniforms.uDrops.value = drops;
			const day = 0.35 + 0.65 * (1 - light.night);
			uniforms.uLight.value
				.setRGB(...light.skyAmbient)
				.multiplyScalar(1.4)
				.lerp(grey.setRGB(day, day, day), 0.4);
			uniforms.uSky.value.setRGB(...light.horizon);
			uniforms.uGround.value.setRGB(...light.groundAmbient).multiplyScalar(0.7);
			renderer.autoClear = false;
			renderer.render(overlay, camera);
			renderer.autoClear = true;
		},
		dispose() {
			quad.geometry.dispose();
			material.dispose();
		},
	};
}

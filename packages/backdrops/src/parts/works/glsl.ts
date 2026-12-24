import { bounceGlsl } from "../crags/glsl";
import { mossGlsl } from "../woodland/floor";
import { stuffs, type Stuff } from "./shape";

export const workVertex = /* glsl */ `
uniform vec2 uBase;
attribute vec4 aLook;
attribute vec2 aGrain;
varying vec3 vWorld;
varying vec3 vPlace;
varying vec3 vNormal;
varying vec4 vLook;
varying vec2 vGrain;
void main() {
	vec4 world = modelMatrix * vec4(position, 1.0);
	vWorld = world.xyz;
	vPlace = world.xyz + vec3(uBase.x, 0.0, uBase.y);
	vNormal = normal;
	vLook = aLook;
	vGrain = aGrain;
	gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const is = (...names: Stuff[]) =>
	names.map((name) => `stuff == ${stuffs.indexOf(name)}`).join(" || ");

/** `light`: `common`, `groundNoise`, `shadowGlsl` and `landLight`. */
export const workFragment = (light: string) => /* glsl */ `
${light}
${mossGlsl}
${bounceGlsl}
varying vec3 vWorld;
varying vec3 vPlace;
varying vec3 vNormal;
varying vec4 vLook;
varying vec2 vGrain;
void main() {
	int stuff = int(vLook.x + 0.5);
	float seed = floor(vLook.z + 0.5) * 7.3;
	vec3 n = normalize(vNormal);
	vec3 toEye = cameraPosition - vWorld;
	float dist = length(toEye);
	vec3 view = toEye / dist;
	if (!gl_FrontFacing) n = -n;
	float px = max(length(dFdx(vWorld)), length(dFdy(vWorld)));
	float close = 1.0 - smoothstep(0.004, 0.03, px);
	vec2 g = vGrain;
	vec3 at = vPlace;
	float patchy = fbm2(at.xz * 1.3 + at.y * 0.9);
	vec3 colour = vec3(0.5);
	/** How dark a crack is there; how much moss may grow; how much it shines. */
	float moss = 0.0;
	float gloss = 0.0;
	if (${is("plank", "bleached")}) {
		// Long grain, that opens into cracks as it dries, and the grey of years outside.
		float lines = noise2(vec2(g.x * 1.4 + seed, g.y * 62.0));
		float broad = noise2(vec2(g.x * 0.5 + seed, g.y * 13.0));
		float crack = smoothstep(0.1, 0.0, abs(noise2(vec2(g.x * 0.9 + seed * 3.0, g.y * 21.0)) - 0.5)) * smoothstep(0.45, 0.7, noise2(vec2(g.x * 1.3, g.y * 4.0 + seed)));
		vec3 pale = stuff == ${stuffs.indexOf("plank")} ? vec3(0.55, 0.5, 0.42) : vec3(0.7, 0.67, 0.61);
		vec3 dark = stuff == ${stuffs.indexOf("plank")} ? vec3(0.34, 0.29, 0.23) : vec3(0.47, 0.44, 0.4);
		colour = mix(dark, pale, clamp(0.25 + 0.55 * broad + 0.4 * (lines - 0.5) * close, 0.0, 1.0));
		colour *= 1.0 - 0.6 * crack * (0.35 + 0.65 * close);
		moss = stuff == ${stuffs.indexOf("plank")} ? 0.3 : 0.12;
	} else if (${is("bark")}) {
		float furrow = noise2(vec2(g.x * 1.1 + seed, g.y * 9.0)) * 0.65 + noise2(vec2(g.x * 3.1, g.y * 24.0 + seed)) * 0.35;
		colour = mix(vec3(0.17, 0.135, 0.105), vec3(0.43, 0.36, 0.29), smoothstep(0.25, 0.75, furrow));
		colour *= 0.85 + 0.3 * noise2(vec2(g.x * 17.0, g.y * 40.0)) * close;
		moss = 1.25;
	} else if (${is("stone")}) {
		colour = mix(vec3(0.46, 0.45, 0.42), vec3(0.6, 0.58, 0.53), fbm2(at.xz * 3.0 + at.y * 2.3 + seed));
		colour *= 0.85 + 0.3 * noise2(at.xz * 47.0 + at.y * 39.0) * close + 0.12 * noise2(at.xz * 11.0 + at.y * 9.0);
		moss = 0.8;
	} else if (${is("brick")}) {
		// Courses of brick, every other one half a brick on, and the mortar between.
		vec2 b = vec2(at.y / 0.075, (abs(n.x) > abs(n.z) ? at.z : at.x) / 0.23);
		b.y += 0.5 * mod(floor(b.x), 2.0);
		vec2 in_ = abs(fract(b) - 0.5);
		vec2 wide = vec2(px / 0.075, px / 0.23);
		float mortar = max(smoothstep(0.41 - wide.x, 0.45 + wide.x, in_.x), smoothstep(0.465 - wide.y, 0.48 + wide.y, in_.y));
		float own = hash(vec3(floor(b), 3.0));
		colour = mix(vec3(0.42, 0.29, 0.245), vec3(0.55, 0.4, 0.335), own) * (0.86 + 0.28 * noise2(at.xz * 33.0 + at.y * 31.0) * close);
		colour = mix(colour, vec3(0.56, 0.54, 0.49), mortar * (1.0 - smoothstep(0.03, 0.12, px)));
		colour *= 0.72 + 0.4 * fbm2(vec2(at.x + at.z, at.y * 0.35) * 0.5);
		moss = 0.75;
	} else if (${is("rope")}) {
		colour = vec3(0.52, 0.46, 0.38) * (0.72 + 0.5 * mix(0.5, abs(fract(g.x * 34.0 + g.y * 20.0) - 0.5) * 2.0, close));
	} else if (${is("iron")}) {
		colour = mix(vec3(0.2, 0.19, 0.185), vec3(0.38, 0.26, 0.19), smoothstep(0.4, 0.7, noise2(at.xz * 23.0 + at.y * 19.0)));
		gloss = 0.35;
	} else if (${is("whitewash")}) {
		// Lime wash over stone, grey below and streaked with rust from its rails; with seed 1 it is kept white.
		float kept = step(0.5, vLook.z);
		colour = mix(vec3(0.82, 0.81, 0.77), vec3(0.85, 0.86, 0.86), kept) * (0.9 + 0.14 * noise2(vec2(g.y * 2.1, at.y * 2.6)));
		colour = mix(colour, vec3(0.6, 0.57, 0.52), (1.0 - 0.75 * kept) * smoothstep(0.55, 0.78, fbm2(vec2(g.y * 0.9, at.y * 0.3))));
		colour = mix(colour, vec3(0.58, 0.45, 0.35), (0.5 - 0.3 * kept) * smoothstep(0.66, 0.85, noise2(vec2(g.y * 2.6, at.y * 0.12))));
	} else if (${is("roof")}) {
		colour = mix(vec3(0.41, 0.31, 0.28), vec3(0.5, 0.39, 0.34), noise2(g * 5.0));
		gloss = 0.15;
	} else if (${is("steel")}) {
		colour = vec3(0.6, 0.61, 0.6) * (0.92 + 0.14 * noise2(vec2(g.x * 3.0, g.y * 9.0)));
		colour = mix(colour, vec3(0.45, 0.37, 0.3), 0.6 * smoothstep(0.7, 0.85, noise2(at.xz * 5.0 + at.y * 7.0)));
		gloss = 0.3;
	} else if (${is("painted")}) {
		// Plates of steel under white paint: seams from pole to pole and round, and rust run down from them.
		float round_ = atan(n.x, n.z);
		float seam = max(1.0 - smoothstep(0.01, 0.03 + px * 0.2, abs(fract(round_ * 2.228) - 0.5)), 1.0 - smoothstep(0.02, 0.06 + px, abs(fract(g.x / 3.4) - 0.5) * 3.4));
		colour = vec3(0.8, 0.8, 0.77) * (0.95 + 0.08 * noise2(vec2(round_ * 9.0 + seed, at.y * 0.7)));
		colour *= 1.0 - 0.13 * seam * (1.0 - smoothstep(0.1, 0.4, px));
		float run = noise2(vec2(round_ * 21.0 + seed, at.y * 0.11)) * 0.7 + noise2(vec2(round_ * 60.0, at.y * 0.4 + seed)) * 0.3;
		colour = mix(colour, vec3(0.52, 0.42, 0.34), 0.55 * smoothstep(0.62, 0.84, run));
		gloss = 0.22;
	} else if (${is("vermilion")}) {
		// Red paint gone dull in the salt wind.
		colour = vec3(0.56, 0.3, 0.26) * (0.9 + 0.16 * noise2(vec2(g.y * 2.1, at.y * 2.6)));
		colour = mix(colour, vec3(0.6, 0.47, 0.42), 0.6 * smoothstep(0.55, 0.8, fbm2(vec2(g.y * 0.9, at.y * 0.5))));
	} else if (${is("mole")}) {
		float over = at.y - vLook.z + 0.35 * (noise2(at.xz * 0.9 + at.y) - 0.5);
		float side = 1.0 - abs(n.y);
		colour = vec3(0.6, 0.61, 0.6) * (0.9 + 0.13 * noise2(vec2((at.x + at.z) * 0.7, at.y * 0.35)) + 0.06 * noise2(at.xz * 5.0 + at.y * 4.0) * close);
		// Lifts of a man's height, and what the rain has run down its side.
		colour *= 1.0 - 0.1 * step(0.95, fract(at.y / 1.3 + 0.2)) * (1.0 - smoothstep(0.1, 0.35, px)) * side;
		float run = noise2(vec2((at.x + at.z) * 1.9, at.y * 0.2)) * 0.6 + noise2(vec2((at.x - at.z) * 4.7, at.y * 0.35 + 7.0)) * 0.4;
		colour *= 1.0 - 0.13 * smoothstep(0.35, 0.8, run) * side;
		colour *= 1.0 - 0.42 * (1.0 - smoothstep(0.45, 1.0, over));
		colour = mix(colour, vec3(0.23, 0.26, 0.17), 0.8 * (1.0 - smoothstep(0.1, 0.55, over)));
	} else if (${is("concrete")}) {
		// Cast in lifts one over the other; the rain has washed it dark from the rim down.
		float round_ = atan(n.x, n.z);
		colour = vec3(0.61, 0.6, 0.57) * (0.95 + 0.07 * hash(vec3(floor(at.y / 2.6), 4.0, 1.0)));
		float washed = noise2(vec2(round_ * 26.0 + seed, at.y * 0.05)) * 0.6 + noise2(vec2(round_ * 71.0, at.y * 0.12 + seed)) * 0.4;
		colour *= 1.0 - 0.3 * smoothstep(0.5, 0.8, washed);
		colour *= 1.0 - 0.07 * step(0.94, fract(at.y / 2.6)) * (1.0 - smoothstep(0.2, 0.6, px));
	}
	colour *= vLook.y;
	if (moss > 0.0) {
		float fluff = noise2(at.xz * 41.0 + at.y * 29.0);
		float grown = clamp(moss * smoothstep(0.35, 0.95, 0.4 * n.y + 2.3 * (patchy - 0.5) + 0.4 * (fluff - 0.5) + mix(0.2, 0.55, step(1.0, moss))), 0.0, 1.0) * smoothstep(0.0, 0.8, moss + 0.4 * n.y);
		colour = mix(colour, mossColour(at.xz + at.y * 0.7, px), grown * 0.9);
	}
	float shade = shadowAt(vWorld, n);
	vec3 light = (litWith(n, shade) + bounced(n)) * mix(0.55, 1.0, vLook.w);
	vec3 seen = weathered(colour * light, n, view, light, 0.7);
	if (gloss > 0.0) {
		vec3 h = normalize(uSunDir + view);
		seen += uSunColour * uSunStrength * pow(max(dot(n, h), 0.0), 40.0) * gloss * (1.0 - shade * uShadowStrength);
		seen = mix(seen, skyAt(reflect(-view, n)) * 0.7, gloss * 0.4 * pow(1.0 - max(dot(view, n), 0.0), 2.0));
	}
	if (${is("lamp")}) {
		// Panes with the sky in them, and by night a slow light behind.
		seen = mix(vec3(0.12, 0.14, 0.15), skyAt(reflect(-view, n)) * 0.8, 0.35 + 0.5 * pow(1.0 - max(dot(view, n), 0.0), 2.0));
		seen += vec3(0.95, 0.83, 0.6) * uNight * (0.35 + 0.65 * smoothstep(0.2, 1.0, sin(uClock * 0.7)));
	}
	gl_FragColor = vec4(fogged(seen, dist, view), 1.0);
}
`;

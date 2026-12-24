import type { Vision } from "./kinds";

/**
 * A page of a printed manga: paper, three sheets of tone, solid ink, and the pen's outlines. The dots
 * are the page's own and stay where they are on it: on the things themselves they would be squashed
 * wherever those are seen at a slant.
 *
 * Black on white shows every waver of what is under it. So what the page is drawn from is made first,
 * as a picture of its own, and carried from one frame to the next along with what it shows.
 */

/**
 * What the page is drawn from: the light of each place, evened within the thing it is on; one over
 * its depth, 0 for the sky; its outline, or below 0 what is left white; and how full of small things it is there.
 */
export const mangaSketch = /* glsl */ `
/** That of the frame before; whether there is one; and where in it a place was: uSketchBack * (ndc, 1) + uSketchShift * near. */
uniform sampler2D uSketchBefore;
uniform float uFollows;
uniform mat3 uSketchBack;
uniform vec3 uSketchShift;

/** Grass, leaves, wires: along a row or a column one outline is one step in depth, and those are many. */
float busyAt(vec2 uv) {
	vec2 steps = vec2(0.0), last = vec2(0.0);
	for (int i = 0; i < 9; i++) {
		vec2 at = (float(i) - 4.0) * 2.6 * uPixels * uTexel;
		vec2 one = vec2(nearAt(reachAt(uv + vec2(at.x, 0.0))), nearAt(reachAt(uv + vec2(0.0, at.y))));
		if (i > 0) steps += step(vec2(0.04), abs(one - last) / max(one, last));
		last = one;
	}
	return smoothstep(2.4, 4.6, max(steps.x, steps.y));
}
/** Tone is cut along the outlines; among small things it lies over all of them. */
float evenAt(vec2 uv, float near, bool open, float busy) {
	float own = lightAt(uv), all = 1.0 - busy * 0.95;
	float sum = own * all;
	for (int i = 0; i < 16; i++) {
		float a = float(i) * 2.399963, r = sqrt((float(i) + 0.7) / 16.0) * 6.0 * (1.0 + 2.2 * busy);
		vec2 at = uv + vec2(cos(a), sin(a)) * r * uPixels * uTexel;
		float same = openAt(at) != open ? 0.0
			: open ? 1.0
			: exp(-abs(nearAt(reachAt(at)) - near) / near * mix(24.0, 0.5, busy));
		// A star does not light the sky round it.
		sum += (open ? min(lightAt(at), own + 0.1) : lightAt(at)) * same;
		all += same;
	}
	return sum / all;
}
/** An outline as wide as asked, in pixels: what a flat face would not have in one over its depth. */
float rimAt(vec2 uv, float near, float wide) {
	float most = 0.0;
	for (int i = 0; i < 4; i++) {
		float a = float(i) * 0.7853982;
		vec2 o = vec2(cos(a), sin(a)) * wide * uTexel;
		most = max(most, abs(nearAt(reachAt(uv + o)) + nearAt(reachAt(uv - o)) - 2.0 * near));
	}
	return clamp(most / near * 6.0 - 0.10, 0.0, 1.0);
}
/** Stars, lamps, lava: too small for the tone, they would be lost in what is dark round them. */
float sparkAt(vec2 uv, float light) {
	return smoothstep(0.05, 0.20, lightAt(uv) - light) * (1.0 - smoothstep(0.17, 0.21, light));
}
/** The pen's line there, or below 0 where it is left white. */
float penOf(float line, float spark) {
	return spark > line ? -spark : line;
}
vec4 sketchAt(vec2 uv) {
	Seen s = seenAt(uv);
	if (s.open) {
		float sky = evenAt(uv, 1.0, true, 0.0);
		return vec4(sky, 0.0, penOf(paintedAt(uv, 0.05) * uPainted.x, sparkAt(uv, sky)), 0.0);
	}
	float near = nearAt(s.reach);
	float busy = busyAt(uv);
	// The nearer, the bolder the pen; among grass and leaves it draws the nearest only, here and there.
	float close = exp(-s.far / (uWide * 0.05));
	float bold = rimAt(uv, near, mix(0.8, 1.9, close) * uPixels);
	// It leaves off well before all is small: half drawn, the lines would come and go with every step.
	float calm = 1.0 - smoothstep(0.0, 0.5, busy);
	float line = max(s.edge, step(0.5, bold) * bold) * max(calm, 0.3 * close);
	// What is only painted on a thing, such as windows, it leaves to the tone far off.
	line = max(line, paintedAt(uv, 0.20) * 0.75 * calm * exp(-s.far / (uWide * 0.4)));
	float light = evenAt(uv, near, false, busy);
	return vec4(light, near, penOf(line, sparkAt(uv, light) * calm), busy);
}
vec4 vision(vec2 uv) {
	vec4 now = sketchAt(uv);
	if (uFollows < 0.5) return now;
	vec3 p = uSketchBack * vec3(uv * 2.0 - 1.0, 1.0) + uSketchShift * now.g;
	vec2 from = p.xy / max(p.z, 1e-4) * 0.5 + 0.5;
	if (p.z <= 0.0 || from != clamp(from, 0.0, 1.0)) return now;
	vec4 then = texture2D(uSketchBefore, from);
	// It is the same thing if it was as far off as this would have been; of small things any will do.
	float was = now.g / p.z;
	float same = 1.0 - smoothstep(0.04, 0.12, abs(then.g - was) / max(max(then.g, was), 1e-9));
	same = max(same, min(now.a, then.a) * step(1e-9, then.g));
	vec3 kept = mix(now.rba, then.rba, same * vec3(0.86, 0.72, 0.86));
	return vec4(kept.x, now.g, kept.y, kept.z);
}
`;

/** What is shown: the sketch in ink and tone on paper. */
export const mangaPage = /* glsl */ `
uniform sampler2D uSketch;
/** A little less white and less black than the figure's own (avatar-shader-manga in Eumenes): it stands before them. */
const vec3 PAPER = vec3(0.945, 0.937, 0.915);
const vec3 INK = vec3(0.060, 0.060, 0.070);
/** How much ink there is on it for so much light: a few sheets of tone and no more. A dark sky is all ink, for its stars. */
float toneOf(float light, bool open) {
	float ink = mix(1.0, 0.42, open ? smoothstep(0.17, 0.19, light) : smoothstep(0.080, 0.105, light));
	ink = mix(ink, 0.24, smoothstep(0.17, 0.20, light));
	ink = mix(ink, 0.10, smoothstep(0.34, 0.37, light));
	return mix(ink, 0.0, smoothstep(0.52, 0.55, light));
}
/** Dots in rows at 45 degrees; where there is much ink they grow together and leave holes. */
float dotsAt(vec2 at, float ink, float apart) {
	vec2 q = vec2(at.x + at.y, at.y - at.x) * 0.70710678 / apart * 6.2831853;
	float spot = 0.5 + 0.25 * (cos(q.x) + cos(q.y));
	float soft = 1.5 / apart;
	return ink <= 0.01 ? 0.0 : ink >= 0.97 ? 1.0 : smoothstep(1.0 - ink - soft, 1.0 - ink + soft, spot);
}
vec3 vision(vec2 uv) {
	vec4 sketch = texture2D(uSketch, uv);
	bool open = openAt(uv);
	// Among small things the tone runs on without steps, which would jump about as they sway, and never to all ink, which would clot.
	float ink = mix(toneOf(sketch.r, open), 0.62 * (1.0 - smoothstep(0.02, 0.55, sketch.r)), sketch.a);
	float far = open ? uWide : 1.0 / max(sketch.g, 1e-6);
	float line = smoothstep(0.22, 0.62, sketch.b) * mix(0.45, 1.0, exp(-far / uWide));
	// On solid ink the pen is white.
	float drawn = ink > 0.9 ? 1.0 - line * 0.85 : max(dotsAt(uv / uTexel, ink, 4.0 * uPixels), line);
	return mix(PAPER, INK, drawn * (1.0 - smoothstep(0.22, 0.62, -sketch.b)));
}
`;

/** Those that are drawn from the sketch: they need it made first. */
export const isSketched = (vision: Vision) =>
	vision === "manga" || vision === "anime";

/** Whether the sketch made at `last`, in seconds, goes on at `now`: a picture that stands still is always made alone, and so the same. */
export const sketchFollows = (now: number, last: number | undefined) =>
	last !== undefined && now > last && now - last < 0.5;

/**
 * A tower of glass that algae grow in, lit by a tube down its middle: `algaeIn`, seen from outside. One looks
 * into it: the further through the water, the greener and darker; bubbles rise in it at every depth, and
 * lie as froth under its lid. What holds it is modelled (scripts/ringtown/works.py).
 */
export const algaeGlsl = /* glsl */ `
/** Bubbles on a round of radius r in the water, where one looks through it; y: metres up. */
float bubblesOn(vec3 at, vec3 way, float r, float seed, float px, out float far) {
	float a = max(dot(way.xz, way.xz), 1e-4);
	float b = dot(at.xz, way.xz);
	float under = b * b - a * (dot(at.xz, at.xz) - r * r);
	far = 0.0;
	if (under <= 0.0) return 0.0;
	far = (-b - sqrt(under)) / a;
	vec3 q = at + way * far;
	float round_ = atan(q.z, q.x);
	float around = floor(6.2832 * r / 0.1);
	float column = floor((round_ / 6.2832 + 0.5) * around);
	// (Each file of them at a pace of its own, or they would go up in rows.)
	float own = hash(vec3(column, seed, r * 40.0));
	float y = q.y / 0.17 - uClock * (1.1 + 0.9 * own) + own * 17.0;
	vec3 id = vec3(column, floor(y), seed + r * 10.0);
	float size = 0.006 + 0.016 * pow(hash(id + 3.0), 2.5);
	if (hash(id) < 0.52) return 0.0;
	vec2 off = vec2((fract((round_ / 6.2832 + 0.5) * around) - 0.5) * 0.1, (fract(y) - 0.5) * 0.17);
	off -= vec2(0.026 * (hash(id + 1.0) - 0.5) + 0.007 * sin(uClock * 3.0 + own * 40.0 + q.y * 9.0), 0.1 * (hash(id + 2.0) - 0.5));
	float d = length(off * vec2(1.0, 1.15)) / size;
	// Bright round its rim, and where the light strikes it.
	float lit = smoothstep(0.35, 0.85, d) * smoothstep(1.0 + px / size, 1.0, d) + 0.9 * smoothstep(0.5, 0.0, length(off / size - vec2(-0.3, 0.35)));
	// (Where the round turns away they would be drawn out to dashes.)
	return lit * (1.0 - smoothstep(0.7, 1.6, px / size)) * smoothstep(0.3, 0.6, -dot(normalize(q.xz), way.xz) / sqrt(a));
}
vec3 algaeIn(vec3 colour, Spot p) {
	vec3 n = vec3(normalize(vAt.xz), 0.0).xzy;
	float r = 0.5 * vSize.x;
	vec3 at = vec3(n.x * r, vAt.y, n.z * r);
	vec3 way = refract(p.view, n, 0.75);
	// (Not p.fw: that leaps where the count round the skin begins anew.)
	float px = max(fwidth(vAt.y), length(fwidth(vAt.xz)));
	// (Both halves alike, or there would be a seam where the count round it begins anew.)
	float round_ = abs(atan(at.z, at.x));
	float a = max(dot(way.xz, way.xz), 0.05);
	float through = min(-2.0 * dot(at.xz, way.xz) / a, 3.0 * r);
	// How near one looks past the tube in its middle, and how far off that is.
	vec2 flat_ = way.xz / sqrt(a);
	float past = abs(at.x * flat_.y - at.z * flat_.x);
	float cloud = noise2(vec2(round_ * 1.6 + p.seed, at.y * 0.7 - uClock * 0.1)) * 0.6 + noise2(vec2(past * 7.0 + p.seed * 3.1, at.y * 1.9 - uClock * 0.23)) * 0.4;
	float thick = 2.1 * (0.75 + 0.55 * cloud);
	// (Red and blue are what they live on: the longer the way through, the purer the green.)
	vec3 takes = mix(vec3(1.0), 1.0 - colour, 0.75) * thick;
	vec3 light = lightAt(p.s, p.u, p.up, n);
	vec3 lamp = vec3(0.93, 1.0, 0.86);
	vec3 body = colour * (light * 0.55 + 0.1) * (1.0 - exp(-through * thick * 1.2));
	body += lamp * (0.62 * exp(-past * 7.5) + 0.2 * exp(-past * 2.6)) * exp(-takes * 0.5 * through) * (0.86 + 0.28 * cloud);
	body += lamp * 0.75 * smoothstep(0.03 + px, 0.018, past) * exp(-takes * 0.42 * through);
	for (int i = 0; i < 3; i++) {
		float far;
		float air = bubblesOn(at, way, r * (0.93 - 0.29 * float(i)), p.seed + float(i) * 7.0, px, far);
		body += lamp * air * 0.42 * exp(-takes * far * 0.8);
	}
	// Froth under the lid, and over it only damp glass.
	float level = vSize.y - 0.42 + 0.012 * sin(uClock * 1.7 + p.seed + at.x * 9.0);
	float over = smoothstep(-px, px, at.y - level);
	float froth = noise2(vec2(round_ * 16.0, at.y * 34.0 - uClock * 0.2)) * 0.5 + noise2(vec2(round_ * 33.0, at.y * 71.0)) * 0.5;
	float top = level + 0.1 + 0.05 * noise2(vec2(round_ * 3.0, uClock * 0.15));
	vec3 foam = mix(colour, vec3(0.78, 0.82, 0.72), 0.62) * (0.62 + 0.5 * froth) * (0.3 + 0.75 * light);
	vec3 damp = mix(vec3(0.3, 0.34, 0.31), colour, 0.35) * (0.25 + 0.6 * light);
	body = mix(body, mix(foam, damp, smoothstep(-0.012 - px, 0.012 + px, at.y - top)), over);
	// The glass: the room at its edges, and the rows of lamps in two tall gleams.
	float facing = clamp(-dot(p.view, n), 0.0, 1.0);
	vec2 back = normalize(reflect(p.view, n).xz + 1e-4);
	float gleam = smoothstep(0.955, 0.995, dot(back, vec2(0.36, -0.933) * vec2(1.0, sign(p.u)))) * 0.34 + smoothstep(0.985, 0.999, dot(back, vec2(-0.75, -0.66) * vec2(1.0, sign(p.u)))) * 0.22;
	body = mix(body, uRoom * 0.55, 0.05 + 0.75 * pow(1.0 - facing, 4.0));
	return body + uRoom * gleam;
}
`;

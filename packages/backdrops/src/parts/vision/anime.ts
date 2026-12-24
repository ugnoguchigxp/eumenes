/**
 * A cel of an animated film: the thing's own colours in a few flat steps of light, cooler where it is
 * dark, with lines round it in a darker shade of what they border. It is drawn from the same sketch as
 * a manga's page (./manga.ts), whose light is already evened and carried from frame to frame.
 */
export const animeCel = /* glsl */ `
uniform sampler2D uSketch;
/** The colour there, evened as its light is: only over what is the same thing. */
vec3 paintAt(vec2 uv, float near, bool open, float busy) {
	vec3 sum = shownAt(uv);
	float all = 1.0;
	for (int i = 0; i < 8; i++) {
		float a = float(i) * 2.399963, r = sqrt((float(i) + 0.7) / 8.0) * 4.5 * (1.0 + busy);
		vec2 at = uv + vec2(cos(a), sin(a)) * r * uPixels * uTexel;
		float same = openAt(at) != open ? 0.0
			: open ? 1.0
			: exp(-abs(nearAt(reachAt(at)) - near) / near * mix(24.0, 1.0, busy));
		sum += shownAt(at) * same;
		all += same;
	}
	return sum / all;
}
/** The light in steps, each as wide as the eye tells apart: narrow in the dark, wide in the light. */
float celOf(float light) {
	float at = sqrt(clamp(light, 0.0, 1.0)) * 6.0;
	float whole = floor(at), over = at - whole;
	float cel = (whole + smoothstep(0.44, 0.56, over)) / 6.0;
	return cel * cel;
}
/** How much what lies on either side differs: in a haze that has taken the thing its line is gone too. */
float partedAt(vec2 uv) {
	float most = 0.0;
	for (int i = 0; i < 4; i++) {
		float a = float(i) * 0.7853982;
		vec2 o = vec2(cos(a), sin(a)) * 3.0 * uPixels * uTexel;
		most = max(most, length(shownAt(uv + o) - shownAt(uv - o)));
	}
	return smoothstep(0.03, 0.16, most);
}
vec3 vision(vec2 uv) {
	vec4 sketch = texture2D(uSketch, uv);
	bool open = openAt(uv);
	covers = COVERS_AT(uv);
	if (covers <= 0.0) return vec3(0.0);
	float busy = sketch.a, light = max(sketch.r, 0.004);
	vec3 own = paintAt(uv, max(sketch.g, 1e-9), open, busy);
	float grey = max(dot(own, vec3(0.2126, 0.7152, 0.0722)), 0.004);
	// Leaves and grass keep some of their own light, or they would be one flat patch; a sky keeps its slow change.
	float flat_ = open ? 0.35 : mix(0.9, 0.55, busy);
	float cel = mix(mix(light, grey, busy * 0.6), celOf(light), flat_);
	vec3 hue = mix(vec3(1.0), own / grey, 1.22);
	vec3 paint = max(hue, 0.0) * (cel + 0.012);
	// Shade is cool, and what is lit a little warm.
	paint *= mix(vec3(0.86, 0.92, 1.18), vec3(1.05, 1.02, 0.96), smoothstep(0.08, 0.42, cel));
	// (Stars and lamps the light was evened without.)
	paint = mix(paint, max(paint, shownAt(uv)), smoothstep(0.05, 0.4, -sketch.b));
	float far = open ? uWide : 1.0 / max(sketch.g, 1e-6);
	float line = smoothstep(0.24, 0.60, sketch.b) * mix(0.30, 0.92, exp(-far / uWide));
	if (line > 0.0) line *= mix(partedAt(uv), 1.0, exp(-far / (uWide * 0.006)));
	return clamp(mix(paint, paint * 0.18 + vec3(0.012, 0.009, 0.022), line), 0.0, 1.0);
}
`;

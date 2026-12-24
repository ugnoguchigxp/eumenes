/**
 * A landscape thrown into the room by a projector: its light on a cool scale, a fine net over every
 * face, bright rims, lines that roll over the picture and, every few seconds, a wave of light that
 * runs out over it from the eye. The figure's own (avatar-shader-hologram in Eumenes) is made alike,
 * and brighter: this one stands behind it.
 */
export const hologramPicture = /* glsl */ `
/** Dark, cyan, all but white; what is warm of itself keeps a good part of its hue. */
vec3 castOf(vec3 c) {
	float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
	vec3 cast_ = mix(vec3(0.004, 0.020, 0.052), vec3(0.030, 0.27, 0.46), smoothstep(0.0, 0.62, l));
	cast_ = mix(cast_, vec3(0.34, 0.76, 0.92), smoothstep(0.58, 1.0, l));
	float warm = clamp((c.r - c.b) / max(max(c.r, max(c.g, c.b)), 0.001), 0.0, 1.0);
	return mix(c * vec3(0.72, 0.86, 1.0), cast_, 0.94 - 0.34 * warm * smoothstep(0.10, 0.45, l));
}
vec3 vision(vec2 uv) {
	Seen s = seenAt(uv);
	covers = COVERS_AT(uv);
	if (covers <= 0.0) return vec3(0.0);
	float line = outlineAt(uv, s);
	// Things are thrown there, and of the sky only a glimmer.
	vec3 light = castOf(shownAt(uv)) * (s.open ? 0.55 : 1.0);
	vec3 cyan = vec3(0.14, 0.78, 1.0);
	if (!s.open) {
		float away = exp(-s.far / uWide);
		float slant = pow(1.0 - abs(dot(s.facing, s.reach / s.far)), 3.0);
		// The wave runs ever faster, to be as quick over what is far off as over what is near.
		float front = exp2(fract(uMoment / 7.0) * 16.0 - 2.0);
		float since = (front - s.far) / front;
		float wave = smoothstep(0.0, 0.10, since) * exp(-max(since, 0.0) * 5.0);
		light += cyan * netOn(s) * (0.07 + 0.55 * wave) * (0.35 + 0.65 * away);
		light += mix(cyan, vec3(0.42, 0.48, 1.0), 0.5 * slant) * slant * 0.16 * away;
		light += cyan * wave * 0.05;
	}
	light += vec3(0.42, 0.88, 1.0) * line * (s.open ? 0.35 : 0.55);
	// It is made of lines of light, with less of it between them.
	float raster = 0.5 + 0.5 * cos((uv.y / uTexel.y / (3.0 * uPixels) - uMoment * 1.25) * 6.2831853);
	return min(light * (0.80 + 0.26 * raster), 0.95);
}
`;

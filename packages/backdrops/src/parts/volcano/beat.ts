/**
 * An eruption's beat, one for all it throws up: its fire and its smoke read the same. A blast is a
 * few pulses, a second or so each, and in each what is thrown is fast at first and then ever slower
 * (Taddeucci and others 2012). It never stops altogether, nor flashes: between the blasts it only
 * runs weaker.
 *
 * `float beat(float t, float own)`: how hard it blows at t seconds, 0.6 to 1; `own`: the vent's number.
 */
export const beatGlsl = /* glsl */ `
float beatHash(float n) {
	return fract(sin(n * 12.9898) * 43758.5453);
}
float pulses(float t, float every) {
	float k = floor(t / every);
	float since = t - k * every;
	return (0.45 + 0.55 * beatHash(k)) * smoothstep(0.0, 0.18, since) * exp(-since / (0.42 * every)) * (1.0 - smoothstep(0.8 * every, every, since));
}
float beat(float t, float own) {
	float at = mod(t, 6000.0) + own * 531.0;
	return 0.6 + 0.4 * min(1.0, 0.75 * pulses(at, 7.3) + 0.6 * pulses(at + 1.9, 2.3));
}
`;

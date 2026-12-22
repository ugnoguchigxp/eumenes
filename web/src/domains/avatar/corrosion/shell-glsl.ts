import { corrosionNoiseGlsl } from "./noise";

/**
 * How the large barnacles look, drawn on the plain cone of ./settle.ts: six plates with seams between
 * them, ribs down each, rings of growth, and in the mouth the lid with its slit. No two are alike:
 * each is bent by numbers of its own, read from where it stands.
 */
export const shellHeadGlsl = /* glsl */ `
varying vec3 vShell;
varying vec3 vShellOwn;
varying float vShellWide;
`;

/** After three.js's `begin_vertex`; `size` is how the thing it stands on is scaled. */
export const shellBodyGlsl = /* glsl */ `
	{
		vec3 stands = instanceMatrix[3].xyz * 7.0;
		vShellOwn = fract(sin(vec3(dot(stands, vec3(12.71, 31.17, 7.47)), dot(stands, vec3(26.95, 18.33, 24.61)), dot(stands, vec3(11.35, 27.19, 12.46)))) * 4375.8545);
		vShell = position;
		vShellWide = length(instanceMatrix[0].xyz * vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz)));
		float turn = atan(position.z, position.x + 1e-5);
		float high = clamp(position.y / 0.38, 0.0, 1.0);
		vec3 phase = 6.2832 * vShellOwn;
		transformed.xz *= 1.0 + (1.0 - 0.6 * high) * (0.1 * sin(2.0 * turn + phase.x) + 0.07 * sin(3.0 * turn + phase.y));
		transformed.y *= 1.0 + 0.12 * high * sin(turn + phase.z) + 0.05 * high * sin(3.0 * turn + phase.x);
		transformed.xz += 0.17 * high * high * vec2(cos(phase.z), sin(phase.z));
	}
`;

export const shellFragmentGlsl = /* glsl */ `
${shellHeadGlsl}
${corrosionNoiseGlsl}
struct ShellLook {
	vec3 colour;
	/** How the surface rises, a shell's width a width, along the shell's own axes. */
	vec3 slope;
	float open;
};
ShellLook shellLook(vec3 chalk) {
	float out1 = max(length(vShell.xz), 1e-3);
	float turn = atan(vShell.z, vShell.x);
	float high = clamp(vShell.y / 0.38, 0.0, 1.0);
	float pixel = max(length(dFdx(vShell)), length(dFdy(vShell)));
	vec3 round1 = vec3(-vShell.z, 0.0, vShell.x) / (out1 * out1);
	vec3 rise;
	vec3 rise2;
	vec4 worn = corrosionFields(vShell * 19.0 + 40.0 * vShellOwn, 31u, rise, rise2);
	float near1 = 1.0 - smoothstep(0.02, 0.09, pixel);
	// Pitted by the years, seen only from close by.
	float close1 = 1.0 - smoothstep(0.004, 0.012, pixel);
	vec3 pitted = vec3(0.0);
	float pits = 0.5;
	if (close1 > 0.0) pits = mix(0.5, corrosionFields(vShell * 82.0 + 6.0 * worn.xyz, 33u, pitted, rise2).x, close1);
	ShellLook look;
	float inside = 1.0 - smoothstep(0.168, 0.176, out1);
	// The wall.
	float wave = turn * 26.0 + 2.2 * sin(turn * 5.0 + 6.0 * vShellOwn.x) + 2.0 * worn.y;
	float ribs = cos(wave);
	float seam = 1.0 - smoothstep(0.0, 0.13, abs(fract(turn * 0.95493 + 0.5) - 0.5));
	float grown = high * 34.0 + 1.6 * sin(turn * 3.0 + 6.0 * vShellOwn.y) + 4.0 * worn.z;
	vec3 wall = chalk * (1.0 + 0.09 * ribs * near1) * (1.0 + 0.09 * sin(grown) * near1) * (0.72 + 0.56 * worn.x) * (0.8 + 0.4 * pits);
	// Bleached at the tips, stained lower down, dark where dirt and slime gather.
	wall *= mix(vec3(0.95, 0.86, 0.72), vec3(1.1), smoothstep(0.15, 0.95, high + 0.3 * (worn.w - 0.5)));
	wall = mix(wall, vec3(0.085, 0.08, 0.05), 0.6 * smoothstep(0.38, 0.0, high + 0.35 * (worn.z - 0.5)));
	wall *= 1.0 - 0.45 * seam;
	// What has gathered about its foot holds it to what it stands on.
	float foot = smoothstep(0.43, 0.54, out1 + 0.08 * (worn.y - 0.5));
	wall = mix(wall, vec3(0.085, 0.066, 0.042) * (0.7 + 0.6 * worn.x), 0.9 * foot);
	vec3 slope = -0.4 * sin(wave) * (1.0 - 0.45 * high) * round1 * out1 + vec3(0.0, 0.32 * cos(grown), 0.0) + 0.13 * rise + 0.06 * close1 * pitted;
	// The lid: two pairs of plates that meet in a beak, sunk in shade.
	float slit = 1.0 - smoothstep(0.006, 0.02 + pixel, abs(vShell.z + 0.012 * sin(vShell.x * 60.0)));
	float cross1 = 1.0 - smoothstep(0.004, 0.014 + pixel, abs(vShell.x - 0.03 - 0.5 * abs(vShell.z)));
	vec3 lid = vec3(0.21, 0.18, 0.15) * (0.7 + 0.6 * worn.w) * (1.0 + 0.06 * sin(out1 * 190.0) * near1);
	lid *= (1.0 - 0.85 * slit) * (1.0 - 0.5 * cross1) * mix(1.0, 0.12, smoothstep(0.085, 0.16, out1));
	look.colour = mix(wall, lid, inside);
	look.slope = mix(slope, vec3(0.0, 0.0, -0.3 * sign(vShell.z) * (1.0 - slit)), inside) * near1;
	look.open = mix((1.0 - 0.35 * seam) * (1.0 - 0.45 * foot) * mix(0.5, 1.0, smoothstep(-0.05, 0.2, vShell.y)), 0.45, inside);
	return look;
}
`;
export const shellColourGlsl = /* glsl */ `
	ShellLook shell = shellLook(diffuseColor.rgb);
	diffuseColor.rgb = shell.colour;
`;

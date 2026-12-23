import { DataTexture, LinearFilter, RedFormat, RepeatWrapping } from "three";
import { hash2 } from "../value-noise";

/** Cells to a side: the pattern comes again after so many. */
const SIZE = 256;

/**
 * `groundNoise` (./glsl.ts) read from a picture and not worked out: for a shader that asks for it many times
 * over. Another pattern than that, of the same kind; `mapped` has GLSL that calls `noise2` and `fbm2` use it.
 * Needs `uNoiseMap` (`createNoiseMap`).
 */
export const noiseMapGlsl = /* glsl */ `
uniform sampler2D uNoiseMap;
float mappedNoise(vec2 p) {
	vec2 i = floor(p);
	vec2 f = p - i;
	return textureLod(uNoiseMap, (mod(i, ${SIZE}.0) + f * f * (3.0 - 2.0 * f) + 0.5) / ${SIZE}.0, 0.0).r;
}
float mappedFbm(vec2 p) {
	return 0.55 * mappedNoise(p) + 0.3 * mappedNoise(p * 2.1 + 3.1) + 0.15 * mappedNoise(p * 4.3 + 7.7);
}
`;
export const mapped = (glsl: string) => `
#define noise2 mappedNoise
#define fbm2 mappedFbm
${glsl}
#undef noise2
#undef fbm2
`;

export function createNoiseMap() {
	const chances = new Uint8Array(SIZE * SIZE);
	for (let i = 0; i < chances.length; i++)
		chances[i] = Math.floor(hash2(i % SIZE, Math.floor(i / SIZE), 4) * 256);
	const map = new DataTexture(chances, SIZE, SIZE, RedFormat);
	map.wrapS = map.wrapT = RepeatWrapping;
	map.minFilter = map.magFilter = LinearFilter;
	map.needsUpdate = true;
	return map;
}

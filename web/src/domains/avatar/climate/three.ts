import { Color, Vector3 } from "three";
import type { Atmosphere } from "./atmosphere";

/** The values behind `common` (./glsl.ts) for a three.js scene, all but the sky's map (../sky/three.ts). */
export function createClimateUniforms() {
	const uniforms = {
		uSunDir: { value: new Vector3(0, 1, 0) },
		uSunColour: { value: new Color() },
		uSunStrength: { value: 1 },
		uSkyAmbient: { value: new Color() },
		uGroundAmbient: { value: new Color() },
		uFog: { value: new Color() },
		uGlint: { value: 0 },
		uFogDistance: { value: 1900 },
		uNight: { value: 0 },
		uLit: { value: 1 },
		uWet: { value: 0 },
		uCover: { value: 0 },
		uCloud: { value: 0 },
		uClock: { value: 0 },
		uLeaf: { value: new Color() },
		uEvergreen: { value: new Color() },
		uBare: { value: 0 },
		uBlossom: { value: 0 },
		uAutumn: { value: 0 },
	};
	return {
		uniforms,
		/** Before each picture: the light then, `clock` seconds on. */
		set(light: Atmosphere, clock: number) {
			uniforms.uSunDir.value.set(...light.sun);
			uniforms.uSunColour.value.setRGB(...light.sunColour);
			uniforms.uSunStrength.value = light.sunStrength;
			uniforms.uSkyAmbient.value.setRGB(...light.skyAmbient);
			uniforms.uGroundAmbient.value.setRGB(...light.groundAmbient);
			uniforms.uFog.value.setRGB(...light.horizon);
			uniforms.uGlint.value = light.glint;
			uniforms.uFogDistance.value = light.visibility;
			uniforms.uNight.value = light.night;
			uniforms.uLit.value = light.lit;
			uniforms.uWet.value = light.wet;
			uniforms.uCover.value = light.cover;
			uniforms.uCloud.value = light.cloud;
			uniforms.uClock.value = clock % 1e5;
			uniforms.uLeaf.value.setRGB(...light.leaf);
			uniforms.uEvergreen.value.setRGB(...light.evergreen);
			uniforms.uBare.value = light.bare;
			uniforms.uBlossom.value = light.blossom;
			uniforms.uAutumn.value = light.autumn;
		},
	};
}

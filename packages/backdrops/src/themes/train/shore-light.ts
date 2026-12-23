import { common } from "../../parts/climate/glsl";
import { shadowGlsl } from "../../parts/sun-shadows";
import { trainShadowMap } from "./shadows";

/** The light on the rocks of the shore (../../parts/rocks): dark where the sea wets them, white where it breaks. */
export const shoreLight = /* glsl */ `
${common}
${shadowGlsl(trainShadowMap)}
vec3 lit(Rock rock, vec3 world) {
	vec3 toEye = cameraPosition - world;
	float far = length(toEye);
	vec3 view = toEye / far;
	vec3 n = rock.normal;
	float sun = max(dot(n, uSunDir), 0.0) * uSunStrength * (1.0 - shadowAt(world, n) * uShadowStrength * 0.6);
	vec3 light = mix(uGroundAmbient, uSkyAmbient, n.y * 0.5 + 0.5) * rock.open + uSunColour * sun;
	vec3 colour = rock.colour * (1.0 - 0.34 * (1.0 - smoothstep(-0.4, 0.75, world.y)));
	colour = weathered(colour * light, n, view, light, 0.85);
	float splash = 1.0 - smoothstep(0.0, 0.22, abs(world.y + 0.35 + sin(uClock * 1.3 + world.x * 0.6) * 0.08));
	colour = mix(colour, vec3(0.86, 0.89, 0.90) * light, splash * 0.55);
	return fogged(colour, far, view);
}
`;

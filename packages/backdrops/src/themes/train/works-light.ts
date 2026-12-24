import { common, groundNoise, landLight } from "../../parts/climate/glsl";
import { shadowGlsl } from "../../parts/sun-shadows";
import { trainShadowMap } from "./shadows";

/** The light on what is turned and joined by hand along the line (../../parts/works). */
export const worksLight = /* glsl */ `
${common}
${groundNoise}
${shadowGlsl(trainShadowMap)}
${landLight}
`;

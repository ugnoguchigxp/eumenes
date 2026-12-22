import { smooth } from "../vector";
import type { CorrosionFeatures, CorrosionValues } from "./kinds";
import { corrosionField } from "./noise";

/**
 * Where barnacles gather: in colonies with bare places between them, thicker in hollows, thinner
 * on what faces up, where silt lies, and only under the water line where there is one. The shader
 * draws the small ones by it and the large ones are placed by it, so both keep to the same colonies:
 * the two below must stay the same.
 */
export const colonyGlsl = (waterline: boolean) => /* glsl */ `
/** 0 where one begins, 1 where it is thick, and beyond; 'rises': how fast, a metre, and which way. */
float corrosionColony(vec3 p, vec3 up, float above, float upward, float hollow, float age, out vec3 rises) {
	rises = vec3(0.0);
	float amount = uBarnacleAmount * smoothstep(0.15, 0.7, age) * (1.0 + 0.4 * hollow) * (1.0 - 0.35 * max(upward, 0.0));
	${
		waterline
			? `float drowned = clamp((-0.01 - above) / 0.19, 0.0, 1.0);
	rises = -up * 3.0 * amount * 6.0 * drowned * (1.0 - drowned) / 0.19;
	amount *= drowned * drowned * (3.0 - 2.0 * drowned);`
			: ""
	}
	if (amount <= 0.0) return -1.0;
	vec3 q = p / uBarnacleClusterScale;
	vec3 wide1; vec3 wide2; vec3 fine1; vec3 fine2;
	float found = 0.65 * corrosionFields(q, 21u, wide1, wide2).x + 0.35 * corrosionFields(q * 2.7, 22u, fine1, fine2).x;
	rises += (0.65 * wide1 + 0.35 * 2.7 * fine1) * 1.5 / (0.24 * uBarnacleClusterScale);
	return (0.5 + (found - 0.5) * 1.5 - 1.0 + 0.72 * min(amount, 1.0)) / 0.24;
}
`;

/** The same at a place `at` of the thing's own frame, `height` up in the world, in metres. */
export function colonyAt(
	at: readonly [number, number, number],
	height: number,
	upward: number,
	features: CorrosionFeatures,
	values: CorrosionValues,
) {
	const scale = values.globalScale;
	let amount =
		values.barnacleAmount *
		smooth(0.15, 0.7, values.weatheringAmount) *
		(1 - 0.35 * Math.max(upward, 0));
	if (features.waterline)
		amount *=
			1 - smooth(-0.2, -0.01, (height - values.waterlineHeight) / scale);
	if (amount <= 0) return 0;
	const wide = scale * values.barnacleClusterScale;
	const [x, y, z] = at.map((v) => v / wide) as [number, number, number];
	const found =
		0.65 * corrosionField(x, y, z, 21) +
		0.35 * corrosionField(x * 2.7, y * 2.7, z * 2.7, 22);
	const edge = 1 - 0.72 * Math.min(amount, 1);
	return smooth(edge, edge + 0.24, 0.5 + (found - 0.5) * 1.5);
}

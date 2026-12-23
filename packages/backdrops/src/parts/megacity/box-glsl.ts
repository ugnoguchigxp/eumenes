import { Kind, Sign } from "./kinds";

/** What the shaders of the boxes, the boards and the shops read of `boxVertex` besides `vWorld` (./light-glsl.ts). */
export const boxVaryings = /* glsl */ `
/** In the box, in metres: along it from its middle, up from its foot, and across it from its middle. */
varying vec3 vAt;
/** The face's way in the box, and in the world, bent as the box is. */
varying vec3 vNormal;
varying vec3 vFace;
varying vec4 vSize;
varying vec4 vTint;
varying vec4 vRoad;
varying vec3 vBend;
/** The picture element's own s and u. */
varying vec2 vPath;
`;

/** The box itself: p, in metres from the middle of its foot, and n, the way its face looks. */
const plainShape = /* glsl */ `
	vec3 p = position * aSize.xyz;
	vec3 n = normalize(normal / aSize.xyz);
`;
/** What moves once it stands: cloth hangs from its upper edge, and swings along the road, now more, now less. */
const swinging = /* glsl */ `
	if (abs(aSize.w - ${Kind.cloth}.0) < 0.5 || (abs(aSize.w - ${Kind.sign}.0) < 0.5 && aRoad.w > ${Sign.cloth - 0.5})) {
		float own = aRoad.x * 0.9 + aRoad.y * 1.7;
		float wind = 0.5 + 0.5 * sin(uClock * 0.31 + aRoad.x * 0.05);
		float low = (1.0 - position.y) * aSize.y;
		p.x += low * wind * (0.09 + 0.1 * sin(uClock * 1.5 + own) + 0.04 * sin(uClock * 3.7 + own * 2.3 + p.z * 3.0));
	}
`;

/**
 * Boxes and cylinders (./kinds.ts, `STRIDE`) put up along the road. With a bend, a box follows the
 * road's curve: its width is measured along its own line, and every line across it points to the
 * curve's middle, so houses in a bend meet without a gap and never lean into the road.
 */
export const boxVertexOf = ({
	declares = "",
	shape = plainShape,
	moves = "",
}: {
	/** What a town's own shapes need, and what makes `p` and `n` of `position` and `normal`. */
	declares?: string;
	shape?: string;
	moves?: string;
}) => /* glsl */ `
attribute vec4 aPlace;
attribute vec4 aSize;
attribute vec4 aTint;
attribute vec4 aRoad;
attribute vec3 aBend;
uniform float uClock;
varying vec3 vWorld;
${boxVaryings}
${declares}
void main() {
${shape}
	vAt = p;
	vNormal = n;
	vSize = aSize;
	vTint = aTint;
	vRoad = aRoad;
	vBend = aBend;
	p.y += aRoad.z * p.x;
${moves}
	float c = cos(aBend.z);
	float t = sin(aBend.z);
	p.xz = vec2(p.x * c - p.z * t, p.x * t + p.z * c);
	n.xz = vec2(n.x * c - n.z * t, n.x * t + n.z * c);
	vPath = aRoad.xy + p.xz;
	float k = aBend.x;
	if (abs(k) > 1e-5) {
		float along = p.x / max(1.0 - k * aRoad.y, 0.05);
		float turned = k * along;
		float u = aRoad.y + p.z;
		c = cos(turned);
		t = sin(turned);
		p.x = t / k - u * t;
		p.z = (1.0 - c) / k + u * c - aRoad.y;
		n.xz = vec2(n.x * c - n.z * t, n.x * t + n.z * c);
		vPath.x = aRoad.x + along;
	}
	c = cos(aPlace.w);
	t = sin(aPlace.w);
	vec3 at = vec3(p.x * c - p.z * t, p.y, p.x * t + p.z * c) + aPlace.xyz;
	vFace = vec3(n.x * c - n.z * t, n.y, n.x * t + n.z * c);
	vWorld = (modelMatrix * vec4(at, 1.0)).xyz;
	gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
`;

export const boxVertex = boxVertexOf({ moves: swinging });

/** Only that it is there, for the sun's map of shadows. */
export const casterFragment = /* glsl */ `
void main() {
	gl_FragColor = vec4(1.0);
}
`;

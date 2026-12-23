import { LOOP } from "./kinds";
import { streetLight } from "./light-glsl";

/**
 * What ties a thing to the ground it stands on: the dark close round its foot (`position.z` 0), and
 * in the wet its image, which lies on the ground from its foot towards the eye (`position.z` 1).
 */
export const feetVertex = /* glsl */ `
/** Its middle on the ground and its turn; how wide, deep and high it is, and its s. */
attribute vec4 aPlace;
attribute vec4 aSize;
/** What it looks like from afar. */
attribute vec3 aTint;
uniform highp sampler2D uSection;
varying vec3 vWorld;
varying vec3 vAt;
varying vec3 vTint;
/** s and u, but for the u of the foot itself. */
varying vec2 vRoad;
vec4 row(float s, int at) {
	return texelFetch(uSection, ivec2(int(mod(s, ${LOOP}.0)), at), 0);
}
void main() {
	vec3 foot = (modelMatrix * vec4(aPlace.xyz, 1.0)).xyz;
	vec2 off;
	if (position.z < 0.5) {
		vec2 p = position.xy * (aSize.xy + 0.5);
		float c = cos(aPlace.w);
		float t = sin(aPlace.w);
		off = vec2(p.x * c + p.y * t, p.y * c - p.x * t);
	} else {
		vec2 to = cameraPosition.xz - foot.xz;
		float dist = length(to);
		to /= dist;
		float high = max(cameraPosition.y - foot.y, 0.3);
		float share = (position.y + 0.5) * aSize.z / (high + aSize.z);
		vec2 front = vec2(sin(aPlace.w), cos(aPlace.w));
		float wide = mix(aSize.y, aSize.x, abs(dot(front, to))) * (1.0 - share);
		off = to * dist * share + vec2(-to.y, to.x) * position.x * wide;
	}
	vAt = position + vec3(0.5, 0.5, 0.0);
	vTint = aTint;
	float heading = row(floor(aSize.w), 2).x;
	vec2 on = vec2(cos(heading), sin(heading));
	float s = aSize.w + dot(off, on);
	float i = floor(s);
	vRoad = vec2(s, dot(off, vec2(-on.y, on.x)));
	// (Beside a bridge it lies on the bank, lower than the road.)
	float level = mix(row(i, 0).z, row(i + 1.0, 0).z, s - i);
	if (level - foot.y > 0.5) level = foot.y;
	vWorld = vec3(foot.x + off.x, level + 0.015, foot.z + off.y);
	gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
`;

/** Laid over the ground: its colour, and how much of the ground it hides. */
export const feetFragment = /* glsl */ `
${streetLight}
varying vec3 vAt;
varying vec3 vTint;
varying vec2 vRoad;
void main() {
	float dist = length(cameraPosition - vWorld);
	float shown = smoothstep(58.0, 40.0, dist);
	vec2 edge = min(vAt.xy, 1.0 - vAt.xy);
	if (vAt.z < 0.5) {
		float there = smoothstep(0.0, 0.32, edge.x) * smoothstep(0.0, 0.32, edge.y);
		gl_FragColor = vec4(vec3(0.0), 0.62 * there * shown);
		return;
	}
	indoors = indoorsAt(vRoad.x, 0.0);
	float film = max(smoothstep(0.0, 0.55, uWet) * (1.0 - 0.85 * coverAt(vRoad.x).x), 0.6 * indoors);
	float crumb = texture2D(uGrime, vRoad * 0.6).g;
	float there = smoothstep(0.0, 0.22, edge.x) * smoothstep(1.0, 0.25, vAt.y) * film * (0.55 + 0.45 * smoothstep(0.3, 0.7, crumb));
	there *= 0.62 * shown;
	gl_FragColor = vec4(hazed(vTint * mix(0.35, 1.0, lampsOn()), dist) * there, there);
}
`;

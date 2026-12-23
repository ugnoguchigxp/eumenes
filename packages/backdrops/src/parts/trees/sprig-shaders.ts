import { common } from "../climate/glsl";
import { close } from "./nearness";
import { closeGlsl, num, sprayColourFn, treeVert } from "./shaders";

/**
 * A solid sprig in the place of a card (./close.ts): it stands, sways and is lit as the card is. All of it is
 * solid: each flower or leaf is there or not, and no pixel is let through. Its petals are but a few pixels
 * wide, so the light is worked out at their corners and not again for every sample of a pixel.
 */
export const sprigVertex = /* glsl */ `
${common}
${treeVert}
${closeGlsl}
${sprayColourFn}
// Light, when it falls, at which distance it changes its form, wood (./sprig-forms.ts).
attribute vec4 aBit;
// The card's branch and seed; its two sides, with its light and when it falls; its way out of the crown, and its size.
attribute vec4 aFoot;
attribute vec4 aAlong;
attribute vec4 aRight;
attribute vec4 aOut;
uniform vec2 uCloseForms;
varying vec3 vColour;
void main() {
	vec4 tree = aTree;
	vec4 look = aLook;
	vec4 phase = spRow(look.w, 0);
	float far = closeTo(aFoot.xyz, tree, look);
	bool seen = withinReach(far, aFoot.w) > ${num(close.comes)} * aBit.z;
	// (LEVEL 0 is the finest form: ./nearness.ts.)
	float formed = far + ${num(close.swap)} * aBit.z;
	#if LEVEL > 0
	seen = seen && formed >= uCloseForms[LEVEL - 1];
	#endif
	#if LEVEL < 2
	seen = seen && formed < uCloseForms[LEVEL];
	#endif
	float due = aRight.w * 0.58 + aBit.y * 0.42;
	#ifdef FLOWER
	float bare = 0.0;
	float turned = -1.0;
	#else
	float apart = (own(look.y + 0.37) - 0.5) * 1.1;
	float bare = phase.x + apart * phase.x * (1.0 - phase.x);
	float turned = phase.y + apart * phase.y * (1.0 - phase.y);
	// The leaf is down, or not out yet; the twigs go with the last of them, as on the card.
	seen = seen && (aBit.w > 0.5 && aBit.y > 0.999 ? bare < 0.8 : due > mix(-0.015, 1.015, bare));
	#endif
	if (!seen) {
		gl_Position = vec4(0.0, 0.0, -2.0, 1.0);
		return;
	}
	vec3 face = cross(aRight.xyz, aAlong.xyz);
	mat3 turn = mat3(aRight.xyz, aAlong.xyz, face);
	vec3 off = turn * position;
	vec4 seat = spRow(look.w, 11);
	vec3 n = normalize(aOut.xyz * 0.62 + off * 0.68 + vec3(0.0, seat.w, 0.0));
	vec3 p = aFoot.xyz + (aAlong.xyz * seat.x + off) * aOut.w;
	float along = position.y + seat.x;
	p.y -= seat.y * along * along * aOut.w;
	p += n * sin(uClock * 3.3 + aFoot.w * 40.0 + look.y) * 0.02 * (position.y + 0.5);
	p += swaying(aFoot.xyz, look.y);
	n = normalize(n + turn * normal * 0.8);
	vec3 st;
	p = rotY(varyPoint(p, look.y, st), look.x);
	vec4 world = modelMatrix * vec4(p * tree.w + tree.xyz, 1.0);
	n = rotY(normalize(vec3(n.x / st.x, n.y, n.z / st.y)), look.x);
	vec3 toEye = cameraPosition - world.xyz;
	float dist = length(toEye);
	vec3 view = toEye / max(dist, 0.001);
	float lit = mix(pow(aAlong.w, 0.7), 1.0, 0.55 * bare);
	vec4 pic = vec4(aBit.xyw, 1.0 - aBit.w);
	vec3 colour = sprayColour(pic, due, n, view, dist, lit, vec4(turned, own(look.y), look.z, look.w));
	vColour = fogged(colour, dist, view);
	gl_Position = projectionMatrix * viewMatrix * world;
}
`;

export const sprigFragment = /* glsl */ `
varying vec3 vColour;
void main() {
	gl_FragColor = vec4(vColour, 1.0);
}
`;

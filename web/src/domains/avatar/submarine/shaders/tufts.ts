import { seaGlsl } from "../optics/glsl";
import { LAMPS } from "../optics/lamps";
import { shaftsGlsl } from "../optics/shafts";

/**
 * The cards of the soft growth (../growth/cards.ts has what a corner holds): swayed by the swell,
 * a kelp lying over along the surface, and cut to the shape of the pictures on them. There are very
 * many and they lie over one another, so their light is worked out at their corners, and they are
 * in no shadow.
 */
export const tuftShaders = {
	vertex: /* glsl */ `
${seaGlsl}
uniform float uVeil;
uniform vec2 uSilhouette;
/** 1: aCard's reaches are metres; 0: shares of the tuft's size. */
uniform float uMetres;
/** 1 for those that lie on the floor. */
uniform float uFlat;
/** Metres from the eye between which a tuft sinks into the floor, too far off to be seen. */
uniform vec2 uSinking;
/** How far it bends: metres for each metre of height, about. */
uniform float uBends;
/** The two colours a form's tufts have. */
uniform vec3 uColours[2];
attribute vec4 aCard;
/** Its foot, and its size. */
attribute vec4 aAt;
/** Its turn, its picture's layer, which of its colours, and where it is in its sway. */
attribute vec4 aLook;
varying vec3 vPicture;
varying float vFar;
varying vec3 vOffset;
varying vec3 vColour;
/** What its colour is multiplied by; the water's own light before it, without and per shaft. */
varying vec3 vLight;
varying vec3 vWater;
varying vec3 vShafts;
void main() {
	float kept = 1.0 - smoothstep(uSinking.x, uSinking.y, distance(aAt.xyz, uEye));
	float k = mix(aAt.w, 1.0, uMetres);
	float angle = aCard.z + aLook.x;
	vec3 out_ = vec3(cos(angle), 0.0, sin(angle));
	float height = position.y * aAt.w;
	vec3 world = aAt.xyz + (vec3(0.0, height + aCard.y * k + 0.03 * uFlat, 0.0) + out_ * aCard.x * k) * kept;
	// The swell takes the tops farther, and they follow later.
	float bend = uBends * height * height / (1.0 + 0.25 * height);
	float phase = uTime * 0.8 + aLook.w - height * 0.35;
	world.xz += bend * vec2(sin(phase + aAt.x * 0.21), 0.6 * cos(phase * 0.77 + aAt.z * 0.17)) * kept;
	vec3 n = uFlat > 0.5 ? vec3(0.0, 1.0, 0.0) : vec3(-out_.z, 0.0, out_.x);
	// What would stand out of the water lies along its surface with the stream, leaf over leaf.
	float over = world.y + 0.3;
	if (over > 0.0) {
		world.xz += vec2(0.8, 0.6) * over;
		world.y = -0.3 - 0.3 * fract(angle * 0.37 + position.y * 7.0);
		n = vec3(0.0, 1.0, 0.0);
	}
	vec3 off = world - uEye;
	float far = length(off);
	vec3 way = off / max(far, 1e-3);
	float direct = exp(-uVeil * max(-world.y, 0.0) / uSunWater.y);
	float web = max(1.0 + (causticAt(world) - 1.0) * 1.7 * sqrt(direct), 0.12);
	vec3 sun = uSunLight * exp(clamp(uSinks * (world.y - uEye.y), vec3(-60.0), vec3(2.5)));
	// Leaves stand every way; the light through them shows most against the sun.
	float face = mix(abs(dot(n, uSunWater)), uSunWater.y, 0.45);
	float through = aCard.w * (1.0 + max(dot(way, uSunWater), 0.0));
	// Low down among the others it is darker.
	float open = mix(0.45, 1.0, max(smoothstep(0.0, 0.7, position.y), uFlat));
	vec3 light = sun * (face * web * 0.75 + 0.2 + through * 0.6 * web) * open
		* (1.0 - 0.6 * smoothstep(uSilhouette.x, uSilhouette.y, far)) * exp(-uSees * far);
	if (uLamps > 0.02)
		for (int i = 0; i < ${LAMPS}; i++) {
			if (uLampColour[i].g <= 0.0) continue;
			vec3 to;
			float r;
			vec3 lamp = lampLight(i, world, far, to, r);
			light += lamp * (0.35 + 0.65 * abs(dot(n, to))) * open;
		}
	for (int i = 0; i < 4; i++) {
		vec4 l = uLights[i];
		if (l.w <= 0.0) continue;
		float r = length(l.xyz - world);
		light += uLightColours[i] * pow(max(0.0, 1.0 - r / l.w), 1.5) * 0.6 * glowLeft(r + far);
	}
	vLight = light;
	vColour = uColours[int(aLook.z + 0.5)];
	vWater = waterLight(way, far, 0.0);
	vShafts = waterLight(way, far, 1.0) - vWater;
	vPicture = vec3(position.x, position.z, aLook.y);
	vFar = far;
	vOffset = off;
	gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`,
	fragment: /* glsl */ `
${seaGlsl}
${shaftsGlsl}
uniform highp sampler2DArray uPictures;
varying vec3 vPicture;
varying float vFar;
varying vec3 vOffset;
varying vec3 vColour;
varying vec3 vLight;
varying vec3 vWater;
varying vec3 vShafts;
void main() {
	if (uBreach > 0.5 && aboveLine(vOffset) > 0.0) discard;
	// (The picture holds each value times its cover.)
	vec4 picture = texture(uPictures, vPicture);
	// The smaller copies of a picture cover less of what is thin in it: made up for by how small
	// the one read is, and the edge drawn over one pixel.
	vec2 texels = vPicture.xy * vec2(textureSize(uPictures, 0).xy);
	vec2 dx = dFdx(texels);
	vec2 dy = dFdy(texels);
	float level = max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy))));
	float held = picture.a * (1.0 + level * 0.25);
	float cover = clamp((held - 0.5) / max(fwidth(held), 0.05) + 0.5, 0.0, 1.0);
	if (cover <= 0.0) discard;
	vec3 albedo = fromScreen(picture.rgb / max(picture.a, 1e-3) * vColour);
	vec3 way = normalize(vOffset);
	gl_FragColor = vec4(seaOut(albedo * vLight + vWater + vShafts * shaftAt(vFar) + beamAt(way, vFar)), cover);
}
`,
};

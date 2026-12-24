import { common } from "../climate/glsl";
import { shadowGlsl, type ShadowMap } from "../sun-shadows";
import { standing } from "./glsl";
import { designs, SHEET } from "./sign-sheet";
import { schemes, Sign } from "./signs";
import { Kind } from "./writer";

/**
 * The signs' own paint (./signs.ts): a design of the sheet in a scheme's colours, lit by day like
 * all else and at night from within or by lamps above. `BOARDS` are solid; without it, what lies
 * thin over a wall: letters by themselves, marks on panes, and the light a sign throws.
 */

/** Where each design is on the sheet as a texture: its lower left corner and its upper right one. */
export const designRects = designs.map(([x, y, w, h]) => [
	x / SHEET[0],
	1 - (y + h) / SHEET[1],
	(x + w) / SHEET[0],
	1 - y / SHEET[1],
]);

export const signVertex = /* glsl */ `
${standing}
uniform vec4 uDesigns[${designs.length}];
uniform vec3 uAccents[${schemes.length}];
uniform vec3 uTints[${schemes.length}];
varying vec3 vNormal;
varying vec3 vWorld;
/** Where on the painted face, 0 to 1, and how large that is in metres. */
varying vec2 vAt;
varying vec2 vFace;
varying float vPainted;
varying vec3 vGround;
varying vec3 vAccent;
varying vec3 vTint;
varying vec4 vDesign;
varying vec3 vOwn;
varying vec4 vGrid;
varying float vShift;
void main() {
	vec3 n = normal;
	vec3 own;
	vec4 world = place(n, own);
	vNormal = n;
	vWorld = world.xyz;
	vOwn = own;
	// The two broad sides carry the design, neither of them the wrong way round.
	bool deep = aSize.z > aSize.x;
	vPainted = deep ? abs(normal.x) : abs(normal.z);
	vAt = vec2(0.5 + (deep ? -normal.x * position.z : normal.z * position.x), position.y);
	vFace = vec2(deep ? aSize.z : aSize.x, aSize.y);
	vGround = aLook.rgb;
	vShift = aLook.w;
	vGrid = aGrid;
	bool thrown = aSize.w > ${Kind.glow}.0 - 0.5;
	int scheme = thrown ? 0 : int(aGrid.y + 0.5);
	vAccent = uAccents[scheme];
	vTint = uTints[scheme];
	vDesign = uDesigns[thrown ? 0 : int(aGrid.x + 0.5)];
	if (thrown) vPainted = normal.z > 0.5 ? 2.0 : 0.0;
	gl_Position = projectionMatrix * viewMatrix * world;
}
`;

export const signFragment = (shadow: ShadowMap) => /* glsl */ `
${common}
uniform sampler2D uSigns;
varying vec3 vNormal;
varying vec3 vWorld;
varying vec2 vAt;
varying vec2 vFace;
varying float vPainted;
varying vec3 vGround;
varying vec3 vAccent;
varying vec3 vTint;
varying vec4 vDesign;
varying vec3 vOwn;
varying vec4 vGrid;
varying float vShift;
${shadowGlsl(shadow)}
const vec3 LUMA = vec3(0.3, 0.59, 0.11);
void main() {
	vec3 n = normalize(vNormal);
	vec3 toEye = cameraPosition - vWorld;
	float dist = length(toEye);
	vec3 view = toEye / dist;
	// Signs come on with the street's lamps.
	float evening = smoothstep(0.12, 0.6, uNight);
#ifndef BOARDS
	if (vPainted > 1.5) {
		// How far from the rectangle of light, and less towards this patch's own edge.
		vec2 off = max(abs(vOwn.xy - vec2(vShift, vGrid.z)) - vGrid.xy, 0.0);
		float left = clamp(1.0 - length(off) / vGrid.w, 0.0, 1.0);
		float air = exp(-pow(dist / uFogDistance, 1.15));
		gl_FragColor = vec4(vGround * (left * left * left * 0.42 * evening * air), 0.0);
		return;
	}
	if (vPainted < 0.5) discard;
#endif
	float sun = max(dot(n, uSunDir), 0.0) * uSunStrength * (1.0 - 0.9 * shadowAt(vWorld, n) * uShadowStrength);
	vec3 light = mix(uGroundAmbient, uSkyAmbient, n.y * 0.5 + 0.5) + uSunColour * sun;
	float bits = floor(vGrid.w + 0.5);
	vec2 at = mod(bits, 2.0) > 0.5 ? vec2(1.0 - vAt.x, vAt.y) : vAt;
	vec2 uv = mix(vDesign.xy, vDesign.zw, at);
	// Not over the design's edge into the next one, however small it is drawn.
	vec2 reach = min(fwidth(uv) * 0.6, (vDesign.zw - vDesign.xy) * 0.45);
	vec3 drawn = texture2D(uSigns, clamp(uv, vDesign.xy + reach, vDesign.zw - reach)).rgb;
	float lamp = floor(vGrid.z + 0.5);
	float cloth = mod(floor(bits / ${Sign.cloth}.0), 2.0);

#ifndef BOARDS
	// By itself on a wall or a pane, all of it in one colour.
	vec3 bare = bits > ${Sign.pale}.0 - 0.5 ? vGround : vAccent * 0.66;
	float there = max(drawn.r, drawn.g);
	if (there < 0.02) discard;
	bare = mix(bare * light, bare * 0.95, evening * step(lamp, 0.5));
	gl_FragColor = vec4(fogged(bare, dist, view) * there, there);
	return;
#endif
	vec3 pale = mix(vec3(0.90, 0.88, 0.82), vec3(0.97), step(0.6, dot(vGround, LUMA)));
	vec3 under = drawn.b < 0.5 ? mix(vGround, vTint, drawn.b * 2.0) : mix(vTint, pale, drawn.b * 2.0 - 1.0);
	under = mix(under, vAccent, drawn.g);
	vec3 ink = mix(vec3(0.90, 0.87, 0.79), mix(vec3(0.14, 0.15, 0.17), vAccent, 0.18), step(0.5, dot(under, LUMA)));
	vec3 paint = mix(under, ink, drawn.r * 0.95);
	vec2 metres = vAt * vFace;
	float rim = min(min(metres.x, vFace.x - metres.x), min(metres.y, vFace.y - metres.y));
	float px = max(fwidth(metres.x), fwidth(metres.y));
	float frame = 1.0 - (1.0 - cloth) * smoothstep(0.045 - px * 0.5, 0.045 + px * 0.5, rim) * step(0.5, vPainted);
	frame *= 1.0 - cloth;
	// Cloth falls in soft folds.
	light *= 1.0 - cloth * 0.12 * (0.5 + 0.5 * sin(vAt.x * 19.0 + vAt.y * 5.0));
	vec3 day = paint * light;
	day = mix(day, skyAt(reflect(-view, n)), (1.0 - cloth) * (0.03 + 0.3 * pow(1.0 - max(dot(view, n), 0.0), 4.0)));
	vec2 middle = abs(vAt - 0.5) * 2.0;
	vec3 within = paint * 0.93 * (1.0 - 0.25 * smoothstep(0.15, 1.0, max(middle.x, middle.y)));
	vec3 above = paint * (light + vec3(0.86, 0.80, 0.69) * mix(0.16, 0.92, vAt.y * vAt.y));
	vec3 night = lamp < 0.5 ? within : lamp < 1.5 ? above : day;
	vec3 colour = mix(day, night, evening * (1.0 - cloth));
	colour = mix(colour, vec3(0.33, 0.34, 0.36) * light, frame);
	colour = weathered(colour, n, view, light, 1.0);
	gl_FragColor = vec4(fogged(colour, dist, view), 1.0);
}
`;

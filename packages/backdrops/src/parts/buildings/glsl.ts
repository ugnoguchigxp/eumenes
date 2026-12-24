import { shadowGlsl, type ShadowMap } from "../sun-shadows";
import { common } from "../climate/glsl";
import { metalGlsl } from "./metal-glsl";

/** Where a corner of a box, roof or cylinder comes to be: `place` for its light and its shadow alike. */
export const standing = /* glsl */ `
attribute vec4 aAt;
attribute vec4 aSize;
attribute vec4 aLook;
attribute vec4 aGrid;
attribute vec2 aTurn;
uniform float uNight;
/** Turned about y with its building. */
vec3 turnedBy(vec3 v, vec2 turn) {
	return vec3(v.x * turn.x + v.z * turn.y, v.y, v.z * turn.x - v.x * turn.y);
}
/** From the unit shape to the world, n with it; own: its place on the shape itself, in metres. */
vec4 place(inout vec3 n, out vec3 own) {
	vec3 p = position;
#ifdef PRISM
	// A quarter turn about y lays the ridge across; a turn, unlike a swap, keeps the faces outward.
	if (aAt.w > 0.5) { p = vec3(p.z, p.y, -p.x); n = vec3(n.z, n.y, -n.x); }
	// A saw's tooth: the ridge over one side, which stands upright.
	if (aAt.w > 1.5) {
		float over = aAt.w > 2.5 ? -0.5 : 0.5;
		p.x += over * p.y;
		n.y -= over * n.x;
	}
	float turn = 0.0;
#else
	float turn = aAt.w;
#endif
	own = p * aSize.xyz;
	// A lamp out in the open is seen by its light: by day there is little of it.
	if (aSize.w > 10.5) own *= mix(0.45, 1.0, uNight);
	n = normalize(n / aSize.xyz);
	float c = cos(turn);
	float s = sin(turn);
	vec3 local = vec3(own.x * c - own.y * s, own.x * s + own.y * c, own.z);
	n.xy = vec2(n.x * c - n.y * s, n.x * s + n.y * c);
	n = turnedBy(n, aTurn);
	return modelMatrix * vec4(turnedBy(local, aTurn) + aAt.xyz, 1.0);
}
`;

/** Boxes, roof prisms and cylinders, each placed, sized and coloured by its own numbers (./writer.ts). */
export const buildingVertex = /* glsl */ `
${standing}
varying vec3 vLocal;
varying vec3 vNormal;
varying vec3 vWorld;
varying vec4 vSize;
varying vec4 vLook;
varying vec4 vGrid;
varying vec2 vTurn;
void main() {
	vec3 n = normal;
	vec4 world = place(n, vLocal);
	vNormal = n;
	vWorld = world.xyz;
	vSize = aSize;
	vLook = aLook;
	vGrid = aGrid;
	vTurn = aTurn;
	gl_Position = projectionMatrix * viewMatrix * world;
}
`;

/** The same for the sun's shadows (../sun-shadows.ts): lamps, fences, frames and clear glass cast none. */
export const buildingShadowVertex = /* glsl */ `
${standing}
void main() {
	float kind = floor(aSize.w + 0.5);
	float clear = mod(floor(floor(aGrid.w + 0.5) / 32.0), 2.0);
	if (kind == 3.0 || kind == 7.0 || kind > 9.5 || (kind == 5.0 && clear > 0.5)) {
		gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
		return;
	}
	vec3 n = normal;
	vec3 own;
	gl_Position = projectionMatrix * viewMatrix * place(n, own);
}
`;
export const buildingShadowFragment = /* glsl */ `
void main() {
	gl_FragColor = vec4(1.0);
}
`;

/** Value noise over a plane, 0 to 1. Needs `hash` (../climate/glsl.ts). */
export const solidNoiseGlsl = /* glsl */ `
float solidNoise(vec2 p) {
	vec2 i = floor(p);
	vec2 f = p - i;
	f = f * f * (3.0 - 2.0 * f);
	float a = hash(vec3(i, 2.0));
	float b = hash(vec3(i + vec2(1.0, 0.0), 2.0));
	float c = hash(vec3(i + vec2(0.0, 1.0), 2.0));
	float d = hash(vec3(i + vec2(1.0, 1.0), 2.0));
	return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
`;

/**
 * What a theme adds of its own, as GLSL with the uniforms it needs: `sheltered`, what its roofs and
 * lamps do to the sun and to the light from all round; `surfaced`, what it lays on a plain surface.
 * `theme`: whether the surface has the flag `Wall.theme`; own: the place on the box itself, in metres.
 */
export type Surroundings = string;
export const openAir: Surroundings = /* glsl */ `
void sheltered(bool theme, vec3 world, vec3 n, vec3 own, inout float sun, inout vec3 ambient) {}
void surfaced(bool theme, vec3 world, vec3 n, vec3 base, inout vec3 colour) {}
`;

const facade = /* glsl */ `
/** From the building's own way round to the world's, and back. */
vec3 toWorld(vec3 v) {
	return vec3(v.x * vTurn.x + v.z * vTurn.y, v.y, v.z * vTurn.x - v.x * vTurn.y);
}
vec3 toOwn(vec3 v) {
	return vec3(v.x * vTurn.x - v.z * vTurn.y, v.y, v.z * vTurn.x + v.x * vTurn.y);
}
/** A pane's edges: 1 inside [lo, hi], softened by a pixel's width. */
vec2 inside(vec2 f, vec2 lo, vec2 hi, vec2 fw) {
	return smoothstep(lo - fw, lo + fw, f) * (1.0 - smoothstep(hi - fw, hi + fw, f));
}
float bit(float flags, float value) {
	return mod(floor(flags / value), 2.0);
}
/** What glass mirrors along r: the sky above, the buildings across the street below it. */
vec3 mirrored(vec3 r, float seed) {
	vec3 sky = skyAt(r);
	float skyline = 0.06 + 0.26 * hash(vec3(floor(r.x * 7.0 + seed), 1.0, 3.0));
	vec3 town = mix(uGroundAmbient, uFog, 0.4) * 0.72;
	return mix(town, sky, smoothstep(skyline - 0.02, skyline + 0.02, r.y));
}
/** A lit room: warm, white or cool, bright or dim. */
vec3 room(vec2 cell, float seed) {
	float tone = hash(vec3(cell, seed + 21.0));
	vec3 colour = tone < 0.55 ? vec3(0.88, 0.72, 0.50) : tone < 0.82 ? vec3(0.86, 0.82, 0.72) : vec3(0.70, 0.78, 0.84);
	return colour * (0.48 + 0.52 * hash(vec3(cell.yx, seed + 22.0)));
}
/** Analytical ray-box interior mapping with 4 distinct room archetypes to avoid copy-paste look. */
vec3 interiorRoom(vec2 p, vec3 view, vec3 n, vec2 cell, float seed, float on, float homes) {
	vec3 upRef = abs(n.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
	vec3 tx = normalize(cross(upRef, n));
	vec3 ty = normalize(cross(n, tx));
	vec3 rd = vec3(dot(-view, tx), dot(-view, ty), max(dot(view, n), 0.14));
	float archetype = hash(vec3(cell, seed + 67.0));
	float depth = 0.6 + 0.5 * hash(vec3(cell, seed + 61.0));
	vec2 ro = clamp(p, 0.01, 0.99);
	float tX = rd.x > 0.001 ? (1.0 - ro.x) / rd.x : rd.x < -0.001 ? -ro.x / rd.x : 1e4;
	float tY = rd.y > 0.001 ? (1.0 - ro.y) / rd.y : rd.y < -0.001 ? -ro.y / rd.y : 1e4;
	float tZ = depth / rd.z;
	float tHit = min(min(tX, tY), tZ);
	vec3 hit = vec3(ro, 0.0) + rd * tHit;
	float ao = mix(0.60, 1.0, exp(-tHit * 0.55));
	float edgeDist = min(min(hit.x, 1.0 - hit.x), min(hit.y, 1.0 - hit.y));
	ao *= mix(0.72, 1.0, smoothstep(0.0, 0.2, edgeDist));
	vec3 litCol = room(cell, seed);
	vec3 unlitCol = vec3(0.08, 0.09, 0.115) * (0.78 + 0.44 * hash(vec3(cell, seed + 40.0))) + uSkyAmbient * 0.12;
	vec3 wallBase = mix(unlitCol, litCol * 1.05, on);
	vec3 surf = wallBase;
	if (tY <= tX && tY <= tZ) {
		if (rd.y > 0.0) {
			float lamp = 0.0;
			if (homes < 0.5 && archetype < 0.65) {
				// Office: twin fluorescent strips or recessed grid.
				float row = 1.0 - smoothstep(0.06, 0.14, abs(fract(hit.x * 2.0 + 0.25) - 0.5));
				float along = step(0.18, hit.z / depth) * step(hit.z / depth, 0.86);
				lamp = row * along;
			} else if (archetype < 0.72) {
				// Living room: soft round ceiling light or warm pendant.
				float dist = length((hit.xz - vec2(0.5, depth * 0.45)) * vec2(1.0, 1.2));
				lamp = 1.0 - smoothstep(0.10, 0.24, dist);
			}
			surf = mix(wallBase * 0.78, mix(litCol, vec3(1.0, 0.96, 0.88), 0.5) * 1.32, lamp * on);
		} else {
			surf = wallBase * 0.48;
		}
	} else if (tZ <= tX) {
		if (archetype < 0.28) {
			// Warm living room: subtle sofa band and faint TV/indirect glow.
			float sofa = step(hit.y, 0.30) * step(0.12, hit.x) * step(hit.x, 0.88);
			float tv = step(0.32, hit.y) * step(hit.y, 0.62) * step(0.3, hit.x) * step(hit.x, 0.68);
			vec3 tvGlow = mix(wallBase * 0.55, vec3(0.55, 0.68, 0.86) * 0.72, on * homes * 0.75);
			surf = mix(wallBase * (1.0 - 0.3 * sofa), tvGlow, tv * step(0.45, hash(vec3(cell, seed + 64.0))));
		} else if (archetype < 0.58) {
			// Study / bookshelf / office cabinet silhouettes.
			float shelfH = mix(0.28, 0.76, hash(vec3(cell, seed + 63.0)));
			float books = step(hit.y, shelfH) * step(0.18, hit.x) * step(hit.x, 0.82) * step(0.15, fract(hit.x * 5.0 + archetype));
			float div = step(0.88, fract(hit.y * 4.0));
			surf = wallBase * (1.0 - books * mix(0.34, 0.16, div));
		} else if (archetype < 0.82) {
			// Diffused wall wash / open corridor with far door or picture frame.
			float frame = step(0.46, hit.y) * step(hit.y, 0.76) * step(0.34, hit.x) * step(hit.x, 0.66);
			float door = step(hit.y, 0.66) * step(0.66, hit.x) * step(hit.x, 0.9);
			surf = wallBase * (0.86 - 0.22 * frame - 0.26 * door);
		} else {
			// Office partition screens with soft upper gradient.
			float part = step(hit.y, 0.42) * step(0.1, fract(hit.x * 2.5));
			surf = mix(wallBase * 0.72, wallBase * 1.12, smoothstep(0.2, 0.9, hit.y)) * (1.0 - 0.25 * part);
		}
	} else {
		float trim = step(hit.y, 0.08);
		surf = wallBase * (0.72 + 0.18 * hit.y - 0.14 * trim);
	}
	return surf * ao * mix(1.0, 1.16, on);
}
/** A side wall in the narrow gap between two buildings: light only near its front corner. */
float side_shade(float fromFront, float kind) {
	float open = kind == 2.0 ? 0.75 : 0.5;
	return mix(open, 1.0, exp(-fromFront / 3.5));
}
/**
 * An open corridor's wall, one home to a cell: its door, a small window with bars, the meters
 * between them, and the lamp on the ceiling that lights them all at night.
 */
vec3 corridorWall(vec3 wall, vec3 light, vec2 f, vec2 cell, vec2 fw, float seed, float detail) {
	vec2 door = inside(f, vec2(0.12, 0.0), vec2(0.30, 0.70), fw);
	vec2 window = inside(f, vec2(0.55, 0.36), vec2(0.82, 0.70), fw);
	vec2 meters = inside(f, vec2(0.38, 0.10), vec2(0.47, 0.66), fw);
	float bars = 0.72 + 0.28 * step(0.45, fract(f.x * 46.0));
	vec3 leaf = mix(vec3(0.34, 0.37, 0.40), vec3(0.42, 0.33, 0.28), step(0.5, hash(vec3(seed, 3.0, 9.0))));
	float on = step(hash(vec3(cell, seed + 7.0)), vGrid.z * uNight * uLit);
	// The slab above keeps the sky off: the wall darkens towards the ceiling by day.
	vec3 colour = wall * mix(0.92, 0.58, f.y);
	vec3 pane = mix(vec3(0.42, 0.45, 0.47) * light, room(cell, seed), on) * mix(0.86, bars, detail);
	colour = mix(colour, leaf * light * 0.8, door.x * door.y * detail);
	colour = mix(colour, vec3(0.58, 0.59, 0.58) * light * 0.66, meters.x * meters.y * detail);
	colour = mix(colour, pane, mix(0.09, window.x * window.y, detail));
	vec2 lamp = vec2(f.x - 0.42, (f.y - 0.9) * 0.6);
	float pool = exp(-dot(lamp, lamp) * 9.0);
	vec3 white = vec3(0.90, 0.87, 0.78);
	colour += (wall / max(light, vec3(0.05))) * white * pool * 0.72 * uNight;
	return mix(colour, white, uNight * (1.0 - smoothstep(0.03, 0.05, length(lamp * vec2(1.0, 2.2)))) * detail);
}
void main() {
	vec3 n = normalize(vNormal);
	// Which face it is, the building tells by its own way round; the light, by the world's.
	vec3 own = toOwn(n);
	vec3 base = vLook.rgb;
	// Instance values arrive interpolated, a hair off; the hash would turn that into stripes.
	float kind = floor(vSize.w + 0.5);
	float seed = floor(vLook.w + 0.5);
	float flags = floor(vGrid.w + 0.5);
	vec3 toEye = cameraPosition - vWorld;
	float distance = length(toEye);
	vec3 view = toEye / distance;
#ifdef CYLINDER
	float across = atan(vLocal.x / vSize.x, vLocal.z / vSize.z) * 0.5 * vSize.x;
	bool side = false;
	float edge = 1e3;
	float face = 0.0;
	float fromFront = 0.0;
#else
	bool side = abs(own.x) > 0.5;
	float across = side ? vLocal.z : vLocal.x;
	float edge = 0.5 * (side ? vSize.z : vSize.x) - abs(across);
	float face = own.x > 0.5 ? 1.0 : own.x < -0.5 ? 2.0 : own.z > 0.5 ? 3.0 : 4.0;
	float fromFront = side ? 0.5 * vSize.z - vLocal.z : 0.0;
#endif
	vec2 cellAt = vec2(across / max(vGrid.y, 0.1), vLocal.y / max(vGrid.x, 0.1));
	vec2 fw = max(fwidth(cellAt), vec2(1e-4));
	vec2 metres = vec2(across, vLocal.y);
	vec2 fm = max(fwidth(metres), vec2(1e-4));
	float detail = 1.0 - smoothstep(0.3, 0.75, max(fw.x, fw.y));
	vec2 cell = floor(cellAt);
	vec2 f = fract(cellAt);

	if (kind == 3.0) {
		gl_FragColor = vec4(fogged(base, distance * 0.6, view), 1.0);
		return;
	}
	if (kind == 11.0) {
		vec3 lens = mix(uSkyAmbient * vec3(0.5, 0.51, 0.5), base, uNight);
		gl_FragColor = vec4(fogged(lens, distance * mix(1.0, 0.5, uNight), view), 1.0);
		return;
	}
	float sunRaw = max(dot(n, uSunDir), 0.0) * uSunStrength;
	float occ = shadowAt(vWorld, n);
	float sOcc = occ * uShadowStrength;
	float sun = sunRaw * (1.0 - sOcc * 0.90);
	vec3 ambient = mix(uGroundAmbient, uSkyAmbient, n.y * 0.5 + 0.5) * mix(vec3(1.0), vec3(0.74, 0.78, 0.86), sOcc);
	bool themed = bit(flags, 64.0) > 0.5;
	sheltered(themed, vWorld, n, vLocal, sun, ambient);
	vec3 light = ambient + uSunColour * sun;

#ifdef CLEAR_GLASS
	// Clear glass to be seen through (windscreens, stair heads): opaque aluminium frame + Fresnel tinted glass.
	float bayW = max(vGrid.y, 1.5);
	float panelW = side ? vSize.z : vSize.x;
	float uPane = fract((across + panelW * 0.5) / bayW);
	float mullion = step(uPane, 0.032) + step(0.968, uPane);
	float frameTop = step(vSize.y - 0.07, vLocal.y) + step(vLocal.y, 0.06);
	float frame = clamp(max(mullion, frameTop), 0.0, 1.0);
	float safetyBand = step(0.54, vLocal.y) * step(vLocal.y, 0.66) * step(1.2, vSize.y);
	float bandDash = smoothstep(0.08, 0.14, abs(vLocal.y - 0.60));
	float frost = safetyBand * mix(0.52, 0.28, bandDash);
	float fresnel = pow(1.0 - abs(dot(view, n)), 3.0);
	vec3 tint = mix(vec3(0.56, 0.68, 0.72), base, 0.4) * (ambient + uSunColour * sunRaw * 0.45);
	vec3 glassCol = mix(tint, skyAt(reflect(-view, n)), 0.35 + 0.45 * fresnel);
	glassCol = mix(glassCol, vec3(0.76, 0.79, 0.80) * light, frost * 0.7);
	vec3 frameCol = vec3(0.46, 0.48, 0.50) * light;
	float alpha = mix(clamp(0.18 + fresnel * 0.40 + frost * 0.25, 0.18, 0.72), 1.0, frame);
	vec3 outCol = fogged(mix(glassCol, frameCol, frame), distance, view);
	gl_FragColor = vec4(outCol, alpha);
	return;
#endif

	if (kind == 10.0) {
		float wide = side ? vSize.z : vSize.x;
		vec4 seen = steelFrame(base, light, vec2(across + 0.5 * wide, vLocal.y), fm, vec2(wide, vSize.y), seed);
		if (seen.a < 0.5 || abs(own.y) > 0.5) discard;
		gl_FragColor = vec4(fogged(seen.rgb, distance, view), 1.0);
		return;
	}

	if (kind == 7.0) {
#ifdef CYLINDER
		if (abs(own.y) > 0.5) discard;
#endif
		// Clean rails and posts without noisy screen-space random dither speckles at distance.
		float postSpacing = 0.24;
		float bars = 1.0 - smoothstep(0.04, 0.04 + fm.x * 1.4, abs(fract(across / postSpacing) - 0.5) * postSpacing);
		float rails = step(vSize.y - 0.09, vLocal.y) + step(vLocal.y, 0.08);
		float postsOnly = 1.0 - smoothstep(0.07, 0.07 + fm.x * 1.4, abs(fract(across / 2.4) - 0.5) * 2.4);
		float far = smoothstep(0.05, 0.16, fm.x);
		float keep = mix(max(bars, rails), max(rails, postsOnly), max(far, bit(flags, 8192.0)));
		if (keep < 0.45) discard;
		vec3 fenceCol = base * light;
		gl_FragColor = vec4(fogged(fenceCol, distance, view), 1.0);
		return;
	}

	if (kind == 8.0) {
		float unit = floor(across / max(vGrid.y, 0.5));
		float u = fract(across / max(vGrid.y, 0.5));
		vec3 rail = base * light;
		if (abs(n.y) < 0.5) {
			float divider = 1.0 - inside(vec2(u, 0.5), vec2(0.03, 0.0), vec2(0.97, 1.0), vec2(fm.x / max(vGrid.y, 0.5), 0.1)).x;
			float handrail = step(vSize.y - 0.08, vLocal.y);
			rail = mix(rail, rail * 0.60, max(divider, handrail * 0.65) * detail);
			float washing = step(hash(vec3(unit, seed, 5.0)), 0.16) * step(0.15, u) * step(u, 0.7) * step(0.35, vLocal.y / max(vSize.y, 0.1));
			vec3 cloth = mix(vec3(0.84, 0.82, 0.76), vec3(0.68, 0.74, 0.82), hash(vec3(unit, seed, 6.0))) * light;
			rail = mix(rail, cloth, washing * detail * (1.0 - uNight * 0.6));
		} else if (n.y < -0.5) rail *= 0.55;
		gl_FragColor = vec4(fogged(rail, distance, view), 1.0);
		return;
	}

#ifdef PRISM
	if (bit(flags, 16384.0) > 0.5) {
		float lumps = solidNoise(metres * 0.7) * 0.6 + solidNoise(metres * 2.6) * 0.4;
		vec3 heaped = base * (0.72 + 0.5 * lumps) * light;
		gl_FragColor = vec4(fogged(weathered(heaped, n, view, light, 1.0), distance, view), 1.0);
		return;
	}
	// Gable roof shader: Japanese ceramic tiles (kawara), slate shingles, or standing-seam metal.
	if (kind == 1.0 && abs(n.y) > 0.22) {
		float sheeted = bit(flags, 2048.0);
		float stylePick = mix(hash(vec3(seed, 3.0, 11.0)), 0.9, sheeted);
		bool alongZ = abs(own.x) > abs(own.z);
		float runX = alongZ ? vLocal.z : vLocal.x;
		float runY = vLocal.y;
		float detailR = 1.0 - smoothstep(0.25, 0.85, max(fm.x, fm.y));
		vec3 roofCol = base;
		vec3 roofN = n;
		if (stylePick < 0.48) {
			// Japanese kawara tiles: vertical ribs + horizontal lap shadow.
			float colWave = sin(runX * 19.0);
			float rowLap = fract(runY * 2.8);
			float lapShade = 0.80 + 0.20 * smoothstep(0.0, 0.22, rowLap);
			float var = 0.92 + 0.14 * hash(vec3(floor(runX * 3.0), floor(runY * 2.8), seed));
			roofCol = base * mix(1.0, (0.88 + 0.14 * colWave) * lapShade * var, detailR);
			float ribTilt = cos(runX * 19.0) * 0.22 * detailR;
			roofN = normalize(n + toWorld(vec3(alongZ ? 0.0 : ribTilt, -0.14 * (1.0 - smoothstep(0.0, 0.2, rowLap)) * detailR, alongZ ? ribTilt : 0.0)));
		} else if (stylePick < 0.82) {
			// Slate shingles: tight horizontal courses with subtle tone variance.
			float rowIdx = floor(runY * 4.2);
			float rowF = fract(runY * 4.2);
			float colIdx = floor(runX * 2.2 + mod(rowIdx, 2.0) * 0.5);
			float var = 0.86 + 0.22 * hash(vec3(colIdx, rowIdx, seed + 5.0));
			float joint = 0.78 + 0.22 * smoothstep(0.0, 0.18, rowF);
			roofCol = base * mix(1.0, var * joint, detailR);
		} else {
			// Standing-seam metal roof.
			float seam = 1.0 - smoothstep(0.0, 0.08, abs(fract(runX * 2.1) - 0.5) * 0.5);
			roofCol = base * mix(1.0, 0.86 + 0.18 * seam, detailR);
			roofCol = mix(roofCol, rusted(vec2(runX, runY * 3.0), seed), sheeted * rustOn(vec2(runX * 0.4, runY), seed) * 0.7);
		}
		// Ridge cap along the peak and shade near the eaves.
		float ridge = step(vSize.y - 0.22, vLocal.y);
		roofCol = mix(roofCol, base * 0.62, ridge * 0.7);
		roofCol *= 0.82 + 0.18 * smoothstep(0.0, 0.45, vLocal.y);
		float rSun = max(dot(roofN, uSunDir), 0.0) * uSunStrength * (1.0 - occ * uShadowStrength * 0.7);
		vec3 rLight = ambient + uSunColour * rSun;
		vec3 litRoof = weathered(roofCol * rLight, roofN, view, rLight, 1.0);
		gl_FragColor = vec4(fogged(litRoof, distance, view), 1.0);
		return;
	}
#endif

#ifdef PRISM
	if (abs(own.x) > 0.9 && bit(flags, 4.0) > 0.5) {
		// The upright side of a saw's tooth is all window, for the even light of the north.
		vec3 pane = mix(vec3(0.16, 0.18, 0.2), skyAt(reflect(-view, n)), 0.55) * mix(1.0, 0.86, step(0.9, fract(vLocal.z / 1.6)));
		pane = mix(pane, vec3(0.78, 0.72, 0.56), uNight * uLit * step(0.45, hash(vec3(seed, floor(vLocal.z / 6.4), 5.0))));
		gl_FragColor = vec4(fogged(pane, distance, view), 1.0);
		return;
	}
#endif
	float walled = kind == 0.0 || kind == 2.0 || kind == 4.0 || kind == 5.0 ? 1.0 : 0.0;
	// Ground contact darkening based on local height so buildings on raised ground still ground cleanly.
	float foot = mix(1.0, mix(0.62, 1.0, smoothstep(0.0, 4.5, vLocal.y)), walled);
	float gap = walled > 0.5 && bit(flags, 8192.0) < 0.5 ? side_shade(max(fromFront, 0.0), kind) : 1.0;
	vec3 colour = base * (ambient * gap + uSunColour * sun * gap) * foot;

	if (walled > 0.5 && abs(n.y) < 0.5) {
		float house = kind == 2.0 ? 1.0 : 0.0;
		float ribbon = kind == 4.0 ? 1.0 : 0.0;
		float isOld = bit(flags, 8.0);
		float homes = bit(flags, 16.0);
		float balconies = bit(flags, 2.0);
		float below = step(vLocal.y, vSize.y - 0.7);
		float matPick = hash(vec3(seed, 17.0, 3.0));
		float grain = solidNoise(metres * 2.4 + seed) - 0.5;
		vec3 wall = base * (1.0 + grain * 0.05 * detail);
		vec3 bumpN = n;
		if (house > 0.5) {
			// Fine horizontal siding or smooth stucco with subtle course shadow.
			if (matPick < 0.6) {
				float siding = fract(vLocal.y / 0.24);
				wall *= mix(1.0, 0.92 + 0.08 * smoothstep(0.0, 0.25, siding), detail * (1.0 - smoothstep(0.05, 0.22, fm.y)));
			} else {
				wall *= 1.0 + grain * 0.07 * detail;
			}
		} else if (bit(flags, 2048.0) > 0.5) {
			wall = sheeted(base, metres.x, metres.y, fm.x, vSize.y, seed);
		} else if (bit(flags, 512.0) > 0.5 || (matPick < 0.42 && ribbon < 0.5)) {
			// Small Japanese facade tile (tight courses, very gentle variation, never blocky).
			float tileY = fract(vLocal.y / 0.35);
			float tileX = fract(across / 0.55 + floor(vLocal.y / 0.35) * 0.5);
			float fadeT = detail * (1.0 - smoothstep(0.08, 0.32, max(fm.x, fm.y)));
			float grout = (1.0 - smoothstep(0.0, 0.09, tileY)) * 0.09 + (1.0 - smoothstep(0.0, 0.07, tileX)) * 0.05;
			float tv = (hash(vec3(floor(across / 0.55), floor(vLocal.y / 0.35), seed + 31.0)) - 0.5) * 0.07;
			wall *= mix(1.0, 1.0 + tv - grout, fadeT);
		} else if (matPick < 0.78) {
			// Architectural precast concrete / PC panels along structural floor & bay joints.
			float joint = (1.0 - smoothstep(0.0, fw.y * 1.4 + 0.015, f.y))
				+ (1.0 - smoothstep(0.0, fw.x * 1.4 + 0.015, fract(cellAt.x * 0.5))) * 0.55;
			float slabVar = (hash(vec3(floor(cellAt.x * 0.5), cell.y, seed + 31.0)) - 0.5) * 0.04;
			wall *= (1.0 + slabVar * detail) * (1.0 - 0.08 * min(joint, 1.0) * detail);
			bumpN = normalize(n + vec3(0.0, (step(f.y, 0.04) - step(0.96, f.y)) * 0.16 * detail * (1.0 - ribbon * 0.5), 0.0));
		} else {
			// Modern metal cladding: crisp horizontal floor reveal.
			float seam = 1.0 - smoothstep(0.0, fw.y * 1.5 + 0.015, f.y);
			wall *= 1.0 - 0.12 * seam * detail;
		}
		float wallSun = max(dot(bumpN, uSunDir), 0.0) * uSunStrength * (1.0 - occ * uShadowStrength * 0.72);
		vec3 wallLight = ambient + uSunColour * wallSun;
		// Rain streaks under each sill and down from the top, strongest on old walls.
		float streakX = hash(vec3(floor(across / 0.35), seed, 8.0));
		float fromTop = smoothstep(vSize.y - 6.0, vSize.y, vLocal.y) * step(0.62, streakX);
		float underSill = (1.0 - smoothstep(0.0, 0.28, f.y)) * step(0.25, f.x) * step(f.x, 0.75) * (1.0 - ribbon);
		wall *= 1.0 - (0.04 + 0.10 * isOld) * max(fromTop, underSill * streakX) * detail;
		float slab = 0.88 * (1.0 - 0.28 * smoothstep(0.55, 0.95, f.y));
		float eaves = mix(1.0, 0.72, house * smoothstep(vSize.y - 1.2, vSize.y, vLocal.y));
		colour = wall * wallLight * gap * foot * mix(1.0, slab, balconies * step(2.5, face) * step(face, 3.5)) * eaves;

		if (bit(flags, 2048.0) > 0.5) colour += wall * floodlit(across, vSize.y - vLocal.y, seed);

		float fresnel = 0.12 + 0.88 * pow(1.0 - max(dot(view, n), 0.0), 3.0);
		vec3 r = reflect(-view, n);
		vec3 interior = vec3(0.09, 0.1, 0.12) * (0.8 + 0.45 * hash(vec3(cell, seed + 40.0))) + uSkyAmbient * 0.12;
		if (kind == 5.0) {
			vec3 tilt = vec3(hash(vec3(cell, seed + 50.0)) - 0.5, hash(vec3(cell.yx, seed + 51.0)) - 0.5, 0.0) * 0.08;
			vec3 mirror = mirrored(normalize(r + toWorld(tilt)), seed);
			float spandrel = step(f.y, 0.22);
			float floorOn = step(hash(vec3(cell.y, seed, 2.0)), vGrid.z * uNight * uLit * 0.72);
			float bayOn = floorOn * step(0.38, hash(vec3(floor(cell.x / 4.0), cell.y, seed + 3.0))) * (1.0 - spandrel);
			vec3 depthRoom = interiorRoom(vec2(f.x, clamp((f.y - 0.22) / 0.78, 0.0, 1.0)), view, n, vec2(floor(cell.x / 4.0), cell.y), seed, bayOn, 0.0);
			vec3 pane = mix(depthRoom + base * 0.1 * (1.0 - bayOn), mirror, clamp((0.44 + fresnel * 0.54) * (1.0 - bayOn * 0.68), 0.0, 1.0));
			pane = mix(pane, base * light * 0.62 + mirror * 0.2, spandrel);
			pane = mix(pane, mix(pane, vec3(0.76, 0.74, 0.66) * 1.12, vGrid.z * uNight * uLit * 0.4), 1.0 - detail);
			vec2 frame = inside(f, vec2(0.04, 0.0), vec2(0.96, 1.0), fw);
			colour = mix(base * light * 0.7, pane, mix(0.92, frame.x, detail));
		} else {
			vec2 lo = house > 0.5 ? vec2(0.28, 0.34) : ribbon > 0.5 ? vec2(-1.0, 0.38) : vec2(0.2, 0.32);
			vec2 hi = house > 0.5 ? vec2(0.72, 0.8) : ribbon > 0.5 ? vec2(2.0, 0.86) : vec2(0.8, 0.86);
			lo.y = mix(lo.y, 0.08, balconies);
			hi.y = mix(hi.y, 0.8, balconies);
			vec2 pane = inside(f, lo, hi, fw);
			vec2 frameOut = inside(f, lo - 0.05, hi + 0.05, fw);
			float mullion = ribbon * (1.0 - inside(f, vec2(0.05, 0.0), vec2(0.95, 1.0), fw).x);
			float upper = mix(step(1.0, cell.y), 1.0, bit(flags, 4.0)) * below;
			float present = house > 0.5 ? step(0.4, hash(vec3(cell.yx, seed + face))) : 1.0;
			bool frontal = face > 2.5;
			float corridor = bit(flags, 128.0);
			float blank = frontal ? max(bit(flags, 256.0), step(face, 3.5) * corridor) : corridor;
			float there = upper * present * (1.0 - max(blank, bit(flags, 1024.0)));
			float mask = pane.x * pane.y * there;
			float frameMask = max(frameOut.x * frameOut.y - pane.x * pane.y, 0.0) * there;
			vec2 roomCell = ribbon > 0.5 ? vec2(floor(cell.x / 3.0), cell.y) : vec2(floor(cell.x / 2.0), cell.y);
			float on = step(hash(vec3(roomCell, seed + face * 13.0)), vGrid.z * uNight * uLit);
			vec2 p = clamp((f - lo) / (hi - lo), 0.0, 1.0);
			// Sliding window center sash bar for homes & flats; twin divider on wider office panes.
			float sashBar = (1.0 - smoothstep(0.0, 0.04 + fw.x * 1.1, abs(p.x - 0.5))) * (1.0 - ribbon * 0.4) * detail;
			float dressing = hash(vec3(cell, seed + 41.0));
			float curtain = step(dressing, mix(0.16, 0.52, homes)) * step(mix(0.32, 0.62, hash(vec3(cell, seed + 42.0))), abs(p.x - 0.5) * 2.0 + 0.3);
			float blind = (1.0 - homes) * step(0.68, dressing) * step(1.0 - hash(vec3(cell, seed + 43.0)) * 0.72, p.y);
			float slats = 0.85 + 0.15 * step(0.5, fract(p.y * 9.0));
			vec3 depthRoom = interiorRoom(p, view, n, roomCell, seed, on, homes);
			// Stronger daytime reflection avoids looking like dark empty boxes.
			float reflMix = clamp((fresnel + 0.28 * (1.0 - uNight * 0.6)) * (1.0 - on * 0.7), 0.0, 1.0);
			vec3 glass = mix(depthRoom, mirrored(r, seed), reflMix) * mix(0.76 + 0.24 * light, vec3(1.0), on);
			vec3 cloth = mix(vec3(0.78, 0.74, 0.66) * (0.42 + 0.5 * light), depthRoom * vec3(1.06, 0.94, 0.8) * 0.84, on);
			glass = mix(glass, cloth, curtain * (1.0 - fresnel * 0.42));
			glass = mix(glass, mix(vec3(0.74, 0.74, 0.72) * (0.42 + 0.5 * light), depthRoom * 0.9, on) * slats, blind * (1.0 - fresnel * 0.42));
			glass *= 1.0 - 0.30 * smoothstep(0.84, 1.0, p.y) * (1.0 - ribbon) * (1.0 - on * 0.55);
			vec3 glow = room(roomCell, seed) * 1.18;
			vec3 mullionCol = mix(vec3(0.55, 0.56, 0.58), base, 0.3) * wallLight * 0.78;
			vec3 window = mix(glass, mullionCol, clamp(max(mullion, sashBar * 0.85), 0.0, 1.0));
			vec3 average = mix(mix(interior, uFog, 0.3) * 0.8, glow * 0.84, vGrid.z * uNight * uLit);
			float meanShare = house > 0.5 ? 0.16 : ribbon > 0.5 ? 0.42 : balconies > 0.5 ? 0.4 : 0.3;
			float sillRelief = mix(0.78, 1.16, step(f.y, lo.y));
			vec3 frameColour = mix(vec3(0.6, 0.61, 0.62), base, 0.3) * wallLight * sillRelief;
			colour = mix(colour, frameColour, frameMask * 0.84 * detail);
			colour = mix(colour, mix(average, window, detail), mix(meanShare * there, mask, detail));
			vec2 shopPane = inside(f, vec2(0.08, 0.1), vec2(0.92, 0.75), fw);
			float open = mix(1.0, step(0.35, hash(vec3(cell.x, 2.0, seed))), uNight);
			float shop = bit(flags, 1.0) * (1.0 - house) * step(cell.y, 0.5) * mix(0.7, shopPane.x * shopPane.y, detail);
			vec3 front = mix(mix(interior, mirrored(r, seed), 0.42) * 1.18, vec3(0.76, 0.68, 0.54), uNight * open);
			colour = mix(colour, front * (0.85 + 0.15 * hash(vec3(cell.x, 1.0, seed))), shop * 0.9);
		}
		if (bit(flags, 128.0) > 0.5 && face > 2.5 && face < 3.5)
			colour = corridorWall(wall * wallLight * gap, wallLight, f, cell, fw, seed, detail);
		colour *= mix(0.82, 1.0, smoothstep(0.0, 0.42, edge));
		colour = mix(colour, wall * light * 1.08, (1.0 - below) * step(vSize.y - 0.45, vLocal.y));
	}
	if (kind == 1.0 && bit(flags, 4096.0) > 0.5) colour = platedSteel(base, light, metres, fm, n, view, seed);
	else if (kind == 1.0 && bit(flags, 2048.0) > 0.5) {
#ifdef PRISM
		colour = sheeted(vGrid.rgb, metres.x, metres.y, fm.x, vSize.y, seed) * light;
#else
		colour = slatted(base, metres.y / vGrid.y, fm.y / vGrid.y) * (light + vec3(0.6, 0.47, 0.32) * vGrid.z * uNight * smoothstep(-1.0, 4.0, vLocal.y));
#endif
	}
	if (kind == 1.0) surfaced(themed, vWorld, n, base, colour);
	colour = weathered(colour, n, view, light, kind == 5.0 ? 0.0 : 1.0);
	gl_FragColor = vec4(fogged(colour, distance, view), 1.0);
}
`;

/** What `buildingVertex` hands on, drawn in the land's light under this map's shadows. */
export const buildingFragment = (
	shadow: ShadowMap,
	surroundings: Surroundings,
) => /* glsl */ `
${common}
varying vec3 vLocal;
varying vec3 vNormal;
varying vec3 vWorld;
varying vec4 vSize;
varying vec4 vLook;
varying vec4 vGrid;
varying vec2 vTurn;
${shadowGlsl(shadow)}
${solidNoiseGlsl}
${metalGlsl}
${surroundings}
${facade}
`;

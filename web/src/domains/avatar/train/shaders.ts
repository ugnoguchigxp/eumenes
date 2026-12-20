/** Fog and the sky's colours, shared by everything in the scene. */
export const common = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uSunColour;
uniform float uSunStrength;
uniform vec3 uSkyAmbient;
uniform vec3 uGroundAmbient;
uniform vec3 uFog;
uniform vec3 uSkyTop;
uniform float uFogDistance;
uniform float uNight;
uniform float uLit;
uniform float uWet;
uniform float uCover;
uniform float uCloud;
uniform float uClock;
uniform vec3 uLeaf;
uniform vec3 uEvergreen;
uniform float uBare;
uniform float uBlossom;
uniform float uAutumn;
float hash(vec3 p) {
	p = fract(p * 0.3183099 + vec3(0.71, 0.113, 0.419));
	p *= 17.0;
	return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
vec3 fogged(vec3 colour, float distance) {
	// Far off the contrast falls first, then the air takes everything, a little blue by day.
	float dull = smoothstep(40.0, 900.0, distance) * 0.35;
	float luma = dot(colour, vec3(0.3, 0.59, 0.11));
	colour = mix(colour, mix(vec3(luma), uFog, 0.4), dull);
	vec3 haze = mix(uFog, uFog * vec3(0.92, 0.98, 1.07), 1.0 - uNight);
	float amount = 1.0 - exp(-pow(distance / uFogDistance, 1.15));
	return mix(colour, haze, clamp(amount, 0.0, 1.0));
}
/** The sky seen along r, for water, wet ground and glass: the horizon's colour low, the top's high. */
vec3 skyAt(vec3 r) {
	vec3 sky = mix(uFog, uSkyTop, smoothstep(0.0, 0.55, r.y));
	return mix(sky, mix(sky, vec3(dot(sky, vec3(0.33))), 0.6) * 0.9, uCloud * 0.6);
}
/** A broadleaf tree's leaves this season: in autumn each tree turns its own red, gold or brown. */
vec3 broadleaf(float seed) {
	float pick = hash(vec3(seed, 5.0, 9.0));
	vec3 turned = pick < 0.35 ? vec3(0.66, 0.42, 0.33) : pick < 0.7 ? vec3(0.66, 0.58, 0.36) : uLeaf;
	vec3 leaves = mix(uLeaf, turned, uAutumn);
	return mix(leaves, vec3(0.44, 0.4, 0.37), uBare);
}
/** Snow lying on what faces up, and rain darkening and shining on everything, in light 'light'. */
vec3 weathered(vec3 colour, vec3 n, vec3 view, vec3 light, float lying) {
	colour *= 1.0 - 0.16 * uWet;
	float up = smoothstep(0.45, 0.85, n.y);
	float sheen = uWet * up * pow(1.0 - max(dot(view, n), 0.0), 2.0);
	colour = mix(colour, skyAt(reflect(-view, n)) * 0.75, sheen * 0.45);
	return mix(colour, vec3(0.88, 0.89, 0.92) * light, uCover * up * lying);
}
`;

/**
 * Boxes, roof prisms, cylinders and round blobs (rocks), each instance placed, sized
 * and coloured by its own four vec4s (see city.ts). Walls of buildings get windows drawn on them here, so a
 * window costs no geometry; far away, where a window is smaller than a pixel, the wall takes the
 * windows' average colour instead of flickering.
 */
export const solidVertex = /* glsl */ `
attribute vec4 aAt;
attribute vec4 aSize;
attribute vec4 aLook;
attribute vec4 aGrid;
varying vec3 vLocal;
varying vec3 vNormal;
varying vec3 vWorld;
varying vec4 vSize;
varying vec4 vLook;
varying vec4 vGrid;
void main() {
	vec3 p = position;
	vec3 n = normal;
#ifdef PRISM
	// A quarter turn about y lays the ridge across; a turn, unlike a swap, keeps the faces outward.
	if (aAt.w > 0.5) { p = vec3(p.z, p.y, -p.x); n = vec3(n.z, n.y, -n.x); }
	float turn = 0.0;
#else
	float turn = aAt.w;
#endif
	vec3 local = p * aSize.xyz;
	n = normalize(n / aSize.xyz);
	float c = cos(turn);
	float s = sin(turn);
	local.xy = vec2(local.x * c - local.y * s, local.x * s + local.y * c);
	n.xy = vec2(n.x * c - n.y * s, n.x * s + n.y * c);
	vec4 world = modelMatrix * vec4(local + aAt.xyz, 1.0);
	vLocal = p * aSize.xyz;
	vNormal = n;
	vWorld = world.xyz;
	vSize = aSize;
	vLook = aLook;
	vGrid = aGrid;
	gl_Position = projectionMatrix * viewMatrix * world;
}
`;

export const solidFragment = /* glsl */ `
${common}
varying vec3 vLocal;
varying vec3 vNormal;
varying vec3 vWorld;
varying vec4 vSize;
varying vec4 vLook;
varying vec4 vGrid;
/** A pane's edges: 1 inside [lo, hi], softened by a pixel's width. */
vec2 inside(vec2 f, vec2 lo, vec2 hi, vec2 fw) {
	return smoothstep(lo - fw, lo + fw, f) * (1.0 - smoothstep(hi - fw, hi + fw, f));
}
float bit(float flags, float value) {
	return mod(floor(flags / value), 2.0);
}
/** What glass mirrors along r: the sky above, the buildings across the street below it. */
vec3 mirrored(vec3 r, float seed) {
	vec3 sky = mix(uFog, uSkyTop, smoothstep(0.0, 0.6, r.y));
	float skyline = 0.06 + 0.26 * hash(vec3(floor(r.x * 7.0 + seed), 1.0, 3.0));
	vec3 town = mix(uGroundAmbient, uFog, 0.4) * 0.72;
	return mix(town, sky, smoothstep(skyline - 0.02, skyline + 0.02, r.y));
}
/** A lit room: warm, white or cool, bright or dim. */
vec3 room(vec2 cell, float seed) {
	float tone = hash(vec3(cell, seed + 21.0));
	vec3 colour = tone < 0.55 ? vec3(0.86, 0.72, 0.52) : tone < 0.82 ? vec3(0.84, 0.8, 0.7) : vec3(0.7, 0.77, 0.8);
	return colour * (0.5 + 0.5 * hash(vec3(cell.yx, seed + 22.0)));
}
/** Cheap analytical ray-box interior mapping for window parallax depth. */
vec3 interiorRoom(vec2 p, vec3 view, vec3 n, vec2 cell, float seed, float on, float homes) {
	vec3 upRef = abs(n.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
	vec3 tx = normalize(cross(upRef, n));
	vec3 ty = normalize(cross(n, tx));
	// Ray travels from glass into the room (-z along inward normal).
	vec3 rd = vec3(dot(-view, tx), dot(-view, ty), max(dot(view, n), 0.12));
	float depth = 0.65 + 0.45 * hash(vec3(cell, seed + 61.0));
	vec2 ro = clamp(p, 0.01, 0.99);
	float tX = rd.x > 0.001 ? (1.0 - ro.x) / rd.x : rd.x < -0.001 ? -ro.x / rd.x : 1e4;
	float tY = rd.y > 0.001 ? (1.0 - ro.y) / rd.y : rd.y < -0.001 ? -ro.y / rd.y : 1e4;
	float tZ = depth / rd.z;
	float tHit = min(min(tX, tY), tZ);
	vec3 hit = vec3(ro, 0.0) + rd * tHit;
	float ao = mix(0.62, 1.0, exp(-tHit * 0.55));
	// Corner darkening inside the room box.
	float edgeDist = min(min(hit.x, 1.0 - hit.x), min(hit.y, 1.0 - hit.y));
	ao *= mix(0.76, 1.0, smoothstep(0.0, 0.18, edgeDist));
	vec3 litCol = room(cell, seed);
	vec3 unlitCol = vec3(0.085, 0.095, 0.115) * (0.8 + 0.4 * hash(vec3(cell, seed + 40.0))) + uSkyAmbient * 0.1;
	vec3 wallBase = mix(unlitCol, litCol * 1.1, on);
	vec3 surf = wallBase;
	if (tY <= tX && tY <= tZ) {
		if (rd.y > 0.0) {
			// Ceiling with a recessed ceiling lamp strip when lit.
			vec2 cd = abs(hit.xz - vec2(0.5, depth * 0.48));
			float lamp = (1.0 - smoothstep(0.14, 0.22, cd.x)) * (1.0 - smoothstep(0.08, 0.16, cd.y));
			surf = mix(wallBase * 0.82, mix(litCol, vec3(1.0, 0.96, 0.88), 0.55) * 1.38, lamp * on);
		} else {
			// Darker floor.
			surf = wallBase * 0.52;
		}
	} else if (tZ <= tX) {
		// Back wall: subtle furniture/shelving silhouette band or office partitions.
		float band = step(hit.y, mix(0.24, 0.38, hash(vec3(cell, seed + 63.0))));
		float shelf = (1.0 - homes) * step(0.58, hit.y) * step(hit.y, 0.72) * step(0.2, fract(hit.x * 4.0));
		surf = wallBase * (1.0 - 0.28 * band - 0.18 * shelf);
	} else {
		// Side walls: subtle vertical gradient.
		surf = wallBase * (0.76 + 0.16 * hit.y);
	}
	return surf * ao * mix(1.0, 1.24, on);
}
/** A side wall in the narrow gap between two buildings: light only near its front corner. */
float side_shade(float fromFront, float kind) {
	float open = kind == 2.0 ? 0.75 : 0.5;
	return mix(open, 1.0, exp(-fromFront / 3.5));
}
void main() {
	vec3 n = normalize(vNormal);
	vec3 base = vLook.rgb;
	// Instance values arrive interpolated, a hair off; the hash would turn that into stripes.
	float kind = floor(vSize.w + 0.5);
	float seed = floor(vLook.w + 0.5);
	float flags = floor(vGrid.w + 0.5);
	vec3 toEye = cameraPosition - vWorld;
	float distance = length(toEye);
	vec3 view = toEye / distance;
	// Derivatives are taken before any branch: inside one they are undefined, and some drivers
	// then draw windows as stripes.
#ifdef CYLINDER
	float across = atan(vLocal.x / vSize.x, vLocal.z / vSize.z) * 0.5 * vSize.x;
	bool side = false;
	float edge = 1e3;
	float face = 0.0;
	float fromFront = 0.0;
#else
	bool side = abs(n.x) > 0.5;
	float across = side ? vLocal.z : vLocal.x;
	float edge = 0.5 * (side ? vSize.z : vSize.x) - abs(across);
	float face = n.x > 0.5 ? 1.0 : n.x < -0.5 ? 2.0 : n.z > 0.5 ? 3.0 : 4.0;
	// How far along a side wall from its front corner: the gap between two buildings is dark.
	float fromFront = side ? 0.5 * vSize.z - vLocal.z : 0.0;
#endif
	vec2 cellAt = vec2(across / vGrid.y, vLocal.y / vGrid.x);
	vec2 fw = max(fwidth(cellAt), vec2(1e-4));
	vec2 metres = vec2(across, vLocal.y);
	vec2 fm = max(fwidth(metres), vec2(1e-4));
	float detail = 1.0 - smoothstep(0.3, 0.75, max(fw.x, fw.y));
	vec2 cell = floor(cellAt);
	vec2 f = fract(cellAt);
	if (kind == 3.0) {
		gl_FragColor = vec4(fogged(base, distance * 0.6), 1.0);
		return;
	}
	if (kind == 7.0) {
		// A fence: bars and rails, with the sky through it; far off, a few pixels of it.
		float bars = step(fract(across / 0.16), 0.3);
		float rails = step(vSize.y - 0.07, vLocal.y) + step(vLocal.y, 0.07);
		float far = smoothstep(0.03, 0.08, fm.x);
		float keep = mix(max(bars, rails), step(hash(vec3(floor(gl_FragCoord.xy), 7.0)), 0.35), far);
		if (keep < 0.5) discard;
	}
	float sun = max(dot(n, uSunDir), 0.0) * uSunStrength;
	vec3 ambient = mix(uGroundAmbient, uSkyAmbient, n.y * 0.5 + 0.5);
	vec3 light = ambient + uSunColour * sun;
	if (kind == 6.0) {
		// A sign: framed plate with structured horizontal/vertical glyph strokes, softly glowing at night.
		float wide = side ? vSize.z : vSize.x;
		vec2 at = metres + vec2(0.5 * wide, 0.0);
		float hSize = max(vSize.y, 0.01);
		vec2 uvSign = vec2(at.x / max(wide, 0.01), at.y / hSize);
		float borderX = min(uvSign.x, 1.0 - uvSign.x) * wide;
		float borderY = min(uvSign.y, 1.0 - uvSign.y) * hSize;
		float frameRim = 1.0 - smoothstep(0.06, 0.14, min(borderX, borderY));
		bool upright = hSize > wide;
		float size = upright ? 0.66 * wide : 0.42 * hSize;
		vec2 lane = upright ? vec2(at.x - 0.5 * (wide - size), at.y - 0.35) : vec2(at.x - 0.35, at.y - 0.5 * (hSize - size));
		vec2 ch = lane / max(size, 0.05);
		vec2 index = floor(ch);
		vec2 lc = fract(ch);
		float inRow = upright
			? step(0.0, ch.x) * step(ch.x, 1.0) * step(0.0, ch.y) * step(lane.y, hSize - 0.65)
			: step(0.0, ch.y) * step(ch.y, 1.0) * step(0.0, ch.x) * step(lane.x, wide - 0.65);
		float gType = hash(vec3(index, seed + 71.0));
		float barH = step(abs(lc.y - 0.52), 0.11) * step(0.14, lc.x) * step(lc.x, 0.86);
		float barTop = step(abs(lc.y - 0.78), 0.09) * step(0.18, lc.x) * step(lc.x, 0.82);
		float barBot = step(abs(lc.y - 0.24), 0.09) * step(0.18, lc.x) * step(lc.x, 0.82);
		float stemC = step(abs(lc.x - 0.5), 0.1) * step(0.14, lc.y) * step(lc.y, 0.86);
		float stemL = step(abs(lc.x - 0.26), 0.09) * step(0.16, lc.y) * step(lc.y, 0.84);
		float stemR = step(abs(lc.x - 0.74), 0.09) * step(0.16, lc.y) * step(lc.y, 0.84);
		float glyph = gType < 0.25 ? max(barH, stemC)
			: gType < 0.5 ? max(max(barTop, barBot), stemL)
			: gType < 0.75 ? max(max(barTop, barH), max(stemL, stemR))
			: max(max(barTop, barBot), stemC);
		float ink = inRow * glyph * step(0.65, wide) * (1.0 - smoothstep(0.05, 0.14, max(fm.x, fm.y) / max(size, 0.05)));
		vec3 panelDay = mix(base * light, base * light * 0.72, frameRim * 0.85);
		vec3 panelNight = mix(base * 1.18, base * 1.32, frameRim * 0.55);
		vec3 panel = mix(panelDay, panelNight, uNight * 0.92);
		vec3 inkCol = mix(panel * 0.3, vec3(1.0, 0.96, 0.88) * 1.24, uNight * 0.85);
		vec3 painted = mix(panel, inkCol, ink * 0.9);
		gl_FragColor = vec4(fogged(painted, distance * 0.8), 1.0);
		return;
	}
	if (kind == 8.0) {
		// Balcony railings, unit by unit: a divider between homes, a handrail, now and then
		// washing or a futon over the rail; the slab's underside is in shade.
		float unit = floor(across / vGrid.y);
		float u = fract(across / vGrid.y);
		vec3 rail = base * light;
		if (abs(n.y) < 0.5) {
			float divider = 1.0 - inside(vec2(u, 0.5), vec2(0.03, 0.0), vec2(0.97, 1.0), vec2(fm.x / vGrid.y, 0.1)).x;
			float handrail = step(vSize.y - 0.08, vLocal.y);
			rail = mix(rail, rail * 0.62, max(divider, handrail * 0.6) * detail);
			float washing = step(hash(vec3(unit, seed, 5.0)), 0.16) * step(0.15, u) * step(u, 0.7) * step(0.35, vLocal.y / vSize.y);
			vec3 cloth = mix(vec3(0.84, 0.82, 0.76), vec3(0.7, 0.74, 0.8), hash(vec3(unit, seed, 6.0))) * light;
			rail = mix(rail, cloth, washing * detail * (1.0 - uNight * 0.6));
		} else if (n.y < -0.5) rail *= 0.55;
		gl_FragColor = vec4(fogged(rail, distance), 1.0);
		return;
	}
	float walled = kind == 0.0 || kind == 2.0 || kind == 4.0 || kind == 5.0 ? 1.0 : 0.0;
	// Darker where walls meet the ground: the shadow of the street.
	float foot = mix(1.0, mix(0.6, 1.0, smoothstep(0.0, 5.0, vWorld.y)), walled);
	// Side walls are mostly in the gap next door: dark, lighter only near the front corner.
	float gap = walled > 0.5 ? side_shade(max(fromFront, 0.0), kind) : 1.0;
	vec3 colour = base * (ambient * gap + uSunColour * sun * gap) * foot;
	if (walled > 0.5 && abs(n.y) < 0.5) {
		float house = kind == 2.0 ? 1.0 : 0.0;
		float ribbon = kind == 4.0 ? 1.0 : 0.0;
		float weathered = bit(flags, 8.0);
		float homes = bit(flags, 16.0);
		float balconies = bit(flags, 2.0);
		float below = step(vLocal.y, vSize.y - 0.7);
		// The wall itself: panels a shade apart, joints at each floor and every other bay.
		float panel = hash(vec3(floor(across / 1.8), floor(vLocal.y / 1.5), seed + 31.0));
		vec3 wall = base * (0.95 + 0.1 * panel * detail);
		float joint = (1.0 - smoothstep(0.0, fw.y * 1.5 + 0.02, f.y)) + (1.0 - smoothstep(0.0, fw.x * 1.5 + 0.02, fract(cellAt.x * 0.5))) * 0.6;
		wall *= 1.0 - 0.1 * min(joint, 1.0) * detail * (1.0 - ribbon * 0.5);
		// Subtle micro-normal relief on panel edges catching low sunlight.
		vec3 bumpN = normalize(n + vec3(0.0, (step(f.y, 0.06) - step(0.94, f.y)) * 0.22 * detail * (1.0 - ribbon * 0.5), 0.0));
		float wallSun = max(dot(bumpN, uSunDir), 0.0) * uSunStrength;
		vec3 wallLight = ambient + uSunColour * wallSun;
		// Rain streaks under each sill and down from the top, on old walls most.
		float streakX = hash(vec3(floor(across / 0.35), seed, 8.0));
		float fromTop = smoothstep(vSize.y - 7.0, vSize.y, vLocal.y) * step(0.6, streakX);
		float underSill = (1.0 - smoothstep(0.0, 0.3, f.y)) * step(0.25, f.x) * step(f.x, 0.75) * (1.0 - ribbon);
		wall *= 1.0 - (0.06 + 0.12 * weathered) * max(fromTop, underSill * streakX) * detail;
		// Shade under balcony slabs, under the eaves, and over a shop's awning.
		float slab = 0.88 * (1.0 - 0.3 * smoothstep(0.55, 0.95, f.y));
		float eaves = mix(1.0, 0.72, house * smoothstep(vSize.y - 1.2, vSize.y, vLocal.y));
		vec3 lit = wall * wallLight * gap * foot * mix(1.0, slab, balconies * step(2.5, face) * step(face, 3.5)) * eaves;
		colour = lit;

		// Windows. Glass shows the interior-mapped room behind it, a curtain or a blind,
		// and mirrors the sky more the more slanting the look.
		float fresnel = 0.1 + 0.9 * pow(1.0 - max(dot(view, n), 0.0), 3.0);
		vec3 r = reflect(-view, n);
		vec3 interior = vec3(0.09, 0.1, 0.12) * (0.8 + 0.5 * hash(vec3(cell, seed + 40.0))) + uSkyAmbient * 0.12;
		if (kind == 5.0) {
			// Curtain wall: each pane tilted a hair, with parallax room depth behind clear glass.
			vec3 tilt = vec3(hash(vec3(cell, seed + 50.0)) - 0.5, hash(vec3(cell.yx, seed + 51.0)) - 0.5, 0.0) * 0.08;
			vec3 mirror = mirrored(normalize(r + tilt), seed);
			float spandrel = step(f.y, 0.22);
			float floorOn = step(hash(vec3(cell.y, seed, 2.0)), vGrid.z * uNight * uLit * 0.75);
			float bayOn = floorOn * step(0.35, hash(vec3(floor(cell.x / 4.0), cell.y, seed + 3.0))) * (1.0 - spandrel);
			vec3 depthRoom = interiorRoom(vec2(f.x, clamp((f.y - 0.22) / 0.78, 0.0, 1.0)), view, n, vec2(floor(cell.x / 4.0), cell.y), seed, bayOn, 0.0);
			vec3 pane = mix(depthRoom + base * 0.12 * (1.0 - bayOn), mirror, clamp((0.36 + fresnel * 0.58) * (1.0 - bayOn * 0.65), 0.0, 1.0));
			pane = mix(pane, base * light * 0.6 + mirror * 0.2, spandrel);
			pane = mix(pane, mix(pane, vec3(0.76, 0.74, 0.66) * 1.15, vGrid.z * uNight * uLit * 0.4), 1.0 - detail);
			vec2 frame = inside(f, vec2(0.04, 0.0), vec2(0.96, 1.0), fw);
			colour = mix(base * light * 0.7, pane, mix(0.92, frame.x, detail));
		} else {
			vec2 lo = house > 0.5 ? vec2(0.28, 0.34) : ribbon > 0.5 ? vec2(-1.0, 0.38) : vec2(0.2, 0.32);
			vec2 hi = house > 0.5 ? vec2(0.72, 0.8) : ribbon > 0.5 ? vec2(2.0, 0.86) : vec2(0.8, 0.86);
			// Balconied flats: tall windows to the floor behind the railing.
			lo.y = mix(lo.y, 0.08, balconies);
			hi.y = mix(hi.y, 0.8, balconies);
			vec2 pane = inside(f, lo, hi, fw);
			vec2 frameOut = inside(f, lo - 0.05, hi + 0.05, fw);
			float mullion = ribbon * (1.0 - inside(f, vec2(0.05, 0.0), vec2(0.95, 1.0), fw).x);
			float upper = mix(step(1.0, cell.y), 1.0, bit(flags, 4.0)) * below;
			float present = house > 0.5 ? step(0.4, hash(vec3(cell.yx, seed + face))) : 1.0;
			float there = upper * present;
			float mask = pane.x * pane.y * there;
			float frameMask = max(frameOut.x * frameOut.y - pane.x * pane.y, 0.0) * there;
			// Rooms are lit by twos; ribbon windows a few bays at a time.
			vec2 roomCell = ribbon > 0.5 ? vec2(floor(cell.x / 3.0), cell.y) : vec2(floor(cell.x / 2.0), cell.y);
			float on = step(hash(vec3(roomCell, seed + face * 13.0)), vGrid.z * uNight * uLit);
			// Inside the pane: 0 at its bottom, 1 at its top; 0 at its left, 1 at its right.
			vec2 p = clamp((f - lo) / (hi - lo), 0.0, 1.0);
			float dressing = hash(vec3(cell, seed + 41.0));
			float curtain = step(dressing, mix(0.15, 0.5, homes)) * step(mix(0.35, 0.65, hash(vec3(cell, seed + 42.0))), abs(p.x - 0.5) * 2.0 + 0.3);
			float blind = (1.0 - homes) * step(0.7, dressing) * step(1.0 - hash(vec3(cell, seed + 43.0)) * 0.7, p.y);
			float slats = 0.85 + 0.15 * step(0.5, fract(p.y * 9.0));
			vec3 depthRoom = interiorRoom(p, view, n, roomCell, seed, on, homes);
			vec3 glass = mix(depthRoom, mirrored(r, seed), clamp((fresnel + 0.14) * (1.0 - on * 0.72), 0.0, 1.0)) * mix(0.72 + 0.28 * light, vec3(1.0), on);
			vec3 cloth = mix(vec3(0.76, 0.72, 0.64) * (0.4 + 0.5 * light), depthRoom * vec3(1.05, 0.94, 0.8) * 0.82, on);
			glass = mix(glass, cloth, curtain * (1.0 - fresnel * 0.45));
			glass = mix(glass, mix(vec3(0.72, 0.72, 0.7) * (0.4 + 0.5 * light), depthRoom * 0.9, on) * slats, blind * (1.0 - fresnel * 0.45));
			// The reveal: the head of the opening shades the top of the pane.
			glass *= 1.0 - 0.32 * smoothstep(0.84, 1.0, p.y) * (1.0 - ribbon) * (1.0 - on * 0.55);
			vec3 glow = room(roomCell, seed) * 1.24;
			vec3 window = mix(glass, lit * 0.75, mullion);
			vec3 average = mix(mix(interior, uFog, 0.3) * 0.8, glow * 0.85, vGrid.z * uNight * uLit);
			float meanShare = house > 0.5 ? 0.16 : ribbon > 0.5 ? 0.42 : balconies > 0.5 ? 0.4 : 0.3;
			float sillRelief = mix(0.78, 1.18, step(f.y, lo.y));
			vec3 frameColour = mix(vec3(0.6, 0.61, 0.62), base, 0.3) * wallLight * sillRelief;
			colour = mix(colour, frameColour, frameMask * 0.84 * detail);
			colour = mix(colour, mix(average, window, detail), mix(meanShare * there, mask, detail));
			// The shop front along the street: panes between pillars, shade from the awning.
			vec2 shopPane = inside(f, vec2(0.08, 0.1), vec2(0.92, 0.75), fw);
			float open = mix(1.0, step(0.35, hash(vec3(cell.x, 2.0, seed))), uNight);
			float shop = bit(flags, 1.0) * (1.0 - house) * step(cell.y, 0.5) * mix(0.7, shopPane.x * shopPane.y, detail);
			vec3 front = mix(mix(interior, mirrored(r, seed), 0.4) * 1.2, vec3(0.76, 0.68, 0.54), uNight * open);
			colour = mix(colour, front * (0.85 + 0.15 * hash(vec3(cell.x, 1.0, seed))), shop * 0.9);
		}
		// Corners a little darker and a pale coping along the top: the box reads as a building.
		colour *= mix(0.8, 1.0, smoothstep(0.0, 0.45, edge));
		colour = mix(colour, wall * light * 1.1, (1.0 - below) * step(vSize.y - 0.45, vLocal.y));
	}
	colour = weathered(colour, n, view, light, kind == 5.0 ? 0.0 : 1.0);
	gl_FragColor = vec4(fogged(colour, distance), 1.0);
}
`;

/** The sky behind everything: its colours, the sun or the moon, stars, clouds and two ridges of far mountains. */
export const skyVertex = /* glsl */ `
varying vec2 vScreen;
void main() {
	vScreen = position.xy;
	gl_Position = vec4(position.xy, 0.9999, 1.0);
}
`;
/**
 * The sky seen along a ray (y up), shared with the walk (../walk): its colours, the sun or the moon,
 * stars, clouds, and far ridges. The ridges stay off the sea's side where uRidgeSea says there is
 * one (uRidgeSide: the side, along z).
 */
export const skyAlong = /* glsl */ `
uniform float uTravel;
uniform float uThick;
uniform float uTower;
uniform float uHaze;
uniform float uSnowLine;
float noise(vec2 p) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	float a = hash(vec3(i, 0.0));
	float b = hash(vec3(i + vec2(1.0, 0.0), 0.0));
	float c = hash(vec3(i + vec2(0.0, 1.0), 0.0));
	float d = hash(vec3(i + vec2(1.0, 1.0), 0.0));
	return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float fbm(vec2 p) {
	float sum = 0.0;
	float amp = 0.5;
	for (int i = 0; i < 5; i++) {
		sum += amp * noise(p);
		p = p * 2.07 + vec2(1.7, 9.2);
		amp *= 0.5;
	}
	return sum;
}
/** A far ridge line: crests folded from noise, bent by more noise so they wander. */
float ridge(float x, float seed) {
	float warp = noise(vec2(x * 0.7, seed + 4.0)) * 0.8;
	float h = 0.0;
	float amp = 0.5;
	float weight = 1.0;
	x += warp;
	for (int i = 0; i < 3; i++) {
		float n = 1.0 - abs(2.0 * noise(vec2(x, seed)) - 1.0);
		n = n * n * weight;
		weight = clamp(n * 1.5, 0.0, 1.0);
		h += amp * n;
		x *= 1.9;
		amp *= 0.45;
	}
	return h;
}
uniform float uRidgeSea;
uniform float uRidgeSide;
vec3 skyAlong(vec3 ray) {
	float up = ray.y;
	float around = atan(ray.x, -ray.z);
	vec3 colour = mix(uFog, uSkyTop, pow(smoothstep(-0.02, 0.55, up), 0.7));
	// Stars at night, hidden by cloud.
	vec2 starCell = floor(vec2(around * 260.0, up * 260.0));
	float star = step(0.994, hash(vec3(starCell, 7.0))) * smoothstep(0.03, 0.2, up) * (1.0 - uCloud);
	colour += vec3(0.55, 0.57, 0.62) * star * uNight * (0.5 + 0.5 * hash(vec3(starCell, 8.0)));
	// The sun, or the moon at night: a soft disc and its glow, dimmed behind cloud.
	float toward = max(dot(ray, uSunDir), 0.0);
	vec3 disc = mix(uSunColour, vec3(0.78, 0.8, 0.84), uNight);
	float veil = 1.0 - uCloud * uThick * 0.9;
	colour += disc * (smoothstep(0.9993, 0.9997, toward) * 0.8 * veil + pow(toward, 60.0) * 0.25 * (1.0 - uNight * 0.6));
	// Clouds: a layer seen in perspective, denser with more cover, lit on the sun's side and grey below.
	float height = max(up, 0.0) + 0.04;
	vec2 deck = vec2(ray.x, -ray.z) / height * 0.35 + vec2(uClock * 0.006 + uTravel * 0.00004, 0.0);
	float shape = fbm(deck * 1.3);
	float cover = smoothstep(1.0 - uCloud * 0.95 - 0.08, 1.12 - uCloud * 0.95, shape + 0.15);
	float lit = clamp(fbm(deck * 1.3 + uSunDir.xz * 0.12) - shape + 0.55, 0.0, 1.0);
	vec3 bright = mix(uSkyAmbient * 1.3, uSunColour * 1.05, 0.45 * (1.0 - uNight) * (1.0 - uThick * 0.7));
	vec3 belly = mix(uSkyAmbient * 0.8, vec3(dot(uSkyAmbient, vec3(0.33))) * 0.7, uThick);
	vec3 cloudColour = mix(belly, bright, lit);
	// Low evening light colours the clouds from below.
	cloudColour = mix(cloudColour, uFog * 1.05, smoothstep(0.2, 0.9, uFog.r - uFog.b) * 0.5);
	// Low over the horizon the deck is seen edge on: the clouds run together into the cover's grey.
	cover = mix(cover, smoothstep(0.2, 0.9, uCloud), 1.0 - smoothstep(0.0, 0.12, up));
	float fade = smoothstep(-0.03, 0.02, up);
	colour = mix(colour, cloudColour, cover * fade * mix(0.75, 0.95, uThick));
	// Towering summer cloud standing on the horizon.
	float column = fbm(vec2(around * 3.0 + uTravel * 0.00005, 0.0)) ;
	float towerTop = 0.05 + 0.3 * smoothstep(0.45, 0.8, column) * uTower;
	float billow = fbm(vec2(around * 14.0, up * 14.0) + uClock * 0.002);
	float towerShape = (1.0 - smoothstep(towerTop - 0.05, towerTop, up - billow * 0.06)) * smoothstep(0.0, 0.03, up) * step(0.01, uTower);
	vec3 towerColour = mix(uSkyAmbient * 1.1, uSunColour * 1.1, clamp(billow + ray.x * uSunDir.x, 0.2, 1.0));
	colour = mix(colour, towerColour, towerShape * 0.9);
	// Three ridges of mountains many kilometres off, sliding by slowly, bluer and paler the further.
	float r1 = ridge(around * 2.4 + uTravel * 0.00009, 3.0) * 0.05 - 0.006;
	float r2 = ridge(around * 3.4 + uTravel * 0.00016 + 9.0, 5.0) * 0.042 - 0.01;
	float r3 = ridge(around * 4.6 + uTravel * 0.00026 + 21.0, 8.0) * 0.034 - 0.014;
	// No ridges out over the open sea.
	float landward = 1.0 - uRidgeSea * smoothstep(-0.25, 0.35, uRidgeSide * normalize(ray.xz + vec2(1e-5)).y);
	r1 = mix(-0.03, r1, landward);
	r2 = mix(-0.03, r2, landward);
	r3 = mix(-0.03, r3, landward);
	// Distant ranges are the horizon's colour, a little darker and bluer the nearer they stand.
	// In mist, rain or snow the far ranges are lost in the air.
	float seen = smoothstep(500.0, 1900.0, uFogDistance);
	vec3 range = mix(uFog, uFog * vec3(0.8, 0.86, 0.94), seen);
	vec3 far = mix(uFog, range, 0.3 * (1.0 - uHaze));
	vec3 mid = mix(uFog, range * 0.94, 0.45 * (1.0 - uHaze));
	vec3 near = mix(uFog, range * 0.88, 0.6 * (1.0 - uHaze));
	// Snow on the far peaks in winter.
	vec3 snowy = mix(uFog, vec3(0.9), 0.35 * (1.0 - uNight * 0.7));
	float snowAmount = max(1.0 - smoothstep(500.0, 3000.0, uSnowLine), uCover) * seen;
	float cap = 0.02 * snowAmount;
	if (up < r1) colour = mix(far, snowy, step(r1 - cap, up) * step(0.01, snowAmount));
	if (up < r2) colour = mix(mid, snowy, step(r2 - cap * 0.8, up) * step(0.01, snowAmount) * 0.8);
	if (up < r3) colour = near;
	if (up < -0.014) colour = uFog;
	return colour;
}
`;

export const skyFragment = /* glsl */ `
${common}
uniform float uAspect;
uniform float uTanHalf;
uniform float uPitch;
uniform float uCrop;
varying vec2 vScreen;
${skyAlong}
void main() {
	// The picture is the top of a taller one: its bottom part is cut away (see scene.ts).
	vec2 screen = vec2(vScreen.x * uCrop, vScreen.y * uCrop + 1.0 - uCrop);
	vec3 ray = normalize(vec3(screen.x * uTanHalf * uAspect, screen.y * uTanHalf, -1.0));
	float c = cos(uPitch);
	float s = sin(uPitch);
	ray = vec3(ray.x, ray.y * c - ray.z * s, ray.y * s + ray.z * c);
	gl_FragColor = vec4(skyAlong(ray), 1.0);
}
`;

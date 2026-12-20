import { common } from "./shaders";

/**
 * Boxes, roof prisms, cylinders and coastal rocks, each instance placed, sized and coloured by
 * its own four vec4s (see city.ts). Includes train-only directional shadow sampling (kept out of
 * shared `common` so `walk` and `submarine` stay unaffected).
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
uniform sampler2D uShadowMap;
uniform mat4 uShadowMatrix;
uniform float uShadowStrength;
uniform vec2 uStationSpan;
uniform vec2 uTunnelSpan;
uniform float uDistanceMod;
varying vec3 vLocal;
varying vec3 vNormal;
varying vec3 vWorld;
varying vec4 vSize;
varying vec4 vLook;
varying vec4 vGrid;

float shadowIgn(vec2 p) {
	return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}
/** 4-tap rotated Poisson PCF shadow test, spatial-only angle for reduced-motion determinism. */
float shadowAt(vec3 worldPos, vec3 n) {
	if (uShadowStrength <= 0.01) return 0.0;
	vec4 sp = uShadowMatrix * vec4(worldPos + n * 0.12, 1.0);
	vec3 sc = sp.xyz / max(sp.w, 1e-4) * 0.5 + 0.5;
	if (sc.z >= 1.0 || sc.z <= 0.0) return 0.0;
	float edge = min(min(sc.x, 1.0 - sc.x), min(sc.y, 1.0 - sc.y));
	float fade = smoothstep(0.0, 0.06, edge);
	if (fade <= 0.0) return 0.0;
	float bias = max(0.001, 0.003 * (1.0 - max(dot(n, uSunDir), 0.0)));
	float ang = shadowIgn(gl_FragCoord.xy) * 6.2831853;
	float ca = cos(ang);
	float sa = sin(ang);
	mat2 rot = mat2(ca, -sa, sa, ca);
	const float r = 1.4 / 768.0;
	float occ = 0.0;
	occ += step(texture2D(uShadowMap, sc.xy + rot * vec2(-0.62, -0.35) * r).r + bias, sc.z);
	occ += step(texture2D(uShadowMap, sc.xy + rot * vec2( 0.58, -0.28) * r).r + bias, sc.z);
	occ += step(texture2D(uShadowMap, sc.xy + rot * vec2(-0.24,  0.66) * r).r + bias, sc.z);
	occ += step(texture2D(uShadowMap, sc.xy + rot * vec2( 0.41,  0.54) * r).r + bias, sc.z);
	return occ * 0.25 * fade;
}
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
/** Structured 8-variant glyph stroke for signage. */
float glyphStroke(vec2 lc, float gType) {
	float barH = step(abs(lc.y - 0.52), 0.11) * step(0.12, lc.x) * step(lc.x, 0.88);
	float barT = step(abs(lc.y - 0.78), 0.09) * step(0.14, lc.x) * step(lc.x, 0.86);
	float barB = step(abs(lc.y - 0.24), 0.09) * step(0.14, lc.x) * step(lc.x, 0.86);
	float stemC = step(abs(lc.x - 0.50), 0.10) * step(0.14, lc.y) * step(lc.y, 0.86);
	float stemL = step(abs(lc.x - 0.24), 0.09) * step(0.14, lc.y) * step(lc.y, 0.86);
	float stemR = step(abs(lc.x - 0.76), 0.09) * step(0.14, lc.y) * step(lc.y, 0.86);
	float diag = step(abs((lc.x + lc.y) - 1.0), 0.11) * step(0.14, lc.x) * step(lc.x, 0.86);
	float ring = step(abs(length(lc - 0.5) - 0.29), 0.09);
	if (gType < 0.125) return max(barH, stemC);
	if (gType < 0.25) return max(max(barT, barB), stemL);
	if (gType < 0.375) return max(max(barT, barH), max(stemL, stemR));
	if (gType < 0.50) return max(max(barT, barB), stemC);
	if (gType < 0.625) return max(barT, max(stemL, diag));
	if (gType < 0.75) return max(ring, barH * step(0.45, lc.x));
	if (gType < 0.875) return max(max(stemL, stemR), barH);
	return max(max(barT, barB), max(stemL, stemR));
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
		gl_FragColor = vec4(fogged(base, distance * 0.6), 1.0);
		return;
	}
	float sunRaw = max(dot(n, uSunDir), 0.0) * uSunStrength;
	float occ = shadowAt(vWorld, n);
	float sOcc = occ * uShadowStrength;
	float sun = sunRaw * (1.0 - sOcc * 0.90);
	vec3 ambient = mix(uGroundAmbient, uSkyAmbient, n.y * 0.5 + 0.5) * mix(vec3(1.0), vec3(0.74, 0.78, 0.86), sOcc);
	// Subtle extra upward bounce on downward station undersides so ceilings never crush to black.
	float isStation = bit(flags, 64.0);
	if (isStation > 0.5 && n.y < -0.3) {
		ambient = max(ambient, mix(uGroundAmbient, uSkyAmbient, 0.45) * 1.15);
		// Soft warm-white bounce along the two canopy fluorescent rows (vLocal.z near +1.2 and -1.8).
		float strip = exp(-pow(abs(vLocal.z - 1.2) / 1.8, 2.0)) + exp(-pow(abs(vLocal.z + 1.8) / 1.8, 2.0));
		ambient += vec3(0.24, 0.23, 0.20) * strip * (0.45 + 0.55 * uNight);
	}
	// Analytical occlusion & periodic practical lights inside tunnels and under station canopies.
	float worldAlong = vWorld.x + uDistanceMod;
	float inStation = smoothstep(uStationSpan.x - 0.8, uStationSpan.x + 0.8, vWorld.x)
		* (1.0 - smoothstep(uStationSpan.y - 0.8, uStationSpan.y + 0.8, vWorld.x))
		* step(-9.9, vWorld.z) * step(vWorld.z, -1.3) * step(vWorld.y, 12.55);
	float inTunnel = smoothstep(uTunnelSpan.x - 2.0, uTunnelSpan.x + 4.0, vWorld.x)
		* (1.0 - smoothstep(uTunnelSpan.y - 4.0, uTunnelSpan.y + 2.0, vWorld.x))
		* step(-5.5, vWorld.z) * step(vWorld.z, -3.5);
	if (inStation > 0.01) {
		sun *= 1.0 - 0.65 * inStation;
		float bay = abs(fract(worldAlong / 9.0) - 0.5) * 9.0;
		float pool = exp(-bay * bay * 0.16) * smoothstep(7.8, 11.8, vWorld.y);
		ambient += vec3(0.32, 0.30, 0.27) * pool * inStation * (0.14 + 0.86 * uNight);
	}
	if (inTunnel > 0.01) {
		sun *= 1.0 - inTunnel;
		ambient *= mix(1.0, 0.18, inTunnel);
		float lampDx = abs(fract((worldAlong - 3.0) / 12.0) - 0.5) * 12.0;
		float lampDy = vWorld.y - 10.7;
		float lampPool = exp(-(lampDx * lampDx * 0.12 + lampDy * lampDy * 0.14));
		ambient += vec3(0.75, 0.58, 0.38) * lampPool * inTunnel * 0.65;
	}
	vec3 light = ambient + uSunColour * sun;

#ifdef CLEAR_GLASS
	// See-through station windscreens and stair heads: opaque aluminium frame + Fresnel tinted glass.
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
	vec3 outCol = fogged(mix(glassCol, frameCol, frame), distance);
	gl_FragColor = vec4(outCol, alpha);
	return;
#endif

	if (kind == 7.0) {
		// Clean rails and posts without noisy screen-space random dither speckles at distance.
		float postSpacing = 0.24;
		float bars = 1.0 - smoothstep(0.04, 0.04 + fm.x * 1.4, abs(fract(across / postSpacing) - 0.5) * postSpacing);
		float rails = step(vSize.y - 0.09, vLocal.y) + step(vLocal.y, 0.08);
		float postsOnly = 1.0 - smoothstep(0.07, 0.07 + fm.x * 1.4, abs(fract(across / 2.4) - 0.5) * 2.4);
		float far = smoothstep(0.05, 0.16, fm.x);
		float keep = mix(max(bars, rails), max(rails, postsOnly), far);
		if (keep < 0.45) discard;
		vec3 fenceCol = base * light;
		gl_FragColor = vec4(fogged(fenceCol, distance), 1.0);
		return;
	}

	if (kind == 6.0) {
		// Signage: framed plate, tenant bands on tall vertical signs, 8-variant strokes, capped night glow.
		float wide = side ? vSize.z : vSize.x;
		vec2 at = metres + vec2(0.5 * wide, 0.0);
		float hSize = max(vSize.y, 0.01);
		vec2 uvSign = vec2(at.x / max(wide, 0.01), at.y / hSize);
		float borderX = min(uvSign.x, 1.0 - uvSign.x) * wide;
		float borderY = min(uvSign.y, 1.0 - uvSign.y) * hSize;
		float frameRim = 1.0 - smoothstep(0.04, 0.11, min(borderX, borderY));
		bool upright = hSize > wide * 1.35;
		vec3 plateBase = base;
		float tenantDiv = 0.0;
		if (upright && hSize > 5.0) {
			float bandH = 3.2;
			float bandIdx = floor(at.y / bandH);
			float bandF = fract(at.y / bandH);
			tenantDiv = 1.0 - smoothstep(0.0, 0.05, min(bandF, 1.0 - bandF));
			float pickB = hash(vec3(bandIdx, seed, 19.0));
			vec3 alt = pickB < 0.35 ? base : pickB < 0.65 ? vec3(0.84, 0.82, 0.78) : vec3(0.52, 0.62, 0.68);
			plateBase = mix(base, alt, 0.65);
		}
		float size = upright ? clamp(0.68 * wide, 0.28, 0.85) : clamp(0.46 * hSize, 0.28, 1.1);
		vec2 lane = upright
			? vec2(at.x - 0.5 * (wide - size), at.y - 0.25)
			: vec2(at.x - 0.28, at.y - 0.5 * (hSize - size));
		vec2 ch = lane / max(size, 0.05);
		vec2 index = floor(ch);
		vec2 lc = fract(ch);
		float inRow = upright
			? step(0.0, ch.x) * step(ch.x, 1.0) * step(0.0, ch.y) * step(lane.y, hSize - 0.45)
			: step(0.0, ch.y) * step(ch.y, 1.0) * step(0.0, ch.x) * step(lane.x, wide - 0.45);
		float glyph = glyphStroke(lc, hash(vec3(index, seed + 71.0)));
		// Lower width threshold (0.32 m) fixes blank front faces on narrow projecting signs.
		float ink = inRow * glyph * step(0.32, wide) * (1.0 - smoothstep(0.08, 0.20, max(fm.x, fm.y) / max(size, 0.05)));
		vec3 panelDay = mix(plateBase * light, plateBase * light * 0.68, max(frameRim * 0.85, tenantDiv * 0.55));
		vec3 panelNight = mix(plateBase * 0.86, plateBase * 1.02, frameRim * 0.4) * (1.0 - tenantDiv * 0.35);
		vec3 panel = mix(panelDay, panelNight, uNight * 0.9);
		vec3 inkCol = mix(plateBase * light * 0.22, vec3(0.95, 0.92, 0.84) * 1.04, uNight * 0.72 * step(0.5, dot(plateBase, vec3(0.33))));
		vec3 darkInk = mix(plateBase * 0.16, vec3(0.18, 0.2, 0.22), uNight);
		vec3 chosenInk = dot(plateBase, vec3(0.33)) > 0.62 ? darkInk : inkCol;
		vec3 painted = mix(panel, chosenInk, ink * 0.9);
		gl_FragColor = vec4(fogged(painted, distance * 0.8), 1.0);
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
		gl_FragColor = vec4(fogged(rail, distance), 1.0);
		return;
	}

#ifdef ROCK
	// Coastal rocks and tetrapods: angular grain, strata, wet darkening & white splash collar at waterline.
	float gRock = solidNoise(vWorld.xz * 0.45 + vWorld.y * 0.6) * 0.6 + solidNoise(vWorld.xy * 1.4 + seed) * 0.4;
	float strata = 0.5 + 0.5 * sin(vWorld.y * 3.2 + gRock * 2.5);
	vec3 rockCol = base * (0.72 + 0.42 * gRock + 0.10 * strata);
	vec3 rockN = normalize(n + vec3(dFdx(gRock), 0.0, dFdy(gRock)) * 0.45);
	float rSun = max(dot(rockN, uSunDir), 0.0) * uSunStrength * (1.0 - occ * uShadowStrength * 0.6);
	vec3 rLight = mix(uGroundAmbient, uSkyAmbient, rockN.y * 0.5 + 0.5) + uSunColour * rSun;
	float wetBand = 1.0 - smoothstep(-0.4, 0.75, vWorld.y);
	rockCol *= 1.0 - 0.34 * wetBand;
	float splash = (1.0 - smoothstep(0.0, 0.22, abs(vWorld.y + 0.35 + sin(uClock * 1.3 + vWorld.x * 0.6) * 0.08)));
	rockCol = weathered(rockCol * rLight, rockN, view, rLight, 0.85);
	rockCol = mix(rockCol, vec3(0.86, 0.89, 0.90) * rLight, splash * 0.55);
	gl_FragColor = vec4(fogged(rockCol, distance), 1.0);
	return;
#endif

#ifdef PRISM
	// Gable roof shader: Japanese ceramic tiles (kawara), slate shingles, or standing-seam metal.
	if (kind == 1.0 && abs(n.y) > 0.22) {
		float stylePick = hash(vec3(seed, 3.0, 11.0));
		float runX = abs(n.x) > abs(n.z) ? vLocal.z : vLocal.x;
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
			bool alongZ = abs(n.x) > abs(n.z);
			float ribTilt = cos(runX * 19.0) * 0.22 * detailR;
			roofN = normalize(n + vec3(alongZ ? 0.0 : ribTilt, -0.14 * (1.0 - smoothstep(0.0, 0.2, rowLap)) * detailR, alongZ ? ribTilt : 0.0));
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
		}
		// Ridge cap along the peak and shade near the eaves.
		float ridge = step(vSize.y - 0.22, vLocal.y);
		roofCol = mix(roofCol, base * 0.62, ridge * 0.7);
		roofCol *= 0.82 + 0.18 * smoothstep(0.0, 0.45, vLocal.y);
		float rSun = max(dot(roofN, uSunDir), 0.0) * uSunStrength * (1.0 - occ * uShadowStrength * 0.7);
		vec3 rLight = ambient + uSunColour * rSun;
		vec3 litRoof = weathered(roofCol * rLight, roofN, view, rLight, 1.0);
		gl_FragColor = vec4(fogged(litRoof, distance), 1.0);
		return;
	}
#endif

	float walled = kind == 0.0 || kind == 2.0 || kind == 4.0 || kind == 5.0 ? 1.0 : 0.0;
	// Ground contact darkening based on local height so buildings on raised ground still ground cleanly.
	float foot = mix(1.0, mix(0.62, 1.0, smoothstep(0.0, 4.5, vLocal.y)), walled);
	float gap = walled > 0.5 ? side_shade(max(fromFront, 0.0), kind) : 1.0;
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
		} else if (matPick < 0.42 && ribbon < 0.5) {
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

		float fresnel = 0.12 + 0.88 * pow(1.0 - max(dot(view, n), 0.0), 3.0);
		vec3 r = reflect(-view, n);
		vec3 interior = vec3(0.09, 0.1, 0.12) * (0.8 + 0.45 * hash(vec3(cell, seed + 40.0))) + uSkyAmbient * 0.12;
		if (kind == 5.0) {
			vec3 tilt = vec3(hash(vec3(cell, seed + 50.0)) - 0.5, hash(vec3(cell.yx, seed + 51.0)) - 0.5, 0.0) * 0.08;
			vec3 mirror = mirrored(normalize(r + tilt), seed);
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
			float there = upper * present;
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
		colour *= mix(0.82, 1.0, smoothstep(0.0, 0.42, edge));
		colour = mix(colour, wall * light * 1.08, (1.0 - below) * step(vSize.y - 0.45, vLocal.y));
	}
	if (kind == 1.0 && isStation > 0.5) {
		float detailS = 1.0 - smoothstep(0.06, 0.22, max(length(fwidth(vWorld.xz)), 1e-4));
		if (n.y > 0.5 && vWorld.y < 10.2) {
			if (base.r > 0.65 && base.b < 0.45) {
				// Yellow tactile paving blocks (点字ブロック): 0.3m tiles with raised studs or guide bars.
				vec2 tUv = fract(vWorld.xz / 0.30);
				float tJoint = 1.0 - smoothstep(0.0, 0.05, min(min(tUv.x, 1.0 - tUv.x), min(tUv.y, 1.0 - tUv.y)));
				bool guideLine = vWorld.z < -4.5;
				float relief = guideLine
					? smoothstep(0.09, 0.16, abs(fract(vWorld.z / 0.075) - 0.5)) * step(0.1, tUv.x) * step(tUv.x, 0.9)
					: (1.0 - smoothstep(0.12, 0.22, length(fract(tUv * 5.0) - 0.5))) * step(0.08, tUv.x) * step(tUv.x, 0.92) * step(0.08, tUv.y) * step(tUv.y, 0.92);
				colour *= mix(1.0, (0.94 + 0.13 * relief) * (1.0 - 0.14 * tJoint), detailS);
			} else {
				// Subtle 0.6m × 0.6m anti-slip platform terrazzo paving tiles.
				vec2 pCell = floor(vWorld.xz / 0.60);
				vec2 pUv = fract(vWorld.xz / 0.60);
				float pJoint = 1.0 - smoothstep(0.0, 0.03, min(min(pUv.x, 1.0 - pUv.x), min(pUv.y, 1.0 - pUv.y)));
				float pVar = (hash(vec3(pCell, 13.0)) - 0.5) * 0.06;
				float grit = (solidNoise(vWorld.xz * 7.5) - 0.5) * 0.035;
				colour *= mix(1.0, (1.0 + pVar + grit) * (1.0 - 0.10 * pJoint), detailS);
			}
		} else if (n.y < -0.5 && vWorld.y > 11.5) {
			// Ribbed metal-deck / acoustic ceiling panels under the canopy.
			float rib = 0.5 + 0.5 * sin(vWorld.x * 19.63);
			float panelJoint = 1.0 - smoothstep(0.0, 0.02, min(fract(vWorld.x / 2.5), 1.0 - fract(vWorld.x / 2.5)));
			float seamZ = 1.0 - smoothstep(0.0, 0.02, min(fract(vWorld.z / 2.4), 1.0 - fract(vWorld.z / 2.4)));
			colour *= mix(1.0, (0.92 + 0.11 * rib) * (1.0 - 0.14 * max(panelJoint, seamZ)), detailS);
		}
	}
	colour = weathered(colour, n, view, light, kind == 5.0 ? 0.0 : 1.0);
	gl_FragColor = vec4(sunFogged(colour, distance, view), 1.0);
}
`;

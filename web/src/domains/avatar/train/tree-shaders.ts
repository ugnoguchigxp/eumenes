import { common } from "./shaders";

/**
 * Procedural trees driven by a shared 4x2 foliage atlas (`uLeafAtlas`):
 * - R: leaf AO & vein brightness, G: subtle warm/cool shift, B: upward snow mask (<=0.08 = bark twig), A: alpha
 * Bark uses species-specific procedural grain (birch lenticels, pine plates, bamboo nodes, cedar furrows)
 * plus ground-contact AO. Far cards sample a 2-row impostor atlas rendered with sharpened edges.
 */
export const treeVertex = /* glsl */ `
attribute vec4 aPart;
#ifndef PICTURE
attribute vec4 aTree;
attribute vec4 aLook;
#endif
uniform float uClock;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec2 vUv;
varying vec4 vPart;
varying vec2 vLook;
varying float vLocalY;
void main() {
#ifdef PICTURE
	vec4 tree = vec4(0.0, 0.0, 0.0, 1.0);
	vec4 look = vec4(0.0, 0.0, 1.0, 0.0);
#else
	vec4 tree = aTree;
	vec4 look = aLook;
#endif
	float c = cos(look.x);
	float s = sin(look.x);
	vec3 p = position;
	// Gentle crown sway plus crisp leaf micro-flutter in the breeze.
	float sway = sin(uClock * 1.25 + look.y + p.y * 0.38) * 0.028 * p.y * aPart.x;
	float flutter = sin(uClock * 3.1 + aPart.y * 0.17 + p.x * 2.3) * 0.024 * aPart.x * (0.4 + 0.6 * uv.y);
	p.x += sway + flutter;
	p.z += sway * 0.6 + flutter * 0.5;
	p = vec3(p.x * c - p.z * s, p.y, p.x * s + p.z * c);
	vec3 n = vec3(normal.x * c - normal.z * s, normal.y, normal.x * s + normal.z * c);
	vec4 world = modelMatrix * vec4(p * tree.w + tree.xyz, 1.0);
	vWorld = world.xyz;
	vNormal = n;
	vUv = uv;
	vPart = aPart;
	vLook = look.yz;
	vLocalY = position.y;
	gl_Position = projectionMatrix * viewMatrix * world;
}
`;

export const treeFragment = /* glsl */ `
${common}
uniform sampler2D uLeafAtlas;
#if defined(WALK_SHADOW) && !defined(PICTURE)
uniform sampler2D uShadowMap;
uniform mat4 uShadowMatrix;
uniform float uShadowStrength;
float treeSunVis(vec3 worldPos, vec3 n) {
	if (uShadowStrength <= 0.01) return 1.0;
	vec4 sp = uShadowMatrix * vec4(worldPos + n * 0.12, 1.0);
	vec3 sc = sp.xyz / max(sp.w, 1e-4) * 0.5 + 0.5;
	if (sc.z >= 1.0 || sc.z <= 0.0) return 1.0;
	float edge = min(min(sc.x, 1.0 - sc.x), min(sc.y, 1.0 - sc.y));
	float fade = smoothstep(0.0, 0.08, edge);
	if (fade <= 0.0) return 1.0;
	float bias = 0.0022;
	float o1 = step(texture2D(uShadowMap, sc.xy + vec2(-0.8, -0.5) / 1024.0).r + bias, sc.z);
	float o2 = step(texture2D(uShadowMap, sc.xy + vec2( 0.8,  0.5) / 1024.0).r + bias, sc.z);
	return 1.0 - (o1 + o2) * 0.5 * fade * uShadowStrength * 0.65;
}
#else
float treeSunVis(vec3 worldPos, vec3 n) { return 1.0; }
#endif
varying vec3 vWorld;
varying vec3 vNormal;
varying vec2 vUv;
varying vec4 vPart;
varying vec2 vLook;
varying float vLocalY;

float barkNoise(vec2 p) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	float a = hash(vec3(i, 13.0));
	float b = hash(vec3(i + vec2(1.0, 0.0), 13.0));
	float c = hash(vec3(i + vec2(0.0, 1.0), 13.0));
	float d = hash(vec3(i + vec2(1.0, 1.0), 13.0));
	return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

vec3 speciesLeafColor(float species, float tuft) {
	float pick = hash(vec3(tuft, 5.0, 9.0));
	if (species == 1.0) {
		// Cedar / Hinoki: deep evergreen, slightly russet in deep winter.
		vec3 base = mix(uEvergreen * 0.88, vec3(0.24, 0.31, 0.25), 0.25);
		return mix(base, base * vec3(1.12, 0.94, 0.84), uBare * 0.45);
	}
	if (species == 2.0) {
		// Cherry: pale blossom pink in spring, calm green in summer, warm russet in autumn.
		vec3 leaf = mix(uLeaf * vec3(0.95, 1.0, 0.92), vec3(0.64, 0.4, 0.31), uAutumn * 0.85);
		vec3 petal = mix(vec3(0.86, 0.72, 0.76), vec3(0.92, 0.83, 0.85), pick);
		return mix(leaf, petal, uBlossom);
	}
	if (species == 3.0) {
		// Black/Red pine: darker cool blue-green needles.
		return mix(uEvergreen * vec3(0.76, 0.86, 0.84), uEvergreen * 0.9, pick * 0.4);
	}
	if (species == 4.0) {
		// Bamboo: fresh muted blue-olive green.
		return mix(uLeaf * vec3(0.9, 1.05, 0.82), vec3(0.42, 0.54, 0.34), 0.45);
	}
	if (species == 5.0) {
		// Maple (momiji): fresh green turning muted crimson/vermilion in autumn.
		vec3 summer = uLeaf * vec3(0.96, 1.04, 0.88);
		vec3 turned = pick < 0.5 ? vec3(0.68, 0.28, 0.24) : vec3(0.74, 0.4, 0.25);
		return mix(summer, turned, uAutumn);
	}
	if (species == 6.0) {
		// Birch: bright airy yellow-green turning clear soft gold in autumn.
		vec3 summer = uLeaf * vec3(1.06, 1.08, 0.92);
		vec3 turned = pick < 0.55 ? vec3(0.76, 0.68, 0.34) : vec3(0.68, 0.58, 0.3);
		return mix(summer, turned, uAutumn);
	}
	if (species == 7.0) {
		// Ginkgo: calm green turning vibrant muted gold in autumn.
		vec3 summer = uLeaf * vec3(0.94, 1.0, 0.86);
		vec3 turned = mix(vec3(0.78, 0.68, 0.3), vec3(0.82, 0.72, 0.34), pick);
		return mix(summer, turned, uAutumn);
	}
	return broadleaf(tuft);
}

vec3 speciesBark(float species, vec2 uv, float y, float seed) {
	float grain = barkNoise(vec2(uv.x * 10.0 + seed, y * 1.4));
	float fine = barkNoise(vec2(uv.x * 24.0, y * 4.2));
	if (species == 6.0) {
		// Birch: pale chalky bark, dark horizontal lenticels and dark rough foot.
		float lenticel = smoothstep(0.68, 0.86, barkNoise(vec2(uv.x * 3.5 + seed, y * 11.0)));
		float footDark = 1.0 - smoothstep(0.2, 1.65, y + fine * 0.45);
		vec3 whiteBark = vec3(0.75, 0.74, 0.71) * (0.9 + 0.14 * grain);
		whiteBark = mix(whiteBark, vec3(0.22, 0.21, 0.2), lenticel * 0.72);
		return mix(whiteBark, vec3(0.24, 0.22, 0.2), footDark * 0.78);
	}
	if (species == 4.0) {
		// Bamboo culm: muted green with crisp pale node rings.
		float node = 1.0 - smoothstep(0.0, 0.09, abs(fract(y * 1.35) - 0.5));
		vec3 culm = mix(vec3(0.36, 0.44, 0.3), vec3(0.46, 0.5, 0.34), grain);
		return mix(culm, vec3(0.62, 0.6, 0.48), node * 0.65);
	}
	if (species == 2.0) {
		// Cherry: dark plum-brown with horizontal bands.
		float band = smoothstep(0.58, 0.82, barkNoise(vec2(uv.x * 3.0, y * 9.0)));
		vec3 base = vec3(0.31, 0.24, 0.23) * (0.86 + 0.24 * grain);
		return mix(base, vec3(0.46, 0.36, 0.33), band * 0.5);
	}
	if (species == 3.0) {
		// Pine: dark fissured plates lower down, warmer reddish upper trunk.
		float plate = smoothstep(0.35, 0.7, barkNoise(vec2(uv.x * 7.0, y * 2.2)));
		vec3 low = mix(vec3(0.24, 0.21, 0.19), vec3(0.36, 0.3, 0.26), plate);
		vec3 high = vec3(0.46, 0.33, 0.26) * (0.88 + 0.22 * fine);
		return mix(low, high, smoothstep(3.2, 6.8, y));
	}
	if (species == 1.0) {
		// Cedar: reddish-brown fibrous vertical strips.
		float strip = barkNoise(vec2(uv.x * 16.0 + seed, y * 0.65));
		return mix(vec3(0.3, 0.22, 0.18), vec3(0.44, 0.32, 0.25), strip);
	}
	// Broadleaf, maple and ginkgo: cool grey-brown furrowed bark.
	float furrow = barkNoise(vec2(uv.x * 12.0 + seed, y * 1.1));
	return mix(vec3(0.28, 0.26, 0.24), vec3(0.42, 0.39, 0.35), furrow * 0.75 + fine * 0.25);
}

void main() {
	float leafy = step(0.5, vPart.x);
	float species = floor(vPart.w + 0.5);
	float tuft = floor(vPart.y + 0.5) + floor(vLook.x + 0.5);
	bool deciduous = species == 0.0 || species == 2.0 || species == 5.0 || species == 6.0 || species == 7.0;
	vec3 n = normalize(vNormal);
	vec3 toEye = cameraPosition - vWorld;
	float distance = length(toEye);
	vec3 view = toEye / distance;

	// Atlas lookup taken unconditionally for clean mip derivatives.
	float tileCol = mod(species, 4.0);
	float tileRow = floor(species / 4.0);
	vec2 uvInTile = clamp(vUv, vec2(0.006), vec2(0.994));
	vec2 atlasUv = vec2((tileCol + uvInTile.x) * 0.25, 1.0 - (tileRow + 1.0 - uvInTile.y) * 0.5);
	vec4 tex = texture2D(uLeafAtlas, atlasUv);

	float alpha = 1.0;
	float sunVis = treeSunVis(vWorld, n);
	vec3 colour;
	if (leafy > 0.5) {
		bool isTwig = tex.b < 0.08;
#ifdef PICTURE
		alpha = smoothstep(0.28, 0.62, tex.a);
		if (alpha < 0.08) discard;
#else
		alpha = tex.a;
		if (alpha < 0.04) discard;
#endif
		// Through autumn into winter deciduous leaf sprays fall, all of them by deep winter.
		// The twigs painted in the sheet go too, but for a few near the branches: on their own they
		// hang in the air as dark scribbles, apart from the tree.
		if (deciduous) {
			float winterTrim = smoothstep(0.6, 0.92, uBare);
			if (isTwig) {
				if (hash(vec3(tuft, 5.0, 2.0)) < 0.92 * winterTrim) discard;
			} else if (hash(vec3(tuft, 3.0, 7.0)) < mix(uBare, 1.0, winterTrim)) discard;
		}
		if (isTwig) {
			vec3 light = mix(uGroundAmbient, uSkyAmbient, n.y * 0.5 + 0.5) + uSunColour * max(dot(n, uSunDir), 0.0) * uSunStrength * 0.6 * sunVis;
			colour = speciesBark(species, vUv, vLocalY, vLook.x) * (0.72 + 0.32 * tex.r) * light;
		} else {
			vec3 baseLeaf = speciesLeafColor(species, tuft);
			// Dead-leaf muting for the few hardy leaves clinging on in deep winter.
			if (deciduous) baseLeaf = mix(baseLeaf, vec3(0.42, 0.36, 0.3), smoothstep(0.65, 0.95, uBare));
			// Within-spray AO and subtle warm/cool leaf variation from the packed atlas.
			float hueShift = (tex.g - 0.5) * 0.14;
			vec3 varied = baseLeaf * (0.65 + 0.45 * tex.r) * vec3(1.0 + hueShift, 1.0 + hueShift * 0.3, 1.0 - hueShift);
			varied *= vLook.y * (0.9 + 0.2 * hash(vec3(tuft, 1.0, 1.0)));

			float sun = max(dot(n, uSunDir), 0.0) * sunVis;
			float sss = pow(max(-dot(view, uSunDir), 0.0), 2.5) * 0.35 * tex.r * uSunStrength * sunVis;
			float ao = 0.4 + 0.6 * vPart.z;
			vec3 light = mix(uGroundAmbient, uSkyAmbient, n.y * 0.5 + 0.5) * ao + uSunColour * (sun * uSunStrength * ao);
			colour = varied * light + mix(varied, uSunColour * vec3(1.0, 0.94, 0.72), 0.42) * sss;

			// Continuous upward snow accumulation replaces blotchy per-card masks.
			float snowMask = smoothstep(0.22, 0.72, n.y * 0.65 + tex.b * 0.45 - 0.1) * uCover;
			vec3 snowLight = mix(uGroundAmbient, uSkyAmbient, 0.85) + uSunColour * uSunStrength * max(n.y, 0.2) * sunVis;
			colour = mix(colour, vec3(0.86, 0.88, 0.91) * snowLight, snowMask * 0.92);
		}
	} else {
		float contactAo = 0.65 + 0.35 * smoothstep(0.0, 1.6, vLocalY);
		float sun = max(dot(n, uSunDir), 0.0) * uSunStrength * sunVis;
		vec3 light = (mix(uGroundAmbient, uSkyAmbient, n.y * 0.5 + 0.5) + uSunColour * sun) * contactAo;
		vec3 bark = speciesBark(species, vUv, vLocalY, vLook.x) * vLook.y;
		colour = weathered(bark * light, n, view, light, 0.55);
	}
#ifdef PICTURE
	gl_FragColor = vec4(colour * alpha, alpha);
#else
	gl_FragColor = vec4(sunFogged(colour, distance, view), alpha);
#endif
}
`;

/**
 * Far tree impostor card sampling the 2-row impostor atlas rendered by `createTreeKit`.
 * `uFrames[model]` packs `(u0, v0, halfWide, high)`, and `uCellUv` is `(cellU, cellV)`.
 */
export const cardVertex = /* glsl */ `
attribute vec4 aAt;
attribute vec4 aKind;
uniform vec4 uFrames[MODELS];
uniform vec2 uCellUv;
#ifdef NEAR_CUT
uniform float uCardNear;
uniform vec4 uHole;
#endif
varying vec2 vUv;
varying vec3 vWorld;
varying float vShade;
varying float vTint;
void main() {
	int model = int(aKind.x + 0.5);
	vec4 frame = uFrames[model];
	float widthVar = 0.9 + 0.22 * fract(aKind.y * 0.618);
	float wide = frame.z * 2.0 * aAt.w * widthVar;
	float high = frame.w * aAt.w;
	vec3 base = (modelMatrix * vec4(aAt.xyz, 1.0)).xyz;
	vec3 toEye = cameraPosition - base;
#ifdef NEAR_CUT
	if (length(toEye.xz) < uCardNear || (base.x > uHole.x && base.x < uHole.z && base.z > uHole.y && base.z < uHole.w)) {
		gl_Position = vec4(0.0, 0.0, -2.0, 1.0);
		return;
	}
#endif
	vec3 right = normalize(vec3(toEye.z, 0.0, -toEye.x));
	vec3 world = base + right * position.x * wide + vec3(0.0, position.y * high, 0.0);
	float flip = step(0.5, fract(aKind.y * 0.37));
	float u = mix(position.x + 0.5, 0.5 - position.x, flip);
	float pad = 0.002;
	float uc = clamp(u, pad, 1.0 - pad);
	float vc = clamp(position.y, pad, 1.0 - pad);
	vUv = vec2(frame.x + uc * uCellUv.x, frame.y + vc * uCellUv.y);
	vWorld = world;
	vShade = aKind.z;
	vTint = fract(aKind.y * 0.29) - 0.5;
	gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;

export const cardFragment = /* glsl */ `
${common}
uniform sampler2D uSheet;
varying vec2 vUv;
varying vec3 vWorld;
varying float vShade;
varying float vTint;
void main() {
	vec4 picture = texture2D(uSheet, vUv);
	if (picture.a < 0.05) discard;
	float distance = length(cameraPosition - vWorld);
	// Un-premultiply sharpened impostor texels to eliminate dark halos on distant crowns.
	vec3 colour = picture.rgb / max(picture.a, 0.14);
	colour *= vec3(1.0 + vTint * 0.08, 1.0, 1.0 - vTint * 0.08);
	float alpha = clamp(picture.a * (1.0 + distance / 260.0), 0.0, 1.0);
	gl_FragColor = vec4(fogged(colour * vShade, distance), alpha);
}
`;

export const treeShadowVertex = /* glsl */ `
attribute vec4 aPart;
attribute vec4 aTree;
attribute vec4 aLook;
uniform float uClock;
varying vec2 vUv;
varying vec4 vPart;
varying float vSeed;
void main() {
	float c = cos(aLook.x);
	float s = sin(aLook.x);
	vec3 p = position;
	float sway = sin(uClock * 1.25 + aLook.y + p.y * 0.38) * 0.028 * p.y * aPart.x;
	float flutter = sin(uClock * 3.1 + aPart.y * 0.17 + p.x * 2.3) * 0.024 * aPart.x * (0.4 + 0.6 * uv.y);
	p.x += sway + flutter;
	p.z += sway * 0.6 + flutter * 0.5;
	p = vec3(p.x * c - p.z * s, p.y, p.x * s + p.z * c);
	vec4 world = modelMatrix * vec4(p * aTree.w + aTree.xyz, 1.0);
	vUv = uv;
	vPart = aPart;
	vSeed = aLook.y;
	gl_Position = projectionMatrix * viewMatrix * world;
}
`;

export const treeShadowFragment = /* glsl */ `
uniform sampler2D uLeafAtlas;
uniform float uBare;
varying vec2 vUv;
varying vec4 vPart;
varying float vSeed;
float shadowHash(vec3 p) {
	p = fract(p * 0.3183099 + vec3(0.71, 0.113, 0.419));
	p *= 17.0;
	return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
void main() {
	if (vPart.x > 0.5) {
		float species = floor(vPart.w + 0.5);
		float tileCol = mod(species, 4.0);
		float tileRow = floor(species / 4.0);
		vec2 uvInTile = clamp(vUv, vec2(0.006), vec2(0.994));
		vec2 atlasUv = vec2((tileCol + uvInTile.x) * 0.25, 1.0 - (tileRow + 1.0 - uvInTile.y) * 0.5);
		vec4 tex = texture2D(uLeafAtlas, atlasUv);
		if (tex.a < 0.42) discard;
		bool isTwig = tex.b < 0.08;
		bool deciduous = species == 0.0 || species == 2.0 || species == 5.0 || species == 6.0 || species == 7.0;
		if (deciduous) {
			float tuft = floor(vPart.y + 0.5) + floor(vSeed + 0.5);
			float winterTrim = smoothstep(0.6, 0.92, uBare);
			if (isTwig) {
				if (shadowHash(vec3(tuft, 5.0, 2.0)) < 0.92 * winterTrim) discard;
			} else if (shadowHash(vec3(tuft, 3.0, 7.0)) < mix(uBare, 1.0, winterTrim)) discard;
		}
	}
	gl_FragColor = vec4(1.0);
}
`;

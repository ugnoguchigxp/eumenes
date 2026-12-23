import { boxVaryings } from "../megacity/box-glsl";
import { streetLight } from "../megacity/light-glsl";
import { houseFront, openings } from "./house-glsl";
import { FOOTING, Kind, type KindName } from "./kinds";
import { Shape } from "./shape-glsl";
import { works } from "./works-glsl";

const is = (...names: KindName[]) =>
	names.map((name) => `kind == ${Kind[name]}`).join(" || ");

/** Everything that is built in the town, but for the ground. */
export const townFragment = /* glsl */ `
${streetLight}
${boxVaryings}
${openings}
${houseFront}
${works}
void main() {
	int kind = int(vSize.w + 0.5);
	vec3 n = normalize(vNormal);
	vec3 face = normalize(vFace);
	float seed = floor(vTint.w + 0.5);
	float dist = length(cameraPosition - vWorld);
	vec3 rd = (vWorld - cameraPosition) / dist;
	float s = vPath.x;
	float u = vPath.y;
	bool level = abs(n.y) > 0.5;
	// Metres over its face, from its left foot as it is seen.
#if SHAPE == ${Shape.turned}
	bool along = true;
	vec2 size = vec2(vSize.x, vSize.y);
	float around = 3.14159 * vSize.x;
	vec2 m = vec2(atan(vAt.z, vAt.x) * vSize.x * 0.5 + around * 0.5, vAt.y);
#else
	bool along = abs(n.z) > 0.5;
	vec2 size = vec2(along ? vSize.x : vSize.z, vSize.y);
	vec2 m = vec2((along ? vAt.x * sign(n.z) : -vAt.z * sign(n.x)) + size.x * 0.5, vAt.y);
#endif
	vec2 fw = max(fwidth(m), vec2(1e-4));
#if SHAPE == ${Shape.turned}
	// (Where it closes on itself.)
	fw.x = min(fw.x, 0.3);
#endif
	px = max(fw.x, fw.y);
	float fine = 1.0 - smoothstep(0.04, 0.2, px);
	vec4 dirt = texture2D(uGrime, (level ? vPath : m) / 3.1 + seed * 0.137);
	vec3 colour = vTint.rgb;
	float alpha = 1.0;
	// What stands behind the houses has no place along the road.
	bool far = vRoad.x == 0.0 && vRoad.y == 0.0;
	float up = vWorld.y - (far ? uFloor : groundAt(s));
	vec3 light = far
		? uFill * (0.41 + 0.26 * n.y) + uHaze * 0.3 + uSunlight * max(dot(face, uSunDir), 0.0) * 0.8
		: lightAt(s, u, up, face);
	vec3 col = vec3(0.0);
	/** How much of the sky and the lights a thing shows, being smooth. */
	float shine = 0.0;
	bool plain = false;

#if SHAPE == ${Shape.plain}
	if (${is("facade")}) {
		if (along && !level && n.z * vRoad.y < 0.0) {
			vec3 out_ = normalize(vec3(face.x, 0.0, face.z));
			vec3 dir = vec3(dot(rd, vec3(out_.z, 0.0, -out_.x)), rd.y, max(-dot(rd, out_), 0.08));
			col = houseFront(colour, light, m - vec2(0.0, ${FOOTING}), size.x, dir, reflect(rd, out_), seed, fine);
		} else {
			// Its side, seen where a street begins or its neighbour is lower: bare stone, and a window here and there.
			colour *= 0.62 + 0.5 * dirt.r;
			float d = 9.0;
			col = level ? colour * light : windowed(colour, light, m - vec2(0.0, ${FOOTING + 1.2}), size.x / 3.0, 0.62, seed, fine, d);
			if (!level && ivied(seed, 0.4)) ivy(col, light, m, d, seed, fine);
		}
	} else if (${is("far")}) {
		col = level ? colour * light : farFront(colour * (0.8 + 0.4 * dirt.r), light, m, fw, seed);
	} else if (${is("railing")}) {
		alpha = ironwork(m, vSize.y, px);
		col = colour * (0.4 + light);
	} else if (${is("truss")}) {
		alpha = trussAt(m, size, px);
		col = colour * (0.35 + light) * (0.7 + 0.5 * dirt.r);
	} else if (${is("gear")}) {
		bool big = vBend.y > 0.0;
		float e = px / size.x;
		float d = along ? gearAt((m - size * 0.5) / size.x, big ? 24.0 : 15.0, uClock * 0.16 * (big ? 1.0 : -1.6)) : 1.0;
		alpha = clamp(0.5 - d / e, 0.0, 1.0);
		col = colour * (0.35 + light * 1.2) * (0.65 + 0.6 * dirt.r) * (1.0 + 0.5 * smoothstep(0.02, 0.0, abs(d + 0.012)));
		col *= 1.0 - 0.6 * (1.0 - smoothstep(0.004, 0.004 + e, abs(d)));
	} else if (${is("vane")}) {
		float e = px / size.y;
		vec2 p = (m - size * 0.5) / size.y;
		float d = along || level ? 1.0 : vanesAt(p, uClock * 0.35 + seed);
		alpha = clamp(0.5 - d / e, 0.0, 1.0);
		col = colour * (0.35 + light) * (1.0 - 0.35 * step(0.42, abs(fract(length(p) * 16.0) - 0.5)));
	} else if (${is("groove")}) {
		// Now and then a light runs along it.
		float gone = mod(s - uClock * 5.0, 60.0) - 6.0;
		float run = exp(-gone * gone / (gone > 0.0 ? 1.5 : 12.0));
		col = colour * light * 0.4 + vec3(1.0, 0.66, 0.32) * (0.34 + 0.9 * run) * mix(0.5, 1.0, uLamps);
	} else if (${is("flowers")}) {
		float leafy = noise2((m + seed) * 19.0) * 0.6 + noise2((m + seed) * 43.0) * 0.4;
		float edge = min(min(m.x, size.x - m.x), size.y - m.y);
		bool box = m.y < 0.2 && !level;
		alpha = box ? 1.0 : step(0.62 - 0.5 * smoothstep(0.0, 0.16, edge) + 0.25 * uBare, leafy);
		vec3 green = mix(uEvergreen, uLeaf, 0.5) * (0.35 + 0.9 * leafy);
		// Blossoms as long as it is warm, each box of one colour.
		vec2 q = (m + seed) / 0.075;
		float own = hash(vec3(floor(q), seed));
		float petal = step(length(fract(q) - 0.5), 0.42) * step(own, 0.42 * (1.0 - max(uAutumn, uBare)));
		vec3 bloom = mix(vec3(0.5, 0.26, 0.24), vec3(0.52, 0.47, 0.36), step(0.5, fract(seed * 0.37)));
		colour = box ? colour * (0.7 + 0.5 * dirt.r) : mix(green, bloom * (0.8 + 0.4 * fract(own * 31.0)), petal * fine);
		col = colour * light;
	} else if (${is("clock")}) {
		// Seen from both sides, up and down the road.
		vec2 p = (m - size * 0.5) / size.y * 2.0;
		alpha = along || level ? 0.0 : step(length(p), 1.0);
		col = clockFace(p, colour, light, px / size.y * 2.0);
	} else if (${is("gate", "viaduct")}) {
		bool gate = ${is("gate")};
		bool through = gate != along;
		vec2 p = vec2(gate ? vAt.z : vAt.x, vAt.y);
		float w = gate ? vSize.z * 0.5 - 1.5 : vSize.x * 0.5 - 1.3;
		float spring = gate ? 3.6 : vSize.y - w - 1.7;
		float ring = gate ? 1.0 : 0.8;
		vec2 stone = archStone(p, w, spring, ring, seed, fine);
		bool under = false;
		if (through && !level) {
			if (stone.y < 0.0) {
				// Through the arch: the stone of its own inside, as far as the wall is thick.
				vec3 out_ = normalize(vec3(face.x, 0.0, face.z)) * (gate ? sign(n.x) : sign(n.z));
				vec3 aside = gate ? vec3(-out_.z, 0.0, out_.x) : vec3(out_.z, 0.0, -out_.x);
				vec2 slope = vec2(dot(rd, aside), rd.y) / max(abs(dot(rd, out_)), 0.05);
				under = opening(p + slope * (gate ? vSize.x : vSize.z), w, -9.0, spring, true) > 0.0;
				if (!under) discard;
				colour *= 0.62 * masonry(inArch(p, slope, w, spring), vec2(0.7, 0.45), seed, 0.5);
			} else colour *= stone.x;
		}
		colour *= 0.7 + 0.5 * dirt.r;
		if (gate) light += vec3(0.9, 0.55, 0.25) * uLamps * 0.5 * exp(-max(stone.y, 0.0) * 0.8);
		col = colour * light;
		if (through && !under) col *= 1.0 - 0.8 * line(min(abs(stone.y), abs(stone.y - ring)), 0.6);
	} else if (${is("dormer")}) {
		vec2 c = vec2(m.x - size.x * 0.5, m.y);
		if (along && !level) {
			alpha = step(c.y, 2.0 - abs(c.x) * 0.7);
			float d = opening(c, 0.36, 0.3, 1.2, true);
			colour *= 0.66 + 0.6 * dirt.r;
			col = colour * light * (1.0 - 0.6 * line(d - 0.1, 0.4));
			if (d < 0.0) {
				col = roomGlow(c, 0.36, 1.56, seed, step(hash(vec3(seed, 3.0, 1.0)), 0.5) * uLamps);
				col *= mix(1.0, 0.3, step(min(abs(c.x), abs(c.y - 0.9)), 0.02 + 0.4 * px));
			}
		} else plain = true;
	} else if (${is("engine")}) {
		if (!along || level) col = colour * light;
		else col = vec3(0.98, 0.6, 0.27) * engineAt(vec2(m.x - size.x * 0.5, m.y), seed, px) * mix(0.16, 0.8, uLamps) + vec3(0.02);
	} else if (${is("board")}) {
		if (level) plain = true;
		else {
			float edge = min(min(m.x, size.x - m.x), min(m.y, size.y - m.y));
			colour = mix(vec3(0.12, 0.085, 0.06), colour * 1.5, max(marksAt(m, size, seed), step(edge, 0.035)));
			col = colour * light;
		}
	} else {
		if (${is("brass")}) shine = 0.55;
		plain = true;
		colour *= 0.66 + 0.6 * dirt.r;
		// (A bank or a wall, not a slab.)
		if (${is("stone")} && vSize.y > 1.5 && !level) colour *= masonry(m, vec2(1.05, 0.48), seed, 0.5);
	}
#elif SHAPE == ${Shape.moulded}
	plain = true;
	colour *= 0.66 + 0.6 * dirt.r;
	if (${is("roof")}) {
		// Slates, each row half a slate on.
		vec2 q = m / vec2(0.32, 0.26);
		q.x += 0.5 * mod(floor(q.y), 2.0);
		vec2 at = fract(q);
		float own = hash(vec3(floor(q), seed));
		colour *= (0.75 + 0.45 * own) * (1.0 - 0.55 * step(at.y, 0.12) * fine) * (1.0 - 0.3 * step(at.x, 0.06) * fine);
		shine = 0.12 * own;
	} else if (${is("cornice")}) {
		// Teeth of stone under its edge.
		if (vSize.y > 0.5 && !level && m.y < vSize.y * 0.5 && m.y > vSize.y * 0.3)
			colour *= mix(1.0, step(fract(m.x / 0.24), 0.55) * 0.7 + 0.45, fine);
	} else colour = mix(colour, vec3(0.46, 0.42, 0.33) * (0.7 + 0.5 * dirt.r), step(0.5, fract(m.x / 0.5)));
#else
	float y = vAt.y / vSize.y;
	float angle = atan(vAt.z, vAt.x);
	if (${is("turret")}) {
		colour *= 0.8 + 0.4 * dirt.r;
		if (level || y > 0.93) plain = true;
		else col = turretWall(colour, light, m, around, seed, fine);
	} else if (${is("farRound")}) {
		col = level ? colour * light : farFront(colour * (0.8 + 0.4 * dirt.r), light, m, fw, seed);
	} else if (${is("tube")}) {
		col = tubeAt(vAt, vSize.y, s, colour * (0.7 + 0.5 * dirt.r), light, face, rd);
	} else if (${is("lantern")}) {
		bool pane = y > 0.09 && y < 0.65 && abs(fract(angle / 1.0472) - 0.5) < 0.42;
		// A ball hangs in it that nothing holds, and rises and sinks a little.
		vec2 way = wayAt(s);
		vec3 ray = vec3(dot(rd.xz, way), rd.y, dot(rd.xz, vec2(-way.y, way.x)));
		vec3 to = vec3(0.0, vSize.y * (0.37 + 0.04 * sin(uClock * 0.9 + seed)), 0.0) - vAt;
		float off = length(to - ray * dot(to, ray)) / vSize.x;
		float ball = 1.0 - smoothstep(0.15, 0.17 + px / vSize.x, off);
		vec3 flame = mix(vec3(1.0, 0.64, 0.28) * (2.0 + 2.0 * exp(-off * off * 12.0)), vec3(1.0, 0.9, 0.66) * 4.5, ball);
		vec3 dark = mix(vec3(0.3, 0.32, 0.28), vec3(0.62, 0.46, 0.27) * (1.25 - 1.6 * off), ball) * light;
		col = pane ? mix(dark, flame, uLamps) : vec3(0.2, 0.12, 0.07) * (light + 0.25 * uLamps);
		// A light is seen farther through the haze than what it lights.
		dist *= 0.6;
	} else if (${is("bulb")}) {
		col = mix(vec3(0.5) * light, vec3(1.0, 0.72, 0.38) * 3.0, uLamps);
		dist *= 0.6;
	} else if (${is("glasshouse")}) {
		float bars = max(step(0.46, abs(fract(angle * 3.82) - 0.5)), step(0.47, abs(fract(vAt.y / 1.05) - 0.5)));
		// What grows in it, taller towards the middle, against its lamps.
		float leaves = noise2(vec2(angle * 13.0, vAt.y * 0.7) + seed) * 0.55 + noise2(vec2(angle * 37.0 + vAt.y * 2.0, vAt.y * 2.2)) * 0.45;
		float grown = smoothstep(-0.12, 0.12, leaves + 0.02 - y * 1.25);
		vec3 within = mix(vec3(0.09, 0.13, 0.08), vec3(0.05, 0.09, 0.045), grown) * light + mix(vec3(1.0, 0.72, 0.38) * (1.0 - 0.6 * y), vec3(0.15, 0.15, 0.065), grown) * uLamps;
		vec3 glass = mix(within, skyAt(reflect(rd, face)), 0.08 + 0.6 * pow(1.0 - abs(dot(face, rd)), 3.0));
		col = mix(glass, colour * light * 1.2, bars);
	} else {
		plain = true;
		colour *= 0.66 + 0.6 * dirt.r;
		if (${is("dome", "spire")}) {
			// Sheets of copper over ribs, brown where the green has not come yet.
			float rib = abs(fract(angle * 2.5465) - 0.5);
			colour *= 1.0 - 0.4 * step(0.45, rib) + 0.25 * step(abs(rib - 0.42), 0.03);
			colour = mix(colour, vec3(0.36, 0.23, 0.13), 0.6 * smoothstep(0.55, 0.8, dirt.b));
			shine = 0.1;
		} else if (${is("brass")}) shine = 0.55;
		else if (${is("chimney", "post")}) shine = 0.3;
	}
#endif
	if (alpha < 0.02) discard;
	if (plain) {
		col = colour * light;
		if (shine > 0.0) {
			vec3 r = reflect(rd, face);
			vec3 seen = skyAt(r) * 0.6;
			if (!far) {
				vec2 way = wayAt(s);
				seen += wallsOn(s, u, up, vec3(dot(r.xz, way), dot(r.xz, vec2(-way.y, way.x)), r.y)) * 0.45 * uLamps;
			}
			col += vTint.rgb * 1.6 * shine * seen * pow(1.0 - abs(dot(face, rd)) * 0.6, 2.0);
		}
	}
	gl_FragColor = vec4(hazed(snowed(col, light, face, s), dist), alpha);
}
`;

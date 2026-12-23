import { boxVaryings } from "../megacity/box-glsl";
import { streetLight } from "../megacity/light-glsl";
import { houseFront } from "./house-glsl";
import { FOOTING, Kind, type KindName } from "./kinds";
import { townLight } from "./light-glsl";
import { rooms } from "./room-glsl";
import { Shape } from "./shape-glsl";
import { stonework } from "./stone-glsl";
import { works } from "./works-glsl";

const is = (...names: KindName[]) =>
	names.map((name) => `kind == ${Kind[name]}`).join(" || ");

/** Everything that is built in the town, but for the ground. */
export const townFragment = /* glsl */ `
${streetLight}
${boxVaryings}
${townLight}
${stonework}
${rooms}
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
	// Which way it faces, in the street and in the picture.
	vec2 way = wayAt(s);
	vec3 level_ = normalize(vec3(face.x, 0.0, face.z) + vec3(1e-5, 0.0, 0.0));
#if SHAPE == ${Shape.turned}
	vec3 beside = vec3(-level_.z, 0.0, level_.x);
#else
	vec3 beside = vec3(level_.z, 0.0, -level_.x);
#endif
	outward = vec3(dot(face.xz, way), dot(face.xz, vec2(-way.y, way.x)), face.y);
	aside = vec3(dot(beside.xz, way), dot(beside.xz, vec2(-way.y, way.x)), 0.0);
	look = vec3(dot(rd, beside), rd.y, max(-dot(rd, level_), 0.08));
	bool front = ${is("facade")} && along && !level && n.z * vRoad.y < 0.0;
	if (far) {
		softly = uFill * (0.41 + 0.26 * n.y) + uHaze * 0.3;
		sunny = uSunlight * 0.8;
		sunWay = vec3(dot(uSunDir.xz, way), dot(uSunDir.xz, vec2(-way.y, way.x)), uSunDir.y);
		lampWay = vec3(0.0, 0.0, 1.0);
		lampNear = 0.0;
	} else fallsOn(s, u, up, face, front);
	vec3 light = lit(vec2(0.0), 1.0);
	vec3 col = vec3(0.0);
	/** How much of the sky and the lights a thing shows, being smooth. */
	float shine = 0.0;
	bool plain = false;
	/** Whether it is a face to be lit in the end. */
	bool faced = false;
	face_ = Face(colour, vec2(0.0), 1.0, 0.0);

#if CUT == 1
	if (${is("railing")}) {
		alpha = ironwork(m, vSize.y, px);
		col = colour * (0.4 + light);
	} else if (${is("truss")}) {
		vec3 iron = colour * (0.35 + light) * (0.7 + 0.5 * dirt.r);
		if (vBend.y > 0.5) {
			// A gate's fan: its panes glow a little while the lamps are on.
			vec3 fan = along || level ? vec3(0.0) : fanAt(m, size, 1.0, px);
			vec3 glass = fan.z < 0.45 ? vec3(0.34, 0.38, 0.34) * (0.75 + fan.z) : fan.z < 0.8 ? vec3(0.27, 0.35, 0.34) : vec3(0.47, 0.42, 0.29);
			alpha = max(fan.x, fan.y * 0.72);
			col = mix(glass * (0.22 + 0.6 * light + 0.5 * uLamps * vec3(1.0, 0.8, 0.5)) * (0.8 + 0.4 * dirt.g), iron, fan.x);
		} else {
			alpha = trussAt(m, size, px);
			col = iron;
		}
	} else if (${is("wheel")}) {
		vec2 ring = along || level ? vec2(0.0) : wheelAt(m - size * 0.5, size.y, uClock * 0.026, px);
		alpha = ring.x;
		col = colour * (0.4 + light) * (0.7 + 0.5 * dirt.r);
		col = mix(col, mix(vec3(0.1, 0.13, 0.14), vec3(1.0, 0.66, 0.32) * 1.5, uLamps), ring.y);
	} else if (${is("gear")}) {
		bool big = vBend.y > 0.0;
		float teeth = big ? 24.0 : 15.0;
		float turn = (uClock * 0.16 + runs() * 6.28319) * (big ? 1.0 : -1.6);
		float e = px / size.x;
		vec2 p = (m - size * 0.5) / size.x;
		float d = along ? gearAt(p, teeth, turn) : 1.0;
		// Past its edge one sees its thickness, down to its back.
		vec2 through = look.xy / look.z * vSize.z / size.x;
		float behind = 1.0;
		if (along) for (float i = 1.0; i < 4.0; i++) behind = min(behind, gearAt(p + through * i / 3.0, teeth, turn));
		float before_ = clamp(0.5 - d / e, 0.0, 1.0);
		alpha = max(before_, clamp(0.5 - behind / e, 0.0, 1.0));
		// Its edges are turned off, and so is a groove round its rim.
		const float h = 0.004;
		vec2 out_ = vec2(gearAt(p + vec2(h, 0.0), teeth, turn), gearAt(p + vec2(0.0, h), teeth, turn)) - d;
		float r = length(p);
		vec2 slope = out_ / h * strip((d + 0.009) * size.x, 0.036) * 0.9 + p / max(r, 1e-3) * (strip((r - 0.4) * size.x, 0.02) - strip((r - 0.385) * size.x, 0.02)) * 0.8;
		face_ = Face(colour * (0.6 + 0.65 * dirt.r) * mix(0.42, 1.0, before_), slope * before_, mix(0.5, 1.0 - 0.45 * strip((r - 0.392) * size.x, 0.016), before_), 0.9 * before_);
		faced = true;
	} else if (${is("vane")}) {
		float e = px / size.y;
		vec2 p = (m - size * 0.5) / size.y;
		float d = along || level ? 1.0 : vanesAt(p, uClock * 0.35 + seed);
		alpha = clamp(0.5 - d / e, 0.0, 1.0);
		col = colour * (0.35 + light) * (1.0 - 0.35 * step(0.42, abs(fract(length(p) * 16.0) - 0.5)));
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
		float e = px / size.y * 2.0;
		col = vBend.y > 0.5 ? dialFace(p, colour, light, e) : clockFace(p, colour, light, e);
	} else if (${is("gate", "viaduct")}) {
		bool gate = ${is("gate")};
		bool through = gate != along;
		vec2 p = vec2(gate ? vAt.z : vAt.x, vAt.y);
		float w = gate ? vSize.z * 0.5 - 1.5 : vSize.x * 0.5 - 1.3;
		float spring = gate ? 3.6 : vSize.y - w - 1.7;
		float ring = gate ? 1.0 : 0.8;
		faced = true;
		// (Along the face: for the far side of it p runs the other way.)
		float flip = through && !gate ? sign(n.z) : gate ? -sign(n.x) : 1.0;
		float open_ = through && !level ? archStone(face_, p, w, spring, ring, seed) : 9.0;
		face_.slope.x *= flip;
		bool under = false;
		if (through && !level) {
			if (open_ < 0.0) {
				// Through the arch: the stone of its own inside, as far as the wall is thick.
				vec3 out_ = normalize(vec3(face.x, 0.0, face.z)) * (gate ? sign(n.x) : sign(n.z));
				vec3 aside = gate ? vec3(-out_.z, 0.0, out_.x) : vec3(out_.z, 0.0, -out_.x);
				vec2 slope = vec2(dot(rd, aside), rd.y) / max(abs(dot(rd, out_)), 0.05);
				under = opening(p + slope * (gate ? vSize.x : vSize.z), w, -9.0, spring, true) > 0.0;
				if (!under) discard;
				face_ = Face(colour * 0.7, vec2(0.0), 1.0, 0.0);
				laidIn(face_, inArch(p, slope, w, spring), vec2(0.7, 0.45), seed, 0.8);
				face_.hollow *= 0.8;
			}
		} else if (!level) laidIn(face_, m, vec2(0.95, 0.5), seed, 0.7);
		if (!level) grain(face_, m, seed, 1.0);
		face_.colour *= (0.62 + 0.66 * dirt.r) * (1.0 - 0.3 * smoothstep(0.5, 0.8, dirt.b));
		if (gate) softly += flame * uLamps * 0.42 * exp(-max(open_, 0.0) * 0.8);
	} else if (${is("dormer")}) {
		vec2 c = vec2(m.x - size.x * 0.5, m.y);
		if (along && !level) {
			alpha = step(c.y, 2.0 - abs(c.x) * 0.7);
			float d = opening(c, 0.36, 0.3, 1.2, true);
			colour *= 0.66 + 0.6 * dirt.r;
			face_.colour = colour;
			faced = true;
			surround(face_, d, awayFrom(c, 0.36, 0.3, 1.2, true), 0.11, colour * 1.2);
			face_.slope += vec2(0.57 * sign(c.x), 0.82) * strip(2.0 - abs(c.x) * 0.7 - c.y - 0.05, 0.08) * 0.8;
			if (d < 0.0) {
				roomIs = vec4(0.36, 0.3, 1.56, 2.3);
				paneAt = c;
				roomSeed = seed;
				roomOn = step(hash(vec3(seed, 3.0, 1.0)), 0.5) * uLamps;
				face_ = Face(vec3(0.1, 0.08, 0.06), vec2(0.0), 1.0, 0.0);
				pane = 1.0 - max(thin(abs(c.x), 0.02, px), thin(abs(c.y - 0.9), 0.02, px));
			}
		} else plain = true;
	}
#elif SHAPE == ${Shape.plain}
	if (${is("facade")}) {
		if (front) {
			faced = true;
			houseFront(colour, m - vec2(0.0, ${FOOTING}), size.x, light, dirt, seed, fine);
		} else {
			// Its side, seen where a street begins or its neighbour is lower: bare stone, and a window here and there.
			colour *= 0.62 + 0.5 * dirt.r;
			float d = 9.0;
			face_.colour = colour;
			faced = true;
			if (!level) windowed(colour, m - vec2(0.0, ${FOOTING + 1.2}), size.x / 3.0, 0.62, seed, fine, d);
			if (!level && ivied(seed, 0.4)) ivy(m, d, seed);
		}
	} else if (${is("far")}) {
		col = level ? colour * light : farFront(colour * (0.8 + 0.4 * dirt.r), light, m, fw, seed);
	} else if (${is("groove")}) {
		// Now and then a light runs along it.
		float gone = mod(s - uClock * 5.0, 60.0) - 6.0;
		float run = exp(-gone * gone / (gone > 0.0 ? 1.5 : 12.0));
		col = colour * light * 0.4 + vec3(1.0, 0.66, 0.32) * (0.34 + 0.9 * run) * mix(0.5, 1.0, uLamps);
	} else if (${is("engine")}) {
		if (!along || level) col = colour * light;
		else col = vec3(0.98, 0.6, 0.27) * engineAt(vec2(m.x - size.x * 0.5, m.y), seed, px) * mix(0.16, 0.8, uLamps) + vec3(0.02);
	} else if (${is("gallery")}) {
		plain = level;
		if (!level) {
			faced = true;
			galleryWall(colour, m, size, seed);
		}
	} else if (${is("roof")}) {
		// One side of a saddle, which leans by its shear.
		float own;
		colour *= (0.66 + 0.6 * dirt.r) * slates(level ? vec2(vAt.z, vAt.x * sqrt(1.0 + vRoad.z * vRoad.z)) : m, seed, fine, own);
		if (level) light *= 0.8;
		shine = 0.12 * own;
		plain = true;
	} else if (${is("board")}) {
		if (level) plain = true;
		else {
			float edge = min(min(m.x, size.x - m.x), min(m.y, size.y - m.y));
			float marks = marksAt(m, size, seed);
			// Gilt letters and a gilt frame on dark paint.
			faced = true;
			face_ = Face(mix(vec3(0.055, 0.045, 0.038), colour * 1.35, max(marks, step(edge, 0.034))), vec2(0.0, 0.2 * marks), 1.0, 0.35 + 0.9 * max(marks, step(edge, 0.034)));
			vec2 c = m - size * 0.5;
			panel(face_, c, size * 0.5 - 0.034, 0.02, 1.0);
			panel(face_, c, size * 0.5, 0.014, -1.0);
		}
	} else {
		shine = ${is("brass")} ? 1.0 : 0.35;
		plain = true;
		colour *= 0.66 + 0.6 * dirt.r;
		// (A bank or a wall, not a slab.)
		if (${is("stone")}) {
			face_.colour = colour;
			if (vSize.y > 1.5 && !level) laidIn(face_, m, vec2(1.05, 0.48), seed, 0.8);
			grain(face_, level ? vPath : m, seed, 1.0);
			plain = false;
			faced = true;
		}
	}
#elif SHAPE == ${Shape.moulded}
	plain = true;
	colour *= 0.66 + 0.6 * dirt.r;
	if (${is("roof")}) {
		float own;
		colour *= slates(m, seed, fine, own);
		shine = 0.12 * own;
	} else if (${is("cornice")}) {
		// Teeth of stone under its edge.
		if (vSize.y > 0.5 && !level && m.y < vSize.y * 0.5 && m.y > vSize.y * 0.3)
			colour *= mix(1.0, step(fract(m.x / 0.24), 0.55) * 0.7 + 0.45, fine);
		if (!far) {
			// Of the same stone as the house, in long pieces.
			plain = false;
			faced = true;
			face_.colour = colour * (1.0 - 0.3 * smoothstep(0.5, 0.78, dirt.b));
			face_.hollow *= 1.0 - 0.5 * thin(abs(fract(m.x / 1.3) - 0.5) * 1.3, 0.004, px);
			grain(face_, m, seed, 0.8);
		}
	} else colour = mix(colour, vec3(0.46, 0.42, 0.33) * (0.7 + 0.5 * dirt.r), step(0.5, fract(m.x / 0.5)));
#else
	float y = vAt.y / vSize.y;
	float angle = atan(vAt.z, vAt.x);
	if (${is("turret")}) {
		colour *= 0.8 + 0.4 * dirt.r;
		if (level || y > 0.93) plain = true;
		else {
			faced = true;
			turretWall(colour, m, around, seed, fine);
		}
	} else if (${is("holder")}) {
		faced = true;
		holderWall(colour, level ? vec2(angle * vSize.x * 0.45, length(vAt.xz)) : m, dirt, seed, fine);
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
		// (Its panes are frosted towards the frame, and hold less of the light there.)
		vec3 burns = mix(vec3(1.0, 0.6, 0.26) * (0.75 + 3.4 * exp(-off * off * 9.0)) * (0.8 + 0.4 * dirt.g), vec3(1.0, 0.9, 0.66) * 4.5, ball);
		vec3 dark = mix(vec3(0.3, 0.32, 0.28), vec3(0.62, 0.46, 0.27) * (1.25 - 1.6 * off), ball) * light;
		col = pane ? mix(dark, burns, uLamps) : vec3(0.1, 0.095, 0.08) * (light + 0.3 * flame * uLamps);
		// A light is seen farther through the haze than what it lights.
		dist *= 0.6;
	} else if (${is("bulb")}) {
		col = mix(vec3(0.5) * light, vec3(1.0, 0.72, 0.38) * 3.0, uLamps);
		dist *= 0.6;
	} else if (${is("glasshouse")}) {
		vec2 cell = vec2(angle * 3.8197, vAt.y / 1.05);
		vec2 edge = 0.5 - abs(fract(cell) - 0.5);
		float bars = max(thin(edge.x * length(vAt.xz) / 3.8197, 0.03, px), thin(edge.y * 1.05, 0.024, px));
		vec3 ray = vec3(dot(rd.xz, way), rd.y, dot(rd.xz, vec2(-way.y, way.x)));
		vec3 glass = bars < 1.0 ? gardenIn(vAt, ray, vSize.xy, seed, light) : vec3(0.0);
		// No two panes lie quite alike in their putty.
		vec3 askew = normalize(face + 0.05 * (vec3(hash(vec3(floor(cell), 1.0)), hash(vec3(floor(cell), 2.0)), hash(vec3(floor(cell), 3.0))) - 0.5));
		vec3 r = reflect(rd, askew);
		vec3 seen = streetIn(vec3(dot(r.xz, way), dot(r.xz, vec2(-way.y, way.x)), r.y), r, s, u, up) + gleam(vec2(0.0), 90.0, 0.6);
		glass = mix(glass, seen, 0.07 + 0.7 * pow(1.0 - abs(dot(askew, rd)), 4.0));
		col = mix(glass, colour * light * (0.7 + 0.6 * dirt.g), bars);
	} else {
		plain = true;
		colour *= 0.66 + 0.6 * dirt.r;
		if (${is("corbel")}) {
			plain = false;
			faced = true;
			face_.colour = colour;
			face_.hollow *= 1.0 - 0.5 * thin(abs(fract(m.x / 0.9) - 0.5) * 0.9, 0.004, px);
			grain(face_, m, seed, 1.0);
		} else if (${is("stone")}) {
			plain = false;
			faced = true;
			face_.colour = colour;
			if (!level) laidIn(face_, m, vec2(1.05, 0.48), seed, 0.8);
			grain(face_, level ? vAt.xz : m, seed, 1.0);
		} else if (${is("dome", "spire")}) {
			// Sheets of copper over ribs, brown where the green has not come yet.
			float rib = abs(fract(angle * 2.5465) - 0.5);
			colour *= 1.0 - 0.4 * step(0.45, rib) + 0.25 * step(abs(rib - 0.42), 0.03);
			colour = mix(colour, vec3(0.36, 0.23, 0.13), 0.6 * smoothstep(0.55, 0.8, dirt.b));
			shine = 0.1;
		} else if (${is("brass", "rod")}) shine = 1.0;
		else if (${is("chimney")}) {
			shine = 0.5;
			if (far) {
				// Tall and of brick: courses, hoops of iron round it, and soot at its mouth.
				shine = 0.0;
				float course = hash(vec3(floor(m.y / 1.6), floor(m.x / 2.1 + 0.5 * mod(floor(m.y / 1.6), 2.0)), seed));
				colour *= (0.8 + 0.4 * course) * (1.0 - 0.45 * strip(fract(m.y / 7.5) * 7.5 - 0.4, 0.5)) * (1.0 - 0.55 * smoothstep(0.86, 1.0, y));
			}
		} else if (${is("post")}) shine = 0.8;
	}
#endif
#if CUT == 1
	if (alpha < 0.02) discard;
#endif
	if (faced) {
		col = shown(face_) * (1.0 - pane) + shines;
		if (pane > 0.0) col += pane * (throughPane(s, u, up, reflect(rd, level_), light) + gleam(vec2(0.0), 180.0, 0.5) * 0.6);
	}
	if (plain) {
		col = colour * light;
		if (shine > 0.0) {
			vec3 r = reflect(rd, face);
			vec3 seen = far ? skyAt(r) * 0.6 : streetIn(vec3(dot(r.xz, way), dot(r.xz, vec2(-way.y, way.x)), r.y), r, s, u, up) + gleam(vec2(0.0), 40.0, 0.7);
			// (Metal gives back its own colour, more of it the flatter one looks.)
			col += (vTint.rgb * 1.7 + 0.03) * shine * seen * (0.35 + 0.65 * pow(1.0 - abs(dot(face, rd)), 2.0)) * (0.7 + 0.6 * dirt.g);
		}
	}
	gl_FragColor = vec4(hazed(snowed(col, light, face, s), dist), alpha);
}
`;

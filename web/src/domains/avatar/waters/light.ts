import { foamGlsl } from "./foam";
import type { Water } from "./kinds";
import { REPEAT } from "./kinds";
import { slopeBetween, waveGlsl } from "./waves";

const f = (x: number) => (Number.isInteger(x) ? `${x}.0` : String(x));
const vec3 = (c: readonly number[]) => `vec3(${c.map(f).join(", ")})`;

/**
 * GLSL for the light that comes off water of a kind: `vec3 waterLit(Wet w, vec3 view, float dist,
 * float footprint, float sun)`, seen along `view` from `dist` metres, a picture element there
 * `footprint` metres across, `sun` of the sunlight reaching it.
 *
 * The program holding it has the light of its scene, linear (uSunDir, uNight, sunLight(), the
 * sky's skyLight(), and ambientOn(n), all the light but the sun's on what faces n), uTime, uCam,
 * `noised(p, m)` (noise of m cells to REPEAT, with its slope), `shows(wavelength, footprint)` (how
 * much of a pattern still shows), and before this:
 *   vec3 mirrored(vec3 r)                                what the water mirrors along r, linear
 *   vec3 bedAt(vec2 p, float depth, float footprint)     the bottom's colour at p
 */
export function waterGlsl(water: Water) {
	const { cascades, ripples, gusts, foam, crests, caustics, glitter } = water;
	const shortest = cascades[cascades.length - 1]!.to;
	const [lines, across] = caustics.cells;
	const drift = (x: number, y: number) =>
		`vec2(${f(x * caustics.pace)}, ${f(y * caustics.pace)})`;
	return /* glsl */ `
${waveGlsl(water)}
${foam ? foamGlsl : ""}
struct Wet {
	/** Where the point is; and where it was before the waves shifted it, where their patterns are laid. */
	vec2 at;
	vec2 laid;
	/** How \`laid\` changes from one picture element to the next, found before any branch. */
	vec2 dx;
	vec2 dy;
	/** The slope of longer waves under the wind's (a swell), as much of it as is drawn here. */
	vec2 under;
	/** How rough the water runs here, 0 (calm) to 1, and how high that makes its waves, as a share of the spectrum's. */
	float state;
	float amount;
	/** Metres down to the bottom. */
	float depth;
};
/** How hard the wind blows at p, 0 to 1, in patches: there the shortest waves are rougher. */
float gustAt(vec2 p) {
	return smoothstep(-0.45, 0.55, 0.7 * noised(p, ${gusts[0]}).x + 0.5 * noised(p, ${gusts[1]}).x);
}
vec3 waterLit(Wet w, vec3 view, float dist, float footprint, float sun) {
	vec2 q = w.laid;
	float amount = w.amount;
	float gust = gustAt(q);
	// The wind's waves from the patches, each read as finely as the picture element allows. What a
	// coarser level of a patch averages away it still gives as roughness: the mean square of the
	// slopes, less the square of their mean. Past a patch's reach it is not read at all, and all
	// its waves are roughness: near by the waves whole, in the middle distance lower, far off none.
	// They are read coarser the farther off (three times as coarse by the middle distance): what a
	// picture element there would catch of the small waves flickers from one to the next, so it
	// goes into the roughness instead, which keeps the light the same without the speckle.
	float blur = 1.0 + 2.0 * smoothstep(40.0, 500.0, dist);
	float nearby = wavesShown(length(q - uCam.xz));
	vec2 slope = w.under;
	float variance = 0.0;
	${foam ? "float foamed = 0.0;" : ""}
	${crests ? "float lift = 0.0;" : ""}
	${cascades
		.map(({ from, to, reach, lit }, i) => {
			const shift = [
				foam ? `foamed += d.w * ${i === 0 ? "1.0" : "0.5"};` : "",
				crests ? "lift += d.y * amount;" : "",
			].join("\n\t\t\t");
			const seen = Math.max(foam?.far ?? 0, crests ?? 0);
			return `{
		float shown = (1.0 - smoothstep(${f(Math.round(reach * 0.67))}, ${f(reach)}, dist)) * nearby;
		float whole = ${f(slopeBetween(water, from, to) * lit * lit)} * amount * amount;
		variance += whole * (1.0 - shown);
		if (shown > 0.0) {
			vec2 uv = patchAt${i}(q);
			vec2 ux = patchAt${i}(w.dx);
			vec2 uy = patchAt${i}(w.dy);
			vec4 s = textureGrad(uSlope${i}, uv, ux * blur, uy * blur);
			slope += patchBack${i}(s.xy) * amount * ${f(lit)} * shown;
			variance += ((max(s.z - s.x * s.x, 0.0) + max(s.w - s.y * s.y, 0.0)) * amount * amount * ${f(lit * lit)}
				+ dot(s.xy, s.xy) * amount * amount * ${f(lit * lit)} * (1.0 - shown)) * shown;
			${
				seen
					? `if (dist < ${f(seen)}) {
				vec4 d = textureGrad(uShift${i}, uv, ux, uy);
				${shift}
			}`
					: ""
			}
		}
	}`;
		})
		.join("\n\t")}
	vec3 n = normalize(vec3(-slope.x, 1.0, -slope.y));
	// Below the shortest wave the patches hold, the spectrum's shorter waves and then the
	// ripples down to the smallest, as roughness: rougher in the gusts and the rougher it runs.
	float s2 = ${f(slopeBetween(water, shortest, ripples.to))} * amount * amount
		+ (${f(ripples.calm)} + ${f(ripples.gust)} * gust) * (0.45 + 0.55 * w.state) + variance;

	// The light off the surface: what it mirrors, and the sun's glitter. Rough water's facets
	// tilt toward the eye, so far off it mirrors less than calm water would, and higher sky.
	float cv = max(dot(view, n), 0.0);
	float fresnel = 0.02 + 0.98 * pow(1.0 - max(cv, sqrt(s2) * 0.9), 5.0);
	vec3 r = reflect(-view, n);
	r.y = max(abs(r.y), sqrt(s2) * 0.6);
	vec3 seen = mirrored(normalize(r));
	vec3 hv = normalize(uSunDir + view);
	float ch = max(dot(hv, n), 1e-3);
	float ch2 = ch * ch;
	float glints = exp(-(1.0 - ch2) / (ch2 * s2)) / (3.14159 * s2 * ch2 * ch2);
	float fh = 0.02 + 0.98 * pow(1.0 - max(dot(view, hv), 0.0), 5.0);
	float spec = fh * glints / (4.0 * max(view.y, 0.06)) * smoothstep(-0.02, 0.03, uSunDir.y);
	${glitter ? `spec /= 1.0 + spec / ${f(glitter)};` : ""}

	// The light from under the surface: the depths' own colour, and where it is shallow the
	// bottom, seen bent through the waves, its red taken first by the water.
	const vec3 absorbs = ${vec3(water.absorbs)};
	float sy = max(uSunDir.y, 0.05);
	vec3 scatter = ${vec3(water.deep)} * (sunLight() * sun * (0.25 + 0.75 * sy) + skyLight() * 1.6);
	vec3 body = scatter;
	if (w.depth < ${f(water.clear)}) {
		vec3 tr = refract(-view, n, 0.75);
		float path = min(w.depth / max(-tr.y, 0.15), 90.0);
		vec2 b = w.at + tr.xz * path;
		vec3 bed = bedAt(b, w.depth, footprint);
		// The light the waves gather into bright, moving lines on the bottom.
		float c1 = noised(b + uTime * ${drift(0.45, 0.2)}, ${lines}).x;
		float c2 = noised(b - uTime * ${drift(0.25, -0.4)}, ${across}).x;
		float caustic = pow(max(0.0, 1.0 - abs(c1 + c2) * 2.4), 5.0) * shows(${(REPEAT / lines).toFixed(2)}, footprint) * exp(-w.depth / ${f(caustics.sinks)});
		vec3 inSun = sunLight() * sun * sy * (0.6 + ${f(caustics.bright)} * caustic) * exp(-absorbs * w.depth / max(sy * 1.15, 0.35));
		vec3 inSky = skyLight() * 0.9 * exp(-absorbs * w.depth);
		vec3 through = exp(-absorbs * path);
		body = scatter * (1.0 - through) + bed * (inSun + inSky) * through;
	}
	${
		foam
			? `// The foam the waves left where they broke (gathered in the patches, ./waves.ts). They are
	// worked out for water of one height: the higher it runs here, and in the gusts, the less must
	// have gathered before it shows white, so a quiet sea has a white crest here and there
	// and a rough one is streaked all over.
	float least = mix(${f(foam.quiet)}, ${f(foam.rough)}, smoothstep(0.35, 1.5, amount)) - 0.06 * gust;
	float reached = 1.0 - smoothstep(${f(foam.fade)}, ${f(foam.far)}, dist);
	float left = clamp((foamed - least) / ${f(foam.whole)}, 0.0, 1.0) * reached;
	// Surf where the bottom shoals, rolling in to the shore, torn into the same pattern.
	float along = noised(w.at, 233).x;
	float surf = (1.0 - smoothstep(0.5, 2.0, w.depth)) * (0.5 + 0.5 * sin(w.depth * 2.1 + uTime * 1.3 + along * 4.0));
	left = max(left, surf * smoothstep(-0.1, 0.3, along + 0.3) * 0.8);
	vec2 caps = left > 0.0 ? frothed(q, w.dx, w.dy, left) : vec2(0.0);
	// The bubbles driven under where a wave broke turn the water round the foam a milky green-blue.
	float milky = smoothstep(-0.24, 0.48, foamed - least) * reached;
	body += vec3(0.006, 0.05, 0.056) * (sunLight() * sun * (0.2 + 0.8 * sy) * 0.7 + skyLight()) * milky;`
			: ""
	}
	vec3 c = mix(body, seen, fresnel);
	c += sunLight() * sun * spec * (1.0 - uNight * 0.6);
	${
		crests
			? `// Sunlight through the thin top of a wave, green-blue, brightest looking toward the sun.
	float crest = clamp(lift / (0.9 * amount + 0.1), 0.0, 1.0) * (1.0 - smoothstep(${f(crests * 0.6)}, ${f(crests)}, dist));
	float back = 0.25 + 0.75 * pow(max(-dot(view, uSunDir), 0.0), 3.0);
	c += vec3(0.0, 0.05, 0.045) * sunLight() * sun * sy * back * smoothstep(0.55, 0.95, crest) * shows(6.0, footprint);`
			: ""
	}
	${
		foam
			? `// Foam is lit as the wave it lies on is, the light going some way round in it; whitest where it
	// lies thick, on a crest just broken, and greyer as a thin, wet film.
	float covered = clamp(caps.x * 0.96, 0.0, 1.0);
	vec3 up = normalize(vec3(-slope.x, 1.0, -slope.y) * vec3(1.3, 1.0, 1.3));
	vec3 white = mix(vec3(0.27, 0.33, 0.36), vec3(0.8, 0.81, 0.82), caps.y)
		* (sunLight() * 0.7 * sun * max(dot(up, uSunDir) + 0.2, 0.0) / 1.2 + ambientOn(up));
	c = mix(c, white, covered);`
			: ""
	}
	return c;
}
`;
}

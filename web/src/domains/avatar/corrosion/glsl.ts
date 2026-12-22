import { colonyGlsl } from "./colony";
import {
	barnaclesGlsl,
	holesGlsl,
	marineGlsl,
	paintGlsl,
	rustGlsl,
	streaksGlsl,
} from "./layers-glsl";
import {
	corrosionDefaults,
	type CorrosionFeatures,
	type CorrosionValue,
	type CorrosionValues,
} from "./kinds";
import { corrosionNoiseGlsl } from "./noise";

/** The name a value has in the shader: `rustAmount` is `uRustAmount`. */
export const corrosionUniform = (name: CorrosionValue) =>
	`u${name[0]!.toUpperCase()}${name.slice(1)}`;
/** What the shader is given of a value: colours as amounts of light. */
export const corrosionGiven = (value: CorrosionValues[CorrosionValue]) =>
	typeof value === "number" ? value : value.map((c) => c ** 2.2);

const names = Object.keys(corrosionDefaults) as CorrosionValue[];
const number = (value: number) =>
	Number.isInteger(value) ? value.toFixed(1) : String(value);
function declared(values?: CorrosionValues) {
	return names
		.map((name) => {
			const type =
				typeof corrosionDefaults[name] === "number" ? "float" : "vec3";
			if (!values) return `uniform ${type} ${corrosionUniform(name)};`;
			const given = corrosionGiven(values[name]);
			const written =
				typeof given === "number"
					? number(given)
					: `vec3(${given.map(number).join(", ")})`;
			return `const ${type} ${corrosionUniform(name)} = ${written};`;
		})
		.join("\n");
}

/**
 * How a surface has rusted, peeled and been settled on, worked out for each picture element from
 * where it lies: `Corroded corrode(Corrodible place, vec3 colour, float metal, float rough)`. It
 * needs no textures and no light: the colour, slope, metal and roughness it answers are lit by
 * whoever calls it. A feature that is off is not in the code at all. The values are uniforms
 * (`corrosionUniform`), or with `values` constants, which the compiler works into the rest.
 *
 * Everything finer than a picture element goes to its average, or it would flicker.
 */
export function corrosionGlsl(
	features: CorrosionFeatures,
	values?: CorrosionValues,
) {
	const on = (feature: keyof CorrosionFeatures, code: string, off = "") =>
		features[feature] ? code : off;
	return /* glsl */ `
${declared(values)}
/** What is known of a place on the thing. */
struct Corrodible {
	/** Where it is, in metres of the thing's own frame, its patterns moving with it. */
	vec3 at;
	/** The way the face looks and the way up, both in that frame. */
	vec3 normal;
	vec3 up;
	/** Metres up in the world. */
	float height;
	/** 0 in the open to 1 deep in a corner, as far as is known. */
	float hollow;
	/** How far corrosion has got here, as a share of uWeatheringAmount. */
	float share;
	/** The metres one picture element covers. */
	float pixel;
	/** The way to the eye in the thing's own frame; none, and what stands up is drawn as if from straight above. */
	vec3 eye;
};
/** What has become of it. */
struct Corroded {
	/** An amount of light, not a colour of the screen. */
	vec3 colour;
	float metal;
	float rough;
	/** How the surface rises along the face, metres a metre, in the thing's own frame. */
	vec3 slope;
	/** How much light reaches it: less in pits, under flakes and between shells. */
	float open;
	/** Metres of plate left to the nearest hole, about; below 0 where it is eaten through. */
	float solid;
};
${corrosionNoiseGlsl}
/** A turn that brings no axis near another, done once or twice: the noise's own grid shows on no flat side. */
const mat3 CORROSION_TURN = mat3(-0.502960, 0.613618, 0.608690, -0.611142, 0.245509, -0.752483, -0.611176, -0.750465, 0.251527);
/**
 * How large a pixel is on the face, from how the place changes to the next one along the picture and
 * down it. Seen aslant it is long and narrow: nearer its short side, or all would blur that is turned away.
 */
float corrosionPixel(vec3 along, vec3 down) {
	float half1 = 0.5 * (dot(along, along) + dot(down, down));
	float apart = length(vec2(0.5 * (dot(along, along) - dot(down, down)), dot(along, down)));
	float most = sqrt(half1 + apart);
	return max(pow(max(half1 - apart, 0.0), 0.28) * pow(most, 0.44), 0.27 * most);
}
/**
 * Grain, 0 to 1, always a few pixels across, however far off: what is finer has blurred together, and
 * without this a plate seen from afar would be a smooth cloud. One size passes into the next.
 */
float corrosionSpeck(vec3 p, float pixel) {
	float size = log2(max(5.0 * pixel, 0.002));
	float one = corrosionFields(CORROSION_TURN * p * exp2(-floor(size)), 43u).x;
	float next = corrosionFields(CORROSION_TURN * p * exp2(-floor(size) - 1.0), 43u).x;
	return mix(one, next, fract(size));
}
/** How much of a pattern whose pieces are 'size' metres across still shows. */
float corrosionSeen(float size, float pixel) { return 1.0 - smoothstep(0.12, 0.4, pixel / size); }
/** What the layers share, worked out once. */
struct CorrosionBase {
	/** The place in metres of the patterns, and turned out of true with the thing's axes, twice. */
	vec3 p;
	vec3 p1;
	vec3 p2;
	vec3 normal;
	vec3 up;
	float pixel;
	/** How far sight runs along the face for each metre down into it. */
	vec3 leans;
	float upward;
	float hollow;
	float age;
	/** Patterns some 2.4 m, 60 cm, 15 cm, 4 cm, 1 cm and 3 mm across. */
	vec4 broad;
	vec4 patchy;
	vec4 small;
	vec4 grain;
	vec4 fine;
	vec4 dust;
	/** How the surface rises by the larger and by the finer of them, a metre a metre. */
	vec3 lumps;
	vec3 grit;
	/** How the 1 cm one alone rises. */
	vec3 pits;
	/** What the sheets of old rust lie by, like the height on a map; how fast it rises. */
	float sheet;
	vec3 sheets;
	/** How fast the broadest pattern rises on the way up. */
	float climbs;
	/** The field rust spreads by, 0 to 1; how fast it rises; and from where on there is rust. */
	float field;
	vec3 rises;
	/** The same of its coarse parts alone, that open the plate. */
	vec3 opens;
	float edge;
	/** Metres in from the edge of the rust, below 0 outside it. */
	float within;
	/** The colours of what the metal turns to, and of the metal laid bare. */
	vec3 deep;
	vec3 middle;
	vec3 bright;
	vec3 bare;
	/** Metres over the water line itself; over the wavering one that it leaves; and how wet it is kept, 0 to 1. */
	float high;
	float above;
	float wet;
};
${rustGlsl(features)}
${on("paintPeeling", paintGlsl)}
${on("streaks", streaksGlsl)}
${on("corrosionHoles", holesGlsl)}
${on("marineSurface", marineGlsl(features))}
${on("barnacles", colonyGlsl(features.waterline) + barnaclesGlsl(features))}
Corroded corrode(Corrodible place, vec3 colour, float metal, float rough) {
	CorrosionBase b = corrosionBase(place);
	Corroded c = Corroded(colour, metal, rough, vec3(0.0), 1.0, 1.0);
	${on(
		"verdigris",
		`// Years in the open have dulled it: brown over the bright metal, unevenly.
	float dull = smoothstep(0.1, 0.8, b.age) * (0.55 + 0.9 * (b.patchy.y - 0.3) + 0.5 * (b.small.y - 0.5) + 0.4 * (b.grain.y - 0.5) + 0.5 * (b.fine.y - 0.5) + 0.35 * (b.dust.y - 0.5));
	vec3 skin = mix(b.bare, vec3(0.2, 0.095, 0.05), clamp(dull, 0.0, 0.92));
	c.colour = mix(c.colour, skin, metal * uVerdigrisAmount);
	c.rough = mix(c.rough, max(c.rough, 0.38 + 0.3 * clamp(dull, 0.0, 1.0)), uVerdigrisAmount);`,
	)}
	${on(
		"paintPeeling",
		"corrosionPaint(c, b);",
		`// What is still bare has gone dull, and unevenly.
	float worn = b.age * clamp(0.3 + 0.7 * (b.patchy.y - 0.35) + 0.6 * (b.small.y - 0.5) + 0.4 * (b.grain.w - 0.5) + 0.3 * (b.fine.w - 0.5), 0.0, 1.0);
	c.colour = mix(c.colour, c.colour * vec3(0.8, 0.72, 0.64) + vec3(0.03, 0.022, 0.015), worn);
	// Paint goes to chalk.
	c.colour = mix(c.colour, vec3(0.04) + 1.05 * mix(vec3(dot(c.colour, vec3(0.3, 0.59, 0.11))), c.colour, 0.7), (1.0 - metal) * smoothstep(0.1, 0.8, b.age) * clamp(0.2 + b.patchy.w + 0.6 * (b.grain.z - 0.5), 0.0, 1.0));
	c.metal *= 1.0 - 0.6 * worn;
	c.rough = mix(c.rough, 0.8, 0.7 * worn);
	// On bare metal it starts as specks, in a thin film that dulls what is between.
	// Specks too fine to see are a haze about it instead: without them its edge would run in drops.
	float haze = 1.0 - corrosionSeen(0.0095 * uRustScale, b.pixel);
	float specks = b.within + (0.09 - 0.03 * haze) * (b.grain.y - 0.5) + 0.07 * (b.fine.y - 0.5) + 0.05 * (b.dust.y - 0.5);
	// (By the field itself: metres to the edge leap where the field is level, and that would draw lines.)
	float film = 0.55 * smoothstep(-0.12${features.verdigris ? "" : " - 0.12 * b.patchy.y"}, 0.02, max(specks, specks - b.within + (b.field - b.edge) / 3.0));
	c.colour = mix(c.colour, b.middle, film);
	c.rough = mix(c.rough, 0.8, film);
	corrosionRust(c, b, smoothstep(-0.006 - 0.022 * haze, 0.014 + 0.022 * haze, specks));`,
	)}
	${on("streaks", "corrosionStreaks(c, b);")}
	${on(
		"waterline",
		`// The tide mark: scum, and rust from it, about a line that never stood quite still.
	float mark = b.above + 0.22 * (b.patchy.z - 0.5) + 0.12 * (b.small.x - 0.5) + 0.05 * (b.grain.y - 0.5);
	float scum = smoothstep(-0.2, 0.0, mark) * (1.0 - smoothstep(0.0, 0.22, mark)) * (0.55 + 0.45 * smoothstep(0.35, 0.65, b.small.z));
	// Rings where it stood for a while.
	scum += 0.35 * smoothstep(0.72, 0.98, cos(mark * 95.0)) * smoothstep(-0.05, 0.08, mark) * (1.0 - smoothstep(0.12, 0.34, mark)) * corrosionSeen(0.06, b.pixel);
	scum *= smoothstep(0.1, 0.6, b.age);
	c.colour = mix(c.colour, mix(vec3(0.05, 0.042, 0.026), b.deep, 0.35 * b.patchy.w) * (0.7 + 0.6 * b.grain.w), min(0.82 * scum, 0.9));
	c.metal *= 1.0 - min(scum, 1.0);`,
	)}
	${on("corrosionHoles", "corrosionHoles(c, b);")}
	${on("marineSurface", "corrosionMarine(c, b);")}
	${on("barnacles", "corrosionBarnacles(c, b);")}
	${on(
		"marineSurface",
		`// Water darkens what it soaks, and what drips with it shines; less so what the water has only just left.
	float wet = uWetness * b.wet * (0.8 + 0.2 * b.patchy.z);
	float drips = wet * ${features.waterline ? "mix(0.55, 1.0, smoothstep(-0.12, 0.0, b.above))" : "0.35"};
	c.colour *= mix(vec3(1.0), vec3(0.52, 0.55, 0.57), wet);
	c.rough = mix(c.rough, max(0.24, c.rough * 0.45), drips);
	c.slope *= 1.0 - 0.45 * drips;`,
	)}
	c.slope -= b.normal * dot(c.slope, b.normal);
	c.slope *= uBumpStrength;
	// Never so steep that a face turns its back on what lights it.
	c.slope *= min(1.0, 1.3 / max(length(c.slope), 1e-4));
	return c;
}
`;
}

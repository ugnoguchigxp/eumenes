import {
	createPicture,
	deletePictures,
	finish,
	start,
	type Picture,
	type Program,
	type Started,
} from "../../parts/backdrop-gl";
import { fullVertex } from "../../parts/clouds/volume";
import {
	blocksOf,
	firstTurns,
	blockSight,
	isBlocky,
	keepCubes,
	knownWide,
	nextEra,
	pastOf,
	stillKnown,
} from "../../parts/vision/blocks";
import type { Vision } from "../../parts/vision/kinds";
import { isSketched } from "../../parts/vision/manga";
import {
	broughtBack,
	fireDraws,
	firePictures,
	fireSizes,
	fireSteps,
	fuelWays,
	inverse,
	metreIn,
	spreadPicture,
	type Sight,
} from "../../parts/vision/fire";
import {
	blockSteps,
	cubesStep,
	eyeParts,
	fuelPicture,
	sketchPicture,
	visionBloom,
	visionPictures,
} from "../../parts/vision/picture";
import { aces, cloudsOver, header, SKY_DISTANCE } from "./shaders";
import { createFlightSketch } from "./vision-sketch";

type Shown = Exclude<Vision, "none">;

/** The finished scene, with how far off all of it is in its alpha, and the clouds before it. */
const host = /* glsl */ `${header}
#define texture2D texture
in vec2 vUv;
uniform sampler2D uScene;
uniform sampler2D uClouds;
uniform bool uClouded;
/** How far above the eye the clouds' near side lies, in metres. */
uniform float uDeck;
/** How far above the eye the sea lies where cubes are to make one floor of all its waves, or 0. */
uniform float uSea;
/** Whether there is lava in the picture. */
uniform bool uMolten;
uniform mat4 uSkyRay;
uniform float uExposure;
uniform vec3 uGrade;
${blockSight}
${aces}
${cloudsOver}
vec4 wayAt(vec2 uv) {
	vec3 ray = normalize((uSkyRay * vec4(uv * 2.0 - 1.0, 1.0, 1.0)).xyz);
	float far = texelFetch(uScene, ivec2(uv * vec2(textureSize(uScene, 0))), 0).a;
	// The clouds themselves say nothing of how far they are: they lie on a level of their own.
	float deck = uDeck / ray.y;
	if (uClouded && deck > 0.0 && deck < far && cloudsPlain(uv).a < 0.5) far = min(deck, ${SKY_DISTANCE - 1000}.0);
	if (uSea < 0.0 && abs(ray.y * far - uSea) < 5.0) far = min(uSea / min(ray.y, -1e-6), ${SKY_DISTANCE - 1000}.0);
	return vec4(ray, far);
}
/** Lava, and the fire before it: far redder than any land the sun lights. (The low sun is as red, in the sky.) */
float moltenAt(vec2 uv) {
	if (!uMolten) return 0.0;
	vec4 c = texture(uScene, uv);
	if (c.a > ${SKY_DISTANCE - 100}.0) return 0.0;
	return smoothstep(0.35, 1.8, c.r - 2.5 * c.b) * cloudsPlain(uv).a;
}
#define MOLTEN_AT(uv) moltenAt(uv)
/** Clouds overhead are part of the sky; those flown over are the ground there is. */
float airyAt(vec2 uv) {
	return uClouded ? smoothstep(0.0, 0.4, 1.0 - cloudsPlain(uv).a) * smoothstep(-0.02, 0.02, wayAt(uv).y) : 0.0;
}
#define AIRY_AT(uv) airyAt(uv)
bool openAt(vec2 uv) {
	return wayAt(uv).w > ${SKY_DISTANCE - 100}.0;
}
vec3 reachAt(vec2 uv) {
	vec4 way = wayAt(clamp(uv, 0.0, 0.9999));
	return way.xyz * way.w;
}
vec3 shownAt(vec2 uv) {
	vec4 cl = cloudsPlain(uv);
	return pow(aces((texture(uScene, uv).rgb * cl.a + cl.rgb) * uExposure * uGrade), vec3(1.0 / 2.2));
}
`;
const plain = /* glsl */ `${header}
#define texture2D texture
in vec2 vUv;
`;
const paint = /* glsl */ `
out vec4 colour;
void main() {
	colour = vec4(vision(vUv), 1.0);
}
`;
/** For what is not shown: all four channels say something. */
const keep = /* glsl */ `
out vec4 colour;
void main() {
	colour = vision(vUv);
}
`;
/** The picture and its glow, put on the screen. */
const showPicture = /* glsl */ `
uniform sampler2D uFrom;
uniform sampler2D uGlow1;
uniform sampler2D uGlow2;
uniform float uStrength;
uniform float uThreshold;
vec3 vision(vec2 uv) {
	vec3 glow = texture(uGlow1, uv).rgb * 0.6 + texture(uGlow2, uv).rgb * 0.4;
	float peak = max(glow.r, max(glow.g, glow.b));
	return min(texture(uFrom, uv).rgb + glow * smoothstep(uThreshold * 0.2, uThreshold, peak) * uStrength, 0.95);
}
`;

const uniforms = [
	"uScene",
	"uClouds",
	"uClouded",
	"uDeck",
	"uSea",
	"uMolten",
	"uSkyRay",
	"uExposure",
	"uGrade",
	"uTexel",
	"uAngle",
	"uPixels",
	"uLow",
	"uHigh",
	"uAhead",
	"uMoment",
	"uPainted",
	"uWide",
	"uTurn",
	"uAir",
	"uHeat",
	"uFuel",
	"uAirTexel",
	"uHeatTexel",
	"uAspect",
	"uSince",
	"uBack",
	"uShift",
	"uMetre",
	"uStride",
	"uWay",
	"uFrom",
	"uGlow1",
	"uGlow2",
	"uStrength",
	"uThreshold",
	"uGathered",
	"uPlanes",
	"uBlock",
	"uCube",
	"uKeen",
	"uOut",
	"uInto",
	"uCubes",
	"uKnown",
	"uBefore",
	"uEra",
	"uLeast",
	"uCount",
	"uPast",
	"uSketch",
	"uSketchBefore",
	"uFollows",
	"uSketchBack",
	"uSketchShift",
];
const fragments = {
	fuel: host + fuelPicture + keep,
	spread: plain + spreadPicture + keep,
	air: plain + firePictures.air + keep,
	press: plain + firePictures.press + keep,
	settle: plain + firePictures.settle + keep,
	heat: plain + firePictures.heat + keep,
	show: plain + showPicture + paint,
	anime: host + visionPictures.anime + paint,
	manga: host + visionPictures.manga + paint,
	hologram: host + visionPictures.hologram + paint,
	wireframe: host + visionPictures.wireframe + paint,
	code: host + visionPictures.code + paint,
	flame: host + visionPictures.flame + paint,
	pixel: host + visionPictures.pixel + paint,
	voxel: host + visionPictures.voxel + paint,
	rust: host + visionPictures.rust + paint,
	sketch: host + sketchPicture + keep,
	dots: host + blockSteps.pixel[0]! + keep,
	gather: host + blockSteps.voxel[0]! + keep,
	planes: host + blockSteps.voxel[1]! + keep,
	cubes: host + cubesStep,
	keep: header + keepCubes.fragment,
};
type Name = keyof typeof fragments;
const needed: Record<Shown, readonly Name[]> = {
	anime: ["sketch", "anime", "show"],
	manga: ["sketch", "manga", "show"],
	hologram: ["hologram", "show"],
	wireframe: ["wireframe", "show"],
	code: ["code", "show"],
	flame: ["fuel", "spread", "air", "press", "settle", "heat", "flame", "show"],
	pixel: ["dots", "pixel", "show"],
	voxel: ["gather", "planes", "cubes", "keep", "voxel", "show"],
	rust: ["rust", "show"],
};

export type FlightView = {
	scene: WebGLTexture | null;
	clouds: WebGLTexture | null;
	clouded: boolean;
	deck: number;
	sea: number;
	/** Whether there is lava in it, which burns of itself. */
	molten: boolean;
	skyRay: Float32Array;
	/** The eye in the world, metres, and the way it looks. */
	eye: readonly number[];
	ahead: readonly number[];
	/** The height of the picture's angle of view, in radians. */
	angle: number;
	exposure: number;
	grade: readonly number[];
	clock: number;
	width: number;
	height: number;
	/** Its pixels to one of the page's. */
	pixels: number;
	/** How large the smallest cubes are, as a power of two of a metre. */
	leastCube: number;
};

/** The flight's finished picture painted anew in one of the visions (../../parts/vision). */
export function createFlightVision(gl: WebGL2RenderingContext) {
	const parallel = gl.getExtension("KHR_parallel_shader_compile");
	const started = new Map<Name, Started>();
	const programs = new Map<Name, Program>();
	let current: Vision = "none";
	/** Sends off what `vision` needs; whether the card has all of it. */
	function ready(vision: Shown) {
		for (const name of needed[vision])
			if (!programs.has(name) && !started.has(name))
				started.set(
					name,
					start(
						gl,
						name === "keep" ? header + keepCubes.vertex : fullVertex,
						fragments[name],
					),
				);
		return needed[vision].every((name) => {
			const own = started.get(name);
			return (
				!own ||
				!parallel ||
				gl.getProgramParameter(own.program, parallel.COMPLETION_STATUS_KHR)
			);
		});
	}
	function programOf(name: Name) {
		let program = programs.get(name);
		if (!program) {
			program = finish(gl, started.get(name)!, uniforms);
			started.delete(name);
			programs.set(name, program);
		}
		return program;
	}

	type Pair = [Picture, Picture];
	/** What the fire is kept in from one frame to the next (../../parts/vision/fire.ts). */
	type Fire = { air: Pair; heat: Pair; fuel: Pair };
	let full: Picture | undefined;
	let fire: Fire | undefined;
	/** What dots and cubes are painted from; the cubes twice, as they are and as they were, and all that are known (../../parts/vision/blocks.ts). */
	let blocks:
		| { gathered: Picture; planes: Picture; cubes: Pair; known: Picture }
		| undefined;
	/** When the cubes were last seen, and from where. */
	let seenLast: { clock: number; eye: readonly number[] } | undefined;
	let era = 1;
	/** Which picture of them this is. */
	let count = 0;
	let last: { clock: number; sight: Sight } | undefined;
	const sketch = createFlightSketch(gl);
	const forget = (...gone: (Picture | undefined)[]) => deletePictures(gl, gone);
	function putOut() {
		if (fire) forget(...fire.air, ...fire.heat, ...fire.fuel);
		fire = last = undefined;
	}
	function drop() {
		forget(full);
		full = undefined;
		putOut();
		clearAway();
		sketch.drop();
	}
	function clearAway() {
		if (blocks)
			forget(blocks.gathered, blocks.planes, blocks.known, ...blocks.cubes);
		blocks = seenLast = undefined;
	}
	function blocksOfSize(width: number, height: number) {
		if (blocks?.gathered.width === width && blocks.gathered.height === height)
			return blocks;
		clearAway();
		const cubes = (wide = width, high = height) =>
			createPicture(gl, wide, high, gl.RGBA32UI, gl.NEAREST);
		return (blocks = {
			gathered: createPicture(gl, width, height),
			planes: createPicture(gl, width, height),
			cubes: [cubes(), cubes()],
			known: cubes(knownWide, knownWide),
		});
	}
	function pictureOf(width: number, height: number) {
		if (full?.width === width && full.height === height) return full;
		forget(full);
		return (full = createPicture(gl, width, height));
	}
	function fireOf(width: number, height: number) {
		const { air, heat } = fireSizes(width, height);
		if (fire?.heat[0].width === heat[0] && fire.heat[0].height === heat[1])
			return fire;
		putOut();
		const pair = (size: readonly [number, number]): Pair => [
			createPicture(gl, ...size),
			createPicture(gl, ...size),
		];
		return (fire = { air: pair(air), heat: pair(heat), fuel: pair(heat) });
	}
	function bind(
		at: WebGLUniformLocation | null,
		unit: number,
		texture: WebGLTexture | null,
	) {
		gl.activeTexture(gl.TEXTURE0 + unit);
		gl.bindTexture(gl.TEXTURE_2D, texture);
		gl.uniform1i(at, unit);
	}

	return {
		/** The vision to draw now: a newly chosen one once the card has it, or at once if nothing moves. */
		turnTo(next: Vision, still: boolean): Vision {
			if (next !== current && (next === "none" || ready(next) || still))
				current = next;
			if (current === "none" && next === "none" && full) drop();
			return current;
		},
		/**
		 * Paints it and its glow, for which `glow` draws a picture into the flight's own pyramid. The
		 * caller has a vertex array for the full-screen triangle bound.
		 */
		paint(
			vision: Shown,
			view: FlightView,
			glow: (from: WebGLTexture | null) => readonly (WebGLTexture | null)[],
		) {
			const picture = pictureOf(view.width, view.height);
			const draw = (name: Name, onto: Picture | null) => {
				const { program, at } = programOf(name);
				gl.useProgram(program);
				gl.bindFramebuffer(gl.FRAMEBUFFER, onto?.frame ?? null);
				gl.viewport(
					0,
					0,
					onto?.width ?? view.width,
					onto?.height ?? view.height,
				);
				return at;
			};
			const { low, high, turn } = eyeParts(view.eye, view.ahead);
			const see = (name: Name, onto: Picture) => {
				const at = draw(name, onto);
				bind(at.uScene!, 0, view.scene);
				bind(at.uClouds!, 1, view.clouds);
				gl.uniform1i(at.uClouded!, view.clouded ? 1 : 0);
				gl.uniform1f(at.uDeck!, view.deck);
				gl.uniform1f(at.uSea!, view.sea);
				gl.uniform1i(at.uMolten!, view.molten ? 1 : 0);
				gl.uniformMatrix4fv(at.uSkyRay!, false, view.skyRay);
				gl.uniform1f(at.uExposure!, view.exposure);
				gl.uniform3fv(at.uGrade!, view.grade);
				gl.uniform2f(at.uTexel!, 1 / view.width, 1 / view.height);
				gl.uniform1f(at.uAngle!, (2 * Math.tan(view.angle / 2)) / view.height);
				gl.uniform1f(at.uPixels!, Math.max(1, view.pixels));
				gl.uniform3fv(at.uLow!, low);
				gl.uniform3fv(at.uHigh!, high);
				gl.uniform3fv(at.uAhead!, view.ahead);
				gl.uniform1f(at.uMoment!, view.clock);
				gl.uniform1f(at.uTurn!, turn);
				// Far ground fades into lines much later than along a road; the clouds have no edges.
				gl.uniform1f(at.uWide!, 9000);
				gl.uniform2f(at.uPainted!, 0.25, view.clouded ? 0.35 : 0);
				return at;
			};
			const cover = () => gl.drawArrays(gl.TRIANGLES, 0, 3);
			// Right and up as far as the picture reaches, and ahead: the way out into the world.
			const out = [0, 1, 2, 4, 5, 6, 8, 9, 10].map((i) => view.skyRay[i]!);
			const sight = { out, eye: view.eye };
			if (vision !== "flame") putOut();
			if (!isBlocky(vision)) clearAway();
			if (!isSketched(vision)) sketch.drop();
			if (vision === "flame") {
				const aspect = view.width / view.height;
				const { air, heat, fuel } = fireOf(view.width, view.height);
				/** What each of the fire's pictures, and what shows it, is told of it. */
				const tell = (at: Program["at"]) => {
					bind(at.uAir!, 2, air[0].texture);
					bind(at.uHeat!, 3, heat[0].texture);
					bind(at.uFuel!, 4, fuel[0].texture);
					gl.uniform1f(at.uAspect!, aspect);
					gl.uniform1f(at.uMetre!, metreIn(sight));
					return at;
				};
				see("fuel", fuel[0]);
				cover();
				for (const way of fuelWays) {
					gl.uniform2fv(tell(draw("spread", fuel[1])).uWay!, way);
					cover();
					fuel.reverse();
				}
				const { anew, steps } = fireSteps(view.clock, last?.clock);
				if (anew)
					for (const one of [...air, ...heat]) {
						gl.bindFramebuffer(gl.FRAMEBUFFER, one.frame);
						gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
					}
				const stays = { back: [1, 0, 0, 0, 1, 0, 0, 0, 1], shift: [0, 0, 0] };
				steps.forEach(({ seconds, moment }, i) => {
					// The eye has moved once, however many the steps.
					const { back, shift } =
						i === 0 && !anew && last ? broughtBack(sight, last.sight) : stays;
					for (const { kind, stride } of fireDraws) {
						const pair = kind === "heat" ? heat : air;
						const at = tell(draw(kind, pair[1]));
						gl.uniform2f(at.uAirTexel!, 1 / air[0].width, 1 / air[0].height);
						gl.uniform2f(at.uHeatTexel!, 1 / heat[0].width, 1 / heat[0].height);
						gl.uniform1f(at.uSince!, seconds);
						gl.uniform1f(at.uMoment!, moment);
						gl.uniform1f(at.uStride!, stride);
						gl.uniformMatrix3fv(at.uBack!, false, back);
						gl.uniform3fv(at.uShift!, shift);
						cover();
						pair.reverse();
					}
				});
				last = { clock: view.clock, sight };
				tell(see(vision, picture));
			} else if (isBlocky(vision)) {
				const { block, size, cube } = blocksOf(
					vision,
					view.width,
					view.height,
					Math.max(1, view.pixels),
				);
				const kept = blocksOfSize(...size);
				const met = stillKnown(view.clock, seenLast?.clock);
				const eye = [...view.eye];
				const past =
					met && seenLast
						? pastOf(eye, seenLast.eye, view.clock - seenLast.clock)
						: [0, 0, 0];
				seenLast = { clock: view.clock, eye };
				if (!met) era = nextEra(era);
				const into = inverse(out);
				const { gathered, planes, cubes, known } = kept;
				const tell = (name: Name, onto: Picture, ...first: Picture[]) => {
					const at = see(name, onto);
					bind(at.uGathered!, 2, first[0]?.texture ?? null);
					bind(at.uPlanes!, 3, first[1]?.texture ?? null);
					bind(at.uCubes!, 4, first[2]?.texture ?? null);
					bind(at.uKnown!, 5, known.texture);
					bind(at.uBefore!, 6, cubes[1].texture);
					gl.uniform1i(at.uEra!, era);
					gl.uniform1i(at.uLeast!, view.leastCube);
					gl.uniform1i(at.uCount!, count);
					gl.uniform3fv(at.uPast!, past);
					gl.uniform2fv(at.uBlock!, block);
					gl.uniform1f(at.uCube!, cube);
					gl.uniform1f(at.uKeen!, 1);
					gl.uniformMatrix3fv(at.uOut!, false, out);
					gl.uniformMatrix3fv(at.uInto!, false, into);
				};
				tell(vision === "pixel" ? "dots" : "gather", gathered);
				cover();
				if (vision === "voxel") {
					tell("planes", planes, gathered);
					cover();
					for (let turn = met ? 1 : firstTurns; turn > 0; turn--) {
						cubes.reverse();
						count = (count + 1) % 65536;
						tell("cubes", cubes[0], gathered, planes);
						cover();
						// Two points for each block, into the table of all that are known.
						const at = draw("keep", known);
						bind(at.uCubes!, 4, cubes[0].texture);
						gl.uniform1i(at.uCount!, count);
						gl.drawArrays(gl.POINTS, 0, 2 * size[0] * size[1]);
					}
				}
				tell(vision, picture, gathered, planes, cubes[0]);
			} else if (isSketched(vision)) {
				const made = sketch.make(view, sight, (to) => see("sketch", to));
				bind(see(vision, picture).uSketch!, 2, made.texture);
			} else see(vision, picture);
			cover();
			gl.activeTexture(gl.TEXTURE0);
			const glows = glow(picture.texture);
			const show = draw("show", null);
			bind(show.uFrom!, 0, picture.texture);
			bind(show.uGlow1!, 1, glows[0]!);
			bind(show.uGlow2!, 2, glows[1]!);
			gl.uniform1f(show.uStrength!, visionBloom[vision].bloomStrength);
			gl.uniform1f(show.uThreshold!, visionBloom[vision].bloomThreshold);
			gl.drawArrays(gl.TRIANGLES, 0, 3);
			// Left there, whole numbers would fail what the flight draws next: some of it says nothing of these.
			for (const unit of [4, 5, 6]) {
				gl.activeTexture(gl.TEXTURE0 + unit);
				gl.bindTexture(gl.TEXTURE_2D, null);
			}
			gl.activeTexture(gl.TEXTURE0);
		},
		dispose() {
			drop();
			for (const { program } of programs.values()) gl.deleteProgram(program);
			for (const { program, shaders } of started.values()) {
				for (const shader of shaders) gl.deleteShader(shader);
				gl.deleteProgram(program);
			}
		},
	};
}

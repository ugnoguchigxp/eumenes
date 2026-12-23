import {
	buildLater,
	createPicture,
	deletePictures,
	type Picture,
	type Program,
} from "../backdrop-gl";
import { fullVertex } from "../clouds/volume";
import {
	broughtBack,
	fireColour,
	fireDraws,
	fireParts,
	firePictures,
	fireShown,
	fireSizes,
	fireSteps,
	metreIn,
	type Sight,
} from "../vision/fire";
import { visionNoise } from "../vision/patterns";
import { volcanoHeader } from "./glsl";
import type { Vent } from "./vents";

/** Farther off than this the fire of a crater is too small to be worth its making. */
const SEEN = 2600;
/** The flames' height in the world; and the box they burn in: metres to either side of the vent, under it and over it. */
const TALL = 240;
const box = { aside: 260, under: 60, over: 420 };

/**
 * Fire over the lava of one crater: the same moving air and heat as the Flame vision's
 * (../vision/fire.ts), but as tall as it would be there, on a coarser grid, in fewer steps, and
 * worked out only in the part of the picture round the crater. It stands in the land as a pane
 * before the eye, as far off as the vent, so the crater's near rim hides its foot.
 */
const head = /* glsl */ `${volcanoHeader}
#define texture2D texture
#define FIRE_REACH(near) clamp(uMetre * ${TALL.toFixed(1)} * max(near, 0.0), 0.004, 0.36)
in vec2 vUv;
`;
const foot = /* glsl */ `
out vec4 colour;
void main() {
	colour = vision(vUv);
}
`;
/** What burns: here and there, by turns, on the lava that stands in the crater. */
const fuel = /* glsl */ `
${visionNoise}
uniform mat4 uSkyRay;
uniform float uMoment;
/** The vent, from the eye, metres; and one over its depth. */
uniform vec4 uVent;
vec4 vision(vec2 uv) {
	vec3 ray = normalize((uSkyRay * vec4(uv * 2.0 - 1.0, 1.0, 1.0)).xyz);
	vec2 off = ray.xz * (uVent.y / min(ray.y, -1e-3)) - uVent.xz;
	float on = ray.y < -1e-3 ? 1.0 - smoothstep(55.0, 85.0, length(off)) : 0.0;
	float spot = smoothstep(0.22, 0.6, vNoise(vec3(off * 0.045, uMoment * 0.8)));
	return vec4(on * spot * 1.15, uVent.w, 0.0, 1.0);
}
`;
const fragments = { fuel, ...firePictures };
type Name = keyof typeof fragments;
const uniforms = [
	"uSkyRay",
	"uVent",
	"uMoment",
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
] as const;

const paneVertex = /* glsl */ `${volcanoHeader}
/** The part of the picture it takes up, and how deep it stands. */
uniform vec4 uPart;
uniform float uDeep;
out vec2 vUv;
void main() {
	vUv = mix(uPart.xy, uPart.zw, vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)));
	gl_Position = vec4(vUv * 2.0 - 1.0, uDeep, 1.0);
}
`;
const paneFragment = /* glsl */ `${volcanoHeader}
#define texture2D texture
#define FIRE_REACH(near) clamp(uMetre * ${TALL.toFixed(1)} * max(near, 0.0), 0.004, 0.36)
in vec2 vUv;
out vec4 colour;
${visionNoise}
uniform float uMoment;
${fireParts}
${fireColour}
${fireShown}
void main() {
	if (texture(uAir, vUv).w < 0.0004) discard;
	colour = vec4((vFlameLight(vFlameAt(vUv).x) + vSparks(vUv)) * 0.55, 0.0);
}
`;

/** Once is enough here to even out the air's pressure. */
const draws = fireDraws.filter(
	({ kind, stride }) => kind !== "press" || stride === 3,
);
const sum = (steps: readonly { seconds: number }[]) =>
	steps.reduce((all, { seconds }) => all + seconds, 0);

type Pair = [Picture, Picture];
/** A part of the picture, 0 to 1 each way: from left and below to right and above. */
type Part = [number, number, number, number];

/** The part of the picture the fire over a vent may take up; none when it is out of sight. */
function partOf(
	viewProj: Float32Array,
	[vx, vy, vz]: readonly [number, number, number],
): Part | undefined {
	const part: Part = [1, 1, 0, 0];
	let behind = 0;
	for (let k = 0; k < 8; k++) {
		const x = vx + (k & 1 ? box.aside : -box.aside);
		const y = vy + (k & 2 ? box.over : -box.under);
		const z = vz + (k & 4 ? box.aside : -box.aside);
		const on = (row: number) =>
			viewProj[row]! * x +
			viewProj[row + 4]! * y +
			viewProj[row + 8]! * z +
			viewProj[row + 12]!;
		const w = on(3);
		if (w <= 1) {
			behind++;
			continue;
		}
		const px = (on(0) / w) * 0.5 + 0.5;
		const py = (on(1) / w) * 0.5 + 0.5;
		part[0] = Math.min(part[0], px);
		part[1] = Math.min(part[1], py);
		part[2] = Math.max(part[2], px);
		part[3] = Math.max(part[3], py);
	}
	if (behind === 8) return;
	if (behind) return [0, 0, 1, 1];
	const [left, below, right, above] = part.map((v) =>
		Math.min(1, Math.max(0, v)),
	) as Part;
	return right > left && above > below
		? [left, below, right, above]
		: undefined;
}

export function createCraterFire(gl: WebGL2RenderingContext) {
	const programs = Object.fromEntries(
		Object.entries(fragments).map(([name, body]) => [
			name,
			buildLater(gl, fullVertex, head + body + foot, uniforms),
		]),
	) as Record<Name, ReturnType<typeof buildLater>>;
	const pane = buildLater(gl, paneVertex, paneFragment, [
		"uPart",
		"uDeep",
		"uMoment",
		"uAir",
		"uHeat",
		"uAspect",
		"uMetre",
	]);
	const empty = gl.createVertexArray();
	let made: { air: Pair; heat: Pair; fuel: Picture; key: string } | undefined;
	let last: { clock: number; sight: Sight; key: string } | undefined;
	/** What the pane is to show, once worked out for this picture. */
	let shown:
		| { part: Part; deep: number; clock: number; aspect: number; metre: number }
		| undefined;

	function drop() {
		if (!made) return;
		deletePictures(gl, [...made.air, ...made.heat, made.fuel]);
		made = undefined;
	}
	/** The fire's pictures, half as fine along each side as the vision's: it takes up little of the picture. */
	function picturesOf(width: number, height: number) {
		const key = `${width} ${height}`;
		if (made?.key === key) return made;
		drop();
		last = undefined;
		const sizes = fireSizes(width, height);
		const half = ([w, h]: readonly [number, number]) =>
			createPicture(gl, Math.ceil(w / 2), Math.ceil(h / 2));
		return (made = {
			air: [half(sizes.air), half(sizes.air)],
			heat: [half(sizes.heat), half(sizes.heat)],
			fuel: half(sizes.heat),
			key,
		});
	}
	const bind = (
		place: WebGLUniformLocation | null | undefined,
		unit: number,
		texture: WebGLTexture | null,
	) => {
		gl.activeTexture(gl.TEXTURE0 + unit);
		gl.bindTexture(gl.TEXTURE_2D, texture);
		gl.uniform1i(place ?? null, unit);
	};
	return {
		/**
		 * Lets the fire over the nearest of `vents` burn on, before the land is drawn. `eye`: as the
		 * vents are counted; `world`: the same in absolute metres, by which the fire stays where it is
		 * as the eye moves.
		 */
		burn(
			vents: readonly Vent[],
			view: {
				viewProj: Float32Array;
				ray: Float32Array;
				ahead: readonly number[];
				eye: readonly [number, number, number];
				world: readonly [number, number, number];
				seconds: number;
				/** One picture that stays. */
				still: boolean;
				width: number;
				height: number;
			},
		) {
			const vent = vents[0];
			const { eye, width, height, seconds: clock, viewProj } = view;
			const at = vent
				? ([vent.x - eye[0], vent.y - eye[1], vent.z - eye[2]] as const)
				: undefined;
			const part =
				at && Math.hypot(...at) < SEEN ? partOf(viewProj, at) : undefined;
			const depth = at
				? at.reduce((all, v, i) => all + v * view.ahead[i]!, 0)
				: 0;
			if (!vent || !at || !part || depth < 100) {
				last = shown = undefined;
				return;
			}
			const { air, heat, fuel: burns } = picturesOf(width, height);
			const sight: Sight = {
				// Right and up as far as the picture reaches, and ahead: the way out into the world.
				out: [0, 1, 2, 4, 5, 6, 8, 9, 10].map((i) => view.ray[i]!),
				eye: view.world,
			};
			const metre = metreIn(sight);
			const aspect = width / height;
			gl.bindVertexArray(empty);
			for (const test of [gl.DEPTH_TEST, gl.BLEND, gl.CULL_FACE])
				gl.disable(test);
			/** Draws the fire's part of one of its pictures; all round it that is empty. */
			const draw = (
				name: Name,
				onto: Picture,
				tell: (at: Program["at"]) => void,
			) => {
				const { program, at: place } = programs[name].now;
				gl.useProgram(program);
				gl.bindFramebuffer(gl.FRAMEBUFFER, onto.frame);
				gl.viewport(0, 0, onto.width, onto.height);
				bind(place.uAir, 2, air[0].texture);
				bind(place.uHeat, 3, heat[0].texture);
				bind(place.uFuel, 4, name === "fuel" ? null : burns.texture);
				gl.uniform1f(place.uAspect!, aspect);
				gl.uniform1f(place.uMetre!, metre);
				tell(place);
				gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
				const x = Math.floor(part[0] * onto.width);
				const y = Math.floor(part[1] * onto.height);
				gl.enable(gl.SCISSOR_TEST);
				gl.scissor(
					x,
					y,
					Math.ceil(part[2] * onto.width) - x,
					Math.ceil(part[3] * onto.height) - y,
				);
				gl.drawArrays(gl.TRIANGLES, 0, 3);
				gl.disable(gl.SCISSOR_TEST);
			};
			draw("fuel", burns, (place) => {
				gl.uniformMatrix4fv(place.uSkyRay!, false, view.ray);
				gl.uniform4f(place.uVent!, ...at, 1 / depth);
				gl.uniform1f(place.uMoment!, clock);
			});
			// (Another crater's fire does not go over into this one's.)
			const before = last?.key === vent.key ? last : undefined;
			const { anew, steps: every } = fireSteps(clock, before?.clock);
			// A picture that stays shows it full grown. One that moves lets it catch, far off as it is
			// then; and so small a fire goes on well enough in one step at a time.
			const steps = view.still
				? every
				: [{ seconds: anew ? 1 / 24 : sum(every), moment: clock }];
			if (anew)
				for (const one of [...air, ...heat]) {
					gl.bindFramebuffer(gl.FRAMEBUFFER, one.frame);
					gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
				}
			const stays = { back: [1, 0, 0, 0, 1, 0, 0, 0, 1], shift: [0, 0, 0] };
			steps.forEach(({ seconds, moment }, i) => {
				// The eye has moved once, however many the steps.
				const { back, shift } =
					i === 0 && !anew && before ? broughtBack(sight, before.sight) : stays;
				for (const { kind, stride } of draws) {
					const pair = kind === "heat" ? heat : air;
					draw(kind, pair[1], (place) => {
						gl.uniform2f(place.uAirTexel!, 1 / air[0].width, 1 / air[0].height);
						gl.uniform2f(
							place.uHeatTexel!,
							1 / heat[0].width,
							1 / heat[0].height,
						);
						gl.uniform1f(place.uSince!, seconds);
						gl.uniform1f(place.uMoment!, moment);
						gl.uniform1f(place.uStride!, stride);
						gl.uniformMatrix3fv(place.uBack!, false, back);
						gl.uniform3fv(place.uShift!, shift);
					});
					pair.reverse();
				}
			});
			gl.activeTexture(gl.TEXTURE0);
			last = { clock, sight, key: vent.key };
			// Before the vent by the lake's near half.
			const near = at.map((v, i) => v - 60 * view.ahead[i]!);
			const on = (row: number) =>
				viewProj[row]! * near[0]! +
				viewProj[row + 4]! * near[1]! +
				viewProj[row + 8]! * near[2]! +
				viewProj[row + 12]!;
			shown = { part, deep: on(2) / on(3), clock, aspect, metre };
		},
		/** Adds it to the picture bound, behind what its depth holds; the distances in its alpha stay. */
		draw() {
			if (!shown || !made) return;
			const { program, at } = pane.now;
			gl.useProgram(program);
			gl.bindVertexArray(empty);
			bind(at.uAir, 2, made.air[0].texture);
			bind(at.uHeat, 3, made.heat[0].texture);
			gl.activeTexture(gl.TEXTURE0);
			gl.uniform4fv(at.uPart!, shown.part);
			gl.uniform1f(at.uDeep!, shown.deep);
			gl.uniform1f(at.uMoment!, shown.clock);
			gl.uniform1f(at.uAspect!, shown.aspect);
			gl.uniform1f(at.uMetre!, shown.metre);
			gl.enable(gl.BLEND);
			gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
			gl.depthMask(false);
			gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
			gl.disable(gl.BLEND);
			gl.depthMask(true);
		},
		/** Puts it out: it is lit anew when it next burns. */
		putOut() {
			last = shown = undefined;
		},
		dispose() {
			drop();
			for (const program of [...Object.values(programs), pane])
				program.dispose();
			gl.deleteVertexArray(empty);
		},
	};
}

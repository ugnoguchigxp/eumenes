import type { Database } from "bun:sqlite";
import {
	fail,
	limits,
	type FormaExecutor,
	type FormaInspect,
	type FormaPartInspect,
} from "../contracts";
import { bumpRevision, updateWork } from "../repository";
import { measureScene, sectionQueries, type Scene } from "./observation";
import { checkFormaScript } from "./forma";
import { loadWork, parseJson, scope, type Caller } from "./shared";

/**
 * Tilting a part (spec parametric3d-tilt-operation 2026-12-10): the specialist names the part, the horizontal way
 * its top goes, the angle and what stays; the host picks the rotation's sign and its axis from Forma's measurement,
 * appends one statement to the script and reports where the top and bottom were and went. Forma is never changed.
 */
export type TiltInput = {
	part: string;
	topToward: "+x" | "-x" | "+y" | "-y";
	degrees: number;
	keep: "bottom" | "top" | "center";
};
type Bounds = Pick<FormaPartInspect, "bboxMin" | "bboxMax">;
type Vec3 = [number, number, number];
export type TiltOutcome = {
	revision: number;
	part: string;
	topToward: TiltInput["topToward"];
	degrees: number;
	keep: TiltInput["keep"];
	pivot: { axis: "x" | "y"; at: number; z: number };
	top: { before: Vec3; after: Vec3 };
	bottom: { before: Vec3; after: Vec3 };
	/** after − before of the top point. */
	topMoved: Vec3;
};
/** A cross-section's horizontal range, [x, y]. */
export type SectionRange = { min: [number, number]; max: [number, number] };

const MARK_TOP = "eumenes_tilt_top";
const MARK_BOTTOM = "eumenes_tilt_bottom";

/** Three decimals, and never `-0` (the inspect block's look). */
const r3 = (n: number) => {
	const value = Math.round(n * 1000) / 1000;
	return Object.is(value, -0) ? 0 : value;
};
const num = (n: number) => String(r3(n));

/** The heights the end sections are taken at: a little inside the part's lowest and highest points. */
export function sectionHeights(part: Bounds) {
	const h = part.bboxMax[2] - part.bboxMin[2];
	if (h < 0.01) return fail("tilt_measure_failed");
	const inset = Math.max(h * 0.001, 0.002);
	return {
		top: r3(part.bboxMax[2] - inset),
		bottom: r3(part.bboxMin[2] + inset),
	};
}

/** The last `section(<part>, z=<z>)` line of a measurement, or null when it is missing or cut nothing. */
export function sectionOf(
	queries: string[],
	part: string,
	z: number,
): SectionRange | null {
	const head = `section(${part}, z=${z.toFixed(3)}):`;
	const line = queries.findLast((query) => query.startsWith(head));
	const match = line
		? /loops=(\d+) .*xy=\[(-?[\d.]+),(-?[\d.]+)\]\.\.\[(-?[\d.]+),(-?[\d.]+)\]/.exec(
				line,
			)
		: null;
	if (!match || match[1] === "0") return null;
	const [x0, y0, x1, y1] = match.slice(2).map(Number) as [
		number,
		number,
		number,
		number,
	];
	return { min: [x0, y0], max: [x1, y1] };
}

/** Pure: the axis, the transform and the appended statement of one tilt (no I/O). */
export function planTilt(
	part: Bounds,
	sections: { top: SectionRange; bottom: SectionRange },
	input: TiltInput,
	preciseHeight = false,
) {
	const axis = input.topToward.endsWith("x") ? "x" : "y";
	const a = axis === "x" ? 0 : 1;
	const sign = input.topToward.startsWith("+") ? 1 : -1;
	// Right-handed: a positive rx moves the top toward −y, a positive ry toward +x.
	const rx = axis === "y" ? -sign * input.degrees : 0;
	const ry = axis === "x" ? sign * input.degrees : 0;
	const [at, z] =
		input.keep === "bottom"
			? [
					sign > 0 ? sections.bottom.max[a]! : sections.bottom.min[a]!,
					part.bboxMin[2],
				]
			: input.keep === "top"
				? [
						sign > 0 ? sections.top.min[a]! : sections.top.max[a]!,
						part.bboxMax[2],
					]
				: [
						(part.bboxMin[a]! + part.bboxMax[a]!) / 2,
						(part.bboxMin[2] + part.bboxMax[2]) / 2,
					];
	// A three-decimal display value can turn an exact contact into a NearGap
	// on the next tilt. Keep the measured height for the verification binding.
	const vertical = (height: number) =>
		preciseHeight ? String(height) : num(height);
	const move = (shift: number, height: number) =>
		axis === "x"
			? `move(${num(shift)}, 0, ${vertical(height)})`
			: `move(0, ${num(shift)}, ${vertical(height)})`;
	const ops = (lift: number) =>
		`${move(-at, -z)} | rot(${num(rx)}, ${num(ry)}, 0) | ${move(at, z + lift)}`;
	const centre = (range: SectionRange, height: number): Vec3 => [
		r3((range.min[0] + range.max[0]) / 2),
		r3((range.min[1] + range.max[1]) / 2),
		r3(height),
	];
	return {
		axis,
		sign,
		pivot: { axis, at: r3(at), z: r3(z) } as TiltOutcome["pivot"],
		before: {
			top: centre(sections.top, part.bboxMax[2]),
			bottom: centre(sections.bottom, part.bboxMin[2]),
		},
		ops,
		line: (lift: number) =>
			`${input.part} = ${input.part} | ${ops(lift)}  # [tilt] topToward=${input.topToward} degrees=${num(input.degrees)} keep=${input.keep}`,
	};
}

/**
 * Forma refused a script the host wrote. Its message may quote the model's script (which can carry the user's
 * words), and the hint is logged, so only fixed words go back.
 */
const REFUSED_HINT = "Formaが倒した後のスクリプトを評価できませんでした。";
/** Evaluate a measuring script (never kept). */
function measure(executor: FormaExecutor, script: string): FormaInspect {
	const outcome = executor.eval(script);
	if (!outcome.ok) return fail("forma_eval_failed", REFUSED_HINT);
	return outcome.inspect;
}
const centreOf = (part: Bounds): Vec3 => [
	(part.bboxMin[0] + part.bboxMax[0]) / 2,
	(part.bboxMin[1] + part.bboxMax[1]) / 2,
	(part.bboxMin[2] + part.bboxMax[2]) / 2,
];

function partBounds(scene: Scene) {
	return Object.entries(scene.parts).map(([name, part]) => ({
		name,
		bboxMin: part.bbox_min,
		bboxMax: part.bbox_max,
	}));
}

export function tiltInTransaction(
	db: Database,
	executor: FormaExecutor,
	caller: Caller,
	workRef: string,
	input: TiltInput,
	verified = false,
): TiltOutcome {
	const row = loadWork(db, workRef);
	if (
		caller.kind !== "specialist" ||
		caller.workRef !== row.id ||
		row.busy_run_id !== caller.runId
	)
		return fail("turn_not_current");
	const script = row.script.trim();
	if (!script) return fail("script_empty");
	const deadline = Date.now() + limits.formaTimeoutMs;
	const observe = (text: string) =>
		measureScene(executor, text, deadline) ?? fail("tilt_measure_failed");
	const scene = verified ? observe(script) : undefined;
	// Older saved versions may have script text but no display projection.
	const parts = scene
		? partBounds(scene)
		: parseJson<FormaInspect>(row.inspect_json)?.parts;
	if (!parts) return fail("script_empty");
	const part = parts.find(({ name }) => name === input.part);
	if (!part)
		return fail(
			"part_not_found",
			verified
				? undefined
				: `部品: ${parts.map(({ name }) => name).join(", ")}`.slice(0, 200),
		);
	if (parts.some(({ name }) => name === MARK_TOP || name === MARK_BOTTOM))
		return fail("tilt_measure_failed");
	if (!executor.available()) return fail("forma_unavailable");

	// The end sections of the part as it stands now.
	const heights = sectionHeights(part);
	const answers = scene
		? sectionQueries(
				executor,
				script,
				scene,
				input.part,
				[heights.top, heights.bottom],
				deadline,
			)
		: measure(
				executor,
				`${script}\nsection(${input.part}, ${num(heights.top)})\nsection(${input.part}, ${num(heights.bottom)})`,
			).queries;
	if (!answers) return fail("tilt_measure_failed");
	const top = sectionOf(answers, input.part, heights.top);
	const bottom = sectionOf(answers, input.part, heights.bottom);
	if (!top || !bottom) return fail("tilt_measure_failed");
	const plan = planTilt(part, { top, bottom }, input, verified);

	// The rotation alone, with markers at the top and bottom points carried by the same transform.
	const marker = (name: string, at: Vec3) =>
		`${name} = box(1, 1, 1, at=(${at.map(num).join(", ")})) | ${plan.ops(0)}`;
	const marked = [
		script,
		`${input.part} = ${input.part} | ${plan.ops(0)}`,
		marker(MARK_TOP, plan.before.top),
		marker(MARK_BOTTOM, plan.before.bottom),
	].join("\n");
	const turned = verified
		? partBounds(observe(marked))
		: measure(executor, marked).parts;
	const find = (name: string) =>
		turned.find((p) => p.name === name) ?? fail("tilt_measure_failed");
	const moved = find(input.part);
	const lift =
		input.keep === "bottom"
			? part.bboxMin[2] - moved.bboxMin[2]
			: input.keep === "top"
				? part.bboxMax[2] - moved.bboxMax[2]
				: 0;
	const lifted = (p: Bounds): Vec3 => {
		const [x, y, z] = centreOf(p);
		return [r3(x), r3(y), r3(z + lift)];
	};
	const after = {
		top: lifted(find(MARK_TOP)),
		bottom: lifted(find(MARK_BOTTOM)),
	};
	// The top went the asked way relative to the bottom, or nothing is kept.
	const a = plan.axis === "x" ? 0 : 1;
	const leaned =
		after.top[a] -
		after.bottom[a] -
		(plan.before.top[a] - plan.before.bottom[a]);
	if (!(leaned * plan.sign > 0)) return fail("tilt_direction_unverified");

	const checked = checkFormaScript(executor, `${script}\n${plan.line(lift)}`);
	if (!checked.ok)
		return ["script_empty", "script_too_large", "forma_unavailable"].includes(
			checked.error,
		)
			? fail(checked.error)
			: fail("forma_eval_failed", REFUSED_HINT);
	const revision = row.draft_revision + 1;
	updateWork(
		db,
		row.id,
		{
			script: checked.script,
			inspect_json: JSON.stringify(checked.inspect),
			draft_revision: revision,
			rejected_json: null,
		},
		Date.now(),
	);
	bumpRevision(db, scope);
	return {
		revision,
		part: input.part,
		topToward: input.topToward,
		degrees: input.degrees,
		keep: input.keep,
		pivot: plan.pivot,
		top: { before: plan.before.top, after: after.top },
		bottom: { before: plan.before.bottom, after: after.bottom },
		topMoved: [0, 1, 2].map((i) =>
			r3(after.top[i]! - plan.before.top[i]!),
		) as Vec3,
	};
}

/** Measure the final centreline, independently of the recorded transform and its direction markers.
 * The midpoint checks that the two interior sections belong to a single straight plate. */
export function plateAngle(
	part: string,
	toward: TiltInput["topToward"],
	heights: number[],
	answers: string[],
) {
	const axis = toward.endsWith("x") ? 0 : 1;
	const side = axis === 0 ? 1 : 0;
	const centres: number[][] = [];
	if (heights.length !== 3 || answers.length !== 3) return null;
	for (const [i, z] of heights.entries()) {
		const answer = answers[i]!;
		if (!answer.includes("loops=1 ")) return null;
		const range = sectionOf([answer], part, z);
		if (!range || ![...range.min, ...range.max].every(Number.isFinite))
			return null;
		const width = range.max[side] - range.min[side],
			thickness = range.max[axis] - range.min[axis];
		if (
			thickness <= 0 ||
			width <= thickness ||
			heights[2]! - heights[0]! <= thickness
		)
			return null;
		centres.push(range.min.map((v, k) => (v + range.max[k]!) / 2));
	}
	const slope = (a: number, l: number, r: number) =>
		(Math.atan2(centres[r]![a]! - centres[l]![a]!, heights[r]! - heights[l]!) *
			180) /
		Math.PI;
	if (
		Math.abs(slope(side, 0, 2)) > 0.05 ||
		Math.abs(slope(side, 0, 1)) > 0.05 ||
		Math.abs(slope(side, 1, 2)) > 0.05 ||
		Math.abs(slope(axis, 0, 1) - slope(axis, 1, 2)) > 0.05
	)
		return null;
	const angle = slope(axis, 0, 2) * (toward.startsWith("+") ? 1 : -1);
	return Number.isFinite(angle) ? angle : null;
}

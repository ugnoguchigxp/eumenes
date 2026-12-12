import { z } from "zod";
import type { FormaExecutor } from "../contracts";
import {
	measureScene,
	sectionQueries,
	type Scene,
	vector,
} from "./observation";
import { stripInspectBlock } from "./forma";
import { plateAngle, type TiltInput } from "./tilt";

const identifier = z.string().regex(/^[A-Za-z][A-Za-z0-9_]*$/);
const check = z.discriminatedUnion("kind", [
	z.strictObject({ kind: z.literal("part") }),
	z.strictObject({ kind: z.literal("size"), mm: vector }),
	z.strictObject({ kind: z.literal("contact"), other: identifier }),
	z.strictObject({
		kind: z.literal("angle"),
		toward: z.enum(["+x", "-x", "+y", "-y"]),
		mode: z.enum(["final", "additional"]),
		degrees: z.number().min(-90).max(90),
	}),
]);
type Status = "met" | "unmet" | "unverified";
type Measurement = {
	id: string;
	status: Status;
	reason: string;
	observed?: number;
};
type Input = {
	requirements: Array<{
		id: string;
		target: string;
		fromCurrentRequest?: boolean;
		check: Record<string, unknown>;
	}>;
	initialText: string;
	deadline: number;
	operation?: { tool: string; arguments: Record<string, unknown> };
};
const tolerance = 0.05;

export function integrity(scene: Scene): {
	status: Status;
	detail: string;
	isolated?: string[];
} {
	const { parts, lint } = scene;
	const has = (id: string) => Object.hasOwn(parts, id);
	const names = Object.keys(parts);
	if (lint.contacts.some((c) => c.kind === "Intersecting"))
		return { status: "unmet", detail: "部品に食い込みがあります" };
	if (lint.findings.some((f) => f.severity === "error"))
		return { status: "unmet", detail: "形状に重大な指摘があります" };
	if (names.some((name) => !parts[name]!.watertight))
		return { status: "unmet", detail: "閉じていない部品があります" };
	if (
		!names.length ||
		lint.contacts.some((c) => !has(c.a) || !has(c.b) || c.a === c.b)
	)
		return { status: "unverified", detail: "部品の照合ができません" };
	const touching = new Set(
		lint.contacts.flatMap((c) =>
			c.kind === "FlushContact" && c.min_distance === 0 ? [c.a, c.b] : [],
		),
	);
	const isolated = names.filter((n) => !touching.has(n));
	if (names.length > 1 && isolated.length > 0)
		return { status: "unmet", detail: "接していない部品があります", isolated };
	return { status: "met", detail: "形状の検査に通りました" };
}
function angleOf(
	executor: FormaExecutor,
	scene: Scene | undefined,
	script: string,
	target: string,
	toward: TiltInput["topToward"],
	deadline: number,
) {
	if (!scene || !Object.hasOwn(scene.parts, target)) return null;
	const part = scene.parts[target]!;
	const lo = part.bbox_min[2],
		height = part.bbox_max[2] - lo;
	if (part.components !== 1 || height <= 0) return null;
	const heights = [0.25, 0.5, 0.75].map((f) =>
		Number((lo + height * f).toFixed(3)),
	);
	if (!(heights[0]! < heights[1]! && heights[1]! < heights[2]!)) return null;
	const answers = sectionQueries(
		executor,
		script,
		scene,
		target,
		heights,
		deadline,
	);
	return answers ? plateAngle(target, toward, heights, answers) : null;
}
const unmet = (id: string, reason: string): Measurement => ({
	id,
	status: "unmet",
	reason,
});
const unknown = (id: string, reason: string): Measurement => ({
	id,
	status: "unverified",
	reason,
});
const met = (id: string): Measurement => ({
	id,
	status: "met",
	reason: "measured",
});

export function inspectDraft(
	executor: FormaExecutor,
	text: string,
	input: Input,
) {
	const script = stripInspectBlock(text);
	const original = stripInspectBlock(input.initialText);
	const { operation, deadline } = input;
	const scene = measureScene(executor, script, deadline);
	const quality = scene
		? integrity(scene)
		: { status: "unverified" as const, detail: "形状を確認できません" };
	const measurements: string[] = [];
	const summaries: string[] = [];
	const reportedGaps = new Set<string>();
	const deltas: Array<{ target: string; toward: string; degrees: number }> = [];
	const checks = input.requirements.map(
		({ id, target, fromCurrentRequest, check: raw }): Measurement => {
			const rule = check.safeParse(raw);
			if (!rule.success || !identifier.safeParse(target).success)
				return unknown(id, "unknown_requirement");
			const goal = rule.data;
			// A subsequent turn starts from a different draft. A delta cannot be
			// applied again using that draft in place of its original baseline.
			if (
				goal.kind === "angle" &&
				goal.mode === "additional" &&
				!fromCurrentRequest
			)
				return unknown(id, "starting_pose_unavailable");
			if (!scene) return unknown(id, "no_measurement");
			if (!Object.hasOwn(scene.parts, target))
				return unknown(id, "part_not_found");
			if (goal.kind === "part") return met(id);
			if (goal.kind === "size") {
				const size = scene.parts[target]!.size;
				const equal = goal.mm.every((n, i) => n === size[i]);
				const sizeText = `寸法は${size.join("×")}mm`;
				if (equal) measurements.push(sizeText);
				else summaries.push(sizeText + "で指定と異なります");
				return equal ? met(id) : unmet(id, "size_mismatch");
			}
			if (goal.kind === "contact") {
				if (target === goal.other || !Object.hasOwn(scene.parts, goal.other))
					return unknown(id, "part_not_found");
				const pair = scene.lint.contacts.filter(
					(c) =>
						(c.a === target && c.b === goal.other) ||
						(c.b === target && c.a === goal.other),
				);
				if (
					pair.length === 1 &&
					pair[0]!.kind === "FlushContact" &&
					pair[0]!.min_distance === 0
				) {
					summaries.push("指定部品の接触を確認しました");
					return met(id);
				}
				if (pair.some((c) => c.kind === "Intersecting"))
					summaries.push("指定部品が食い込んでいます");
				else {
					reportedGaps.add(target);
					reportedGaps.add(goal.other);
					summaries.push("指定部品に隙間があります");
				}
				return unmet(id, "contact_missing");
			}
			const angle = angleOf(
				executor,
				scene,
				script,
				target,
				goal.toward,
				deadline,
			);
			const base =
				goal.mode === "final"
					? 0
					: angleOf(
							executor,
							measureScene(executor, original, deadline),
							original,
							target,
							goal.toward,
							deadline,
						);
			if (angle === null || base === null)
				return unknown(id, "angle_unavailable");
			const delta = base + goal.degrees - angle;
			const satisfied = Math.abs(delta) <= tolerance;
			const observed = Math.round(angle * 1000) / 1000;
			const angleText = `指定方向への傾きは${observed}度`;
			if (satisfied) measurements.push(angleText);
			else summaries.push(angleText + "で指定と異なります");
			if (!satisfied)
				deltas.push({
					target,
					toward:
						delta > 0
							? goal.toward
							: (goal.toward.startsWith("+") ? "-" : "+") + goal.toward[1],
					degrees: Math.abs(delta),
				});
			return {
				...(satisfied ? met(id) : unmet(id, "angle_mismatch")),
				observed,
			};
		},
	);
	// A required gap already explains isolation of these parts. Keep
	// independent findings, including isolation of any other part.
	if (
		quality.status !== "met" &&
		!quality.isolated?.every((n) => reportedGaps.has(n))
	)
		summaries.push(quality.detail);
	if (checks.some((c) => c.status === "unverified"))
		summaries.push("未確認の条件があります");
	if (measurements.length)
		summaries.unshift(
			measurements.join("、") + (summaries.length ? "" : "です"),
		);
	if (!summaries.length) summaries.push(quality.detail);
	let allowed = false;
	if (operation && checks.length > 0 && Date.now() < deadline) {
		const { tool, arguments: args } = operation;
		if (!script && tool === "doc.write")
			allowed = checks.every((c) => c.reason === "no_measurement");
		else if (tool === "parametric3d.restore-version")
			allowed = checks.every((c) => c.reason !== "unknown_requirement");
		else if (
			quality.status !== "unverified" &&
			checks.every((c) => c.status !== "unverified")
		) {
			if (tool === "parametric3d.tilt-part") {
				allowed = deltas.some(
					(d) =>
						d.target === args.part &&
						d.toward === args.topToward &&
						typeof args.degrees === "number" &&
						Math.abs(args.degrees - d.degrees) <= tolerance,
				);
			} else allowed = tool === "doc.edit" || tool === "doc.write";
		}
	}
	return {
		allowed,
		integrity: quality.status,
		checks,
		summary: summaries.join("、").slice(0, 210),
	};
}

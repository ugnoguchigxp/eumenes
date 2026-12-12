import candidate from "../../domains/capabilities/test/parametric3d-verification.bundle.json";
import { bundleHostOf } from "../toolchain/toolchain-adapters";
import type { harness } from "../toolchain/toolchain.fixture";
import {
	firstWrite,
	rotate,
	specimens,
} from "../../domains/parametric3d/test/reliability.fixture";

export async function installCandidate(h: Awaited<ReturnType<typeof harness>>) {
	const result = await h.store.write((tx) =>
		h.toolchain.capabilities.importBundleInTransaction(
			tx,
			candidate,
			bundleHostOf(h.toolchain.registry),
		),
	);
	if (result.issues.length)
		throw new Error("candidate_bundle_invalid:" + result.issues[0]!.code);
	return result.registered;
}
export function sourceRefs(prompt: string[]) {
	const registry = prompt
		.flatMap((p) => p.split("\n"))
		.find((l) => l.startsWith("SOURCE_REGISTRY="));
	if (!registry) throw new Error("missing_registry");
	const { sourceText } = JSON.parse(
		registry.slice("SOURCE_REGISTRY=".length),
	) as { sourceText: { ref: string }[] };
	return sourceText.map((s) => s.ref);
}
export const angleGoal = {
	id: "angle",
	target: "back",
	check: { kind: "angle", mode: "final", degrees: 15, toward: "+y" },
};
export const contactGoal = {
	id: "contact",
	target: "back",
	check: { kind: "contact", other: "seat" },
};
export const goals = [angleGoal, contactGoal];
export const sizeGoal = {
	id: "size",
	target: "base",
	check: { kind: "size", mm: specimens.simple.size },
};
type Condition = {
	id: string;
	target: string;
	check: Record<string, unknown>;
	supersedes?: string[];
};
export const proposal =
	(
		action: object,
		requirements: Condition[] = [],
		intent: "continue" | "complete" = "complete",
	) =>
	(prompt: string[]) => {
		const refs = sourceRefs(prompt);
		return {
			...action,
			completion: { intent, reviewed: refs },
			stateUpdate: {
				upserts: requirements.map(({ id, target, check, supersedes = [] }) => ({
					id,
					kind: "condition",
					status: "confirmed",
					sourceRefs: [refs.at(-1)!],
					supersedes,
					value: { target, check, dependsOn: [] },
				})),
				removals: [],
			},
		};
	};
export function jointSteps(gap = false) {
	const write = firstWrite(specimens.joint);
	if (gap)
		write.arguments.content = write.arguments.content.replace(
			"z0=420",
			"z0=440",
		);
	return [
		proposal(write, goals, "continue"),
		proposal(rotate),
		proposal({ action: "reply", text: "保存しました。" }),
	];
}

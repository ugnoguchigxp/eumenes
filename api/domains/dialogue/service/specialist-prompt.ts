import { systemContext } from "../../../infrastructure/system-context";
import {
	agentControl,
	rejectedOutputMessage,
	type ControlContract,
} from "../../inference";
import type { SpecialistSet } from "../contracts";
import {
	specialistActionSchema,
	verifiedFields,
	specialistViolations,
	statefulSpecialistContract,
} from "./specialist-action";
import type { RejectedShape } from "./specialist-brackets";

export {
	parseSpecialistAction,
	specialistViolations,
	statefulSpecialistContract,
	violationNames,
	type SpecialistAction,
} from "./specialist-action";

const VERIFY_RULES = systemContext(
	"dialogue.contexts.specialist-turn.verification",
	{},
);
const HOST_RULES = systemContext("dialogue.contexts.specialist-turn.rules", {});
const RULES = [
	systemContext("dialogue.contexts.specialist-turn.common-rules", {}),
	HOST_RULES,
	systemContext("dialogue.contexts.specialist-turn.shared-agent", {}),
].join("\n");
const SCREEN_BOUND_RULES = systemContext(
	"dialogue.contexts.specialist-turn.screen-bound",
	{},
);
const STATE_RULES = systemContext(
	"dialogue.contexts.specialist-turn.state",
	{},
);
const CORRECTION = systemContext(
	"dialogue.contexts.specialist-turn.correction",
	{},
);
/** The added sentence for an output that was prose or nothing (spec specialist-remaining-issues 2026-12-10 §3.2, §3.3). */
const SHAPE_CORRECTIONS: Partial<Record<RejectedShape, string>> = {
	not_object: systemContext(
		"dialogue.contexts.specialist-turn.correction-not-object",
		{},
	),
	empty: systemContext(
		"dialogue.contexts.specialist-turn.correction-empty",
		{},
	),
};
const GUIDANCE_RULES = systemContext(
	"dialogue.contexts.specialist-turn.knowledge-guidance",
	{},
);

/** The binding chooses profile, skills and tools; session execution and authority stay in the host. */
export function specialistControl(
	set: SpecialistSet,
	hostTools: ReadonlyArray<{
		id: string;
		description: string;
		inputSchema: unknown;
	}> = [],
	replyOnly = false,
	/** The conversation agent's identity and speaking rules: the specialist is the same agent (§4.8). */
	persona = "",
	verified = false,
): ControlContract {
	const schema =
		set.agent.collaborationState && !replyOnly
			? statefulSpecialistContract.outputSchema
			: specialistActionSchema;
	const hostBound = set.agent.collaborationState === "host-bound" && !replyOnly;
	const stateFields = statefulSpecialistContract.outputSchema.properties
		.stateUpdate.properties as Record<string, unknown>;
	const outputSchema = replyOnly
		? {
				...schema,
				properties: {
					...schema.properties,
					action: {
						type: "string",
						enum: ["reply"],
						description:
							"既に開始した作業の観測を説明するか、その質問を利用者へ伝える。新規の操作や承認は行わない。",
					},
				},
			}
		: hostBound
			? {
					...schema,
					required: schema.required?.filter((field) => field !== "stateUpdate"),
					properties: {
						...schema.properties,
						...(verified ? verifiedFields : {}),
						stateUpdate: {
							type: "object",
							properties: {
								upserts: stateFields.upserts,
								removals: stateFields.removals,
							},
							required: ["upserts", "removals"],
							additionalProperties: false,
						},
					},
				}
			: schema;
	const tools = replyOnly
		? []
		: [
				...set.tools.map((tool) => ({
					id: tool.id,
					description: tool.summary,
					inputSchema: tool.schema,
				})),
				...hostTools,
			];
	const base =
		(persona ? persona + "\n\n" : "") +
		RULES +
		(verified ? "\n" + VERIFY_RULES : "") +
		(set.screenBound ? "\n" + SCREEN_BOUND_RULES : "");
	const rules = tools.some(({ id }) => id === "get_guidance")
		? base + "\n" + GUIDANCE_RULES
		: base;
	return agentControl({
		profile: set.profile,
		skills: set.skills,
		rules:
			set.agent.collaborationState && !replyOnly
				? rules +
					"\n" +
					STATE_RULES +
					(hostBound
						? "\n今回記録すべき状態の変更がある場合だけ、stateUpdateにupsertsとremovalsを返します。ホストが版と作業参照を結び付けます。"
						: "\nstateUpdateには今回のSTATE_UPDATE_BASEをそのまま使い、意味のある変更があればupsertsとremovalsだけを編集します。expectedRevisionは更新前の値なので増やしません。workは操作前の版を保持します。") +
					"同じ出力のactionで次の一手を示し、未観測の結果は確定しません。"
				: rules,
		tools,
		outputSchema,
	});
}

/** Rejected output remains reference data, followed by the shared repair instruction. */
export const correctionMessage = (
	raw: string,
	violations: ReturnType<typeof specialistViolations>,
	callsLeft: number,
	shape?: RejectedShape,
	verified = false,
) =>
	rejectedOutputMessage(
		[
			CORRECTION,
			shape && SHAPE_CORRECTIONS[shape],
			HOST_RULES,
			verified && VERIFY_RULES,
		]
			.filter(Boolean)
			.join("\n"),
		raw,
		violations,
		callsLeft,
	);

import { z } from "zod";
import { withinJsonLimits } from "../../../infrastructure/json-limits";
import {
	isBriefSpokenReply,
	SPOKEN_REPLY_MAX_CHARS,
	SPOKEN_REPLY_MAX_SENTENCES,
	spokenReplyMeasure,
} from "../../delivery";
import { actionFieldViolation } from "../../inference";
import {
	completionRequestSchema,
	type CompletionRequest,
	stateProposalSchema,
} from "../contracts/collaboration-state";

/** Why a specialist asks the user instead of doing the work (spec specialist-over-asking-improvement §6.1). */
export type AskReason = "target" | "consent" | "value";

export type SpecialistAction =
	| {
			kind: "reply";
			text: string;
			completion?: CompletionRequest;
	  }
	/**
	 * One question only the user can settle. A value the specialist could set itself (`assumed`) is not asked:
	 * the host sends it back to the work.
	 */
	| { kind: "ask"; text: string; reason: AskReason; assumed: string | null }
	| {
			kind: "invoke";
			tool: string;
			arguments: Record<string, unknown>;
			completion?: CompletionRequest;
			/** With verified editing this is only a draft reply. */
			text?: string;
	  }
	| { kind: "return"; forward: boolean; text?: string }
	/** Hand this one utterance to the conversation agent; the session goes on as it is. */
	| { kind: "pass" }
	| { kind: "discard"; text?: string };

type SpecialistViolation =
	| { path: string; code: string; expected?: string }
	| {
			path: "text";
			chars: number;
			maxChars: number;
			sentences: number;
			maxSentences: number;
	  }
	| { action: string; missing: string[]; unexpected: string[] };

/**
 * The specialist's whole contract: one object whose `action` says what the turn does. A flat object
 * (not a union) so that a model fills one shape; the host checks which fields the action needs.
 * The descriptions are the model-facing contract and one example per action sits in `action`'s. The
 * schema carries no top-level `examples`: `controlInstructions` would then render only those and drop
 * the descriptions. `rest` is what else the one object holds after the action's fields (the stateful
 * contract's `stateUpdate`): an example closed before it was copied with an extra brace.
 */
const actionShape = (rest: string) =>
	z
		.strictObject({
			action: z
				.enum(["reply", "ask", "invoke", "return", "pass", "discard"])
				.describe(
					[
						`reply=利用者への短い説明・完了報告。質問は入れない。依頼された作業を実行できるときはreplyではなくinvokeを使う。例 {"action":"reply","text":"<返答>"${rest}}`,
						`ask=利用者にしか決められないことを一つだけ尋ねる。reasonで理由を示す。例 {"action":"ask","reason":"<理由>","assumed":null,"text":"<質問>"${rest}}`,
						`invoke=TOOLSの登録操作を一つ実行する。textを付けると、操作が成功したときにそのtextで利用者へ答えてターンを終える（次の推論はしない）。textを付けないと、TOOL_RESULTを読んでから次を決める。TOOL_RESULTがok:falseなら、errorとdetail・issuesを基に直して同じターンでinvokeし直す。callsLeftが1のときのinvokeには必ずtextを付ける。例 {"action":"invoke","tool":"<TOOLSのid>","arguments":{},"text":"見出しを大きくしました。"${rest}}`,
						`return=担当範囲外の依頼、または復帰の依頼で、担当を離れる。例 {"action":"return","forward":true${rest}}`,
						`pass=この発言だけを会話のエージェントへ渡し、担当の作業はそのまま続ける。規則が渡すと定める発言だけに使い、この作業への依頼には使わない。例 {"action":"pass"${rest}}`,
						`discard=利用者が未保存作業の破棄を明示したときだけ使う。例 {"action":"discard","text":"破棄しました。"${rest}}`,
					].join("\n"),
				),
			text: z
				.string()
				.trim()
				.max(SPOKEN_REPLY_MAX_CHARS)
				.refine(isBriefSpokenReply)
				.optional()
				.describe(
					"短い返答。reply・askでは必須。invokeでは操作が成功したときの返答（任意）。音声で聞かれるため通常一文、補足込みでも二文・300字以内。制作物や実装内容は読み上げない。",
				),
			reason: z
				.enum(["target", "consent", "value"])
				.optional()
				.describe(
					"askのときだけ必須。target=依頼がどの作業・どの部分を指すかが一意に決まらない。位置・寸法・つなぎ方など、作業に要る値の問いには使わない（value）。consent=未保存の作業の破棄や保存版への復元など、取り消せない操作の同意が要る。新しく作る・書き換えることへの同意には使わない（依頼がその許可を含む）。value=作業に要る値が無く、仮の値も自分で決められない。",
				),
			assumed: z
				.string()
				.trim()
				.max(200)
				.nullable()
				.optional()
				.describe(
					"askでreasonがvalueのときだけ使う。尋ねずに進めるなら自分が使う値。一つも決められないときだけnull。",
				),
			tool: z
				.string()
				.min(1)
				.max(64)
				.optional()
				.describe("invokeのときだけ必須。TOOLSのid。"),
			arguments: z
				.record(z.string(), z.unknown())
				.optional()
				.describe(
					"invokeのときだけ。成果物本体を入れ、依頼された内容を省略しない。依頼の変更箇所だけを反映し、未指定の項目は作業を進められる範囲で仮置きする。",
				),
			forward: z
				.boolean()
				.optional()
				.describe(
					"returnのときだけ必須。true=担当範囲外の依頼を、原文のまま通常担当へ渡す。viewing.refがsavedRefと異なる別作品の編集を求められたときもtrueにし、現在の作業は変えない。false=復帰だけが依頼で、短い返答を添える。未保存の作業は保留される。",
				),
		})
		.describe(
			"返すJSONは一つだけ。記憶とこの会話の記録は読む道具で読めるが、更新はできない。World・別会話は参照も更新もできない。",
		);
const outputShape = actionShape("");

/** Per action: the fields it needs and the fields it must not carry (`arguments` is ignored outside invoke). */
const ACTION_FIELDS = {
	reply: { needs: ["text"], refuses: ["tool", "forward", "reason", "assumed"] },
	ask: { needs: ["text", "reason"], refuses: ["tool", "forward"] },
	invoke: { needs: ["tool"], refuses: ["forward", "reason", "assumed"] },
	return: { needs: ["forward"], refuses: ["tool", "reason", "assumed"] },
	pass: { needs: [], refuses: ["tool", "forward", "reason", "assumed"] },
	discard: { needs: [], refuses: ["tool", "forward", "reason", "assumed"] },
} as const;

type Shape = z.infer<typeof outputShape>;

const replyText = (out: Shape) => out.text || undefined;

/** A field counts as given when it has a value (an empty text or tool, or a null `assumed`, is none). */
const given = (
	out: Shape,
	field: "text" | "tool" | "forward" | "reason" | "assumed",
) => {
	if (field === "text") return !!replyText(out);
	if (field === "forward") return out.forward !== undefined;
	if (field === "assumed")
		return out.assumed !== undefined && out.assumed !== null;
	return !!out[field];
};

/** The object a model returned, as a typed action; null when it breaks the contract. */
export function parseSpecialistAction(value: unknown): SpecialistAction | null {
	const parsed = outputShape.safeParse(value);
	if (!parsed.success) return null;
	const out = parsed.data;
	if (
		actionFieldViolation(out.action, ACTION_FIELDS[out.action], (field) =>
			given(out, field),
		)
	)
		return null;
	const text = replyText(out);
	if (out.action === "reply") return { kind: "reply", text: text! };
	if (out.action === "ask")
		return {
			kind: "ask",
			text: text!,
			reason: out.reason!,
			assumed: out.assumed || null,
		};
	if (out.action === "invoke")
		return {
			kind: "invoke",
			tool: out.tool!,
			arguments: out.arguments ?? {},
			...(text ? { text } : {}),
		};
	if (out.action === "return")
		return {
			kind: "return",
			forward: out.forward!,
			...(text ? { text } : {}),
		};
	if (out.action === "pass") return { kind: "pass" };
	return { kind: "discard", ...(text ? { text } : {}) };
}

const MAX_VIOLATIONS = 8;

/**
 * Where a model's output breaks the contract, as data for the repair call and never an input value: the
 * schema's path and kind, the reply's measured length against its limits, or the fields the chosen action
 * lacks or must not carry. Empty when it is valid.
 */
export function specialistViolations(value: unknown): SpecialistViolation[] {
	const parsed = outputShape.safeParse(value);
	if (parsed.success) {
		const out = parsed.data;
		const found = actionFieldViolation(
			out.action,
			ACTION_FIELDS[out.action],
			(field) => given(out, field),
		);
		return found ? [found] : [];
	}
	const found = parsed.error.issues.map((issue) => {
		const path = issue.path.map(String).join(".");
		if (
			path === "text" &&
			(issue.code === "custom" || issue.code === "too_big")
		) {
			const text = (value as { text?: unknown }).text;
			const measured = spokenReplyMeasure(typeof text === "string" ? text : "");
			return {
				path: "text" as const,
				chars:
					issue.code === "too_big" && typeof text === "string"
						? text.trim().length
						: measured.chars,
				maxChars: SPOKEN_REPLY_MAX_CHARS,
				sentences: measured.sentences,
				maxSentences: SPOKEN_REPLY_MAX_SENTENCES,
			};
		}
		return {
			path,
			code: issue.code,
			...("expected" in issue && typeof issue.expected === "string"
				? { expected: issue.expected }
				: {}),
		};
	});
	// A reply that is too long can fail the length and the brevity checks at once: one entry says it.
	return found
		.filter(
			(entry, index) =>
				found.findIndex(
					(other) => JSON.stringify(other) === JSON.stringify(entry),
				) === index,
		)
		.slice(0, MAX_VIOLATIONS);
}

/**
 * A rejected output's violations as the log names them: the field and the kind of break, the measured length of a
 * long reply, or the fields an action lacks or must not carry. No value the model wrote.
 */
export function violationNames(
	violations: ReturnType<typeof specialistViolations>,
): string[] {
	return violations.map((v) =>
		"action" in v
			? `${v.action}:missing=${v.missing.join("+") || "-"}:unexpected=${v.unexpected.join("+") || "-"}`
			: "chars" in v
				? `text:chars=${v.chars}/${v.maxChars}:sentences=${v.sentences}/${v.maxSentences}`
				: `${v.path || "(root)"}:${v.code}`,
	);
}

export const specialistActionSchema = z.toJSONSchema(outputShape);
/** The same fields, its examples holding the state update in the one object. */
const statefulActionSchema = z.toJSONSchema(
	actionShape(',"stateUpdate":{<状態更新>}'),
);
const {
	$schema: _dialect,
	$defs,
	...stateSchema
} = z.toJSONSchema(stateProposalSchema);

export const verifiedFields = {
	action: {
		...z.toJSONSchema(outputShape.shape.action),
		description: [
			"invoke=TOOLSの登録操作を一つ実行。text は候補、完了は検査後に決める。失敗時は TOOL_RESULT の error と detail に従い修正。",
			"reply=相談への説明または編集の報告。ask=本人しか決められない質問。return=復帰、pass=この発言だけを会話へ、discard=本人が求めた破棄。",
		].join("\n"),
	},
	completion: z.toJSONSchema(completionRequestSchema),
};

/** Opt-in schema for proposing state and choosing an action in the same call. */
export const statefulSpecialistContract = {
	outputSchema: {
		...statefulActionSchema,
		properties: {
			...statefulActionSchema.properties,
			stateUpdate: stateSchema,
		},
		required: [...(statefulActionSchema.required ?? []), "stateUpdate"],
		$defs,
	},
	check(value: unknown, verified = false) {
		if (!withinJsonLimits(value))
			return { ok: false as const, reason: "json_resource_limit" };
		if (value === null || typeof value !== "object" || Array.isArray(value))
			return { ok: false as const, reason: "stateful_turn_invalid" };
		const { stateUpdate, ...fields } = value as Record<string, unknown>;
		const proposal = stateProposalSchema.safeParse(stateUpdate);
		if (!proposal.success)
			return { ok: false as const, reason: "proposal_invalid" };
		const candidate = verified ? fields.completion : undefined;
		if (verified) delete fields.completion;
		const action = parseSpecialistAction(fields);
		if (candidate !== undefined) {
			const request = completionRequestSchema.safeParse(candidate);
			if (
				!request.success ||
				(action?.kind !== "reply" && action?.kind !== "invoke")
			)
				return {
					ok: false as const,
					reason: "action_contract_violation",
					violations: [{ path: "completion", code: "invalid_request" }],
				};
			action.completion = request.data;
		}
		return action
			? { ok: true as const, action, proposal: proposal.data }
			: {
					ok: false as const,
					reason: "action_contract_violation",
					violations: specialistViolations(fields),
				};
	},
};

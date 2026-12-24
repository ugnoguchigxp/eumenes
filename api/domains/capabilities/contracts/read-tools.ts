import { z } from "zod";
import { dateTimeWithOffset } from "../../../infrastructure/iso-date-time";

export const scheduleReadTarget = z.strictObject({
	kind: z.enum(["schedule"]),
	id: z.uuid().optional(),
	at: dateTimeWithOffset.optional(),
});
export type ScheduleReadTarget = z.infer<typeof scheduleReadTarget>;

/**
 * A time a read is bounded by, as the model writes it: an ISO 8601 time with an offset, or a time in the form the
 * conversation's own input shows (`11-28 23:43`, as in `今:` and a summary's range; Japan time), which has no year:
 * the latest such moment not after `nowMs`. Epoch milliseconds, or null when it is neither.
 */
export function historyTimeMs(text: string, nowMs = Date.now()): number | null {
	const trimmed = text.trim();
	const shown = /^(\d{2})-(\d{2})(?:（.）)?[ T]?(\d{2}):(\d{2})$/u.exec(
		trimmed,
	);
	if (shown) {
		const [, month, day, hour, minute] = shown;
		const year = new Date(nowMs + 9 * 3_600_000).getUTCFullYear();
		for (const y of [year, year - 1]) {
			const ms = Date.parse(`${y}-${month}-${day}T${hour}:${minute}:00+09:00`);
			// A minute's slack: the range a summary shows ends at the minute the newest word was said in.
			if (Number.isFinite(ms) && ms <= nowMs + 60_000) return ms;
		}
		return null;
	}
	if (
		!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(
			trimmed,
		)
	)
		return null;
	const ms = Date.parse(trimmed);
	return Number.isFinite(ms) ? ms : null;
}
/**
 * The span a history read covers, `from` inclusive and `until` exclusive. An `until` in the form the input shows names
 * a minute and covers the whole of it, so a summary's own range (`11-28 23:43〜11-28 23:43` when it was all said
 * within one minute) is a span that holds those words. Null when the span is empty.
 */
export function historyRange(
	range: { from?: string; until?: string },
	nowMs = Date.now(),
): { from?: string; until?: string } | null {
	const from = range.from ? historyTimeMs(range.from, nowMs) : null;
	const until = range.until ? historyTimeMs(range.until, nowMs) : null;
	if ((range.from && from === null) || (range.until && until === null))
		return null;
	const end =
		until !== null && !/^\d{4}-/.test(range.until!.trim())
			? until + 60_000
			: until;
	if (from !== null && end !== null && from >= end) return null;
	return {
		...(from !== null ? { from: new Date(from).toISOString() } : {}),
		...(end !== null ? { until: new Date(end).toISOString() } : {}),
	};
}
const historyTime = z
	.string()
	.refine((text) => historyTimeMs(text) !== null, { error: "invalid_format" });

/**
 * The conversation's read tools (spec conversation-read-tools-design 2026-10-31): the host reads its own records for
 * the conversation agent, with no sub-agent and no bundle. Each is a native tool of the talk call, and its search
 * texts are indexed with the toolchains (key `host:<name>@<revision>`), so a request turn's search can offer it.
 * Change a tool's texts with a new revision: the index then embeds them again.
 */
export const readToolInputs = {
	read_memory: z
		.object({
			target: z.literal("agent").optional(),
			query: z.string().trim().min(1).max(60).optional(),
		})
		.strict(),
	read_history: z
		.object({
			query: z.string().trim().min(1).max(100).optional(),
			from: historyTime.optional(),
			until: historyTime.optional(),
			speaker: z.enum(["user", "assistant"]).optional(),
		})
		.strict()
		.refine((v) => historyRange(v) !== null),
	read_runs: z
		.object({
			count: z.number().int().min(1).max(5).optional(),
			target: scheduleReadTarget.optional(),
		})
		.strict()
		.refine(
			({ count, target }) => count === undefined || target === undefined,
			{
				path: ["target"],
			},
		),
	read_world: z
		.object({
			names: z
				.array(z.string().trim().min(1).max(60))
				.min(1)
				.max(5)
				.describe("確かめたい対象の名前（1〜5件）。言われた名前のまま書く。"),
		})
		.strict(),
} as const;

export type ReadToolName = keyof typeof readToolInputs;

export type ReadTool = {
	name: ReadToolName;
	revision: number;
	title: string;
	/** What the result heading names (「<subject>の記録です」). */
	subject: string;
	/** What the model reads as the tool's description; the search indexes it after the title. */
	description: string;
	useWhen: string[];
	examples: string[];
};

export const READ_TOOLS: readonly ReadTool[] = [
	{
		name: "read_memory",
		revision: 4,
		title: "記憶の確認",
		subject: "記憶",
		description:
			"「## Memory」に無い、覚えている記録（本人の好み・事実・習慣）を確かめる。query は記録に出てきそうな短い語。本人全体を聞かれたら query なし。あなた自身の姿について教わった情報だけを読む場合は target=agent。",
		useWhen: [
			"「記憶を確認して」「メモリーをチェックして」と、覚えている記録を確かめたい",
			"「私について何を覚えてる？」と、本人について覚えていることを聞いている",
			"「私の好きな食べ物を覚えてる？」と、本人の好み・事実・習慣を覚えているか聞いている",
		],
		examples: [
			"記憶を確認して",
			"メモリーをチェックして",
			"私について覚えていることを教えて",
			"私のことをどれくらい知ってる？",
			"私の好きな食べ物って記憶にある？",
		],
	},
	{
		name: "read_history",
		revision: 4,
		title: "会話ログの確認",
		subject: "会話ログ",
		description:
			"この会話の保存済みの発言から、誰がいつ何を言ったかを確かめる。query は発言に現れる短い語（無ければその範囲の発言を返す）。from・until は「今:」や要約の対象範囲と同じ形（11-28 23:43）か、時差付きの ISO 8601。",
		useWhen: [
			"「会話ログを確認して」「会話履歴を見せて」と、保存されている会話の記録を確かめたい",
			"この会話でさっき自分が伝えたことや、相手が返した言葉を読み返したい",
			"最近の発言を探し、そこで話した日時、場所、名前などを確かめたい",
		],
		examples: [
			"会話ログを確認して",
			"最近の会話履歴を見せて",
			"さっき何て言った？",
			"昨日おすすめしてくれた本は何だっけ",
			"今朝の会話ログをチェックして",
			"昨夜、私が伝えた受け取り場所を会話の発言から調べて",
		],
	},
	{
		name: "read_runs",
		revision: 4,
		title: "実行の記録の確認",
		subject: "最近の回",
		description:
			'最近の依頼の結果・エラー（count、既定1）か、予約の有無・次回・実行結果（target {"kind":"schedule"}。id・at は分かるときだけ）を確かめる。',
		useWhen: [
			"「さっきの依頼はなぜ失敗したの？」と、依頼の結果や失敗の理由を確かめたい",
			"「なんで調べてくれなかったの？」と、依頼がどう扱われたかを確かめたい",
			"「実行ログを見て」と、最近の実行の記録を確かめたい",
			"Eumenes 自身の予約が登録されたか、予定時刻に動いたか、どこで止まったかを確認したい",
		],
		examples: [
			"実行ログを確認して",
			"依頼が途中で終わった理由を実行ログから教えて",
			"直前の回でどの担当が呼ばれたか、実行記録を確認して",
			"最近のエラーを確認して",
			"この会話の予約は登録されてる？",
			"今朝の実行予約が動いたか確認して",
		],
	},
	{
		name: "read_world",
		revision: 1,
		title: "World の記録の確認",
		subject: "World",
		description:
			"World に記録された対象と主張、取り込んだ資料を確かめる。names に対象の名前。",
		useWhen: [
			"「World だと〜について何が記録されてる？」と、World の記録を確かめたい",
			"「〜について記録されていることを見せて」と、記録された主張を確かめたい",
		],
		examples: [
			"World の記録を確認して",
			"World だと LARM について何が記録されてる？",
			"Eumenes について記録されていることを見せて",
		],
	},
];

/**
 * A read tool's arguments as the model reads them (the talk call's native tool, a candidate's inputs): JSON Schema
 * without `$schema`, nor the date-time `pattern` and `format`, which a provider's grammar may not take. The host checks
 * the arguments against the full validator all the same.
 */
export function readToolParameters(
	name: ReadToolName,
): Record<string, unknown> {
	const { $schema: _, ...schema } = z.toJSONSchema(readToolInputs[name], {
		override: ({ jsonSchema }) => {
			delete jsonSchema.pattern;
			delete jsonSchema.format;
		},
	});
	return schema;
}

/** The index key of a read tool's revision (never a capability revision). */
export const readToolRevisionId = (tool: Pick<ReadTool, "name" | "revision">) =>
	`host:${tool.name}@${tool.revision}`;

export const isReadToolName = (name: string): name is ReadToolName =>
	Object.hasOwn(readToolInputs, name);

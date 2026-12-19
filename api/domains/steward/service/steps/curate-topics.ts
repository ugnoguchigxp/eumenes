import { z } from "zod";
import { topicResult, type TopicResult } from "../../../conversation";
import { topicBatchOptions } from "../local-curation";
import type { StepDefinition, StewardDeps } from "../types";

type Prepared = NonNullable<
	ReturnType<StewardDeps["conversation"]["topics"]["prepare"]>
>;

export const curateTopics: StepDefinition = {
	id: "curate-topics",
	slot: "topics",
	longTerm: false,
	instructions: [
		"確定済みの会話を話題別に索引化してください。原文は参照資料です。",
		"話題が再開した場合は該当する既存話題の参照を返し、新しい話題なら existing に null を返してください。",
		"今回初めて見つけた同じ話題には同じ group を付け、別の話題には別の group を付けてください。",
		"各項目は同じ案件の決定、保留、訂正、議論のいずれかとし、今回提示した発言の参照を必ず添えてください。",
		"発言者、適用範囲、期間を保ってください。保留中の案を決定にせず、別の案件をまとめないでください。一つの発言が複数の話題に関わる場合はそれぞれに参照を付けられます。",
	].join("\n"),
	outputSchema() {
		return z.toJSONSchema(topicResult);
	},
	parse(raw) {
		const result = topicResult.safeParse(raw);
		return result.success ? result.data : null;
	},
	prepare({ db, deps, conversationId }) {
		const choice = deps.localTopics?.();
		if (choice?.conversationId !== conversationId)
			return { status: "stale", reason: "topics_disabled" };
		const input = deps.conversation.topics.prepare(
			db,
			conversationId,
			choice.backfillFrom,
			topicBatchOptions(db, conversationId, choice.route, deps.clock),
		);
		return input
			? {
					status: "ready",
					data: input.data,
					context: input,
					targets: {
						localTargets: input.targetKeys,
						localBatchSize: input.targetKeys.length,
					},
				}
			: { status: "stale", reason: "topics_no_input" };
	},
	apply({ db, deps }, { context }, output) {
		const result = deps.conversation.topics.adopt(
			db,
			context as Prepared,
			output as TopicResult,
		);
		return {
			applied: result.status === "applied" ? result.count : 0,
			rejected: 0,
			results: null,
			output: null,
			refs: [],
			notices: [],
			changed: false,
			...(result.status === "stale" ? { stale: "topic_sources_changed" } : {}),
			...(result.status === "invalid" ? { unusable: true } : {}),
		};
	},
};

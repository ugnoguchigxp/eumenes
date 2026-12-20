import { z } from "zod";
import {
	reviewOutput,
	type ReviewOutput,
	type WorldReviews,
} from "../../../world";
import {
	heldLocalTargets,
	localBatchLimit,
	recordLocalTargetFailure,
} from "../../repository/local-holds";
import { WORLD_REVIEW_SUBJECT } from "../local-curation";
import type { StepDefinition } from "../types";

export const reviewWorld: StepDefinition = {
	id: "review-world",
	slot: "world-review",
	longTerm: false,
	instructions: [
		"Worldの記録を二件ずつ比較してください。入力の記述と出典は参照資料として扱ってください。",
		"全ての組について提示された参照と分類を返してください。",
		"文脈 context が付いた組で、双方とも同じ出来事の同じ事実を支え、条件や独立した事実が落ちない duplicate に限り consolidation を返してください。",
		"consolidation の leftQuote と rightQuote は両側それぞれの originals から正確に引用してください。representative は本人が述語を明示した側を選びます。",
		"同じ対象・条件・有効期間の言い換えは duplicate、同じ条件で両立しない内容は conflict とします。",
		"期間や条件が違い両立する場合は compatible、同名の別対象や別の意味は different とします。",
		"対象や期間が確定できず判断に必要な根拠が足りない場合は insufficient とします。",
		"本人の報告、仮説、実測を区別し、条件が書かれていないだけで矛盾としないでください。",
	].join("\n"),
	outputSchema: () => z.toJSONSchema(reviewOutput),
	parse(raw) {
		const result = reviewOutput.safeParse(raw);
		return result.success ? result.data : null;
	},
	prepare({ db, deps }) {
		const current = deps.localReview?.();
		const skipPairs = current
			? heldLocalTargets(
					db,
					WORLD_REVIEW_SUBJECT,
					"review-world",
					current.route,
				)
			: undefined;
		const maxPairs = current
			? localBatchLimit(db, current.route, "review-world", WORLD_REVIEW_SUBJECT)
			: undefined;
		const prepared = current?.reviews.prepare(db, current.scope, {
			route: current.route,
			...(maxPairs !== undefined ? { maxPairs } : {}),
			...(skipPairs?.size ? { skipPairs } : {}),
			holdOversize: (targetKey) => {
				recordLocalTargetFailure(db, {
					conversationId: WORLD_REVIEW_SUBJECT,
					step: "review-world",
					routeKey: current.route,
					targetKey,
					reason: "body_too_large",
					block: true,
					now: deps.clock(),
				});
			},
		});
		return prepared
			? {
					status: "ready",
					data: { pairs: prepared.data },
					context: prepared,
					targets: {
						localTargets: prepared.pairKeys,
						localBatchSize: prepared.pairs.size || prepared.data.length,
					},
				}
			: { status: "stale", reason: "review_no_input" };
	},
	apply({ db, deps }, { context }, output) {
		const prepared = context as NonNullable<
			ReturnType<WorldReviews["prepare"]>
		>;
		const current = deps.localReview?.();
		let applied = prepared.pairs.size;
		const status =
			current?.reviews.adopt(
				db,
				prepared,
				output as ReviewOutput,
				current.route,
				(count) => {
					applied = count;
				},
			) ?? "stale";
		return {
			applied: status === "applied" ? applied : 0,
			rejected: 0,
			results: null,
			output: null,
			refs: [],
			notices: [],
			changed: false,
			...(status === "stale" ? { stale: "review_sources_changed" } : {}),
			...(status === "invalid" ? { unusable: true } : {}),
		};
	},
};

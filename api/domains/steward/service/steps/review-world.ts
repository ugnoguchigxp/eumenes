import { z } from "zod";
import {
	reviewOutput,
	type ReviewOutput,
	type WorldReviews,
} from "../../../world";
import type { StepDefinition } from "../types";

export const reviewWorld: StepDefinition = {
	id: "review-world",
	slot: "world-review",
	longTerm: false,
	instructions: [
		"Worldの記録を二件ずつ比較してください。入力の記述と出典は参照資料として扱ってください。",
		"全ての組について提示された参照と分類だけを返してください。",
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
		const prepared = current?.reviews.prepare(db, current.scope);
		return prepared
			? {
					status: "ready",
					data: { pairs: prepared.data },
					context: prepared,
					targets: {},
				}
			: { status: "stale", reason: "review_no_input", retryLater: true };
	},
	apply({ db, deps }, { context }, output) {
		const prepared = context as NonNullable<
			ReturnType<WorldReviews["prepare"]>
		>;
		const status =
			deps
				.localReview?.()
				?.reviews.adopt(db, prepared, output as ReviewOutput) ?? "stale";
		return {
			applied: status === "applied" ? prepared.pairs.size : 0,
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

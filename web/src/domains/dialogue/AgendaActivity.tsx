import type { EumenesClient } from "../../../../client";

type Status = Awaited<ReturnType<EumenesClient["agencyStatus"]>>;
const time = new Intl.DateTimeFormat("ja-JP", {
	hour: "2-digit",
	minute: "2-digit",
});
const outcome = {
	updated: "計画を更新",
	declined: "提案を見送り",
	unchanged: "変更なし",
};

/** One replaceable status line, outside the spoken message list. */
export function AgendaActivity({ agenda }: { agenda?: Status["agenda"] }) {
	if (!agenda) return null;
	const { lastPlan, nextPlanAt, pausedBy, pausedUntil, speechQuietUntil } =
		agenda;
	if (pausedBy === "quiet")
		return (
			<p className="agency-thought" data-kind="activity">
				自発思考を停止中
				{pausedUntil !== null && ` · ${time.format(pausedUntil)}に再開`}
			</p>
		);
	if (pausedBy || (!lastPlan && !agenda.thinking)) return null;
	return (
		<p className="agency-thought" data-kind="activity">
			{agenda.thinking || !lastPlan
				? "自発思考 · 検討中"
				: `自発思考 ${time.format(lastPlan.at)} · ${outcome[lastPlan.result]}${nextPlanAt === null ? "" : ` · 次回 ${time.format(nextPlanAt)}`}`}
			{(agenda.speechStopped || speechQuietUntil !== null) && " · 発話を休止中"}
		</p>
	);
}

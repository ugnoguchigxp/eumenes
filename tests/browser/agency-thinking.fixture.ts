import { SET_QUIET } from "eumenes-agency/agenda";
import {
	agendaFixture,
	composeSay,
	planNothing,
	replyWith,
} from "../../api/application/agency/always-on.fixture";

// Exercise the real scheduler on a private store. Only public statuses and synthetic delivered lines leave it.
const answer = "9か月で同額です。10か月以上ならAが安くなります。";
let checks = 0;
const f = await agendaFixture({
	script(kind, request) {
		if (kind === "compose") return composeSay(answer);
		if (kind !== "plan") return;
		const data = JSON.parse(request.prompt.split("\n")[0]!);
		if (!data.conversation.some((s: { id: string }) => s.id === "reply"))
			return;
		checks++;
		if (checks <= 3) {
			return {
				...planNothing(),
				assessment: "総額の比較",
				nextCheck: {
					change: ["月額差は400円", "初期費用は3600円", "初期費用はAだけ"][
						checks - 1
					],
					question: "差額は何か月で埋まるか",
				},
			};
		}
		if (checks === 4)
			return {
				...planNothing(),
				add: [
					{
						kind: "talk",
						text: answer,
						topic: "見積もり",
						refs: ["user-a"],
						value: 5,
						reason: "総額の比較結果",
					},
				],
			};
	},
});
const sample = () => ({
	agenda: f.host.status("ao").agenda,
	lines: f.h.conversation
		.get("ao")
		.messages.filter((m) => m.id.startsWith("agency:"))
		.map((m) => m.text),
});
try {
	await f.start();
	f.setBusy(true);
	await f.user(
		"user-a",
		"ao",
		"Aは初期費用3600円で毎月1200円、Bは初期費用なしで毎月1600円です。総額を比較して。",
	);
	await f.assistant("reply", "見積もりを確認します。");
	const before = sample();
	f.setBusy(false);
	await f.advance(0);
	const first = sample();
	await f.advance(0);
	const dig = sample();
	f.setBusy(true);
	const busy = sample();
	f.setBusy(false);
	await f.advance(0);
	const resumed = sample();
	await f.advance(0);
	const ready = sample();
	for (let i = 0; i < 90 && !sample().lines.length; i++) await f.advance(1000);
	const delivered = sample();
	const quiet = (scope: "speech" | "all") =>
		replyWith(
			f,
			[{ name: SET_QUIET, arguments: { scope, kind: "said", minutes: 2 } }],
			{ runId: `quiet-${scope}` },
		);
	await quiet("speech");
	const speech = sample();
	await quiet("all");
	console.log(
		JSON.stringify({
			before,
			first,
			dig,
			busy,
			resumed,
			ready,
			delivered,
			speech,
			paused: sample(),
		}),
	);
} finally {
	await f.close();
}

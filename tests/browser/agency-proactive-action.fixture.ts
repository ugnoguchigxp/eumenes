import { existsSync, realpathSync, renameSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import {
	agendaFixture,
	composeSay,
	planNothing,
} from "../../api/application/agency/always-on.fixture";
import { imageFixture } from "../../api/application/media/image.fixture";

const dir = realpathSync(process.argv[2] ?? "");
const database = join(dir, "test.sqlite3");
if (
	dirname(dir) !== realpathSync(tmpdir()) ||
	!basename(dir).startsWith("eumenes-initiative-") ||
	existsSync(database) ||
	existsSync(join(dir, "db"))
)
	throw new Error("expected a fresh initiative fixture directory");

// Keep the run in a test store. The browser opens the very conversation the real host wrote.
const mode = process.argv[3] ?? "draft";
const lookup = mode === "lookup";
const words = lookup
	? "読書会の案内に載せる絵が決まらないな。"
	: mode === "time"
		? "今は発声練習中。少し後で、読み比べる短い例文がほしい。"
		: "明日の打ち合わせが午後に変わった。変更を知らせる文が浮かばないな。";
const draft = lookup
	? "開いた本を中央に置く案です。画像担当に挿絵を依頼できます。"
	: mode === "time"
		? "「夕方の空に、白い月が見えます」を読み比べてみてください。"
		: "「明日の打ち合わせは午後に変更しました」で始めると伝わります。";
let proposed = false,
	held = false;
const f = await agendaFixture({
	harness: { directory: dir },
	...(lookup ? { media: imageFixture() } : {}),
	script(kind, request) {
		if (kind === "compose") {
			const { item } = JSON.parse(request.prompt.split("\n")[0]!);
			if (item.text !== draft) throw new Error("lost the proposal");
			return composeSay(draft);
		}
		if (kind !== "plan" || proposed) return;
		const { conversation, review } = JSON.parse(request.prompt.split("\n")[0]!);
		if (!conversation.some((s: { id: string }) => s.id === "reply-a"))
			return planNothing();
		if (mode !== "draft") {
			if (!held) {
				held = true;
				return {
					...planNothing(),
					followUp: {
						kind: mode,
						sourceId: "user-a",
						planRef: null,
						intent: lookup ? "挿絵を画像生成する" : "練習後に例文を渡す",
					},
				};
			}
			if (!review) return planNothing();
			if (review.kind !== mode || review.sourceId !== "user-a")
				throw new Error("wrong review");
			if (
				lookup &&
				!review.candidates.some(
					(card: { id: string }) => card.id === "image.create",
				)
			)
				throw new Error("image assignee unavailable");
		}
		proposed = true;
		return {
			focus: words,
			drop: [],
			add: [
				{
					kind: "talk",
					text: draft,
					value: 5,
					refs: ["user-a"],
					topic: words,
					reason: "案を示す",
				},
			],
		};
	},
});
try {
	await f.start();
	f.setBusy(true);
	const screenId = crypto.randomUUID();
	let revision = 0;
	const attend = () =>
		f.host.attend("main", {
			screenId,
			revision: ++revision,
			visible: true,
			playing: false,
			typing: false,
			sentAt: f.now,
		});
	await attend();
	await f.user("user-a", "main", words);
	await f.assistant(
		"reply-a",
		mode === "draft"
			? "明日の打ち合わせが午後になるのですね。"
			: "わかりました。",
		"main",
	);
	f.setBusy(false);
	for (let i = 0; i < 6; i++) await f.advance(1000);
	const lines = () =>
		f.h.conversation
			.get("main")
			.messages.filter((m) => m.id.startsWith("agency:"));
	if (mode === "time") {
		const at = f.host.status("main").agenda?.nextPlanAt;
		if (!held || !at || at - f.now < 290000 || at - f.now > 300000)
			throw new Error("missing timed review");
		while (f.now < at - 1) {
			await attend();
			await f.advance(Math.min(30000, at - 1 - f.now));
		}
		if (lines().length) throw new Error("interrupted practice");
		await f.advance(1);
		await f.advance(1);
	}
	// Allow the existing speaking interval without advancing beyond a held deadline.
	if (mode !== "time") {
		for (let i = 0; i < 90 && !lines().length; i++) {
			if (i % 20 === 0) await attend();
			await f.advance(1000);
		}
	}
	if (lines()[0]?.text !== draft) throw new Error("missing proposal");
	await attend();
	await f.advance(65_000);
	if (f.h.toolchain.agents.executions.list("main").length)
		throw new Error("unrequested work");
	const messages = f.h.conversation.get("main").messages;
	if (
		messages.filter((m) => m.role === "user").length !== 1 ||
		messages.filter((m) => m.id.startsWith("agency:")).length !== 1
	)
		throw new Error("unexpected additional turn");
} finally {
	await f.close();
}
renameSync(join(dir, "db"), database);

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "bun:test";
import type { SpeechDelivery } from "../../../../../api/domains/delivery/contracts";
import { MessageList } from "./MessageList";
afterEach(cleanup);
const delivery: SpeechDelivery = {
	id: "00000000-0000-4000-8000-000000000001",
	version: 2,
	emotion: "joy",
	emotionConfidence: 0.9,
	confidence: 0.9,
	source: "system-one",
	motion: "joyful",
	tone: "bright",
	latencyMs: 100,
};
const base = { conversationId: "main", createdAt: "now", runId: "run" };
test("Live history keeps the same author as normal replies, with transcription provenance separate", () => {
	const { container } = render(
		<MessageList
			agentName="光"
			streaming="返答中"
			conversation={{
				id: "main",
				revision: 1,
				messages: [
					{ ...base, id: "normal", role: "assistant", text: "通常の返答" },
					{
						...base,
						id: "live",
						role: "assistant",
						text: "音声の返答",
						attribution: {
							namespace: "live-voice",
							sourceId: "live",
							displayName: "AI音声の文字起こし（再生範囲未確認）",
						},
					},
					{
						...base,
						id: "live-user",
						role: "user",
						text: "音声の質問",
						attribution: {
							namespace: "live-voice",
							sourceId: "live-user",
							displayName: "音声の文字起こし",
						},
					},
				],
			}}
		/>,
	);
	expect(
		[
			...container.querySelectorAll(".message-assistant > small:first-child"),
		].map((node) => node.textContent),
	).toEqual(["光", "光", "光"]);
	expect(
		container.querySelector(".message-user .message-author")?.textContent,
	).toBe("あなた");
	expect(screen.getByText("AI音声の文字起こし（再生範囲未確認）")).toBeTruthy();
});
test("activity after a request stays outside the user's bubble and before the answer", () => {
	const { container } = render(
		<MessageList
			conversation={{
				id: "main",
				revision: 1,
				messages: [
					{ ...base, id: "user", role: "user", text: "今日の鎌倉の天気は。" },
					{ ...base, id: "answer", role: "assistant", text: "回答" },
				],
			}}
			renderFollowingMessage={(message) =>
				message.id === "user" ? <aside>検索中</aside> : null
			}
		/>,
	);
	const userBubble = container.querySelector(".message-user");
	const activity = screen.getByText("検索中");
	expect(userBubble?.textContent).toBe("あなた今日の鎌倉の天気は。");
	expect(userBubble?.nextElementSibling).toBe(activity);
	expect(activity.nextElementSibling).toBe(
		container.querySelector(".message-assistant"),
	);
});
test("a result action stays inside the answer bubble and outside spoken text", () => {
	const replay = vi.fn();
	const { container } = render(
		<MessageList
			conversation={convo(["answer", "assistant", "楽曲ができました。"])}
			onReplay={replay}
			renderInsideMessage={(message) =>
				message.role === "assistant" ? (
					<button>アーティファクトで再生する</button>
				) : null
			}
		/>,
	);
	const action = screen.getByRole("button", {
		name: "アーティファクトで再生する",
	});
	expect(action.closest(".message-assistant")).toBe(
		container.querySelector(".message-assistant"),
	);
	expect(container.querySelector(".markdown-content")?.textContent).toBe(
		"楽曲ができました。",
	);
	fireEvent.click(screen.getByRole("button", { name: "読み上げ直す" }));
	expect(replay).toHaveBeenCalledExactlyOnceWith(
		expect.objectContaining({ text: "楽曲ができました。" }),
	);
});
test("artifact control input stays available to the model but is absent from chat bubbles", () => {
	const { container } = render(
		<MessageList
			conversation={{
				id: "main",
				revision: 1,
				messages: [
					{
						...base,
						id: "internal",
						role: "user",
						text: '{"prompt":"森","width":512}',
						presentation: "artifact",
					},
					{
						...base,
						id: "answer",
						role: "assistant",
						text: "画像ができました。",
					},
				],
			}}
		/>,
	);
	expect(container.querySelector(".message-user")).toBeNull();
	expect(container.querySelector(".message-assistant")?.textContent).toContain(
		"画像ができました。",
	);
	expect(screen.queryByText(/width/)).toBeNull();
});
test("what is shown for a hidden input keeps its place between the bubbles", () => {
	const { container } = render(
		<MessageList
			conversation={{
				id: "main",
				revision: 1,
				messages: [
					{ ...base, id: "before", role: "user", text: "前の発言" },
					{
						...base,
						id: "notice",
						role: "user",
						text: '{"kind":"task_finished"}',
						presentation: "artifact",
					},
					{ ...base, id: "after", role: "user", text: "後の発言" },
				],
			}}
			renderHiddenMessage={(message) => <aside>{`失敗:${message.id}`}</aside>}
		/>,
	);
	const shown = screen.getByText("失敗:notice");
	const bubbles = container.querySelectorAll("article");
	expect(bubbles[0]?.nextElementSibling).toBe(shown);
	expect(shown.nextElementSibling).toBe<unknown>(bubbles[1]);
	expect(screen.queryByText(/task_finished/)).toBeNull();
});
test("the agent's thoughts are plain lines placed between the messages by time, not bubbles", () => {
	const at = (s: string) => Date.parse(`2026-11-11T10:00:${s}Z`);
	const { container } = render(
		<MessageList
			conversation={{
				id: "main",
				revision: 1,
				messages: [
					{
						...base,
						id: "u1",
						role: "user",
						text: "最初の発言",
						createdAt: "2026-11-11T10:00:10Z",
					},
					{
						...base,
						id: "a1",
						role: "assistant",
						text: "返事",
						createdAt: "2026-11-11T10:00:20Z",
					},
				],
			}}
			thoughts={[
				{
					id: "t1",
					at: at("15"),
					kind: "plan",
					text: "調べる: 天気（予定がある）",
				},
				{ id: "t2", at: at("30"), kind: "decline", text: "見送り: まだ早い" },
				{ id: "t3", at: at("31"), kind: "research", text: "週末の天気" },
			]}
		/>,
	);
	const rows = [
		...container.querySelectorAll(".messages > article, .agency-thought"),
	];
	expect(rows.map((r) => r.textContent)).toEqual([
		expect.stringContaining("最初の発言"),
		"💭 + 調べる: 天気（予定がある）",
		expect.stringContaining("返事"),
		"💭 見送り: まだ早い",
		"🔎 週末の天気",
	]);
	// Not bubbles: no article, no reply button, nothing for the screen reader's answer announcement.
	expect(container.querySelectorAll("article")).toHaveLength(2);
	expect(container.querySelector(".agency-thought")?.tagName).toBe("P");
});
test("thoughts from the time of folded messages are folded with them", () => {
	const messages = Array.from({ length: 25 }, (_, i) => ({
		...base,
		id: `m${i}`,
		role: "user" as const,
		text: `発言${i}`,
		createdAt: new Date(Date.UTC(2026, 10, 11, 10, 0, i * 2)).toISOString(),
	}));
	const { container } = render(
		<MessageList
			conversation={{ id: "main", revision: 1, messages }}
			thoughts={[
				{
					id: "old",
					at: Date.UTC(2026, 10, 11, 10, 0, 1),
					kind: "plan",
					text: "古い思考",
				},
				{
					id: "new",
					at: Date.UTC(2026, 10, 11, 10, 0, 47),
					kind: "plan",
					text: "新しい思考",
				},
			]}
		/>,
	);
	const thoughts = [...container.querySelectorAll(".agency-thought")];
	expect(thoughts.map((t) => t.textContent)).toEqual(["💭 + 新しい思考"]);
});
test("adopted emotion belongs beside the assistant name, preserves body and follows a custom name", () => {
	const { container, rerender } = render(
		<MessageList
			agentName="光"
			conversation={{
				id: "main",
				revision: 1,
				messages: [
					{ ...base, id: "user", role: "user", text: "良い知らせ", delivery },
					{
						...base,
						id: "answer",
						role: "assistant",
						text: "**よかったですね。**",
						delivery,
					},
					{
						...base,
						id: "old",
						role: "assistant",
						text: "以前の回答",
						avatarMotion: "sleepy",
					},
				],
			}}
		/>,
	);
	expect(screen.getAllByRole("img")).toHaveLength(1);
	expect(
		screen.getByRole("img", { name: "喜び" }).parentElement?.textContent,
	).toBe("光😊");
	expect(container.querySelector(".markdown-content")?.textContent).toBe(
		"よかったですね。",
	);
	rerender(
		<MessageList
			conversation={{
				id: "main",
				revision: 2,
				messages: [
					{
						...base,
						id: "answer",
						role: "assistant",
						text: "素敵な由来ですね。",
						delivery: { ...delivery, emotion: "warmth", motion: "agreeing" },
					},
				],
			}}
		/>,
	);
	expect(
		screen.getByRole("img", { name: "親しみ" }).parentElement?.textContent,
	).toBe("Eumenes🙂");
});
test("plain, fallback, weak confidence and legacy motion are not displayed as emotions", () => {
	const messages = [
		{ ...delivery, emotion: "none" as const, motion: "neutral" as const },
		{ ...delivery, source: "fallback" as const },
		{ ...delivery, emotionConfidence: 0.3 },
		undefined,
	].map((d, i) => ({
		...base,
		id: `${i}`,
		role: "assistant" as const,
		text: "説明",
		delivery: d,
		avatarMotion: "sleepy" as const,
	}));
	render(<MessageList conversation={{ id: "main", revision: 1, messages }} />);
	expect(screen.queryAllByRole("img")).toHaveLength(0);
});

test("Ruri emotion is displayed and attributed to Ruri", () => {
	const view = render(
		<MessageList
			conversation={{
				id: "c",
				revision: 1,
				messages: [
					{
						id: "a",
						conversationId: "c",
						role: "assistant",
						text: "おめでとうございます。",
						createdAt: "2026-10-09",
						runId: "r",
						delivery: { ...delivery, source: "scored" },
					},
				],
			}}
		/>,
	);
	expect(
		view.container.querySelector('[data-emotion-source="scored"]'),
	).not.toBeNull();
});

const convo = (...messages: Array<[string, "user" | "assistant", string]>) => ({
	id: "main",
	revision: 1,
	messages: messages.map(([id, role, text]) => ({ ...base, id, role, text })),
});
const live = (container: HTMLElement) =>
	container.querySelector("output[aria-live]")?.textContent;

test("history on first render is not announced; new answers are, even with identical text", () => {
	const long = "あ".repeat(100);
	const announced = `回答が完了しました。${long}`;
	const { container, rerender } = render(
		<MessageList conversation={convo(["a1", "assistant", "古い回答"])} />,
	);
	expect(live(container)).toBe("");
	rerender(
		<MessageList
			conversation={convo(
				["a1", "assistant", "古い回答"],
				["a2", "assistant", long],
			)}
		/>,
	);
	expect(live(container)).toBe(announced);
	const first = container.querySelector("output[aria-live]");
	rerender(
		<MessageList
			conversation={convo(
				["a1", "assistant", "古い回答"],
				["a2", "assistant", long],
				["a3", "assistant", long],
			)}
		/>,
	);
	expect(live(container)).toBe(announced);
	expect(container.querySelector("output[aria-live]")).not.toBe(first);
});

test("a very long answer is announced up to a limit with a pointer to the text", () => {
	const veryLong = "い".repeat(800);
	const { container, rerender } = render(
		<MessageList conversation={convo(["a1", "assistant", "古い回答"])} />,
	);
	rerender(
		<MessageList
			conversation={convo(
				["a1", "assistant", "古い回答"],
				["a2", "assistant", veryLong],
			)}
		/>,
	);
	expect(live(container)).toBe(
		`回答が完了しました。${"い".repeat(500)}…続きは会話欄で確認できます。`,
	);
});

test("the newest 20 bubbles render first and older bubbles appear 20 at a time", () => {
	const many = Array.from(
		{ length: 45 },
		(_, i): ["user" | "assistant", string] => ["user", `発言${i}`],
	).map(([role, text], i): [string, "user" | "assistant", string] => [
		`m${i}`,
		role,
		text,
	]);
	const { container } = render(<MessageList conversation={convo(...many)} />);
	const articles = () => container.querySelectorAll("article");
	const older = () => screen.getByRole("button", { name: "さらに20件表示" });
	expect(articles()).toHaveLength(20);
	expect(articles()[0]?.textContent).toContain("発言25");
	expect(older().nextElementSibling).toBe<unknown>(articles()[0]);
	fireEvent.click(older());
	expect(articles()).toHaveLength(40);
	expect(articles()[0]?.textContent).toContain("発言5");
	fireEvent.click(older());
	expect(articles()).toHaveLength(45);
	expect(articles()[0]?.textContent).toContain("発言0");
	expect(screen.queryByRole("button", { name: "さらに20件表示" })).toBeNull();
});

test("a streaming answer counts as one visible bubble", () => {
	const many = Array.from(
		{ length: 20 },
		(_, i) => [`m${i}`, "user", `発言${i}`] as [string, "user", string],
	);
	const conversation = convo(...many);
	const { container, rerender } = render(
		<MessageList conversation={conversation} streaming="回答中" />,
	);
	expect(container.querySelectorAll("article")).toHaveLength(20);
	expect(container.querySelector("article")?.textContent).toContain("発言1");
	expect(screen.getByRole("button", { name: "さらに20件表示" })).toBeTruthy();
	rerender(<MessageList conversation={conversation} />);
	expect(container.querySelectorAll("article")).toHaveLength(20);
	expect(screen.queryByRole("button", { name: "さらに20件表示" })).toBeNull();
});
test("the latest utterance offers its edit, an edited one says so and the one being edited is faded", () => {
	const edit = vi.fn();
	const conversation = {
		id: "main",
		revision: 1,
		messages: [
			{ ...base, id: "old", role: "user" as const, text: "前の発言" },
			{ ...base, id: "latest", role: "user" as const, text: "直前の発言" },
		],
	};
	const view = render(
		<MessageList
			conversation={conversation}
			editableId="latest"
			editedIds={new Set(["latest"])}
			onEdit={edit}
		/>,
	);
	const buttons = screen.getAllByRole("button", { name: "編集" });
	expect(buttons).toHaveLength(1);
	expect(buttons[0]!.closest("article")?.textContent).toContain("直前の発言");
	fireEvent.click(buttons[0]!);
	expect(edit).toHaveBeenCalledOnce();
	expect(
		screen.getByText("編集済み").closest("article")?.textContent,
	).toContain("直前の発言");
	view.rerender(
		<MessageList
			conversation={conversation}
			editingId="latest"
			onEdit={edit}
		/>,
	);
	expect(screen.queryByRole("button", { name: "編集" })).toBeNull();
	expect(
		view.container.querySelector(".message-editing")?.textContent,
	).toContain("直前の発言");
});

test("external attribution remains visible in the ordinary conversation after reload", () => {
	render(
		<MessageList
			conversation={{
				id: "main",
				revision: 1,
				messages: [
					{
						...base,
						id: "external",
						role: "assistant",
						text: "外部からの返答",
						attribution: {
							namespace: "dots",
							sourceId: "reply",
							displayName: "dots の返答",
						},
					},
				],
			}}
		/>,
	);
	expect(screen.getByText("dots の返答")).toBeTruthy();
});
test("a resource link in an answer opens the resource and never navigates; other links are unchanged", () => {
	const open = vi.fn();
	const { container } = render(
		<MessageList
			conversation={convo([
				"answer",
				"assistant",
				"[夜の曲](eumenes://music.track/m1) と [記事](https://example.com/a)",
			])}
			onOpenResource={open}
		/>,
	);
	const resource = screen.getByRole("link", { name: "夜の曲" });
	expect(resource.getAttribute("target")).toBeNull();
	const notPrevented = fireEvent.click(resource);
	// A cancelled click event is a click that did not navigate.
	expect(notPrevented).toBe(false);
	expect(open).toHaveBeenCalledExactlyOnceWith("eumenes://music.track/m1");

	const web = container.querySelector<HTMLAnchorElement>(
		'a[href="https://example.com/a"]',
	)!;
	expect(web.getAttribute("target")).toBe("_blank");
	expect(web.getAttribute("rel")).toBe("noreferrer noopener");
	const followed = fireEvent.click(web);
	expect(followed).toBe(true);
	expect(open).toHaveBeenCalledOnce();
});

test("a resource link does not navigate even when nothing handles it", () => {
	render(
		<MessageList
			conversation={convo([
				"answer",
				"assistant",
				"[画像](eumenes://image/i1)",
			])}
		/>,
	);
	expect(fireEvent.click(screen.getByRole("link", { name: "画像" }))).toBe(
		false,
	);
});
test("a streamed token does not redraw the settled rows", () => {
	const conversation = convo(
		["user", "user", "質問"],
		["answer", "assistant", "回答"],
	);
	const inside = vi.fn(() => null);
	const following = vi.fn(() => null);
	const view = render(
		<MessageList
			conversation={conversation}
			streaming="あ"
			renderInsideMessage={inside}
			renderFollowingMessage={following}
		/>,
	);
	expect(inside).toHaveBeenCalledTimes(2);
	expect(following).toHaveBeenCalledTimes(2);
	view.rerender(
		<MessageList
			conversation={conversation}
			streaming="あい"
			renderInsideMessage={inside}
			renderFollowingMessage={following}
		/>,
	);
	expect(screen.getByText("あい")).toBeTruthy();
	expect(inside).toHaveBeenCalledTimes(2);
	expect(following).toHaveBeenCalledTimes(2);
});

test("streamed text reuses the unchanged history selection and thought placement", () => {
	let reads = 0;
	const messages = Array.from({ length: 1000 }, (_, i) => ({
		...base,
		id: `history-${i}`,
		text: `発言${i}`,
		get role(): "user" {
			reads++;
			return "user";
		},
		get presentation(): "conversation" {
			reads++;
			return "conversation";
		},
		get createdAt() {
			reads++;
			return base.createdAt;
		},
	}));
	const conversation = { id: "main", revision: 1, messages };
	const view = render(
		<MessageList conversation={conversation} streaming="回答" />,
	);
	reads = 0;
	for (let i = 0; i < 10; i++)
		view.rerender(
			<MessageList conversation={conversation} streaming={`回答 ${i}`} />,
		);
	expect(reads).toBe(0);
});

test("resync displays one report and acknowledges only the rendered origin", async () => {
	const id = "agency:scope:report:one";
	const message = {
		...base,
		id,
		hasReport: true as const,
		role: "assistant" as const,
		text: "一つの報告",
		runId: null,
	};
	const conversation = {
		id: "main",
		revision: 2,
		messages: [
			message,
			message,
			{ ...message, id: "agency:other:report:two", conversationId: "other" },
		],
	};
	const ackReport = vi.fn(async () => ({ displayed: true }));
	const client = {
		ackReport,
		reportStatus: vi.fn(async () => ({
			seq: 4,
			displayed: false,
			audio: "unconfirmed",
			position: 0,
		})),
	} as unknown as import("../../../../../client").EumenesClient;
	const view = render(
		<MessageList client={client} conversation={conversation} />,
	);
	expect(screen.getAllByText("一つの報告")).toHaveLength(1);
	await vi.waitFor(() =>
		expect(ackReport).toHaveBeenCalledWith(
			"main",
			expect.objectContaining({ messageId: id, event: "displayed", seq: 5 }),
		),
	);
	view.rerender(
		<MessageList
			client={client}
			conversation={{ ...conversation, revision: 3 }}
		/>,
	);
	expect(ackReport).toHaveBeenCalledTimes(1);
});

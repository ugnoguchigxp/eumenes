import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
} from "@testing-library/react";
import { afterEach, expect, test, vi } from "bun:test";
import type { SpecialistSession } from "../../../api/domains/dialogue/contracts";
import { audioWrapper } from "../domains/audio/test/audio-state.fixture";
import { ConversationComposer } from "./ConversationComposer";
import type { WorkspaceState } from "./useWorkspace";

afterEach(cleanup);

test("a newly attached image can be previewed and removed from the composer", async () => {
	const audio = audioWrapper();
	const remove = vi.fn();
	const state = {
		voice: { active: false },
		phase: "idle",
		attachments: { items: [], files: { items: [] }, remove },
		specialist: { addressee: { kind: "normal", label: "会話" } },
		mute: { ready: true, muted: false, busy: false },
		draft: "",
		submit: { isPending: false },
		edit: { editing: null, target: null },
		stewardActivity: {},
	} as unknown as WorkspaceState;
	const view = render(<ConversationComposer state={state} />, {
		wrapper: audio.wrapper,
	});
	expect(screen.queryByLabelText("送信する添付画像")).toBeNull();
	const withImage = {
		...state,
		attachments: {
			...state.attachments,
			items: [
				{
					id: "photo",
					name: "写真.png",
					url: "blob:preview",
					source: { kind: "file" },
				},
			] as WorkspaceState["attachments"]["items"],
		},
	};
	view.rerender(<ConversationComposer state={withImage} />);
	expect(await screen.findByRole("img", { name: "写真.png" })).toBeTruthy();
	fireEvent.click(screen.getByRole("button", { name: "写真.pngの添付を外す" }));
	expect(remove).toHaveBeenCalledExactlyOnceWith("photo");
	view.rerender(<ConversationComposer state={state} />);
	expect(screen.queryByLabelText("送信する添付画像")).toBeNull();
});

test("preparing is visible and cancellable until microphone frames arrive", () => {
	const audio = audioWrapper();
	const pause = vi.fn();
	const state = {
		voice: { active: true, pause },
		phase: "listening",
		attachments: {
			items: [],
			busy: false,
			files: { items: [], busy: false },
		},
		status: {},
		specialist: { addressee: { kind: "normal", label: "会話" } },
		mute: { muted: false, ready: true, busy: false },
		draft: "",
		submit: { isPending: false },
		edit: { editing: null, target: null },
		stewardActivity: {},
	} as unknown as WorkspaceState;
	const view = render(<ConversationComposer state={state} />, {
		wrapper: audio.wrapper,
	});
	act(() => audio.update({ inputPhase: "starting" }));
	expect(
		screen.getByText("音声入力を準備中です。少しお待ちください。"),
	).toBeTruthy();
	expect(screen.queryByText("話しかけてください")).toBeNull();
	expect(screen.getByText("マイク").classList.contains("active")).toBe(false);
	fireEvent.click(screen.getByRole("button", { name: "マイクを停止" }));
	expect(pause).toHaveBeenCalledOnce();
	act(() => audio.update({ inputPhase: "ready" }));
	expect(
		screen.queryByText("音声入力を準備中です。少しお待ちください。"),
	).toBeNull();
	expect(screen.getByText("話しかけてください")).toBeTruthy();
	expect(screen.getByText("マイク").classList.contains("active")).toBe(true);
	for (const [inputStatus, label] of [
		["capturing", "聞き取り中です"],
		["recognizing", "文字起こし中です"],
		["ready", "送信を待っています"],
		["sending", "送信中です"],
		["sent", "送信済みです。続けて話せます"],
	] as const) {
		view.rerender(
			<ConversationComposer
				state={{ ...state, voice: { ...state.voice, inputStatus } }}
			/>,
		);
		expect(screen.getByText(label)).toBeTruthy();
		expect(screen.queryByText("話しかけてください")).toBeNull();
	}
	view.rerender(
		<ConversationComposer
			state={{
				...state,
				voice: {
					...state.voice,
					inputStatus: "sent",
					transcription: { id: "confirmed", text: "途中表示のない確定文" },
				},
			}}
		/>,
	);
	expect(screen.getByText("途中表示のない確定文")).toBeTruthy();
	view.rerender(
		<ConversationComposer
			state={{
				...state,
				voice: { ...state.voice, inputStatus: "ready", inputHold: "delayed" },
			}}
		/>,
	);
	expect(
		screen.getByText(
			"文字起こしを下書きに残しました。確認して送信してください。",
		),
	).toBeTruthy();
	for (const inputStatus of ["capturing", "idle"] as const) {
		view.rerender(
			<ConversationComposer
				state={{
					...state,
					voice: { ...state.voice, inputStatus, inputHold: "delayed" },
				}}
			/>,
		);
		expect(screen.queryByText(/文字起こしを下書きに残しました/)).toBeNull();
		if (inputStatus === "capturing")
			expect(screen.getByText("聞き取り中です")).toBeTruthy();
	}
	view.rerender(
		<ConversationComposer
			state={{ ...state, voice: { ...state.voice, active: false } }}
		/>,
	);
	expect(screen.queryByText("話しかけてください")).toBeNull();
	expect(screen.getByRole("button", { name: "音声を開始" })).toBeTruthy();
});

test("the edit state names itself, sends as an update, stops with Esc and shows why the host refused", () => {
	const audio = audioWrapper();
	const stop = vi.fn();
	const start = vi.fn();
	const send = vi.fn((event: Event) => event.preventDefault());
	const base = {
		voice: { active: false },
		phase: "idle",
		attachments: {
			items: [],
			busy: false,
			files: { items: [], busy: false },
		},
		status: {},
		specialist: { addressee: { kind: "normal", label: "会話" } },
		mute: { muted: false, ready: true, busy: false },
		submit: { isPending: false },
		editInput: vi.fn(),
		send,
		stewardActivity: {},
	};
	const idle = {
		...base,
		draft: "",
		edit: {
			editing: null,
			target: { message: { id: "m" } },
			start,
			stop,
		},
	} as unknown as WorkspaceState;
	const view = render(<ConversationComposer state={idle} />, {
		wrapper: audio.wrapper,
	});
	// An empty composer's up arrow edits the latest utterance.
	fireEvent.keyDown(screen.getByLabelText("メッセージ"), { key: "ArrowUp" });
	expect(start).toHaveBeenCalledOnce();
	const editing = {
		...base,
		draft: "直した本文",
		edit: {
			editing: { id: "m", text: "元の本文", attachments: [{ id: "a" }] },
			target: null,
			pending: false,
			error: "実行が始まっていたため編集できませんでした。",
			start,
			stop,
		},
	} as unknown as WorkspaceState;
	view.rerender(<ConversationComposer state={editing} />);
	expect(screen.getByText(/直前の発言を編集中/).textContent).toContain(
		"添付はそのまま送ります",
	);
	expect(screen.getByRole("alert").textContent).toBe(
		"実行が始まっていたため編集できませんでした。",
	);
	expect(screen.queryByRole("button", { name: "送信" })).toBeNull();
	fireEvent.click(screen.getByRole("button", { name: "更新して送信" }));
	expect(send).toHaveBeenCalledOnce();
	fireEvent.keyDown(screen.getByLabelText("メッセージ"), { key: "Escape" });
	fireEvent.click(screen.getByRole("button", { name: "やめる" }));
	expect(stop).toHaveBeenCalledTimes(2);
});

test("the memory keeper is lit while a step runs and offers the error report from a small icon while one fails", async () => {
	const audio = audioWrapper();
	const report = vi.fn(async () => ({
		text: "# Eumenes エラーレポート（メモリー整理）",
	}));
	const base = {
		voice: { active: false },
		phase: "idle",
		attachments: {
			items: [],
			busy: false,
			files: { items: [], busy: false },
		},
		status: {},
		specialist: { addressee: { kind: "normal", label: "会話" } },
		mute: { muted: false, ready: true, busy: false },
		draft: "",
		submit: { isPending: false },
		edit: { editing: null, target: null },
		stewardErrorReport: report,
	};
	const idle = {
		...base,
		stewardActivity: { data: { running: false, slots: [], errors: [] } },
	} as unknown as WorkspaceState;
	const view = render(<ConversationComposer state={idle} />, {
		wrapper: audio.wrapper,
	});
	const node = () => screen.getByText("メモリー整理");
	expect(node().classList.contains("active")).toBe(false);
	expect(node().classList.contains("failed")).toBe(false);
	expect(
		screen.queryByRole("button", { name: "メモリー整理のエラーの詳細" }),
	).toBeNull();
	const failing = {
		...base,
		stewardActivity: {
			data: {
				running: true,
				slots: ["reflect"],
				errors: [
					{
						slot: "world",
						step: "curate-world",
						code: "cloud_agent_billing_error",
						at: "2026-10-25T04:51:33.982Z",
					},
				],
			},
		},
	} as unknown as WorkspaceState;
	view.rerender(<ConversationComposer state={failing} />);
	expect(node().classList.contains("active")).toBe(true);
	expect(node().classList.contains("failed")).toBe(true);
	// Which part failed, in Japanese: the machine code stays in the error report.
	expect(node().getAttribute("title")).toBe("記憶の反映／失敗: 世界の記録");
	expect(node().getAttribute("title")).not.toContain(
		"cloud_agent_billing_error",
	);
	expect(report).not.toHaveBeenCalled();
	fireEvent.click(
		screen.getByRole("button", { name: "メモリー整理のエラーの詳細" }),
	);
	const text = await screen.findByLabelText("エラーレポート本文");
	expect(text.textContent).toBe("# Eumenes エラーレポート（メモリー整理）");
	expect(screen.getByText("メモリー整理に失敗しています")).toBeTruthy();
	expect(report).toHaveBeenCalledWith(expect.any(AbortSignal));
	// The failure clears while its report is read: the dialog stays, the icon goes.
	view.rerender(<ConversationComposer state={idle} />);
	expect(screen.getByLabelText("エラーレポート本文")).toBeTruthy();
	expect(node().classList.contains("failed")).toBe(false);
	fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
	await vi.waitFor(() =>
		expect(screen.queryByLabelText("エラーレポート本文")).toBeNull(),
	);
	expect(
		screen.queryByRole("button", { name: "メモリー整理のエラーの詳細" }),
	).toBeNull();
});

test("the badge beside the memory keeper follows the conversation addressee during delegation", () => {
	const audio = audioWrapper();
	const base = {
		voice: { active: false },
		phase: "idle",
		attachments: { items: [], files: { items: [] } },
		mute: { ready: true, muted: false, busy: false },
		draft: "",
		submit: { isPending: false },
		edit: { editing: null, target: null },
		stewardActivity: {},
	} as unknown as WorkspaceState;
	const normal = {
		addressee: { kind: "normal", label: "通常", suspended: null },
		addresseeStatus: "success",
		session: null,
	} as const;
	const brave = {
		addressee: { kind: "specialist", label: "Braveの共同作業" },
		addresseeStatus: "success",
		session: { agentLabel: "Collaboration" },
	} as const;
	const toolchainRun = {
		id: "toolchain-run",
		status: "running",
		pinnedToolchainId: "toolchain:timers.manage@1",
		specialistSessionId: null,
	} as WorkspaceState["activeRun"];
	const composer = (
		specialist: Pick<
			WorkspaceState["specialist"],
			"addressee" | "addresseeStatus"
		> & { session: Pick<SpecialistSession, "agentLabel"> | null },
		activeRun?: WorkspaceState["activeRun"],
	) => (
		<ConversationComposer
			state={{ ...base, specialist, activeRun } as WorkspaceState}
		/>
	);
	const view = render(composer({ ...normal, addresseeStatus: "pending" }), {
		wrapper: audio.wrapper,
	});
	expect(screen.getByText("担当 確認中")).toBeTruthy();
	view.rerender(composer({ ...normal, addresseeStatus: "error" }));
	expect(screen.getByText("担当 未確認")).toBeTruthy();
	view.rerender(composer(normal, toolchainRun));
	expect(screen.getByText("担当 通常")).toBeTruthy();
	view.rerender(composer(brave));
	const badge = screen.getByText("担当 Collaboration");
	expect(badge).toBe<unknown>(
		screen.getByText("メモリー整理").parentElement?.nextElementSibling,
	);
	expect(badge.getAttribute("title")).toBe("Braveの共同作業");
	view.rerender(composer(brave, toolchainRun));
	expect(screen.getByText("担当 Collaboration")).toBe(badge);
	view.rerender(
		composer({
			...normal,
			addressee: { ...normal.addressee, suspended: "Braveの共同作業" },
			session: brave.session,
		}),
	);
	expect(screen.getByText("担当 通常")).toBeTruthy();
	view.rerender(composer(brave));
	expect(screen.getByText("担当 Collaboration")).toBeTruthy();
});

test("Live starts beside send, offers settings, and turns both legacy routes OFF while active", () => {
	const start = vi.fn(),
		stop = vi.fn(),
		settings = vi.fn();
	const base = {
		voice: { active: false },
		phase: "idle",
		attachments: {
			items: [],
			busy: false,
			files: { items: [], busy: false },
		},
		status: {},
		specialist: { addressee: { kind: "normal", label: "会話" } },
		mute: { muted: false, ready: true, busy: false },
		draft: "文字でも補足",
		submit: { isPending: false },
		edit: { editing: null, target: null },
		stewardActivity: {},
		settings: { data: { live: { enabled: true, model: "fixture-voice" } } },
		openLiveSettings: settings,
		live: { active: false, busy: false, start, stop },
	} as unknown as WorkspaceState;
	const audio = audioWrapper();
	const view = render(<ConversationComposer state={base} />, {
		wrapper: audio.wrapper,
	});
	fireEvent.click(screen.getByRole("button", { name: "音声会話を開始" }));
	expect(start).toHaveBeenCalledOnce();
	fireEvent.click(screen.getByRole("button", { name: "音声会話の設定" }));
	expect(settings).toHaveBeenCalledOnce();
	view.rerender(
		<ConversationComposer
			state={
				{
					...base,
					live: { ...base.live, active: true, session: { status: "active" } },
				} as WorkspaceState
			}
		/>,
	);
	expect(screen.getByText("ASR: OFF")).toBeTruthy();
	expect(screen.getByText("TTS: OFF")).toBeTruthy();
	expect(screen.getByRole("button", { name: "音声を開始" })).toHaveProperty(
		"disabled",
		true,
	);
	expect(screen.getByRole("button", { name: "送信" })).toHaveProperty(
		"disabled",
		false,
	);
	fireEvent.click(screen.getByRole("button", { name: "音声会話を終了" }));
	expect(stop).toHaveBeenCalledOnce();
});

import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "bun:test";
import type { Run } from "../../../../../api/domains/dialogue/contracts";
import { useAutomaticSpeech } from "../hooks/automatic";
import type { RunSpeechSource } from "../hooks/run-speech-source";

afterEach(cleanup);
type Message = { id: string; text: string };
type Inputs = {
	runs: Run[];
	messages: Message[];
	enabled: boolean;
	blocked?: boolean;
	playback?: boolean;
	speakerSession?: string | null;
};
const answer = (
	id: string,
	sourceKind: Run["sourceKind"] = "manual",
	utteranceId: string | null = null,
) => ({
	run: {
		id,
		status: "completed",
		answerMessageId: `answer:${id}`,
		sourceKind,
		utteranceId,
	} as Run,
	message: { id: `answer:${id}`, text: `${id}。` },
});
function fixture(initial: Run[] = [], messages: Message[] = []) {
	const player = {
		play: vi.fn(
			async (
				_id: string,
				_text: string,
				_runId?: string | null,
				_options?: { automatic?: boolean },
			) => {},
		),
		stopAutomatic: vi.fn(),
		prepare: vi.fn(async () => undefined as never),
		prepareStream: vi.fn(
			(runId: string, _screenId: string): RunSpeechSource => ({
				runId,
				ready: new Promise(() => {}),
				stop: vi.fn(),
				hasBufferedChunk: () => false,
				next: async () => null,
			}),
		),
		playStream: vi.fn(async (_source: RunSpeechSource) => {}),
	};
	const ownsSpeech = vi.fn((id: string | null) => id === "owned");
	const claim = vi.fn(async (_sourceKey: string) => true);
	const initialProps: Inputs = { runs: initial, messages, enabled: true };
	const hook = renderHook(
		(props: Inputs) =>
			useAutomaticSpeech({
				...props,
				player,
				ownsSpeech,
				screen: {
					screenId: "screen",
					playbackScreen: props.playback ?? true,
					claim,
				},
				speaker: props.speakerSession
					? { id: props.speakerSession, state: "active" }
					: null,
			}),
		{
			initialProps,
		},
	);
	return { hook, player, claim };
}

test("an adopted handover announcement without a final message is spoken once, but not from history or native speech", async () => {
	const completed = {
		...answer("handover").run,
		revision: 2,
		answerMessageId: null,
		announcement: "資料の確認を進めます。",
	};
	const { hook, player } = fixture();
	const props = { runs: [completed], messages: [], enabled: true };
	hook.rerender(props);
	await waitFor(() => expect(player.play).toHaveBeenCalledOnce());
	expect(player.play).toHaveBeenCalledWith(
		"announcement:handover:2",
		completed.announcement,
		completed.id,
		{ automatic: true },
	);
	hook.rerender({ ...props, runs: [...props.runs] });
	expect(player.play).toHaveBeenCalledOnce();
	hook.rerender({
		...props,
		runs: [
			...props.runs,
			{ ...completed, id: "native-handover", utteranceId: "owned" },
		],
	});
	expect(player.play).toHaveBeenCalledOnce();
	const history = fixture([completed]);
	await act(async () => {});
	expect(history.player.play).not.toHaveBeenCalled();
});

test("a light message sent before the task runs is spoken while the run is still going, and only its new part is spoken when it grows", async () => {
	const { hook, player } = fixture();
	const running = {
		...answer("task").run,
		status: "running",
		revision: 1,
		answerMessageId: null,
		announcement: "画像を作成します。",
	} as Run;
	hook.rerender({ runs: [running], messages: [], enabled: true });
	await waitFor(() => expect(player.play).toHaveBeenCalledOnce());
	expect(player.play).toHaveBeenCalledWith(
		"announcement:task:1",
		"画像を作成します。",
		"task",
		{ automatic: true },
	);
	hook.rerender({
		runs: [
			{ ...running, announcement: "画像を作成します。\n生成しています。" },
		],
		messages: [],
		enabled: true,
	});
	await waitFor(() => expect(player.play).toHaveBeenCalledTimes(2));
	expect(player.play.mock.calls[1]?.[1]).toBe("生成しています。");
	// The run ends with this announcement as its answer: it is not read a second time.
	const done = {
		...running,
		announcement: "画像を作成します。\n生成しています。",
		status: "completed",
		answerMessageId: "answer:task",
	} as Run;
	hook.rerender({
		runs: [done],
		messages: [
			{ id: "answer:task", text: "画像を作成します。\n生成しています。" },
		],
		enabled: true,
	});
	await act(async () => {});
	expect(player.play).toHaveBeenCalledTimes(2);
});

test("an announcement is read when it appears and does not replace the final answer that follows", async () => {
	const { hook, player } = fixture();
	const adopted = answer("final");
	const run = { ...adopted.run, announcement: "確認を始めます。" };
	hook.rerender({ runs: [run], messages: [], enabled: true });
	await waitFor(() => expect(player.play).toHaveBeenCalledOnce());
	expect(player.play.mock.calls[0]?.[1]).toBe("確認を始めます。");
	hook.rerender({ runs: [run], messages: [adopted.message], enabled: true });
	await waitFor(() => expect(player.play).toHaveBeenCalledTimes(2));
	expect(player.play.mock.calls[1]?.[1]).toBe(adopted.message.text);
});

test("all adopted answer sources use TTS once; existing history and native playback are not repeated", async () => {
	const old = answer("old");
	const { hook, player } = fixture([old.run], [old.message]);
	const answers = [
		answer("manual"),
		answer("schedule", "schedule"),
		answer("external-voice", "voice", "external"),
		answer("native", "voice", "owned"),
	];
	const props = {
		runs: [old.run, ...answers.map((a) => a.run)],
		messages: [old.message, ...answers.map((a) => a.message)],
		enabled: true,
	};
	hook.rerender(props);
	await waitFor(() => expect(player.play).toHaveBeenCalledTimes(3));
	expect(player.play.mock.calls.map((call) => call[0])).toEqual([
		"answer:manual",
		"answer:schedule",
		"answer:external-voice",
	]);
	hook.rerender({
		...props,
		runs: [...props.runs],
		messages: [...props.messages],
	});
	expect(player.play).toHaveBeenCalledTimes(3);
});

test("a completed answer waits for its matching message and a cancelled answer never replays", async () => {
	const { hook, player } = fixture();
	const first = answer("first");
	hook.rerender({ runs: [first.run], messages: [], enabled: true });
	expect(player.play).not.toHaveBeenCalled();
	hook.rerender({
		runs: [first.run],
		messages: [first.message],
		enabled: true,
	});
	await waitFor(() => expect(player.play).toHaveBeenCalledOnce());
	const cancelled = answer("cancelled");
	hook.rerender({
		runs: [first.run, { ...cancelled.run, status: "cancelled" }],
		messages: [first.message, cancelled.message],
		enabled: true,
	});
	expect(player.play).toHaveBeenCalledOnce();
});

test("mute aborts automatic playback, drops queued answers and does not read them on unmute", async () => {
	const { hook, player } = fixture();
	let finish!: () => void;
	player.play.mockImplementationOnce(
		() =>
			new Promise<void>((resolve) => {
				finish = resolve;
			}),
	);
	const answers = [answer("one"), answer("two")];
	const props = {
		runs: answers.map((a) => a.run),
		messages: answers.map((a) => a.message),
		enabled: true,
	};
	hook.rerender(props);
	await waitFor(() => expect(player.play).toHaveBeenCalledOnce());
	hook.rerender({ ...props, enabled: false });
	expect(player.stopAutomatic).toHaveBeenCalledOnce();
	await act(async () => finish());
	hook.rerender(props);
	expect(player.play).toHaveBeenCalledOnce();
	const third = answer("three");
	hook.rerender({
		runs: [...props.runs, third.run],
		messages: [...props.messages, third.message],
		enabled: true,
	});
	await waitFor(() => expect(player.play).toHaveBeenCalledTimes(2));
});

test("automatic answers wait for the previous answer and prepare output during the user's gesture", async () => {
	const { hook, player } = fixture();
	let finish!: () => void;
	player.play.mockImplementationOnce(
		() =>
			new Promise<void>((resolve) => {
				finish = resolve;
			}),
	);
	const one = answer("one"),
		two = answer("two");
	act(() => document.dispatchEvent(new Event("pointerdown")));
	expect(player.prepare).toHaveBeenCalledOnce();
	hook.rerender({ runs: [one.run], messages: [one.message], enabled: true });
	await waitFor(() => expect(player.play).toHaveBeenCalledOnce());
	hook.rerender({
		runs: [one.run, two.run],
		messages: [one.message, two.message],
		enabled: true,
	});
	expect(player.play).toHaveBeenCalledOnce();
	await act(async () => finish());
	await waitFor(() => expect(player.play).toHaveBeenCalledTimes(2));
});

test("a pending native answer finishes before the shared player reads another adopted answer", async () => {
	const { hook, player } = fixture();
	const next = answer("next");
	const props = {
		runs: [next.run],
		messages: [next.message],
		enabled: true,
		blocked: true,
	};
	hook.rerender(props);
	expect(player.play).not.toHaveBeenCalled();
	hook.rerender({ ...props, blocked: false });
	await waitFor(() => expect(player.play).toHaveBeenCalledOnce());
});

test("an answer adopted while muted is not deferred until the delayed message or unmute", () => {
	const { hook, player } = fixture();
	const muted = answer("muted");
	hook.rerender({ runs: [muted.run], messages: [], enabled: false });
	hook.rerender({
		runs: [muted.run],
		messages: [muted.message],
		enabled: true,
	});
	expect(player.play).not.toHaveBeenCalled();
});

test("new agency utterances are spoken once, without a run; existing ones and other runless messages are not", async () => {
	const said = { id: "agency:s1-1:t1", text: "前の一言。" };
	const { hook, player } = fixture([], [said]);
	const fresh = { id: "agency:s1-1:t2", text: "雨やんだね。" };
	const timer = { id: "timer-completion:x", text: "時間です。" };
	const props = { runs: [], messages: [said, timer, fresh], enabled: true };
	hook.rerender(props);
	await waitFor(() => expect(player.play).toHaveBeenCalledTimes(1));
	expect(player.play.mock.calls[0]?.slice(0, 3)).toEqual([
		"agency:s1-1:t2",
		"雨やんだね。",
		null,
	]);
	hook.rerender({ ...props, messages: [...props.messages] });
	expect(player.play).toHaveBeenCalledTimes(1);
});

test("an agency utterance that arrives while automatic speech is off is never spoken later", async () => {
	const { hook, player } = fixture([], []);
	const fresh = { id: "agency:s1-1:t3", text: "おっ。" };
	hook.rerender({ runs: [], messages: [fresh], enabled: false });
	hook.rerender({ runs: [], messages: [fresh], enabled: true });
	await act(async () => {});
	expect(player.play).not.toHaveBeenCalled();
});

test("each answer, announcement and agency utterance is claimed with its own key before it is read", async () => {
	const { hook, player, claim } = fixture();
	const adopted = answer("claimed");
	const handover = {
		...answer("handover").run,
		revision: 3,
		answerMessageId: null,
		announcement: "調べます。",
	};
	const agency = { id: "agency:s1-1:t9", text: "ねえ。" };
	hook.rerender({
		runs: [adopted.run, handover],
		messages: [adopted.message, agency],
		enabled: true,
	});
	await waitFor(() => expect(player.play).toHaveBeenCalledTimes(3));
	expect(claim.mock.calls.map((call) => call[0])).toEqual([
		"run:claimed:answer",
		"run:handover:announcement:3",
		"message:agency:s1-1:t9",
	]);
});

test("a refused claim is skipped and the next answer is still read", async () => {
	const { hook, player, claim } = fixture();
	claim.mockResolvedValueOnce(false);
	const taken = answer("taken"),
		next = answer("next");
	hook.rerender({
		runs: [taken.run, next.run],
		messages: [taken.message, next.message],
		enabled: true,
	});
	await waitFor(() => expect(player.play).toHaveBeenCalledOnce());
	expect(player.play.mock.calls[0]?.[0]).toBe("answer:next");
});

test("an answer claimed just as the user's voice turn starts is read once the turn ends", async () => {
	const { hook, player, claim } = fixture();
	let grant!: (claimed: boolean) => void;
	claim.mockImplementationOnce(
		() =>
			new Promise<boolean>((resolve) => {
				grant = resolve;
			}),
	);
	const adopted = answer("held");
	const props = {
		runs: [adopted.run],
		messages: [adopted.message],
		enabled: true,
	};
	hook.rerender(props);
	await waitFor(() => expect(claim).toHaveBeenCalledOnce());
	hook.rerender({ ...props, blocked: true });
	await act(async () => grant(true));
	expect(player.play).not.toHaveBeenCalled();
	hook.rerender({ ...props, blocked: false });
	await waitFor(() => expect(player.play).toHaveBeenCalledOnce());
	expect(player.play.mock.calls[0]?.[0]).toBe("answer:held");
	// The claim is held already; asking again would be refused as already claimed.
	expect(claim).toHaveBeenCalledOnce();
});

test("a screen that does not play sound reads nothing, claims nothing and does not catch up later", async () => {
	const { hook, player, claim } = fixture();
	const quiet = answer("quiet");
	const agency = { id: "agency:s1-1:t10", text: "ふむ。" };
	const props = {
		runs: [quiet.run],
		messages: [quiet.message, agency],
		enabled: true,
		playback: false,
	};
	hook.rerender(props);
	await act(async () => {});
	expect(claim).not.toHaveBeenCalled();
	expect(player.play).not.toHaveBeenCalled();
	hook.rerender({ ...props, playback: true });
	await act(async () => {});
	expect(player.play).not.toHaveBeenCalled();
	const fresh = answer("fresh");
	hook.rerender({
		...props,
		playback: true,
		runs: [quiet.run, fresh.run],
		messages: [...props.messages, fresh.message],
	});
	await waitFor(() => expect(player.play).toHaveBeenCalledOnce());
	expect(player.play.mock.calls[0]?.[0]).toBe("answer:fresh");
});

test("losing the playback screen stops the reading in progress and drops the queue", async () => {
	const { hook, player } = fixture();
	player.play.mockImplementationOnce(() => new Promise<void>(() => {}));
	const one = answer("one"),
		two = answer("two");
	const props = {
		runs: [one.run, two.run],
		messages: [one.message, two.message],
		enabled: true,
	};
	hook.rerender(props);
	await waitFor(() => expect(player.play).toHaveBeenCalledOnce());
	hook.rerender({ ...props, playback: false });
	expect(player.stopAutomatic).toHaveBeenCalled();
	hook.rerender({ ...props, playback: true });
	await act(async () => {});
	expect(player.play).toHaveBeenCalledOnce();
});

test("an observed excerpt is read once while its Collaboration session is the speaker", async () => {
	const { hook, player, claim } = fixture();
	const excerpt = {
		id: "answer:during",
		text: "準備ができたら、設定画面で接続先を保存します。",
	};
	const during = {
		...answer("during", "notice").run,
		specialistSessionId: "session-1",
	};
	const after = { ...answer("after").run, specialistSessionId: "session-1" };
	hook.rerender({
		runs: [during],
		messages: [excerpt],
		enabled: true,
		speakerSession: "session-1",
	});
	await waitFor(() => expect(player.play).toHaveBeenCalledOnce());
	expect(claim).toHaveBeenCalledExactlyOnceWith("run:during:answer");
	expect(player.play).toHaveBeenCalledWith(
		excerpt.id,
		excerpt.text,
		during.id,
		{ automatic: true },
	);
	hook.rerender({
		runs: [during, after],
		messages: [excerpt, answer("after").message],
		enabled: true,
		speakerSession: null,
	});
	await act(async () => {});
	expect(player.play).toHaveBeenCalledOnce();
});

test("running typed replies synthesize while output is blocked, play when free, and never replay on adoption", async () => {
	const { hook, player, claim } = fixture();
	let ready!: (value: boolean) => void;
	const source: RunSpeechSource = {
		runId: "live",
		ready: new Promise((resolve) => {
			ready = resolve;
		}),
		stop: vi.fn(),
		hasBufferedChunk: () => false,
		next: async () => null,
	};
	player.prepareStream.mockReturnValueOnce(source);
	const complete = answer("live");
	const props = {
		runs: [{ ...complete.run, status: "running" as const }],
		messages: [],
		enabled: true,
		blocked: true,
	};
	hook.rerender(props);
	expect(player.prepareStream).toHaveBeenCalledExactlyOnceWith(
		"live",
		"screen",
	);
	await act(async () => ready(true));
	expect(player.playStream).not.toHaveBeenCalled();
	hook.rerender({ ...props, blocked: false });
	await waitFor(() =>
		expect(player.playStream).toHaveBeenCalledExactlyOnceWith(source),
	);
	hook.rerender({
		runs: [complete.run],
		messages: [complete.message],
		enabled: true,
	});
	await act(async () => {});
	expect(player.play).not.toHaveBeenCalled();
	expect(claim).not.toHaveBeenCalled(); // The stream claims atomically on the server.
});

test.each(["mute", "ownership", "unmount"])(
	"%s discards a prepared source and ignores late readiness",
	async (mode) => {
		const { hook, player } = fixture();
		let ready!: (value: boolean) => void;
		const source: RunSpeechSource = {
			runId: "live",
			ready: new Promise((resolve) => {
				ready = resolve;
			}),
			stop: vi.fn(),
			hasBufferedChunk: () => false,
			next: async () => null,
		};
		player.prepareStream.mockReturnValueOnce(source);
		const props = {
			runs: [{ ...answer("live").run, status: "running" as const }],
			messages: [],
			enabled: true,
		};
		hook.rerender(props);
		if (mode === "unmount") hook.unmount();
		else
			hook.rerender({
				...props,
				enabled: mode !== "mute",
				playback: mode !== "ownership",
			});
		expect(source.stop).toHaveBeenCalled();
		await act(async () => ready(true));
		expect(player.playStream).not.toHaveBeenCalled();
	},
);

test("history, native voice and non-speaking specialists never open a typed audio stream", () => {
	const history = { ...answer("history").run, status: "running" as const };
	const { hook, player } = fixture([history]);
	hook.rerender({
		runs: [
			history,
			{ ...answer("native", "voice", "owned").run, status: "running" },
			{
				...answer("other").run,
				status: "running",
				specialistSessionId: "other",
			},
		],
		messages: [],
		enabled: true,
	});
	expect(player.prepareStream).not.toHaveBeenCalled();
});

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "bun:test";
import {
	ConversationMicrophoneButton,
	LiveMicrophoneButton,
} from "./MicrophoneButton";
import type { WorkspaceState } from "./useWorkspace";

afterEach(cleanup);

test("the background microphone uses the conversation state and can stop during video processing", () => {
	const start = vi.fn();
	const pause = vi.fn();
	const stopReplay = vi.fn();
	const state = {
		voice: { active: false, start, pause },
		live: { active: false },
		replay: { stop: stopReplay },
		phase: "idle",
		edit: { editing: null },
	} as unknown as WorkspaceState;
	const view = render(
		<ConversationMicrophoneButton state={state} videoBusy compact />,
	);
	const button = screen.getByRole("button", { name: "マイク", pressed: false });
	expect(button).toHaveProperty("disabled", true);
	view.rerender(
		<ConversationMicrophoneButton state={state} videoBusy={false} compact />,
	);
	fireEvent.click(button);
	expect(stopReplay).toHaveBeenCalledBefore(start);
	expect(start).toHaveBeenCalledOnce();
	view.rerender(
		<ConversationMicrophoneButton
			state={{ ...state, voice: { ...state.voice, active: true } }}
			videoBusy
			compact
		/>,
	);
	expect(screen.getByRole("button", { name: "マイク", pressed: true })).toBe(
		button,
	);
	expect(button).toHaveProperty("disabled", false);
	fireEvent.click(button);
	expect(pause).toHaveBeenCalledOnce();
});

test("the background Live microphone shares the session mute state", () => {
	const mute = vi.fn();
	const live = {
		session: {
			id: "live-fixture",
			conversationId: "main",
			status: "active" as const,
			muted: false,
			test: false,
			startedAt: "2026-12-18T00:00:00Z",
			error: null,
			usageConfirmed: false,
			segments: [],
			notices: [],
		},
		mute,
	};
	const view = render(<LiveMicrophoneButton live={live} compact />);
	const button = screen.getByRole("button", {
		name: "Live音声会話のマイク",
		pressed: true,
	});
	fireEvent.click(button);
	view.rerender(
		<LiveMicrophoneButton
			live={{ ...live, session: { ...live.session, muted: true } }}
			compact
		/>,
	);
	expect(
		screen.getByRole("button", {
			name: "Live音声会話のマイク",
			pressed: false,
		}),
	).toBe(button);
	fireEvent.click(button);
	expect(mute).toHaveBeenCalledTimes(2);
});

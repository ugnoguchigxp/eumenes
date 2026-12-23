import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "bun:test";
import { settingsFixture } from "../domains/settings/sections/fixture";
import { useNotificationAudio } from "./useNotificationAudio";

const output = vi.hoisted(() => ({
	startOutput: vi.fn(async () => {}),
	play: vi.fn(async (_bytes, done, options) => {
		options.onStarted();
		done();
	}),
	stopPlayback: vi.fn(),
	stop: vi.fn(async () => {}),
}));
vi.mock("../domains/audio/controller", () => ({
	createAudioController: () => output,
}));
afterEach(() => {
	cleanup();
	vi.clearAllMocks();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});
const wav = (marker: number) => {
	const bytes = new Uint8Array(46);
	bytes.set(new TextEncoder().encode("RIFF"));
	bytes.set(new TextEncoder().encode("WAVE"), 8);
	bytes[44] = marker;
	return bytes;
};

test("only a confirmed completion appends the saved voice after the tone", async () => {
	const trace = vi.spyOn(console, "info").mockImplementation(() => {});
	const traces = () => trace.mock.calls.map(([, entry]) => JSON.parse(entry));
	vi.stubGlobal(
		"fetch",
		vi.fn(
			async (url: string) =>
				new Response(wav(url.includes("task-completed") ? 2 : 1)),
		),
	);
	const settings = settingsFixture().voice;
	settings.notificationSound = "soft-chime";
	settings.completionVoice = "task-completed-ja-male";
	const liveSpeech = vi.fn();
	const hook = renderHook(() =>
		useNotificationAudio(settings, undefined, liveSpeech),
	);
	expect(output.play).not.toHaveBeenCalled();
	act(() =>
		hook.result.current.chime(false, {
			source: "claude-code",
			ids: ["question"],
		}),
	);
	await waitFor(() => expect(output.play).toHaveBeenCalledTimes(1));
	expect(output.play.mock.calls[0]?.[0][44]).toBe(1);
	act(() =>
		hook.result.current.chime(true, { source: "fixture", ids: ["done"] }),
	);
	await waitFor(() => expect(output.play).toHaveBeenCalledTimes(3));
	await waitFor(() => expect(trace).toHaveBeenCalledTimes(6));
	expect(traces().map((entry) => entry.stage)).toEqual([
		"requested",
		"tone.started",
		"tone.ended",
		"completion.started",
		"completion.ended",
		"finished",
	]);
	expect(new Set(traces().map((entry) => entry.playbackId)).size).toBe(1);
	expect(new Set(traces().map((entry) => entry.instanceId)).size).toBe(1);
	expect(Object.keys(traces()[0]).sort()).toEqual([
		"instanceId",
		"noticeIds",
		"noticeSource",
		"playbackId",
		"stage",
	]);
	expect(traces()[0]).toMatchObject({
		noticeSource: "fixture",
		noticeIds: ["done"],
	});
	expect(output.play.mock.calls.map((call) => call[0][44])).toEqual([1, 1, 2]);
	await act(async () => {
		await hook.result.current.play(new AbortController().signal);
	});
	expect(output.play.mock.calls.map((call) => call[0][44])).toEqual([
		1, 1, 2, 1,
	]);
	expect(liveSpeech).not.toHaveBeenCalled();
});

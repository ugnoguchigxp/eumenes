import { act, render, renderHook } from "@testing-library/react";
import { expect, test } from "bun:test";
import { Profiler } from "react";
import { AudioProvider, useAudioLevel, useAudioStatus } from "..";
import { audioWrapper } from "./audio-state.fixture";

const Status = () => <output>{useAudioStatus().phase}</output>;
const Level = () => <meter value={useAudioLevel()} />;

test("the level renders only its own reader", () => {
	const audio = audioWrapper();
	const renders = { status: 0, level: 0 };
	const view = render(
		<>
			<Profiler id="status" onRender={() => renders.status++}>
				<Status />
			</Profiler>
			<Profiler id="level" onRender={() => renders.level++}>
				<Level />
			</Profiler>
		</>,
		{ wrapper: audio.wrapper },
	);
	act(() => audio.update({ phase: "listening", level: 0.1 }));
	const before = { ...renders };
	for (const level of [0.2, 0.3, 0.4])
		act(() => audio.update({ phase: "listening", level }));
	expect(renders).toEqual({ status: before.status, level: before.level + 3 });
	expect(view.container.querySelector("output")?.textContent).toBe("listening");
	expect(view.container.querySelector("meter")?.getAttribute("value")).toBe(
		"0.4",
	);
});

test("a change keeps the fields it does not name", () => {
	const audio = audioWrapper();
	const hook = renderHook(useAudioStatus, { wrapper: audio.wrapper });
	act(() => audio.update({ phase: "listening", error: "microphone_lost" }));
	act(() => audio.update({ inputPhase: "ready", level: 0.2 }));
	expect(hook.result.current).toEqual({
		phase: "listening",
		error: "microphone_lost",
		inputPhase: "ready",
	});
});

test("two providers do not share a state", () => {
	const audio = audioWrapper();
	const first = renderHook(useAudioStatus, { wrapper: audio.wrapper });
	const second = renderHook(useAudioStatus, { wrapper: AudioProvider });
	act(() => audio.update({ phase: "playing" }));
	expect(first.result.current.phase).toBe("playing");
	expect(second.result.current.phase).toBe("idle");
});

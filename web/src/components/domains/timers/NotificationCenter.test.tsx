import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
} from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, expect, test, vi } from "bun:test";
import type { TimerNotificationDto } from "../../../../../api/domains/timers/contracts";
import { NotificationCenter } from "./NotificationCenter";

afterEach(() => {
	cleanup();
	vi.useRealTimers();
});

const timer = (
	over: Partial<TimerNotificationDto> = {},
): TimerNotificationDto => ({
	id: "t1",
	timerId: "timer-1",
	revision: 2,
	status: "played",
	dueAt: "2026-10-14T10:00:00.000Z",
	reason: null,
	generation: 1,
	message: "3分のタイマーが終了しました。",
	...over,
});
function show(
	over: {
		notices?: TimerNotificationDto[];
		error?: string;
		onPrepareAudio?: () => void;
	} = {},
) {
	const onStop = vi.fn();
	const component = (options = over) => {
		return (
			<StrictMode>
				<NotificationCenter
					notices={options.notices ?? []}
					ringingId={null}
					stoppingIds={[]}
					onStop={onStop}
					error={options.error ?? null}
					onPrepareAudio={options.onPrepareAudio}
				/>
			</StrictMode>
		);
	};
	const view = render(component());
	return {
		onStop,
		update: (options: typeof over) => view.rerender(component(options)),
	};
}

test("the drawer lists timers newest first and keeps their stop actions", async () => {
	const h = show({
		notices: [
			timer(),
			timer({
				id: "t2",
				message: "新しいタイマー",
				dueAt: "2026-10-14T11:00:00.000Z",
			}),
		],
	});
	fireEvent.click(screen.getByRole("button", { name: "通知センター、2件" }));
	const drawer = await screen.findByRole("dialog", { name: "通知センター" });
	expect(drawer.textContent).toContain("2件の通知");
	expect(drawer.querySelector("article")?.textContent).toContain(
		"新しいタイマー",
	);
	expect(drawer.textContent).not.toContain("タスクボード");
	fireEvent.click(screen.getAllByRole("button", { name: "通知を停止" })[0]!);
	expect(h.onStop).toHaveBeenCalledWith(expect.objectContaining({ id: "t2" }));
});

test("only timers keep the timer-specific stack label and empty drawer text", async () => {
	show({ notices: [timer()] });
	expect(screen.getByRole("status", { name: "タイマーの終了" })).toBeTruthy();
	cleanup();
	show();
	expect(screen.queryByRole("status")).toBeNull();
	fireEvent.click(screen.getByRole("button", { name: "通知センター" }));
	await screen.findByText("通知はありません");
});

test("banners collapse after eight seconds without acknowledging notices; the badge and drawer actions remain", () => {
	vi.useFakeTimers();
	const h = show({ notices: [timer(), timer({ id: "t2" })] });
	act(() => vi.advanceTimersByTime(7_999));
	expect(screen.getByRole("status").querySelectorAll("article")).toHaveLength(
		2,
	);
	act(() => vi.advanceTimersByTime(1));
	expect(screen.queryByRole("status")).toBeNull();
	const trigger = screen.getByRole("button", { name: "通知センター、2件" });
	expect(trigger.querySelector(".notification-center-badge")?.textContent).toBe(
		"2",
	);
	expect(h.onStop).not.toHaveBeenCalled();
	fireEvent.click(trigger);
	expect(screen.getByRole("dialog").querySelectorAll("article")).toHaveLength(
		2,
	);
	fireEvent.click(screen.getAllByRole("button", { name: "通知を停止" })[0]!);
	expect(h.onStop).toHaveBeenCalledWith(expect.objectContaining({ id: "t1" }));
	fireEvent.click(screen.getByRole("button", { name: "通知センターを閉じる" }));
	expect(screen.queryByRole("status")).toBeNull();
});

test("refreshes do not extend a banner; a later notice gets its own deadline", () => {
	vi.useFakeTimers();
	const h = show({ notices: [timer()] });
	act(() => vi.advanceTimersByTime(4_000));
	const another = timer({ id: "t2", message: "別のタイマー" });
	h.update({ notices: [timer({ revision: 3 }), another] });
	act(() => vi.advanceTimersByTime(4_000));
	expect(screen.queryByText("3分のタイマーが終了しました。")).toBeNull();
	expect(screen.getByText("別のタイマー")).toBeTruthy();
	act(() => vi.advanceTimersByTime(4_000));
	expect(screen.queryByRole("status")).toBeNull();
	h.update({ notices: [timer(), another] });
	expect(screen.queryByRole("status")).toBeNull();
	expect(
		screen.getByRole("button", { name: "通知センター、2件" }),
	).toBeTruthy();
	h.update({ notices: [timer()] });
	expect(
		screen.getByRole("button", { name: "通知センター、1件" }),
	).toBeTruthy();
	h.update({ notices: [] });
	expect(
		screen
			.getByRole("button", { name: "通知センター" })
			.querySelector(".notification-center-badge"),
	).toBeNull();
});

test("audio guidance and errors also collapse and remain available in the drawer", () => {
	vi.useFakeTimers();
	const prepareAudio = vi.fn();
	show({ onPrepareAudio: prepareAudio, error: "通知を停止できませんでした。" });
	expect(
		screen.getByRole("button", { name: "通知音を有効にする" }),
	).toBeTruthy();
	act(() => vi.advanceTimersByTime(8_000));
	expect(screen.queryByRole("status")).toBeNull();
	expect(screen.queryByRole("alert")).toBeNull();
	fireEvent.click(screen.getByRole("button", { name: "通知センター" }));
	expect(screen.getByRole("alert").textContent).toBe(
		"通知を停止できませんでした。",
	);
	fireEvent.click(screen.getByRole("button", { name: "通知音を有効にする" }));
	expect(prepareAudio).toHaveBeenCalledOnce();
});

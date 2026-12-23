import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import { afterEach, expect, test, vi } from "bun:test";
import { queryRoots } from "../queryKeys";
import { TimerNotifications } from "../components/domains/timers/TimerNotifications";

afterEach(cleanup);

function fixture() {
	const now = new Date().toISOString();
	let timers = [
		{
			id: "timer-note",
			timerId: "timer",
			status: "played",
			revision: 1,
			dueAt: now,
			reason: null,
			generation: 0,
			message: "タイマー終了",
		},
	];
	const first = timers[0]!;
	const client = {
		identity: "archive-test",
		timers: vi.fn(async () => ({ items: [], serverNow: now })),
		timerNotifications: vi.fn(async () => ({
			items: timers,
			serverNow: now,
			nextCursor: null,
			activeTimers: 0,
		})),
		archiveTimerNotifications: vi.fn(async () => {
			timers = [];
		}),
	};
	const cache = new QueryClient({
		defaultOptions: { queries: { retry: false, gcTime: 0 } },
	});
	const playTone = vi.fn(async () => {});
	function Center() {
		return <TimerNotifications client={client as never} playTone={playTone} />;
	}
	const show = () =>
		render(
			<QueryClientProvider client={cache}>
				<Center />
			</QueryClientProvider>,
		);
	return {
		client,
		cache,
		show,
		newNotice() {
			timers = [
				{
					...first,
					id: "new",
					timerId: "new-timer",
					message: "新しいタイマー",
					dueAt: new Date().toISOString(),
				},
			];
		},
	};
}

test("clear archives timer notifications, disables repeated clicks, updates the badge, survives remount, and accepts new notices", async () => {
	const h = fixture();
	let finish!: () => void;
	const archive = h.client.archiveTimerNotifications.getMockImplementation()!;
	h.client.archiveTimerNotifications.mockImplementationOnce(async () => {
		await new Promise<void>((resolve) => {
			finish = resolve;
		});
		await archive();
	});
	const view = h.show();
	await waitFor(() =>
		expect(
			screen.getByRole("button", { name: "通知センター、1件" }),
		).toBeTruthy(),
	);
	fireEvent.click(screen.getByRole("button", { name: "通知センター、1件" }));
	await screen.findByText("タイマー終了");
	fireEvent.click(screen.getByRole("button", { name: "履歴をクリア" }));
	const pending = screen.getByRole("button", {
		name: "クリア中…",
	}) as HTMLButtonElement;
	expect(pending.disabled).toBe(true);
	fireEvent.click(pending);
	expect(h.client.archiveTimerNotifications).toHaveBeenCalledOnce();
	await act(async () => finish());
	await screen.findByText("通知はありません");
	expect(
		(screen.getByRole("button", { name: "履歴をクリア" }) as HTMLButtonElement)
			.disabled,
	).toBe(true);
	fireEvent.click(screen.getByRole("button", { name: "通知センターを閉じる" }));
	expect(screen.getByRole("button", { name: "通知センター" })).toBeTruthy();
	view.unmount();
	h.show();
	fireEvent.click(screen.getByRole("button", { name: "通知センター" }));
	await screen.findByText("通知はありません");
	await waitFor(() =>
		expect(h.client.timerNotifications).toHaveBeenCalledTimes(3),
	);
	h.newNotice();
	await act(async () => {
		await h.cache.invalidateQueries({ queryKey: [queryRoots.timers] });
	});
	await screen.findByText("新しいタイマー");
	fireEvent.click(screen.getByRole("button", { name: "通知センターを閉じる" }));
	expect(
		screen.getByRole("button", { name: "通知センター、1件" }),
	).toBeTruthy();
});

test("an archive failure leaves the notification visible with an error; retry completes", async () => {
	const h = fixture();
	h.client.archiveTimerNotifications.mockRejectedValueOnce(
		new Error("unavailable"),
	);
	h.show();
	fireEvent.click(
		await screen.findByRole("button", { name: "通知センター、1件" }),
	);
	fireEvent.click(screen.getByRole("button", { name: "履歴をクリア" }));
	await screen.findByText(
		"通知履歴をクリアできませんでした。もう一度試してください。",
	);
	expect(screen.getByText("タイマー終了")).toBeTruthy();
	await waitFor(() =>
		expect(
			(
				screen.getByRole("button", {
					name: "履歴をクリア",
				}) as HTMLButtonElement
			).disabled,
		).toBe(false),
	);
	fireEvent.click(screen.getByRole("button", { name: "履歴をクリア" }));
	await screen.findByText("通知はありません");
	expect(
		screen.queryByText(
			"通知履歴をクリアできませんでした。もう一度試してください。",
		),
	).toBeNull();
});

import { render } from "@testing-library/react";
import { expect, test } from "bun:test";
import { AgendaActivity } from "./AgendaActivity";

test("the latest silent check is replaced in place, and a full pause supersedes its schedule", () => {
	const at = new Date(2026, 11, 19, 15, 30).getTime();
	const agenda = {
		lastPlan: { at, result: "unchanged" as const },
		nextPlanAt: at + 300000,
		waitingForAnswer: true,
		pausedBy: null,
		pausedUntil: null,
		speechQuietUntil: at + 600000,
		lastRejection: null,
	};
	const { container, rerender } = render(<AgendaActivity agenda={agenda} />);
	expect(container.textContent).toBe(
		"自発思考 15:30 · 変更なし · 次回 15:35 · 発話を休止中",
	);
	rerender(
		<AgendaActivity
			agenda={{
				...agenda,
				lastPlan: { at: at + 300000, result: "updated" },
				nextPlanAt: null,
				speechQuietUntil: null,
			}}
		/>,
	);
	expect(container.childElementCount).toBe(1);
	expect(container.textContent).toBe("自発思考 15:35 · 計画を更新");
	rerender(
		<AgendaActivity
			agenda={{ ...agenda, pausedBy: "quiet", pausedUntil: at + 3600000 }}
		/>,
	);
	expect(container.textContent).toBe("自発思考を停止中 · 16:30に再開");
	rerender(<AgendaActivity agenda={null} />);
	expect(container.childElementCount).toBe(0);
});

test("a plan can start before the first result without showing a stale time or confusing a blocked turn with thought", () => {
	const agenda = {
		thinking: true,
		nextPlanAt: Date.now(),
		waitingForAnswer: false,
		pausedBy: null,
		pausedUntil: null,
		speechQuietUntil: null,
		lastRejection: null,
	};
	const { container, rerender } = render(<AgendaActivity agenda={agenda} />);
	expect(container.textContent).toBe("自発思考 · 検討中");
	const first = container.firstElementChild;
	const lastPlan = { at: Date.now(), result: "unchanged" as const };
	rerender(
		<AgendaActivity agenda={{ ...agenda, lastPlan, speechStopped: true }} />,
	);
	expect(container.firstElementChild).toBe(first);
	expect(container.textContent).toBe("自発思考 · 検討中 · 発話を休止中");
	rerender(<AgendaActivity agenda={{ ...agenda, pausedBy: "quiet" }} />);
	expect(container.textContent).toBe("自発思考を停止中");
	rerender(
		<AgendaActivity
			agenda={{ ...agenda, lastPlan, thinking: false, nextPlanAt: null }}
		/>,
	);
	expect(container.textContent).toContain("変更なし");
	expect(container.textContent).not.toContain("検討中");
	expect(container.textContent).not.toContain("次回");
	rerender(
		<AgendaActivity agenda={{ ...agenda, pausedBy: "collaboration" }} />,
	);
	expect(container.childElementCount).toBe(0);
});

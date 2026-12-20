import { expect, test } from "bun:test";
import {
	createScreenPresence,
	SCREEN_PRESENCE_TTL_MS,
} from "../service/screen-presence";

const screen = (sessionId: string, sequence: number) => ({
	screen: {
		artifactRevisionId: "artifact:othello.board@2",
		sessionId,
		sequence,
		observedAt: "2026-12-06T00:00:00.000Z",
		phase: "ready" as const,
		contentRevision: sequence,
	},
});

test("the newest report of a screen session wins, a new session replaces it, and a silent screen goes stale", () => {
	let now = 0;
	const screens = createScreenPresence(() => now);
	const a = crypto.randomUUID();
	const b = crypto.randomUUID();
	expect(screens.current("main")).toBeUndefined();
	expect(screens.report("main", screen(a, 2))).toBe(true);
	expect(screens.report("main", screen(a, 2))).toBe(false);
	expect(screens.report("main", screen(a, 1))).toBe(false);
	expect(screens.current("main")?.contentRevision).toBe(2);
	expect(screens.current("other")).toBeUndefined();
	// A reload starts a new session at sequence 1; the old session closing late does not clear it.
	expect(screens.report("main", screen(b, 1))).toBe(true);
	expect(screens.current("main")?.sessionId).toBe(b);
	expect(
		screens.report("main", { closed: { sessionId: a, sequence: 3 } }),
	).toBe(false);
	expect(screens.current("main")?.sessionId).toBe(b);
	expect(
		screens.report("main", { closed: { sessionId: b, sequence: 2 } }),
	).toBe(true);
	expect(screens.current("main")).toBeUndefined();
	screens.report("main", screen(b, 3));
	now += SCREEN_PRESENCE_TTL_MS;
	expect(screens.current("main")?.sequence).toBe(3);
	now += 1;
	expect(screens.current("main")).toBeUndefined();
	// A report sweeps the entries that went stale, whatever conversation they were for.
	screens.report("gone", screen(a, 9));
	now += SCREEN_PRESENCE_TTL_MS + 1;
	screens.report("main", screen(b, 4));
	now -= SCREEN_PRESENCE_TTL_MS + 1;
	expect(screens.current("gone")).toBeUndefined();
});

test("a late observation cannot bring a closed session back after another tab opens", () => {
	const screens = createScreenPresence();
	const earlier = crypto.randomUUID();
	const later = crypto.randomUUID();
	screens.report("main", screen(earlier, 1));
	screens.report("main", screen(later, 1));
	expect(screens.current("main", earlier)?.sessionId).toBe(earlier);
	expect(screens.current("other", earlier)).toBeUndefined();
	expect(
		screens.report("main", { closed: { sessionId: earlier, sequence: 3 } }),
	).toBe(false);
	expect(screens.report("main", screen(earlier, 2))).toBe(false);
	expect(screens.current("main", earlier)).toBeUndefined();
	expect(screens.current("main", later)?.sessionId).toBe(later);
	expect(screens.current("main")?.sessionId).toBe(later);
});

test("only the reporting window refreshes the lifetime of its own observation", () => {
	let now = 0;
	const screens = createScreenPresence(() => now);
	const first = crypto.randomUUID(),
		second = crypto.randomUUID();
	screens.report("main", screen(first, 1));
	now += 30_000;
	screens.report("main", screen(second, 1));
	now += 60_001;
	expect(screens.current("main", first)).toBeUndefined();
	expect(screens.current("main", second)?.sequence).toBe(1);
	expect(screens.current("main")?.sessionId).toBe(second);
});

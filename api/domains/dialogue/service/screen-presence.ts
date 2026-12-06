import type { ScreenObservation, ScreenReport } from "../contracts";

/** A screen the Web stopped reporting is no longer known after this long (it resends every 30 seconds). */
export const SCREEN_PRESENCE_TTL_MS = 90_000;

type Latest = {
	sessionId: string;
	sequence: number;
	at: number;
	screen: ScreenObservation | null;
};

/**
 * The screen each conversation's Web shows now, as it last reported it: kept in memory only (a restart forgets it),
 * the newest report of a screen session wins, and a report goes stale when the Web stops sending.
 */
export function createScreenPresence(now: () => number = Date.now) {
	const latest = new Map<string, Latest>();
	const sessions = new Map<
		string,
		Map<string, { sequence: number; at: number }>
	>();
	return {
		/** Takes one report; false when it is older than the one held for the same screen session. */
		report(conversationId: string, report: ScreenReport): boolean {
			const { sessionId, sequence } =
				"screen" in report ? report.screen : report.closed;
			const at = now();
			for (const [id, entry] of latest)
				if (at - entry.at > SCREEN_PRESENCE_TTL_MS) latest.delete(id);
			for (const [id, seen] of sessions) {
				for (const [session, entry] of seen)
					if (at - entry.at > SCREEN_PRESENCE_TTL_MS) seen.delete(session);
				if (seen.size === 0) sessions.delete(id);
			}
			const seen =
				sessions.get(conversationId) ??
				new Map<string, { sequence: number; at: number }>();
			if ((seen.get(sessionId)?.sequence ?? 0) >= sequence) return false;
			seen.set(sessionId, { sequence, at });
			sessions.set(conversationId, seen);
			const held = latest.get(conversationId);
			// A closing screen session only clears what it showed itself (another tab may show one now).
			if ("closed" in report && held?.sessionId !== sessionId) return false;
			latest.set(conversationId, {
				sessionId,
				sequence,
				at,
				screen: "screen" in report ? report.screen : null,
			});
			return true;
		},
		/** The screen shown now; undefined when none is open or the last report went stale. */
		current(conversationId: string): ScreenObservation | undefined {
			const held = latest.get(conversationId);
			if (!held) return undefined;
			if (now() - held.at > SCREEN_PRESENCE_TTL_MS) {
				latest.delete(conversationId);
				return undefined;
			}
			return held.screen ?? undefined;
		},
	};
}
export type ScreenPresence = ReturnType<typeof createScreenPresence>;

/** The dialogue service's screen operations. */
export const screenPorts = (screens: ScreenPresence) => ({
	/** `PUT /api/conversations/:id/screen`: the screen the Web shows now (false: an older report, ignored). */
	reportScreen: (conversationId: string, report: ScreenReport) =>
		screens.report(conversationId, report),
	/** The screen the conversation's Web shows now, as it last reported it. */
	screenOf: (conversationId: string) => screens.current(conversationId),
});

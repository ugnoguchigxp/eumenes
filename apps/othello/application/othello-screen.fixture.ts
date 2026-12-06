import { expect } from "bun:test";
import type { harness } from "../../../api/application/toolchain/toolchain.fixture";

export const revisionId = "artifact:othello.board@2";
export const base =
	"/api/toolchain-artifacts/" + encodeURIComponent(revisionId);

export const observation = (contentRevision = 0) => ({
	artifactRevisionId: revisionId,
	sessionId: crypto.randomUUID(),
	sequence: 1,
	observedAt: new Date().toISOString(),
	phase: "ready" as const,
	contentRevision,
});

export function showScreen(
	h: Awaited<ReturnType<typeof harness>>,
	revision = 0,
) {
	const screen = observation(revision);
	expect(h.dialogue.reportScreen("main", { screen })).toBe(true);
	return screen;
}

/** A move event of the Othello screen, as the Web sends it (with the conversation the screen is open in, if any). */
export function screenMove(
	h: Awaited<ReturnType<typeof harness>>,
	input: Record<string, string>,
	extra: Record<string, unknown> = {},
) {
	return screenAction(h, "move", input, extra);
}

/** An action event of the Othello screen (`move`, `start`, `retry-opponent`), as the Web sends it. */
export async function screenAction(
	h: Awaited<ReturnType<typeof harness>>,
	actionId: string,
	input: Record<string, string>,
	extra: Record<string, unknown> = {},
) {
	const registration = await (await h.request(base)).json();
	const event = {
		version: 1,
		eventId: crypto.randomUUID(),
		eventCreatedAt: new Date().toISOString(),
		eventExpiresAt: new Date(Date.now() + 60000).toISOString(),
		artifactId: "othello-fixture",
		artifactRevisionId: revisionId,
		scopeRef: registration.scopeRef,
		source: "othello",
		sourceRevision: 0,
		actionId,
		input,
		...extra,
	};
	const send = async () =>
		(await (await h.request("/api/toolchain-actions", event)).json()) as {
			status: string;
		};
	return { event, send };
}

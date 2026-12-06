import type { TerminalSize } from "../../../infrastructure/pty";
import type { HookPayload } from "./hooks";
import type { SteerHookMessage, SteerHookReply } from "./steer-hook";
import type { Inflight, Session } from "./types";

export const TERMINAL_HOST_SOCKET = "EUMENES_DEV_TERMINALS_SOCKET";
export const TERMINAL_HOST_PATH = "/terminal-host";

/** What a new API needs to continue a session. The terminal and its streams stay at the host. */
export type SessionSnapshot = Pick<
	Session,
	| "id"
	| "title"
	| "owner"
	| "mode"
	| "cwd"
	| "run"
	| "size"
	| "status"
	| "startedAt"
	| "startedAtMs"
	| "exitCode"
	| "endedAt"
	| "activity"
	| "claudeSessionId"
	| "hookSessionId"
	| "resumed"
	| "sessionStarted"
	| "steerSupported"
	| "promptChecked"
	| "lastHookAtMs"
	| "lastInputAtMs"
	| "lastUsedAtMs"
	| "manualInputSeen"
	| "inflight"
	| "manualFlight"
	| "conversationId"
	| "transcriptPath"
	| "transcriptOffset"
	| "lastInterruptedAttemptId"
	| "closing"
	| "stopping"
>;

export type TerminalHostEvent = { seq: number; id: string; run: number } & (
	| { kind: "hook"; payload: HookPayload }
	| { kind: "steer"; message: SteerHookMessage }
	| { kind: "exit"; code: number | null }
);

export type TerminalHostInput =
	| { kind: "write"; data: string }
	| { kind: "paste"; data: string; attempt: Inflight; delayMs: number }
	| { kind: "resize"; size: TerminalSize }
	| { kind: "stop"; signal?: "SIGTERM" | "SIGKILL" };

export function terminalHostClient(socket: string) {
	async function request<T>(
		path: string,
		body?: unknown,
		signal?: AbortSignal,
	) {
		const response = await fetch(
			`http://localhost${TERMINAL_HOST_PATH}${path}`,
			{
				unix: socket,
				signal: signal ?? AbortSignal.timeout(3000),
				...(body === undefined
					? {}
					: {
							method: "POST",
							body: JSON.stringify(body),
							headers: { "content-type": "application/json" },
						}),
			},
		);
		if (!response.ok) {
			const reason = await response.text();
			throw new Error(
				/^terminal_[a-z_]+$/.test(reason) ? reason : "terminal_unavailable",
			);
		}
		return (response.status === 204 ? undefined : await response.json()) as T;
	}
	return {
		list: () =>
			request<{
				sessions: SessionSnapshot[];
				sent: number;
				checkpointed: boolean;
			}>("/state"),
		preserving: () => request<boolean>("/preserving"),
		start: (session: SessionSnapshot, prompt?: string) =>
			request<{ steerSupported: boolean } | undefined>("/start", {
				session,
				prompt,
			}),
		input: (id: string, run: number, input: TerminalHostInput) =>
			request<void>("/input", { id, run, input }),
		events: (wait?: AbortSignal) =>
			request<TerminalHostEvent[]>(
				wait ? "/events?wait=1" : "/events",
				undefined,
				wait && AbortSignal.any([wait, AbortSignal.timeout(3000)]),
			),
		ack: (seq: number, session?: SessionSnapshot, steer?: SteerHookReply) =>
			request<void>("/ack", { seq, session, steer }),
		checkpoint: (sessions: SessionSnapshot[], sent: number) =>
			request<void>("/checkpoint", { sessions, sent }),
		async output(id: string, run: number, signal: AbortSignal) {
			const response = await fetch(
				`http://localhost${TERMINAL_HOST_PATH}/output/${id}/${run}`,
				{
					unix: socket,
					signal,
				},
			);
			if (!response.ok) throw new Error(await response.text());
			return response;
		},
	};
}

export type TerminalHostClient = ReturnType<typeof terminalHostClient>;

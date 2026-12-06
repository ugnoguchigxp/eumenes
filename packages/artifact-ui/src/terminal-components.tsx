import {
	Button,
	TerminalWorkspace,
	type TerminalOutput,
	type TerminalSize,
} from "@eumenes/design-system";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAction } from "./action";
import type { ArtifactRequest } from "./contracts";
import { useArtifactRuntime } from "./runtime";

export type TerminalSessionResource = {
	id: string;
	title: string;
	/** Whose session this is, shown small above the screen (a Kanban task); absent for direct ones. */
	heading?: string;
	status: "running" | "exited";
	/** Advances on every (re)start; a new run gets a fresh connection and screen. */
	run: number;
	statusMessage?: string;
	restartable?: boolean;
	/** Only shows a run (a work handed to Claude Code): no typing, no restart. */
	readOnly?: boolean;
};
export type TerminalsResource = {
	kind: "terminal-workspace";
	revision: number;
	available: boolean;
	unavailableMessage?: string;
	startingLabel?: string;
	startNeeded?: boolean;
	sessions: TerminalSessionResource[];
	/** Commands waiting for the person to execute or cancel them. */
	approvals?: Array<{
		id: string;
		task: string;
		command: string;
		digest: string;
	}>;
};
/** One live PTY session as the host connects it; credentials stay with the host. */
export type TerminalConnection = {
	output: TerminalOutput;
	input(data: string): void;
	resize(size: TerminalSize): void;
};

type FailedAction =
	| { kind: "start"; message: string }
	| { kind: "restart"; key: string; message: string }
	| { kind: "approval"; id: string; message: string };

/** Opens straight into a session: when the source has none, one starts as the view appears. */
export function TerminalWorkspaceView({
	request,
}: {
	request: ArtifactRequest;
}) {
	const action = useAction(request);
	const runtime = useArtifactRuntime();
	const resource = action.resource as TerminalsResource;
	const open = runtime.openTerminal;
	const autoStarted = useRef(false);
	const sendRef = useRef(action.sendReceipt);
	useEffect(() => {
		sendRef.current = action.sendReceipt;
	});
	const [failed, setFailed] = useState<FailedAction | null>(null);
	const startNow =
		!!open &&
		resource.available &&
		(resource.startNeeded ?? resource.sessions.length === 0);
	const startSession = useCallback(async () => {
		setFailed(null);
		const receipt = await sendRef.current("terminal-start", {});
		setFailed(
			receipt.status === "accepted"
				? null
				: { kind: "start", message: receipt.message },
		);
	}, []);
	useEffect(() => {
		// Re-armed once a session is there, so a screen left open starts one again when the
		// backend loses its sessions (a restart): it no longer waits on "starting" forever.
		if (!startNow) {
			autoStarted.current = false;
			return;
		}
		if (autoStarted.current) return;
		autoStarted.current = true;
		void sendRef.current("terminal-start", {}).then((receipt) => {
			setFailed(
				receipt.status === "accepted"
					? null
					: { kind: "start", message: receipt.message },
			);
		});
	}, [startNow]);
	async function restartSession(id: string, key: string) {
		setFailed(null);
		const receipt = await sendRef.current("terminal-restart", { id });
		if (receipt.status !== "accepted")
			setFailed({ kind: "restart", key, message: receipt.message });
	}
	async function respondApproval(
		eventAction: "shell-approve" | "shell-cancel",
		approval: { id: string; digest: string },
	) {
		setFailed(null);
		const receipt = await sendRef.current(eventAction, {
			id: approval.id,
			digest: approval.digest,
		});
		if (receipt.status !== "accepted")
			setFailed({
				kind: "approval",
				id: approval.id,
				message: receipt.message,
			});
	}
	// One connection per session run; a new run (restart) gets a new one and a fresh screen.
	const keys = resource.sessions.map((s) => `${s.id}:${s.run}`).join(" ");
	const connections = useMemo(() => {
		const next = new Map<string, TerminalConnection>();
		if (!open || !keys) return next;
		for (const key of keys.split(" "))
			next.set(key, open(action.source, key.slice(0, key.indexOf(":"))));
		return next;
	}, [open, action.source, keys]);
	const activeError =
		failed?.kind === "start"
			? startNow && !action.pending
				? failed.message
				: undefined
			: failed?.kind === "restart"
				? resource.sessions.some(
						(s) => `${s.id}:${s.run}` === failed.key && s.status === "exited",
					)
					? failed.message
					: undefined
				: failed?.kind === "approval"
					? (resource.approvals ?? []).some((a) => a.id === failed.id)
						? failed.message
						: undefined
					: undefined;
	const message = !open
		? (resource.unavailableMessage ??
			"この画面では Claude Code を利用できません。")
		: !resource.available
			? (resource.unavailableMessage ??
				"Claude Code が見つかりません。サーバーの PATH に claude を用意してください。")
			: activeError;
	const canRetryStart =
		!!open &&
		resource.available &&
		startNow &&
		failed?.kind === "start" &&
		!action.pending;
	return (
		<>
			{(resource.approvals ?? []).map((approval) => (
				<div key={approval.id}>
					<p>{approval.task}</p>
					<pre>{approval.command}</pre>
					<Button
						type="button"
						onClick={() => {
							void respondApproval("shell-approve", approval);
						}}
					>
						実行
					</Button>
					<Button
						type="button"
						variant="secondary"
						onClick={() => {
							void respondApproval("shell-cancel", approval);
						}}
					>
						取消
					</Button>
				</div>
			))}
			<TerminalWorkspace
				title={request.title}
				message={message}
				onRetry={
					canRetryStart
						? () => {
								void startSession();
							}
						: undefined
				}
				emptyLabel={resource.startingLabel ?? "Claude Code を起動しています…"}
				panes={resource.sessions.flatMap((session) => {
					const key = `${session.id}:${session.run}`;
					const connection = connections.get(key);
					if (!connection) return [];
					return [
						{
							id: key,
							title: session.title,
							heading: session.heading,
							status: session.status,
							statusMessage: session.statusMessage,
							output: connection.output,
							onInput: session.readOnly ? undefined : connection.input,
							onResize: connection.resize,
							onRestart:
								session.readOnly || session.restartable === false
									? undefined
									: () => {
											void restartSession(session.id, key);
										},
						},
					];
				})}
			/>
		</>
	);
}

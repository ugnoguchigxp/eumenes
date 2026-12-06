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
	requestQueue?: TerminalRequestQueue;
	requestQueueUnavailable?: boolean;
	/** Commands waiting for the person to execute or cancel them. */
	approvals?: Array<{
		id: string;
		task: string;
		command: string;
		digest: string;
	}>;
};

type TerminalRequestQueue = {
	target?: { id: string; task: string };
	requests: Array<{
		id: string;
		task: string;
		text: string;
		createdAt: string;
		selectable: boolean;
		status: keyof typeof queueStatusLabels;
	}>;
};

const queueStatusLabels = {
	queued: "送信待ち",
	steer_waiting: "追加待ち",
	steer_sending: "引き渡し確認中",
	steer_handed_over: "進行中の作業へ引き渡し済み",
	steer_missed: "追加先の作業が終了したため通常の依頼へ戻しました",
	steer_unknown: "引き渡しを確認できませんでした",
};
const queueClock = new Intl.DateTimeFormat("ja-JP", {
	hour: "2-digit",
	minute: "2-digit",
	second: "2-digit",
});
/** One live PTY session as the host connects it; credentials stay with the host. */
export type TerminalConnection = {
	output: TerminalOutput;
	input(data: string): void;
	resize(size: TerminalSize): void;
};

function TerminalRequestList({
	queue,
	unavailable,
	pending,
	onSteer,
}: {
	queue?: TerminalRequestQueue;
	unavailable?: boolean;
	pending: boolean;
	onSteer: (id: string, targetId: string) => Promise<string | null>;
}) {
	const [error, setError] = useState<string | null>(null);
	if (!queue?.requests.length && !unavailable) return null;
	const target = queue?.target;
	return (
		<section
			className="aui-terminal-request-queue"
			aria-label="Claude Code の依頼一覧"
		>
			<h3>依頼一覧</h3>
			{unavailable && <output>依頼一覧を取得できませんでした。</output>}
			{target && queue?.requests.some((row) => row.selectable) && (
				<p>追加先　{target.task}</p>
			)}
			{error && <p role="alert">{error}</p>}
			<ul>
				{queue?.requests.map((row) => (
					<li key={row.id}>
						<details>
							<summary>
								{row.task}{" "}
								<time dateTime={row.createdAt}>
									{queueClock.format(new Date(row.createdAt))}
								</time>
							</summary>
							<p className="aui-terminal-request-text">{row.text}</p>
						</details>
						<span>{queueStatusLabels[row.status]}</span>
						{target && row.selectable && (
							<Button
								type="button"
								size="sm"
								variant="outline"
								disabled={pending}
								onClick={() => {
									setError(null);
									void onSteer(row.id, target.id).then(setError);
								}}
							>
								進行中の作業に追加
							</Button>
						)}
					</li>
				))}
			</ul>
		</section>
	);
}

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
			<TerminalRequestList
				queue={resource.requestQueue}
				unavailable={resource.requestQueueUnavailable}
				pending={action.pending}
				onSteer={async (id, targetId) => {
					const result = await sendRef.current("terminal-steer", {
						id,
						targetId,
					});
					return result.status === "accepted" ? null : result.message;
				}}
			/>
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

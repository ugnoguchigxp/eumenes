import type { Receipt, TerminalsResource } from "@eumenes/artifact-ui";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useRef } from "react";
import { terminalSessionsViewSchema } from "../../../../api/domains/terminals/contracts";
import { ApiError } from "../../../../client";
import { queryRoots } from "../../queryKeys";
import type { WebArtifactAdapter } from "../toolchain-artifacts/registry";
import { createTerminalConnection } from "../toolchain-artifacts/terminal-connection";

const TERMINALS_ADAPTER_REF = "adapter:terminals@1";
/** Size of a new session until its pane measures itself. */
const INITIAL_SIZE = { cols: 120, rows: 32 };

const MESSAGES: Record<string, string> = {
	terminal_unavailable: "Claude Code が見つかりません。",
	terminal_limit_reached: "同時に開ける Claude Code の上限に達しました。",
	terminal_running: "この Claude Code はまだ実行中です。",
	terminal_not_found: "このセッションは既に終了しています。",
	terminal_workspace_busy:
		"Claude Code の作業フォルダーが使用中です。空いてから開き直してください。",
	terminal_workspace_releasing:
		"このセッションは終了処理中です。完了してからやり直してください。",
	terminal_workspace_unregistered: "作業フォルダーの設定が見つかりません。",
	terminal_steer_target_changed:
		"進行中の作業が変わりました。現在の作業を確認してください。",
	terminal_request_conflict:
		"この依頼の状態が変わりました。依頼一覧を確認してください。",
};
const rejected = (error: unknown): Receipt => ({
	status: "rejected",
	message:
		(error instanceof ApiError && MESSAGES[error.message]) ||
		"Claude Code を操作できませんでした。接続を確認してください。",
});
const accepted: Receipt = { status: "accepted", message: "" };

/**
 * The registered session list is read through the artifact source; PTY start, input, output and
 * close use the authenticated terminal API, so they never pass through the action ledger.
 */
export const terminalsWebAdapter: WebArtifactAdapter = {
	adapterRef: TERMINALS_ADAPTER_REF,
	useArtifact({
		client,
		artifact,
		artifactRevisionId,
		conversationId = "main",
		notify,
	}) {
		const source = artifact.sourceBindings[0]?.source ?? "terminals";
		const hasQueue = artifact.actionBindings.some(
			(binding) => binding.eventAction === "terminal-steer",
		);
		const sizes = useRef(new Map<string, { cols: number; rows: number }>());
		const lastSize = useRef<{ cols: number; rows: number } | null>(null);
		const list = useQuery({
			// Refreshed on backend change events, so sessions the conversation starts appear here.
			queryKey: [queryRoots.terminals, client.identity, artifactRevisionId],
			queryFn: async ({ signal }) => {
				const read = await client.toolchainArtifactSource(
					artifactRevisionId,
					source,
					undefined,
					signal,
				);
				return terminalSessionsViewSchema.parse(read.data);
			},
			retry: false,
		});
		const queue = useQuery({
			queryKey: [
				queryRoots.terminals,
				client.identity,
				artifactRevisionId,
				"queue",
				conversationId,
			],
			queryFn: ({ signal }) =>
				client.terminalRequestQueue(conversationId, signal),
			enabled: hasQueue,
			retry: false,
		});
		const { refetch } = list;
		const reload = useCallback(() => {
			void refetch();
		}, [refetch]);
		const openTerminal = useCallback(
			(_source: string, sessionId: string) =>
				createTerminalConnection(client, sessionId, {
					onEnded: reload,
					onResized: (size) => {
						lastSize.current = size;
						sizes.current.set(sessionId, size);
					},
					onInputFailed: () =>
						notify("入力を送信できませんでした。接続を確認してください。"),
				}),
			[client, reload, notify],
		);
		const data = list.data;
		const resource: TerminalsResource | undefined = data && {
			kind: "terminal-workspace",
			revision: data.revision,
			available: data.available,
			...(queue.data ? { requestQueue: queue.data } : {}),
			...(hasQueue && queue.isError && !queue.data
				? { requestQueueUnavailable: true }
				: {}),
			sessions: data.sessions.map((s) => ({
				id: s.id,
				title: s.title,
				status: s.status,
				run: s.run,
				...(s.status === "exited"
					? {
							statusMessage:
								s.statusMessage ??
								(s.exitCode === null || s.exitCode === undefined
									? "停止しました"
									: `終了コード ${s.exitCode}`),
						}
					: {}),
			})),
		};
		return {
			// A failed re-read keeps the screens that are already running.
			phase: data
				? { kind: "ready" }
				: list.isError
					? {
							kind: "error",
							message:
								"Claude Code の状態を取得できません。接続を確認してください。",
						}
					: { kind: "loading" },
			snapshot: resource ? { [source]: resource } : {},
			openTerminal,
			targetOf: () => undefined,
			async local(_binding, event) {
				const id = typeof event.values.id === "string" ? event.values.id : "";
				try {
					if (event.action === "terminal-start")
						await client.startTerminal(lastSize.current ?? INITIAL_SIZE);
					else if (event.action === "terminal-restart")
						await client.restartTerminal(
							id,
							sizes.current.get(id) ?? INITIAL_SIZE,
						);
					else if (event.action === "terminal-steer") {
						const targetId = event.values.targetId;
						if (typeof targetId !== "string")
							return {
								status: "rejected",
								message: "追加先の作業を確認してください。",
							};
						await client.reserveTerminalSteer(conversationId, id, targetId);
					} else
						return { status: "rejected", message: "この操作はできません。" };
					return accepted;
				} catch (error) {
					return rejected(error);
				} finally {
					if (event.action === "terminal-steer") await queue.refetch();
					else await refetch();
				}
			},
			settled: () => {},
			refresh: reload,
		};
	},
};

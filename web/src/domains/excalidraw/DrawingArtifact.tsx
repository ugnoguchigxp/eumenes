import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArtifactRenderer, type ArtifactRuntime } from "@eumenes/artifact-ui";
import type { EumenesClient } from "../../../../client";
import type { DrawingSession } from "../../../../api/domains/excalidraw/contracts";
import {
	capacityTimeoutMessage,
	capacityWaitingMessage,
	isDrawingFrameOf,
	isDrawingFrameState,
} from "@eumenes/design-system";
import { useDrawingPreviews } from "./useDrawingPreviews";
import { draftDrawingHash, drawingLocation } from "./location";
import { queryRoots } from "../../queryKeys";
import { useLiveDrawingScreen } from "./resource-screen";
import { LARM_CAPACITY_BUSY, useCapacityWait } from "../../hooks/capacity-wait";
const emptyReferences: Awaited<ReturnType<EumenesClient["drawingReferences"]>> =
	[];

function drawingStatusText(
	waiting: boolean,
	busy: boolean,
	shown: DrawingSession | null | undefined,
	latestOp: { state: string; errorCode?: string | null } | undefined,
) {
	if (waiting) return capacityWaitingMessage;
	if (busy) return "Excalidrawを準備中です。";
	if (shown?.state === "ready") return "利用可能です。";
	if (shown?.state === "idle")
		return "接続を解放しています。Excalidrawを開くと再接続します。";
	if (shown?.state === "failed")
		return "起動できませんでした。接続設定を確認して再度開いてください。";
	if (
		latestOp?.state === "failed" &&
		latestOp.errorCode === "larm_capacity_timeout"
	)
		return capacityTimeoutMessage;
	return "保存済みの図を開くか、新しい図を作成できます。";
}
function drawingShownUrl(
	busy: boolean,
	shown: DrawingSession | null | undefined,
	latestOp: { sessionId?: string | null; url?: string | null } | undefined,
	draftUrl: string,
) {
	if (busy) return undefined;
	if (!shown) return draftUrl;
	return (
		shown.url ??
		(shown.state === "idle" && latestOp?.sessionId === shown.id
			? (latestOp.url ?? undefined)
			: undefined)
	);
}

export function DrawingArtifact({
	client,
	definition,
}: {
	client: EumenesClient;
	definition: string;
}) {
	const [session, setSession] = useState<DrawingSession | null>(null),
		[error, setError] = useState("");
	const active = useRef<string | null>(null),
		events = useRef(new Set<string>()),
		adoptedOperation = useRef<string | null>(null);
	const root = useRef<HTMLDivElement>(null),
		ownedFrames = useRef(new Set<string>());
	const [browsing, setBrowsing] = useState(false);
	// The artifact opens on a new, unsaved drawing; LARM is reached only by its first save.
	const [draftUrl, setDraftUrl] = useState(
		() => `${window.location.origin}/${draftDrawingHash()}`,
	);
	const refs = useQuery({
		queryKey: [queryRoots.drawings, client.identity],
		queryFn: ({ signal }) => client.drawingReferences("main", signal),
	});
	const previews = useDrawingPreviews(
		client,
		refs.data ?? emptyReferences,
		browsing,
	);
	useEffect(() => {
		const receive = (e: MessageEvent) => {
			const frame = root.current?.querySelector("iframe");
			if (
				!frame ||
				e.source !== frame.contentWindow ||
				e.origin !== window.location.origin ||
				!isDrawingFrameState(e.data)
			)
				return;
			if (!isDrawingFrameOf(frame, e.data.referenceId)) return;
			if (e.data.sessionId) ownedFrames.current.add(e.data.sessionId);
		};
		const owned = ownedFrames.current;
		window.addEventListener("message", receive);
		return () => {
			window.removeEventListener("message", receive);
			for (const id of owned) void client.releaseDrawing(id).catch(() => {});
			owned.clear();
		};
	}, [client]);
	// LARM has no free memory: one timer starts the same drawing again; nothing else may.
	const { wait, waiting } = useCapacityWait();
	const refusal = useRef<string | null>(null);
	const status = useQuery({
		queryKey: ["drawing-session", session?.id],
		enabled: !!session,
		queryFn: async ({ signal }) => {
			const value = await client.drawingSession(session!.id, signal);
			if (value.state === "ready" || value.state === "idle") wait.reset();
			else if (
				value.state === "failed" &&
				value.errorCode === LARM_CAPACITY_BUSY &&
				value.referenceId &&
				refusal.current !== value.id
			) {
				refusal.current = value.id;
				const referenceId = value.referenceId;
				const next = wait.refuse(value.retryAfterMs ?? null, () => {
					openReference(referenceId, crypto.randomUUID()).catch(() =>
						setError("Excalidrawに接続できませんでした。"),
					);
				});
				if (next === "expired") setError(capacityTimeoutMessage);
			}
			return value;
		},
		refetchInterval: (q) => (q.state.data?.state === "starting" ? 500 : false),
	});

	useEffect(
		() => () => {
			if (active.current)
				void client.releaseDrawing(active.current).catch(() => {});
		},
		[client],
	);
	const ops = useQuery({
		queryKey: [queryRoots.drawingOperations, client.identity],
		queryFn: ({ signal }) => client.drawingOperations(signal),
		// Persisted operation status never ensures or renews a LARM lease.
		refetchInterval: 2000,
	});
	const latestOp = ops.data?.[0];
	const refresh = refs.refetch;
	const shown = status.data?.id === session?.id ? status.data : session;
	const revision = Math.max(
		refs.dataUpdatedAt,
		status.dataUpdatedAt,
		session?.lastOperation ?? 0,
	);
	const operationId = latestOp?.id,
		operationState = latestOp?.state,
		operationSession = latestOp?.sessionId,
		operationUrl = latestOp?.url;
	useEffect(() => {
		if (
			!operationId ||
			operationState !== "completed" ||
			adoptedOperation.current === operationId
		)
			return;
		adoptedOperation.current = operationId;
		let disposed = false;
		const prior = active.current;
		void (async () => {
			const incoming = operationSession
				? await client.drawingSession(operationSession)
				: null;
			// A conversation's new drawing is a draft link; it has no session until saved.
			const draft =
				!incoming && operationUrl
					? drawingLocation(new URL(operationUrl).hash)
					: null;
			if (draft?.kind === "new") setDraftUrl(operationUrl!);
			if (disposed) return;
			if (prior && prior !== incoming?.id)
				await client.releaseDrawing(prior).catch(() => {});
			if (disposed) return;
			active.current = incoming?.id ?? null;
			setSession(incoming);
			await refresh();
		})().catch(() => {
			if (!disposed) setError("編集画面の情報を取得できませんでした。");
		});
		return () => {
			disposed = true;
		};
	}, [
		operationId,
		operationState,
		operationSession,
		operationUrl,
		client,
		refresh,
		session?.id,
	]);

	const busy =
		waiting ||
		shown?.state === "starting" ||
		(!!latestOp &&
			["planning", "starting", "waiting_capacity"].includes(latestOp.state));
	/** Connects the editor to the saved drawing, replacing the one it was on. */
	const openReference = useCallback(
		async (referenceId: string, requestId: string) => {
			if (active.current) await client.releaseDrawing(active.current);
			const s = await client.openDrawing({ requestId, referenceId });
			active.current = s.id;
			setSession(s);
		},
		[client],
	);
	const referenceIds = useMemo(
		() => new Set(refs.data?.map((r) => r.id)),
		[refs.data],
	);
	useLiveDrawingScreen({
		referenceIds,
		shownReferenceId: shown?.referenceId ?? undefined,
		busy,
		open: async (referenceId) => {
			try {
				setError("");
				await openReference(referenceId, crypto.randomUUID());
				return true;
			} catch {
				setError("Excalidrawに接続できませんでした。");
				return false;
			}
		},
	});
	const statusText = drawingStatusText(waiting, busy, shown, latestOp);
	const shownUrl = drawingShownUrl(busy, shown, latestOp, draftUrl);
	const latestDispatch = useRef({
		revision,
		busy,
		refsData: refs.data,
		shownReferenceId: shown?.referenceId,
		refetch: refs.refetch,
		openReference,
	});
	useEffect(() => {
		latestDispatch.current = {
			revision,
			busy,
			refsData: refs.data,
			shownReferenceId: shown?.referenceId,
			refetch: refs.refetch,
			openReference,
		};
	});
	const dispatch = useCallback<ArtifactRuntime["dispatch"]>(
		async (e) => {
			const cur = latestDispatch.current;
			if (
				e.source === "drawings" &&
				e.action === "drawing-browse" &&
				typeof e.values.open === "boolean"
			) {
				setBrowsing(e.values.open);
				return { status: "accepted", message: "表示を更新しました" };
			}
			if (events.current.has(e.id))
				return { status: "duplicate", message: "実行済みです" };
			if (e.source !== "drawings" || e.revision !== cur.revision || cur.busy)
				return { status: "conflict", message: "画面を再表示してください" };
			if (
				![
					"drawing-new",
					"drawing-open",
					"drawing-refresh",
					"drawing-delete",
				].includes(e.action)
			)
				return { status: "rejected", message: "この操作は利用できません" };
			events.current.add(e.id);
			setError("");
			try {
				if (e.action === "drawing-refresh") await cur.refetch();
				else if (e.action === "drawing-delete") {
					const id = typeof e.values.id === "string" ? e.values.id : "";
					// The open drawing is never deleted underneath its editor.
					if (
						!cur.refsData?.some((r) => r.id === id) ||
						cur.shownReferenceId === id
					)
						throw new Error("図を確認できませんでした。");
					await client.deleteDrawing(id);
					await cur.refetch();
				} else if (e.action === "drawing-new") {
					if (active.current) await client.releaseDrawing(active.current);
					active.current = null;
					setSession(null);
					setDraftUrl(`${window.location.origin}/${draftDrawingHash()}`);
				} else {
					const refId = e.values.id;
					if (
						typeof refId !== "string" ||
						!cur.refsData?.some((r) => r.id === refId)
					)
						throw new Error("図を確認できませんでした。");
					await cur.openReference(refId, e.id);
				}
				return { status: "accepted", message: "操作を受け付けました" };
			} catch {
				setError(
					e.action === "drawing-delete"
						? "図を削除できませんでした。"
						: "Excalidrawに接続できませんでした。",
				);
				return { status: "rejected", message: "接続できませんでした" };
			}
		},
		[client],
	);
	const referencesList = refs.data ?? emptyReferences;
	const runtime = useMemo<ArtifactRuntime>(
		() => ({
			snapshot: {
				drawings: {
					kind: "drawing-workspace",
					revision,
					references: referencesList,
					previews,
					status: statusText,
					error,
					busy,
					url: shownUrl,
				},
			},
			dispatch,
		}),
		[
			revision,
			referencesList,
			previews,
			statusText,
			error,
			busy,
			shownUrl,
			dispatch,
		],
	);
	return (
		<div ref={root} className="drawing-artifact">
			<ArtifactRenderer definition={definition} runtime={runtime} />
		</div>
	);
}

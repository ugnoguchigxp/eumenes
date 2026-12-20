import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import "@eumenes/design-system/styles";
import "@eumenes/artifact-ui/styles";
import "../../../web/src/app.css";
import type { EumenesClient } from "../../../client";
import type { ArtifactCapture } from "../../../api/domains/conversation/contracts";
import type {
	ScreenReport,
	RunViewing,
} from "../../../api/domains/dialogue/contracts";
import type { ProjectScreenInput } from "../../../api/domains/projects/contracts";
import { useScreenReporter } from "../../../web/src/workspace/useScreenReporter";
import { ArtifactPanel } from "../../../web/src/components/domains/artifact/ArtifactPanel";
import { useArtifactWorkspace } from "../../../web/src/domains/artifact";
import { ToolchainArtifactHost } from "../../../web/src/domains/toolchain-artifacts/ToolchainArtifactHost";
import { createWebAdapterRegistry } from "../../../web/src/domains/toolchain-artifacts/registry";
import { useToolchainArtifacts } from "../../../web/src/domains/toolchain-artifacts/launcher";
import { useConversationArtifactOpens } from "../../../web/src/workspace/useConversationArtifactOpens";
import { useArtifactCapture } from "../../../web/src/workspace/useArtifactCapture";
import { useChatAttachments } from "../../../web/src/workspace/useChatAttachments";
import { ChatImagePreviews } from "../../../web/src/workspace/ChatAttachmentPreviews";
import { canSendChat, chatSend } from "../../../web/src/workspace/chat-send";
import type { WorkspaceState } from "../../../web/src/workspace/useWorkspace";
import { useSubmit } from "../../../web/src/domains/dialogue/hooks";
import { othelloWebAdapter } from "../../../apps/othello/web/toolchain-adapter";
import { chessWebAdapter } from "../../../apps/chess/web/toolchain-adapter";
import { dropDuelWebAdapter } from "../../../apps/drop-duel/web/toolchain-adapter";
import duel from "../../../apps/drop-duel/drop-duel.bundle.json";
import { timerWebAdapter } from "../../../web/src/domains/timers/toolchain-adapter";
import * as othello from "../../../apps/othello/domain/service/game";
import { chooseMove as othelloMove } from "../../../apps/othello/domain/service/ai";
import * as chess from "../../../apps/chess/domain/service/game";
import { chooseMove as chessMove } from "../../../apps/chess/domain/service/ai";
import disks from "../../../apps/othello/othello.bundle.json";
import pieces from "../../../apps/chess/chess.bundle.json";
import clock from "../../../api/domains/capabilities/bundles/timers.bundle.json";
import projects from "../../../api/domains/capabilities/bundles/projects.bundle.json";
import {
	projectsWebAdapter,
	projectDocumentsWebAdapter,
} from "../../../web/src/domains/projects";

const adapters = createWebAdapterRegistry([
	othelloWebAdapter,
	chessWebAdapter,
	timerWebAdapter,
	dropDuelWebAdapter,
	projectsWebAdapter,
	projectDocumentsWebAdapter,
]);
const entries = [
	disks.artifacts.at(-1)!,
	pieces.artifacts.at(-1)!,
	clock.artifacts.at(-1)!,
	duel.artifacts.at(-1)!,
	projects.artifacts.findLast((a) => a.id === "projects.workspace")!,
	projects.artifacts.findLast((a) => a.id === "projects.document")!,
].map((artifact) => ({
	artifact,
	title: artifact.title,
	artifactId: artifact.id,
	artifactRevisionId: `artifact:${artifact.id}@${artifact.revision}`,
	adapterRef: artifact.sourceBindings[0]!.adapterRef,
	...(artifact.id.startsWith("projects.")
		? { automaticCapture: false as const }
		: {}),
}));
const saved = new Map<string, string>();
const sent: string[][] = [];
const projectList = entries.find((e) => e.artifactId === "projects.workspace")!;
const projectReport = entries.find(
	(e) => e.artifactId === "projects.document",
)!;
const runs = [
	{
		id: "completed",
		status: "completed" as const,
		updatedAt: new Date(Date.now() + 1000).toISOString(),
		artifactOpenRevisionId: (["#projects", "#lost"].includes(location.hash)
			? projectList
			: entries[0]!
		).artifactRevisionId,
	},
];
const delay = Promise.withResolvers<void>();
const project = {
	id: crypto.randomUUID(),
	title: "期間解除の検査",
	purpose: "見落としを防ぐ",
	updatedAt: new Date().toISOString(),
};
const client = {
	identity: "capture-fixture",
	settings: async () => ({ revision: 1, general: {} }),
	reportScreen: async (_id: string, report: ScreenReport) => {
		if ("screen" in report && report.screen.focus)
			document.body.dataset.observed = JSON.stringify(report.screen);
		return { accepted: true };
	},
	projects: {
		screen: async ({ view }: ProjectScreenInput) => ({
			focus:
				view.kind === "document"
					? "report_ref"
					: view.kind === "workspace" && view.project?.id === project.id
						? "selected_ref"
						: view.kind === "workspace" && view.history
							? "history_ref"
							: "workspace_ref",
			contentRevision: 1,
		}),
		workspace: async () => ({
			projects: [project],
			active: [],
			folders: [],
			folderLinks: [],
			requirementsPending: [],
		}),
		detail: async () => {
			if (location.hash === "#lost") await delay.promise;
			return {
				project,
				requests: [],
				versions: [],
				reports: [],
				messages: [],
				available: { planner: false },
			};
		},
	},
	toolchainArtifacts: async () => entries,
	toolchainArtifact: async (id: string) => {
		if (location.hash === "#delay" && id === entries[0]!.artifactRevisionId)
			await delay.promise;
		return {
			...entries.find((e) => e.artifactRevisionId === id),
			digest: "fixture",
			scopeRef: "scope:main",
		};
	},
	toolchainArtifactSource: async (id: string) => ({
		revision: 5,
		data:
			id === projectReport.artifactRevisionId
				? {
						kind: "report",
						state: "current",
						title: "検査の報告",
						body: "解除後の全件表示は未確認",
					}
				: id === entries[3]!.artifactRevisionId
					? { kind: "drop-duel", revision: 5 }
					: id === entries[0]!.artifactRevisionId
						? othello.boardData(othello.newGame("black", othelloMove), 5)
						: chess.boardData(chess.newGame("white", chessMove), 5),
	}),
	imageInput: async () => {
		document.body.dataset.activated = String(
			navigator.userActivation.hasBeenActive,
		);
		console.info("initial-capture-ready");
		return {
			revision: 1,
			primary: { status: "supported", source: "codex-sdk" },
		};
	},
	uploadAttachment: async (
		_: string,
		id: string,
		file: File,
		capture: ArtifactCapture,
	) => {
		if (
			file.type !== "image/webp" ||
			("variantId" in capture && !capture.variantId) ||
			!file.size
		)
			throw new Error("invalid_capture");
		document.body.dataset.upload = URL.createObjectURL(file);
		saved.set(
			id,
			"panelKind" in capture ? capture.panelKind : capture.artifactRevisionId,
		);
		document.body.dataset.uploads = String(saved.size);
		return { id };
	},
	submit: async (input: { attachmentIds?: string[]; viewing?: RunViewing }) => {
		if (location.hash === "#lost") {
			const response = await fetch("/api/runs", {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify(input),
			});
			return response.json();
		}
		document.body.dataset.shown = JSON.stringify(input.viewing?.screen ?? null);
		sent.push((input.attachmentIds ?? []).map((id) => saved.get(id)!));
		document.body.dataset.sent = JSON.stringify(sent);
		return { id: crypto.randomUUID() };
	},
} as unknown as EumenesClient;
function FixtureMedia() {
	return (
		<div
			style={{
				display: "grid",
				gridTemplateColumns: "200px 200px",
				gap: 12,
				background: "white",
			}}
		>
			<canvas width="200" height="130" aria-label="キャンバス" />
			<img
				alt="図"
				width="200"
				height="130"
				src={
					"data:image/svg+xml," +
					encodeURIComponent(
						'<svg xmlns="http://www.w3.org/2000/svg" width="200" height="130"><rect width="200" height="130" fill="#e69713"/></svg>',
					)
				}
			/>
			<div data-scroll="" style={{ height: 130, overflow: "auto" }}>
				<div style={{ height: 130, background: "#cc1209" }} />
				<div style={{ height: 130, background: "#1133db" }} />
			</div>
			<iframe
				title="作図フレーム"
				style={{ width: 200, height: 130, border: 0 }}
				srcDoc={
					'<body style="background:#138940;margin:0"><canvas width="200" height="130"></canvas></body>'
				}
			/>
			<input
				aria-label="非公開欄"
				type="password"
				defaultValue="secret-fixture-only"
			/>
			<textarea aria-label="本文欄" defaultValue="開いたとき" />
			<select defaultValue="b">
				<option value="a">選択肢1</option>
				<option value="b">選択肢2</option>
			</select>
			<audio muted />
		</div>
	);
}
function Fixture() {
	const workspace = useArtifactWorkspace();
	const launcher = useToolchainArtifacts(client, workspace.open);
	useConversationArtifactOpens(runs, launcher.openById, () => {});
	const capture = useArtifactCapture(workspace, "main", launcher.entries);
	const attachments = useChatAttachments(client, "main", capture);
	const submit = useSubmit(client, "main");
	const readScreen = useScreenReporter(client, "main", workspace.active);
	const [draft, setDraft] = useState({ text: "", dictated: false });
	const send = chatSend(
		draft,
		setDraft,
		attachments,
		submit,
		false,
		() => {},
		() => ({ screen: readScreen() ?? null }),
	);
	return (
		<>
			<div
				style={{
					height: 720,
					width: "100%",
					display: "grid",
					background: "magenta",
				}}
			>
				<ArtifactPanel
					tabs={workspace.tabs}
					activeTabId={workspace.activeTabId}
					panelRef={workspace.panelRef}
					onSelect={workspace.select}
					onClose={workspace.close}
					renderOpenUI={() => <FixtureMedia />}
					renderToolchain={(tab, visible) => (
						<>
							<ToolchainArtifactHost
								client={client}
								adapters={adapters}
								artifactId={tab.id}
								artifactRevisionId={tab.artifactRevisionId}
								targetRef={tab.targetRef}
								visible={visible}
							/>
							<div style={{ height: 800 }} />
							<div style={{ background: "magenta", height: 60 }}>
								表示範囲外
							</div>
						</>
					)}
				/>
			</div>
			<form onSubmit={send}>
				<div style={{ background: "magenta" }}>会話欄</div>
				{entries.map((entry) => (
					<button
						type="button"
						key={entry.artifactId}
						onClick={() =>
							launcher.openEntry(
								entry,
								entry.artifactId === "projects.document"
									? "report-fixture"
									: undefined,
							)
						}
					>
						{entry.title}を開く
					</button>
				))}
				<button
					type="button"
					onClick={() =>
						workspace.open({
							kind: "openui",
							id: "media",
							title: "素材",
							definition: "fixture",
							keepMounted: true,
						})
					}
				>
					素材を開く
				</button>
				<button
					type="button"
					onClick={() =>
						workspace.open({
							kind: "markdown",
							id: "note",
							title: "文書",
							content: "# 表示中の文書",
						})
					}
				>
					文書を開く
				</button>
				<button type="button" onClick={() => delay.resolve()}>
					読込完了
				</button>
				<input
					aria-label="発言"
					value={draft.text}
					onChange={(e) => setDraft({ text: e.target.value, dictated: false })}
				/>
				<button
					disabled={
						!canSendChat(draft.text, attachments, false, submit.isPending)
					}
					type="submit"
				>
					送信
				</button>
				<ChatImagePreviews state={{ attachments, submit } as WorkspaceState} />
			</form>
		</>
	);
}
const cache = new QueryClient({
	defaultOptions: { queries: { retry: false } },
});
createRoot(document.getElementById("root")!).render(
	<StrictMode>
		<QueryClientProvider client={cache}>
			<Fixture />
		</QueryClientProvider>
	</StrictMode>,
);

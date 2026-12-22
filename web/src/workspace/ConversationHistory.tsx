/* eslint-disable jsx-a11y/no-noninteractive-tabindex, jsx-a11y/prefer-tag-over-role -- This labelled scroll region needs focus for keyboard history navigation. */
import { lazy, Suspense, useCallback, useMemo } from "react";
import type { EumenesClient } from "../../../client";
import type { Message } from "../../../api/domains/conversation/contracts";
import {
	isCompletedAnswerTimeout,
	isCompletedSpecialistFailure,
} from "../../../api/domains/dialogue/contracts";
import { ResourceChips } from "../domains/resources";
import { formatResourceUri } from "../../../api/domains/resources/contracts";
import { SCRATCH_RESOURCE_KIND } from "../../../api/domains/scratch/contracts";
import { ErrorBoundary } from "../components/ErrorBoundary";
import { LiveMessageList } from "./LiveMessageList";
import { ConversationFailures } from "./ConversationFailures";
import { RunDetails, RunFailure } from "./RunDetails";
import { ErrorReportButton, RUN_FAILURE_HEADING } from "./ErrorReportDialog";
import { AgendaActivity } from "../domains/dialogue";
import { PreparationActivity } from "../domains/projects/PreparationActivity";
import { ThinkingRow } from "./ThinkingRow";
import { LiveVoicePanel } from "../domains/live-voice";
import type { usePanelResources } from "./usePanelResources";
import type { WorkspaceState } from "./useWorkspace";
import { Button } from "../design-system";
import { HistoryTopics } from "./HistoryTopics";

const DebugDiagnostic = lazy(() =>
	import("./DebugDiagnostic").then(({ DebugDiagnostic }) => ({
		default: DebugDiagnostic,
	})),
);

/**
 * The scrolling history. The render callbacks keep their identity while their data is unchanged, so the rows of the list
 * are not drawn again for anything but a change of their own.
 */
export function ConversationHistory({
	client,
	state,
	resources,
	onInspectContext,
}: {
	client: EumenesClient;
	state: WorkspaceState;
	resources: ReturnType<typeof usePanelResources>;
	onInspectContext?(runId: string, trigger: HTMLButtonElement): void;
}) {
	const {
		activeRun,
		conversation,
		replay,
		edit,
		runs,
		settings,
		debugMode,
		debugDiagnostics,
		historyRef,
		contentRef,
		showLatest,
		followLatestIfPinned,
		onHistoryScroll,
	} = state;
	const { openResource } = resources;
	const awaitingVoiceInput =
		activeRun?.sourceKind === "voice" &&
		!activeRun.projectIntake &&
		!conversation.data?.messages.some(
			(message) => message.id === activeRun.inputMessageId,
		);
	const resourceData = resources.resources.data;
	const runList = runs.data;
	const development = runList?.findLast((run) => run.projectPreparation);
	const runsById = useMemo(
		() => new Map(runList?.map((run) => [run.id, run])),
		[runList],
	);
	const agentName = settings.data?.general.agentName;
	const { playingId, play, stop } = replay;
	const onOpenResource = useCallback(
		(uri: string) => void openResource(uri),
		[openResource],
	);
	const renderInsideMessage = useCallback(
		(message: Message) => {
			if (message.role !== "assistant" && message.role !== "user") return null;
			const run =
				message.role === "assistant" && message.runId
					? runsById.get(message.runId)
					: undefined;
			const answerRun = run?.answerMessageId === message.id ? run : undefined;
			return (
				<>
					<ResourceChips
						messageId={message.id}
						data={resourceData}
						onOpen={(uri, action) => void openResource(uri, action)}
						// A user's image is shown as the image itself; its other files and long paste are chips.
						exclude={
							new Set(
								(message.attachments ?? []).map((a) =>
									formatResourceUri(SCRATCH_RESOURCE_KIND, a.id),
								),
							)
						}
					/>
					{answerRun && isCompletedAnswerTimeout(answerRun) && (
						<ErrorReportButton
							load={(signal) => client.runErrorReport(answerRun.id, signal)}
							heading={RUN_FAILURE_HEADING}
							summary="回答の生成が時間切れになりました"
						/>
					)}
					{answerRun && isCompletedSpecialistFailure(answerRun) && (
						<ErrorReportButton
							load={(signal) => client.runErrorReport(answerRun.id, signal)}
							heading={RUN_FAILURE_HEADING}
							summary="担当が返事を作れませんでした"
						/>
					)}
					{onInspectContext && answerRun && (
						<Button
							type="button"
							variant="ghost"
							size="sm"
							onClick={(event) =>
								onInspectContext(answerRun.id, event.currentTarget)
							}
						>
							この返答の入力を見る
						</Button>
					)}
				</>
			);
		},
		[client, resourceData, openResource, onInspectContext, runsById],
	);
	const debugEntries =
		debugMode && !debugDiagnostics.isError
			? debugDiagnostics.data?.entries
			: undefined;
	const renderFollowingMessage = useCallback(
		(message: Message) => (
			<>
				<RunDetails
					client={client}
					message={message}
					runs={runList}
					agentName={agentName}
				/>
				{message.role === "user" &&
					debugEntries
						?.filter(
							(entry) =>
								runsById.get(entry.runId)?.inputMessageId === message.id,
						)
						.map((entry) => (
							<ErrorBoundary key={entry.id} label="実行診断">
								<Suspense fallback={null}>
									<DebugDiagnostic
										client={client}
										entry={entry}
										conversationId={message.conversationId}
									/>
								</Suspense>
							</ErrorBoundary>
						))}
			</>
		),
		[client, runList, runsById, agentName, debugEntries],
	);
	const renderHiddenMessage = useCallback(
		(message: Message) => (
			<RunFailure
				client={client}
				message={message}
				runs={runList}
				agentName={agentName}
			/>
		),
		[client, runList, agentName],
	);
	const onReplay = useCallback(
		(message: Pick<Message, "id" | "text" | "runId">) =>
			playingId === message.id
				? stop()
				: void play(message.id, message.text, message.runId),
		[playingId, play, stop],
	);
	return (
		<div
			className="chat-history"
			ref={historyRef}
			data-following-latest={!showLatest}
			role="region"
			tabIndex={0}
			aria-label="会話履歴"
			onScroll={(event) => onHistoryScroll(event.currentTarget)}
		>
			<div className="chat-history-content" ref={contentRef}>
				{settings.data?.historyTopicCuration?.conversationId === "main" && (
					<HistoryTopics client={client} conversationId="main" />
				)}
				{debugMode && (
					<p className="agency-thought">
						デバッグモード
						{debugDiagnostics.data?.omitted
							? ` · 診断を${debugDiagnostics.data.omitted}件省略`
							: ""}
					</p>
				)}
				<LiveMessageList
					client={client}
					activeRunId={activeRun?.id}
					awaitingInput={awaitingVoiceInput}
					announcement={activeRun?.announcement}
					followLatestIfPinned={followLatestIfPinned}
					historyRef={historyRef}
					followLatest={!showLatest}
					conversation={conversation.data}
					thoughts={state.thoughts.data}
					onOpenResource={onOpenResource}
					renderInsideMessage={renderInsideMessage}
					renderFollowingMessage={renderFollowingMessage}
					renderHiddenMessage={renderHiddenMessage}
					editableId={edit.editing ? undefined : edit.target?.message.id}
					editingId={edit.editing?.id}
					editedIds={edit.editedIds}
					onEdit={edit.start}
					agentName={agentName}
					replayingId={playingId}
					onReplay={onReplay}
				/>
				{!activeRun && <AgendaActivity agenda={state.agenda} />}
				{development && (
					<PreparationActivity client={client} intakeId={development.id} />
				)}
				{activeRun && !awaitingVoiceInput && (
					<ThinkingRow state={state} run={activeRun} />
				)}
				{state.live && (
					<LiveVoicePanel live={state.live} agentName={agentName} />
				)}
				<ConversationFailures state={state} />
			</div>
		</div>
	);
}

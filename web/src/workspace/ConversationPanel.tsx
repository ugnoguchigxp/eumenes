import { lazy, Suspense, useState } from "react";
import { effectiveBackground } from "../../../api/domains/settings/contracts";
import type { EumenesClient } from "../../../client";
import type { AudioStore } from "../domains/audio";
import { ConversationBackground } from "../components/ConversationBackground";
import { Subtitle } from "../components/domains/subtitle/Subtitle";
import { useAvatarBackdrop, useAvatarTheme } from "../domains/settings";
import { imageContentUrl } from "../media/use-image-library";
import { CloudImagePreview } from "../domains/image/CloudImagePreview";
import { AvatarBackdropPicker } from "./AvatarBackdropPicker";
import { ConversationComposer } from "./ConversationComposer";
import { ConversationHistory } from "./ConversationHistory";
import { ConversationStatusBar } from "./ConversationStatusBar";
import { useAnswerAvatarCue, useReplyEmotion } from "./useAnswerAvatarCue";
import { usePanelFileDrop } from "./usePanelFileDrop";
import type { usePanelResources } from "./usePanelResources";
import { ErrorBoundary } from "../components/ErrorBoundary";
import type { WorkspaceState } from "./useWorkspace";

const ScratchViewer = lazy(() =>
	import("./ScratchViewer").then(({ ScratchViewer }) => ({
		default: ScratchViewer,
	})),
);

export function ConversationPanel({
	client,
	store,
	state,
	resources,
	chatHidden = false,
	videoNotice,
	videoBusy,
	onInspectContext,
}: {
	client: EumenesClient;
	store: AudioStore;
	state: WorkspaceState;
	resources: ReturnType<typeof usePanelResources>;
	/** Background mode: the chat stays mounted but hidden, and the background takes input. */
	chatHidden?: boolean;
	videoNotice?: string;
	videoBusy: boolean;
	onInspectContext?(runId: string, trigger: HTMLButtonElement): void;
}) {
	const { panel, dragging } = usePanelFileDrop(state);
	const {
		replay,
		voice,
		phase,
		activeRun,
		settings,
		showLatest,
		scrollLatest,
	} = state;
	const subtitleText =
		replay.subtitle ?? (phase === "playing" ? voice.subtitle : null);
	const subtitles = settings.data?.general.subtitles;
	const backgroundKind = effectiveBackground(settings.data?.general.background);
	const avatar = backgroundKind !== "spatial";
	const messages = state.conversation.data?.messages;
	const reading = useReplyEmotion(
		messages,
		replay.avatarCue ?? voice.avatarCue ?? null,
	);
	const answerCue = useAnswerAvatarCue(
		messages,
		!avatar || !!reading || state.live.playing,
	);
	const avatarBackdrop = useAvatarBackdrop(client);
	const avatarTheme = useAvatarTheme(client);
	const [backdropPicking, setBackdropPicking] = useState(false);
	const backdrop = {
		url: avatarBackdrop.imageId
			? imageContentUrl(avatarBackdrop.imageId)
			: null,
		color: avatarBackdrop.color,
		busy: avatarBackdrop.busy,
		onPick: () => setBackdropPicking(true),
		onClear: () => void avatarBackdrop.select(null),
		onColor: avatarBackdrop.selectColor,
		onReset: () => void avatarBackdrop.reset(),
	};
	return (
		<section
			ref={panel}
			className="chat-panel"
			data-chat-hidden={chatHidden || undefined}
			aria-label="会話"
		>
			{dragging && (
				<div className="chat-drop-target" aria-live="polite">
					ファイルを追加
				</div>
			)}
			<ConversationBackground
				kind={backgroundKind}
				client={client}
				general={settings.data?.general}
				interactive={chatHidden}
				backdrop={backdrop}
				theme={{
					kind: avatarTheme.kind,
					ribbons: avatarTheme.ribbons,
					onKind: (kind) => void avatarTheme.selectKind(kind),
					onRibbons: (strength) => void avatarTheme.selectRibbons(strength),
					vision: avatarTheme.vision,
					onVision: (vision) => void avatarTheme.selectVision(vision),
					train: avatarTheme.train,
					onTrain: (next) => void avatarTheme.selectTrain(next),
					onTrainReset: () => void avatarTheme.resetTrain(),
					trainError: avatarTheme.error,
					submarine: avatarTheme.submarine,
					onSubmarine: (next) => void avatarTheme.selectSubmarine(next),
					onSubmarineReset: () => void avatarTheme.resetSubmarine(),
					submarineError: avatarTheme.error,
					aiLab: avatarTheme.aiLab,
					onAiLab: avatarTheme.selectAiLab,
					onAiLabReset: avatarTheme.resetAiLab,
					aiLabError: avatarTheme.error,
					flight: avatarTheme.flight,
					onFlight: avatarTheme.selectFlight,
					onFlightReset: avatarTheme.resetFlight,
					flightError: avatarTheme.error,
					walk: avatarTheme.walk,
					onWalk: (next) => void avatarTheme.selectWalk(next),
					onWalkReset: () => void avatarTheme.resetWalk(),
					walkError: avatarTheme.error,
				}}
				active={!!settings.data}
				cue={reading ?? answerCue}
				phase={
					phase === "playing"
						? "neutral"
						: activeRun
							? "thinking"
							: voice.active
								? "listening"
								: "neutral"
				}
			/>
			{avatar && (
				<AvatarBackdropPicker
					client={client}
					open={backdropPicking}
					selectedId={avatarBackdrop.imageId}
					onClose={() => setBackdropPicking(false)}
					onConfirm={(id) => void avatarBackdrop.select(id)}
				/>
			)}
			<ConversationStatusBar
				client={client}
				state={state}
				resourceNotice={resources.notice}
			/>
			{resources.openDeferred && (
				<button type="button" onClick={resources.openDeferred}>
					案件の資料を開く
				</button>
			)}
			<ConversationHistory
				client={client}
				state={state}
				resources={resources}
				onInspectContext={onInspectContext}
			/>
			{showLatest && (
				<button className="latest-button" type="button" onClick={scrollLatest}>
					最新の発言へ ↓
				</button>
			)}
			<ConversationComposer
				state={state}
				store={store}
				videoNotice={videoNotice}
				videoBusy={videoBusy}
			/>
			{resources.scratch.id && (
				<ErrorBoundary label="一時ファイル" onReset={resources.scratch.close}>
					<Suspense fallback={null}>
						<ScratchViewer
							client={client}
							id={resources.scratch.id}
							onClose={resources.scratch.close}
						/>
					</Suspense>
				</ErrorBoundary>
			)}
			{resources.cloudImage.id && (
				<CloudImagePreview
					id={resources.cloudImage.id}
					close={resources.cloudImage.close}
				/>
			)}
			{subtitles?.enabled && subtitleText && (
				<Subtitle
					text={subtitleText}
					style={subtitles.style}
					size={subtitles.size}
				/>
			)}
		</section>
	);
}

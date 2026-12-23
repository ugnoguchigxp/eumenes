import { LiveComposerControls } from "./LiveComposerControls";
import { ConversationMicrophoneButton } from "./MicrophoneButton";
import { canSendChat } from "./chat-send";
import { lazy, Suspense, useState } from "react";
import { ChatImageInput } from "./ChatImageInput";
import { ErrorBoundary } from "../components/ErrorBoundary";
import { useAudioLevel, useAudioStatus } from "../domains/audio";
import { Button, Spinner, Textarea } from "../design-system";
import { describeError } from "../errorMessages";
import type { StewardActivity } from "../../../api/domains/steward/contracts";
import { ErrorReportButton } from "./ErrorReportDialog";
import type { WorkspaceState } from "./useWorkspace";

const ChatAttachmentPreviews = lazy(() => import("./ChatAttachmentPreviews"));

const STEWARD_SLOT_LABELS: Record<StewardActivity["slots"][number], string> = {
	reflect: "記憶の反映",
	world: "世界の記録",
	maintenance: "記憶の整理",
	topics: "話題の整理",
	"memory-review": "記憶のまとめ",
	"world-review": "世界の主張の点検",
};

/**
 * The background memory keeper beside the answer path: lit while one of its steps runs, a red dot and a small
 * warning icon (the error report) while one of its steps is failing.
 */
function StewardNode({
	activity,
	loadReport,
}: {
	activity: StewardActivity | undefined;
	loadReport: (signal: AbortSignal) => Promise<{ text: string }>;
}) {
	const running = activity?.running ?? false;
	const errors = activity?.errors ?? [];
	const summary = errors.length
		? errors
				.map((e) => `${STEWARD_SLOT_LABELS[e.slot]}: ${describeError(e.code)}`)
				.join("、")
		: null;
	// The report stays mounted once a failure was seen, so a dialog being read survives the failure clearing.
	const [lastSummary, setLastSummary] = useState<string | null>(null);
	if (summary !== null && summary !== lastSummary) setLastSummary(summary);
	const title = [
		running
			? activity!.slots.map((slot) => STEWARD_SLOT_LABELS[slot]).join("・")
			: undefined,
		errors.length
			? `失敗: ${errors.map((e) => STEWARD_SLOT_LABELS[e.slot]).join("、")}`
			: undefined,
	]
		.filter(Boolean)
		.join("／");
	return (
		<div className="route-part">
			<span
				className={`route-node${running ? " active" : ""}${errors.length ? " failed" : ""}`}
				title={title || undefined}
			>
				<i aria-hidden="true" />
				メモリー整理
				{lastSummary !== null && (
					<ErrorReportButton
						load={loadReport}
						heading="メモリー整理に失敗しています"
						summary={lastSummary}
						trigger="icon"
						label="メモリー整理のエラーの詳細"
						hidden={errors.length === 0}
					/>
				)}
			</span>
		</div>
	);
}

function MicLevelMeter() {
	const level = useAudioLevel();
	return (
		<meter
			className="level"
			aria-label="マイク音量"
			min={0}
			max={100}
			value={Math.min(100, level * 800)}
		/>
	);
}

function ProjectReceiptControls({
	submit,
}: {
	submit: WorkspaceState["submit"];
}) {
	return submit.unknown ? (
		<>
			<output>受付結果が不明です。案件の履歴を確認してください。</output>
			<Button type="button" onClick={submit.recheck}>
				結果を再確認
			</Button>
			<Button
				type="button"
				disabled={submit.stopIntake.isPending}
				onClick={() => {
					if (submit.unknown) submit.stopIntake.mutate(submit.unknown);
				}}
			>
				送信を取り下げる
			</Button>
		</>
	) : submit.waiting ? (
		<Button
			type="button"
			disabled={submit.stopIntake.isPending}
			onClick={() => {
				if (submit.waiting) submit.stopIntake.mutate(submit.waiting);
			}}
		>
			受付を中止
		</Button>
	) : null;
}
export function ConversationComposer({
	state,
	videoNotice,
	videoBusy = false,
}: {
	state: WorkspaceState;
	videoNotice?: string;
	videoBusy?: boolean;
}) {
	const {
		voice,
		phase,
		activeRun,
		send,
		mute,
		draft,
		automaticInput,
		submit,
		editInput,
		edit,
		specialist,
	} = state;
	const editing = edit.editing;
	const live = state.live;
	const { addressee, addresseeStatus, session } = specialist;
	const isSpecialist = addressee.kind === "specialist";
	const agentLabel =
		addresseeStatus === "pending"
			? "確認中"
			: addresseeStatus === "error"
				? "未確認"
				: ((isSpecialist ? session?.agentLabel : undefined) ?? addressee.label);
	const { inputPhase } = useAudioStatus();
	const starting = voice.active && inputPhase === "starting";
	const route = [
		{
			id: "microphone",
			label: "マイク",
			active: voice.active && !starting && phase === "listening",
		},
		{
			id: "asr",
			label: live?.active ? "ASR: OFF" : "音声認識",
			active:
				!live?.active &&
				["capturing", "recognizing"].includes(voice.inputStatus),
		},
		{ id: "llm", label: "回答", active: !!activeRun },
		{
			id: "speech",
			label: live?.active ? "TTS: OFF" : "音声再生",
			active: !live?.active && phase === "playing",
		},
	];
	const { items, error, rejected, files } = state.attachments;
	const showAttachments =
		!editing &&
		!!(
			state.attachments.shot ||
			state.attachments.preparing ||
			items.length ||
			error ||
			rejected ||
			files.items.length ||
			files.error
		);

	return (
		<div className="chat-bottom">
			<div className="route-track" aria-label="回答の経路">
				{route.map((node, index) => (
					<div className="route-part" key={node.id}>
						{index > 0 && (
							<span className="route-arrow" aria-hidden="true">
								→
							</span>
						)}
						<span className={`route-node${node.active ? " active" : ""}`}>
							<i aria-hidden="true" />
							{node.label}
						</span>
					</div>
				))}
				<div className="route-side">
					<StewardNode
						activity={state.stewardActivity.data}
						loadReport={state.stewardErrorReport}
					/>
					<span
						className="route-node route-agent"
						data-specialist={isSpecialist || undefined}
						title={isSpecialist ? addressee.label : undefined}
					>
						担当 {agentLabel}
					</span>
				</div>
			</div>
			<output className="composer-status" aria-live="polite">
				{live?.active && (
					<small>
						音声会話中 ·{" "}
						{live.session?.muted
							? "マイク休止中"
							: live.playing
								? "Live再生中"
								: "Live接続中"}
					</small>
				)}
				{starting ? (
					<small>
						<Spinner size="xs" aria-hidden="true" />{" "}
						音声入力を準備中です。少しお待ちください。
					</small>
				) : voice.inputStatus === "capturing" ? (
					<small>聞き取り中です</small>
				) : (voice.inputHold === "delayed" ||
						voice.inputHold === "disconnected") &&
				  ["recognizing", "ready"].includes(voice.inputStatus) ? (
					<small>
						{voice.inputStatus === "recognizing"
							? "文字起こしを待っています。結果は自動送信せず、下書きに残します。"
							: "文字起こしを下書きに残しました。確認して送信してください。"}
					</small>
				) : voice.inputStatus === "recognizing" ? (
					<small>
						<Spinner size="xs" aria-hidden="true" /> 文字起こし中です
					</small>
				) : voice.inputStatus === "sending" ? (
					<small>
						<Spinner size="xs" aria-hidden="true" /> 送信中です
					</small>
				) : voice.inputStatus === "ready" ? (
					<small>
						{voice.active
							? "送信を待っています"
							: "文字起こしを下書きに残しました"}
					</small>
				) : voice.inputStatus === "sent" ? (
					<small className="flex gap-2">
						<span className="shrink-0">
							送信済みです{voice.active ? "。続けて話せます" : ""}
						</span>
						{voice.transcription && !voice.inputHold && (
							<span className="truncate">{voice.transcription.text}</span>
						)}
					</small>
				) : voice.active && inputPhase === "ready" && phase === "listening" ? (
					<small>話しかけてください</small>
				) : null}
			</output>
			{editing && (
				<div className="composer-edit">
					<span>
						直前の発言を編集中
						{editing.attachments?.length ? "（添付はそのまま送ります）" : ""}
					</span>
					<Button type="button" variant="ghost" size="sm" onClick={edit.stop}>
						やめる
					</Button>
					{edit.error && (
						<p className="composer-edit-error" role="alert">
							{edit.error}
						</p>
					)}
				</div>
			)}
			{videoNotice && <output className="chat-error">{videoNotice}</output>}
			<form
				className="chat-composer"
				onSubmit={videoBusy ? (event) => event.preventDefault() : send}
			>
				{showAttachments && (
					<ErrorBoundary label="添付プレビュー">
						<Suspense fallback={<output>添付を読み込んでいます</output>}>
							<ChatAttachmentPreviews state={state} />
						</Suspense>
					</ErrorBoundary>
				)}
				<Textarea
					aria-label="メッセージ"
					value={draft}
					onChange={(event) => editInput(event.target.value)}
					onKeyDown={(event) => {
						if ((event.metaKey || event.ctrlKey) && event.key === "Enter")
							event.currentTarget.form?.requestSubmit();
						else if (editing && event.key === "Escape") {
							event.preventDefault();
							edit.stop();
						} else if (
							!editing &&
							event.key === "ArrowUp" &&
							!draft &&
							edit.target
						) {
							event.preventDefault();
							edit.start();
						}
					}}
					placeholder={
						isSpecialist
							? `${addressee.label}へのメッセージを入力、または話しかけてください`
							: "メッセージを入力、または話しかけてください"
					}
					maxLength={4000}
					rows={3}
				/>
				<div className="composer-actions">
					{!editing && <ChatImageInput state={state} />}
					<div className="voice-controls">
						<ConversationMicrophoneButton state={state} videoBusy={videoBusy} />
						<Button
							type="button"
							variant={mute.muted ? "destructive" : "secondary"}
							size="icon"
							onClick={() => void mute.toggle()}
							disabled={live?.active || !mute.ready || mute.busy}
							aria-pressed={mute.muted}
							aria-label={mute.muted ? "ミュートを解除" : "ミュート"}
							title={
								mute.error ??
								(mute.muted
									? "読み上げをオフにしています"
									: "読み上げをオフにする")
							}
						>
							<svg
								width="20"
								height="20"
								viewBox="0 0 24 24"
								fill="none"
								stroke="currentColor"
								strokeWidth="1.8"
								strokeLinecap="round"
								strokeLinejoin="round"
								aria-hidden="true"
							>
								<path d="M11 5 6 9H3v6h3l5 4z" />
								{mute.muted ? (
									<path d="m16 9 5 6M21 9l-5 6" />
								) : (
									<path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" />
								)}
							</svg>
						</Button>
						<MicLevelMeter />
						{!editing && <LiveComposerControls state={state} />}
					</div>
					{!editing && (submit.waiting || submit.unknown) ? (
						<ProjectReceiptControls submit={submit} />
					) : editing ? (
						<Button
							type="submit"
							disabled={
								videoBusy ||
								!draft.trim() ||
								edit.pending ||
								(!!live?.active && live.session?.status !== "active")
							}
						>
							更新して送信
						</Button>
					) : (
						<Button
							type="submit"
							disabled={
								videoBusy ||
								!canSendChat(
									draft,
									state.attachments,
									automaticInput,
									submit.isPending,
								) ||
								(!!live?.active && live.session?.status !== "active")
							}
							aria-label="送信"
						>
							送信
						</Button>
					)}
				</div>
			</form>
			{live?.error && (
				<p className="chat-error" role="alert">
					{live.error}
				</p>
			)}
			{voice.notice && (
				<p className="chat-error" role="alert">
					{voice.notice}
				</p>
			)}
		</div>
	);
}

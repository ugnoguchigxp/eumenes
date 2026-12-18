import { Button } from "../design-system";
import type { WorkspaceState } from "./useWorkspace";

export function ConversationMicrophoneButton({
	state,
	videoBusy,
	compact = false,
}: {
	state: Pick<WorkspaceState, "voice" | "live" | "replay" | "phase" | "edit">;
	videoBusy: boolean;
	compact?: boolean;
}) {
	const { voice, live, replay, phase, edit } = state;
	const label = voice.active ? "マイクを停止" : "音声を開始";
	return (
		<Button
			type="button"
			variant={voice.active ? "destructive" : "secondary"}
			size={compact ? "icon" : undefined}
			className={compact ? "background-microphone-trigger" : undefined}
			onClick={() => {
				if (voice.active) {
					void voice.pause();
					return;
				}
				replay.stop();
				void voice.start();
			}}
			disabled={
				live?.active ||
				voice.checkingSession ||
				(!voice.active && (videoBusy || phase !== "idle" || !!edit.editing))
			}
			aria-label={compact ? "マイク" : label}
			aria-pressed={compact ? voice.active : undefined}
			title={compact ? label : undefined}
		>
			{compact ? <MicrophoneIcon active={voice.active} /> : label}
		</Button>
	);
}

export function LiveMicrophoneButton({
	live,
	compact = false,
}: {
	live: Pick<WorkspaceState["live"], "session" | "mute">;
	compact?: boolean;
}) {
	const muted = live.session?.muted ?? false;
	const label = muted ? "音声会話のマイクを再開" : "音声会話のマイクを休止";
	return (
		<Button
			type="button"
			size="icon"
			className={
				compact ? "background-microphone-trigger" : "composer-live-icon"
			}
			variant={compact ? "secondary" : "ghost"}
			onClick={() => void live.mute()}
			aria-label={compact ? "Live音声会話のマイク" : label}
			aria-pressed={compact ? !muted : undefined}
			title={compact ? label : undefined}
		>
			{compact ? (
				<MicrophoneIcon active={!muted} />
			) : (
				<svg
					width="16"
					height="16"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					strokeWidth="1.8"
					strokeLinecap="round"
					strokeLinejoin="round"
					aria-hidden="true"
				>
					<path d={muted ? "m8 5 11 7-11 7z" : "M8 5v14M16 5v14"} />
				</svg>
			)}
		</Button>
	);
}

function MicrophoneIcon({ active }: { active: boolean }) {
	return (
		<svg
			width="20"
			height="20"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="1.7"
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden="true"
		>
			{active ? (
				<>
					<rect x="9" y="2" width="6" height="13" rx="3" />
					<path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3" />
				</>
			) : (
				<path d="M3 3l18 18M9 9v3a3 3 0 0 0 5.1 2.1M9.4 3.5A3 3 0 0 1 15 5v5M5 10v2a7 7 0 0 0 12 4.9M19 10v2a7 7 0 0 1-.2 1.7M12 19v3" />
			)}
		</svg>
	);
}

import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { eventsClient } from "../../../../../client/events";
import type { VoiceDialogueClient } from "../../../../../client/voice-dialogue";
import { isCurrent, type VoiceMachine } from "./machine";

export type VoiceConnectionClient = VoiceDialogueClient &
	Partial<
		Pick<
			ReturnType<typeof eventsClient>,
			"changesState" | "subscribeChangesState"
		>
	>;

type Session = NonNullable<ReturnType<VoiceMachine["get"]>["session"]>;
type Status = "checking" | "inactive" | "unverified" | null;
const notices = {
	checking: "接続を確認しています。マイクは停止しています。",
	inactive:
		"音声セッションが終了しました。「音声を開始」を押すと再開できます。",
	unverified:
		"接続を確認できませんでした。「音声を開始」を押して再確認してください。",
};

export function useVoiceSessionConnection(
	client: VoiceConnectionClient,
	machine: VoiceMachine,
	suspendCapture: () => void,
) {
	const [status, setStatus] = useState<Status>(null);
	const statusRef = useRef<Status>(null);
	const pending = useRef<AbortController | null>(null);
	function update(next: Status) {
		statusRef.current = next;
		setStatus(next);
	}

	function clear() {
		pending.current?.abort();
		pending.current = null;
		update(null);
	}

	async function verify(session: Session): Promise<boolean | undefined> {
		pending.current?.abort();
		const controller = new AbortController();
		pending.current = controller;
		const current = () =>
			!controller.signal.aborted && isCurrent(machine.get(), session.token);
		update("checking");
		try {
			const active = await client.voiceSessionActive(
				session.id,
				session.generation,
				AbortSignal.any([controller.signal, AbortSignal.timeout(5_000)]),
			);
			if (!current()) return;
			if (!active)
				machine.dispatch({
					type: "session_inactive",
					sessionToken: session.token,
				});
			update(active ? null : "inactive");
			return active;
		} catch {
			if (current()) update("unverified");
		} finally {
			if (pending.current === controller) pending.current = null;
		}
	}

	function prepareStart(stop: (notifyServer: boolean) => Promise<void>) {
		if (statusRef.current === "checking") return false;
		const { phase, session } = machine.get();
		if (phase !== "active" || !session) return true;
		function useCurrentSession() {
			const current = machine.get().session;
			if (current?.token !== session?.token) return false;
			return current?.failed ? stop(!current.inactive).then(() => true) : true;
		}
		return !session.failed && statusRef.current === "unverified"
			? verify(session).then(
					(active) => active !== undefined && useCurrentSession(),
				)
			: useCurrentSession();
	}

	const connectionChanged = useEffectEvent(() => {
		const session = machine.get().session;
		if (!session || session.failed) return;
		const connection = client.changesState?.();
		if (connection === "connected") {
			suspendCapture();
			void verify(session);
		} else if (connection === "failed" || connection === "connecting") {
			pending.current?.abort();
			suspendCapture();
			update("checking");
		}
	});

	useEffect(() => {
		const unsubscribe = client.subscribeChangesState?.(() =>
			connectionChanged(),
		);
		return () => {
			unsubscribe?.();
			pending.current?.abort();
		};
	}, [client]);

	return {
		status,
		notice: status ? notices[status] : null,
		clear,
		prepareStart,
	};
}

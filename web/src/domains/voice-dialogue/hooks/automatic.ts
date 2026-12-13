import { useCallback, useEffect, useRef, useState } from "react";
import type { Run } from "../../../../../api/domains/dialogue/contracts";
import type { useReplay } from "./replay";
import type { RunSpeechSource } from "./run-speech-source";

/** Proactive utterances of the agency host: runless assistant messages with this id prefix. */
const AGENCY_MESSAGE_PREFIX = "agency:";
const isAgencyUtterance = (message: { id: string }) =>
	message.id.startsWith(AGENCY_MESSAGE_PREFIX);

type Pending = {
	id: string;
	text: string;
	runId: string | null;
	/** The claim's key (spec tts-single-lane §4.3). */
	sourceKey: string;
	stream?: RunSpeechSource;
	/** This screen already holds the claim; the speech waits for the block to clear. */
	claimed?: boolean;
};

/**
 * New adopted answers, the light messages sent before a task runs, and new agency utterances share
 * the existing player; live voice turns own
 * their chunks. Eumenes speaks as one (spec tts-single-lane §4.1–4.3): only the playback screen
 * reads, only the conversation agent or the specialist the conversation is switched to is read, and
 * each one is claimed on the backend first so no other screen reads it too.
 */
export function useAutomaticSpeech({
	runs,
	messages,
	enabled,
	player,
	ownsSpeech,
	blocked = false,
	screen,
	speaker,
}: {
	runs: Run[] | undefined;
	messages: Array<{ id: string; text: string }> | undefined;
	enabled: boolean | undefined;
	player: Pick<
		ReturnType<typeof useReplay>,
		"play" | "stopAutomatic" | "prepare" | "prepareStream" | "playStream"
	>;
	ownsSpeech: (utteranceId: string | null) => boolean;
	/** Wait until the shared voice controller finishes its existing answer. */
	blocked?: boolean;
	screen: {
		screenId: string;
		/** This screen is the one that plays sound. */
		playbackScreen: boolean;
		/** Claims the speech for this screen; false means another screen or nobody reads it. */
		claim: (sourceKey: string) => Promise<boolean>;
	};
	/** The conversation's specialist session; it speaks only while active (switched to). */
	speaker: { id: string; state: string } | null | undefined;
}) {
	const { playbackScreen: playback, claim, screenId } = screen;
	const speakerSession = speaker?.state === "active" ? speaker.id : null;
	const seen = useRef<Set<string> | null>(null);
	/** The light message (announcement) text already read or passed over, per run. It only grows. */
	const seenAnnouncements = useRef<Map<string, string> | null>(null);
	const seenUtterances = useRef<Set<string> | null>(null);
	const pending = useRef<Pending[]>([]);
	const liveSeen = useRef<Set<string> | null>(null);
	const streams = useRef(new Map<string, RunSpeechSource>());
	const [readyRevision, setReadyRevision] = useState(0);
	const epoch = useRef(0);
	const busy = useRef(false);
	const audible = !!enabled && playback;
	const latest = useRef({ audible, player, blocked, claim });
	useEffect(() => {
		latest.current = { audible, player, blocked, claim };
	}, [audible, player, blocked, claim]);
	const clearQueue = useCallback(() => {
		for (const source of streams.current.values()) source.stop();
		streams.current.clear();
		pending.current = [];
		epoch.current++;
		busy.current = false;
		latest.current.player.stopAutomatic();
	}, []);
	useEffect(() => {
		if (!runs || !messages || enabled === undefined) return;
		if (!seen.current) {
			// Opening a conversation never reads its existing history aloud.
			seen.current = new Set(
				runs.filter((run) => run.status === "completed").map((run) => run.id),
			);
			seenAnnouncements.current = new Map(
				runs.flatMap((run) =>
					run.announcement ? [[run.id, run.announcement] as const] : [],
				),
			);
			seenUtterances.current = new Set(
				messages.filter(isAgencyUtterance).map((message) => message.id),
			);
			liveSeen.current = new Set(runs.map((run) => run.id));
			return;
		}
		for (const run of runs) {
			if (
				["queued", "running"].includes(run.status) &&
				!liveSeen.current!.has(run.id)
			) {
				liveSeen.current!.add(run.id);
				if (
					audible &&
					!run.utteranceId &&
					!ownsSpeech(run.utteranceId) &&
					(!run.specialistSessionId ||
						run.specialistSessionId === speakerSession)
				) {
					seen.current.add(run.id);
					const mine = epoch.current;
					const source = player.prepareStream(run.id, screenId);
					streams.current.set(run.id, source);
					void source.ready.then((ready) => {
						if (!ready || mine !== epoch.current || !latest.current.audible) {
							source.stop();
							streams.current.delete(run.id);
							return;
						}
						pending.current.push({
							id: `run:${run.id}`,
							text: "",
							runId: run.id,
							sourceKey: `run:${run.id}:answer`,
							stream: source,
						});
						setReadyRevision((value) => value + 1);
					});
				}
			}
			// A light message is read as soon as it appears, while its task is still going; only the part
			// that is new since the last read is spoken. One that ended in failure is not read after the fact.
			const announcement = run.announcement;
			if (announcement) {
				const read = seenAnnouncements.current!.get(run.id) ?? "";
				if (announcement !== read) {
					seenAnnouncements.current!.set(run.id, announcement);
					const ended =
						run.status === "failed" ||
						run.status === "cancelled" ||
						run.status === "interrupted";
					if (
						!ended &&
						audible &&
						!ownsSpeech(run.utteranceId) &&
						!(
							run.specialistSessionId &&
							run.specialistSessionId !== speakerSession
						)
					) {
						const fresh = announcement.startsWith(read)
							? announcement.slice(read.length).replace(/^\n+/, "")
							: announcement;
						if (fresh.trim())
							pending.current.push({
								id: read
									? `announcement:${run.id}:${run.revision}:${read.length}`
									: `announcement:${run.id}:${run.revision}`,
								text: fresh,
								runId: run.id,
								sourceKey: read
									? `run:${run.id}:announcement:${run.revision}:${read.length}`
									: `run:${run.id}:announcement:${run.revision}`,
							});
					}
				}
			}
			if (run.status !== "completed" || seen.current.has(run.id)) continue;
			if (
				!audible ||
				ownsSpeech(run.utteranceId) ||
				(run.specialistSessionId && run.specialistSessionId !== speakerSession)
			) {
				seen.current.add(run.id);
				continue;
			}
			if (!run.answerMessageId) continue; // Its light message, if any, is read above.
			const message = messages.find(
				(message) => message.id === run.answerMessageId,
			);
			if (!message) continue; // The two queries can settle in either order.
			seen.current.add(run.id);
			if (!message.text.trim()) continue;
			// A run that ends with its light message as its answer has already read it.
			if (announcement && message.text.trim() === announcement.trim()) continue;
			pending.current.push({
				id: message.id,
				text: message.text,
				runId: run.id,
				sourceKey: `run:${run.id}:answer`,
			});
		}
		for (const message of messages) {
			if (
				!isAgencyUtterance(message) ||
				seenUtterances.current!.has(message.id)
			)
				continue;
			seenUtterances.current!.add(message.id);
			if (!audible || !message.text.trim()) continue;
			pending.current.push({
				id: message.id,
				text: message.text,
				runId: null,
				sourceKey: `message:${message.id}`,
			});
		}
		if (!audible) {
			clearQueue();
			return;
		}
		if (blocked || busy.current || !pending.current.length) return;
		busy.current = true;
		const mine = epoch.current;
		const current = () =>
			mine === epoch.current &&
			latest.current.audible &&
			!latest.current.blocked;
		void (async () => {
			try {
				while (current()) {
					const answer = pending.current.shift();
					if (!answer) break;
					if (answer.stream) {
						try {
							await latest.current.player.playStream(answer.stream);
						} finally {
							answer.stream.stop();
							streams.current.delete(answer.stream.runId);
						}
						continue;
					}
					const claimed =
						answer.claimed ||
						(await latest.current.claim(answer.sourceKey).catch(() => false));
					if (!claimed) continue;
					if (!current()) {
						// The claim cannot be taken twice: keep the speech for when the block clears.
						pending.current.unshift({ ...answer, claimed: true });
						break;
					}
					await latest.current.player.play(
						answer.id,
						answer.text,
						answer.runId,
						{ automatic: true },
					);
				}
			} finally {
				if (mine === epoch.current) busy.current = false;
			}
		})();
	}, [
		runs,
		messages,
		enabled,
		audible,
		player,
		ownsSpeech,
		blocked,
		speakerSession,
		screenId,
		readyRevision,
		clearQueue,
	]);
	useEffect(() => {
		const prepare = () => {
			if (latest.current.audible)
				void latest.current.player.prepare().catch(() => {});
		};
		document.addEventListener("pointerdown", prepare);
		document.addEventListener("keydown", prepare);
		return () => {
			document.removeEventListener("pointerdown", prepare);
			document.removeEventListener("keydown", prepare);
			clearQueue();
		};
	}, [clearQueue]);
	return clearQueue;
}

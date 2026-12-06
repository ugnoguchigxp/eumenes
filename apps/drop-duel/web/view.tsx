import { DropDuel, type DropDuelPhase } from "../components/DropDuel";
import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { useAction } from "@eumenes/artifact-ui";
import type { ArtifactRequest } from "@eumenes/artifact-ui/contracts";

/** The duel screen as the host reads it (`query:drop-duel.screen@1`): nothing is saved but the agent's name. */
export type DropDuelResource = {
	kind: "drop-duel";
	revision: number;
	agentName?: string;
	message?: string;
};

/** A phase as the flat string fields of a screen action (`schema:drop-duel-phase@1`). */
export function phaseValues(
	phase: DropDuelPhase,
): Record<string, string | boolean> {
	// Each count is cut to what `schema:drop-duel-phase@1` takes, so a record attack is still reported.
	const n = (v: number, max = 999) =>
		String(Math.min(max, Math.max(0, Math.round(v))));
	const base = { kind: phase.kind, game: n(phase.game) };
	switch (phase.kind) {
		case "start":
			return {
				...base,
				level: phase.level,
				winsUser: n(phase.wins.user, 9),
				winsAgent: n(phase.wins.agent, 9),
			};
		case "chain":
			return {
				...base,
				side: phase.by,
				chain: n(phase.chain, 19),
				sent: n(phase.sent),
				cancelled: n(phase.cancelled),
			};
		case "pinch":
			return {
				...base,
				side: phase.side,
				height: n(phase.height, 13),
				incoming: n(phase.incoming),
			};
		case "end":
			return {
				...base,
				winner: phase.winner,
				winsUser: n(phase.wins.user, 9),
				winsAgent: n(phase.wins.agent, 9),
				matchOver: phase.matchOver,
				scoreUser: n(phase.score.user, 999_999_999),
				scoreAgent: n(phase.score.agent, 999_999_999),
				maxChainUser: n(phase.maxChain.user, 19),
				maxChainAgent: n(phase.maxChain.agent, 19),
				seconds: n(phase.seconds, 99_999),
			};
	}
}

/**
 * Phases go to the host one at a time (a screen sends one action at a time). While one is on its way, a newer
 * moment of play replaces an older one still waiting; a game's start and end are always kept.
 */
export function queuePhase(waiting: DropDuelPhase[], phase: DropDuelPhase) {
	const kept = waiting.filter((p) => p.kind === "start" || p.kind === "end");
	return [...kept, phase];
}

export function DropDuelView({ request }: { request: ArtifactRequest }) {
	const action = useAction(request);
	const data = action.resource;
	const waiting = useRef<DropDuelPhase[]>([]);
	const sending = useRef(false);
	const send = useRef(action.sendReceipt);
	useLayoutEffect(() => {
		send.current = action.sendReceipt;
	});
	useEffect(
		() => () => {
			waiting.current = [];
		},
		[],
	);
	const report = useCallback((phase: DropDuelPhase) => {
		waiting.current = queuePhase(waiting.current, phase);
		if (sending.current) return;
		sending.current = true;
		void (async () => {
			try {
				for (;;) {
					const next = waiting.current.shift();
					if (!next) break;
					await send.current("drop-duel-phase", phaseValues(next));
				}
			} finally {
				sending.current = false;
			}
		})();
	}, []);
	if (data?.kind !== "drop-duel") return null;
	return (
		<DropDuel
			title={request.title}
			agentName={data.agentName}
			message={
				action.status === "rejected" ? action.message : data.message || ""
			}
			onPhase={report}
		/>
	);
}

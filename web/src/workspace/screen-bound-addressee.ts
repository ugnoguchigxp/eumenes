import type {
	Addressee,
	SpecialistSession,
} from "../../../api/domains/dialogue/contracts";
import type { ToolchainArtifactEntry } from "../../../client/toolchain-actions";

/**
 * Who listens when a screen-bound toolchain's screen decides (spec dedicated-agents-shared-memory-and-3d-agent
 * 2026-12-09 §4.4・§4.8): pure rules the workspace hook applies to its current tab, session and launcher entries.
 */
type Entries = readonly Pick<
	ToolchainArtifactEntry,
	"artifactRevisionId" | "screenBound" | "title" | "launcher"
>[];
/** The workspace tab as far as these rules look at it. */
type Tab =
	{ kind: string; id: string; artifactRevisionId?: string } | null | undefined;

/** Whether this artifact's screen decides who listens. */
export function screenBoundOf(
	entries: Entries,
	artifactRevisionId: string | undefined,
): boolean {
	return (
		!!artifactRevisionId &&
		!!entries.find((entry) => entry.artifactRevisionId === artifactRevisionId)
			?.screenBound
	);
}

/**
 * The addressee sent with a message. From a screen-bound screen once it is ready: that screen. Away from it, an
 * active screen-bound session waits and the main agent listens. Otherwise the active session, as before.
 */
export function addresseeOf(
	entries: Entries,
	tab: Tab,
	session: SpecialistSession | null | undefined,
	phaseOf: (tabId: string, artifactRevisionId: string) => string | undefined,
): Addressee {
	if (
		tab?.kind === "toolchain" &&
		tab.artifactRevisionId &&
		screenBoundOf(entries, tab.artifactRevisionId)
	) {
		if (phaseOf(tab.id, tab.artifactRevisionId) === "ready")
			return { screen: tab.artifactRevisionId };
	} else if (
		session?.state === "active" &&
		screenBoundOf(entries, session.artifactRevisionId)
	)
		return { sessionId: null, epoch: null };
	return session?.state === "active"
		? { sessionId: session.id, epoch: session.epoch }
		: { sessionId: null, epoch: null };
}

/** The addressee shown above the composer: on a screen-bound screen, the same agent at its work (`Eumenes（3Dモデリング）`). */
export function addresseeLabel(
	entries: Entries,
	tab: Tab,
	session: SpecialistSession | null | undefined,
	agentName: string | undefined,
) {
	const bound =
		tab?.kind === "toolchain"
			? entries.find(
					(entry) =>
						entry.screenBound &&
						entry.artifactRevisionId === tab.artifactRevisionId,
				)
			: undefined;
	if (bound) {
		const work =
			session?.artifactRevisionId === bound.artifactRevisionId
				? session.title
				: (bound.launcher?.label ?? bound.title);
		return {
			kind: "specialist" as const,
			label: `${agentName?.trim() || "Eumenes"}（${work}）`,
		};
	}
	const boundSession = screenBoundOf(entries, session?.artifactRevisionId);
	if (session?.state === "active" && !boundSession)
		return { kind: "specialist" as const, label: session.title };
	// A suspended session, or a screen-bound one whose screen is not shown, waits for its screen.
	const waiting =
		session?.state === "suspended" ||
		(session?.state === "active" && boundSession);
	return {
		kind: "normal" as const,
		label: "通常",
		suspended: waiting ? session!.title : null,
	};
}

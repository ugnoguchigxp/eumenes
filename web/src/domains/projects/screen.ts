import { useLayoutEffect, useRef, useState } from "react";
import type { EumenesClient } from "../../../../client";
import type { ProjectView } from "../../../../api/domains/projects/contracts";
import type { PublicScreenState } from "../toolchain-artifacts/screen-observation";

export type ReportProjectView = (state: PublicScreenState) => void;

/** The visible reader owns its opening. A remount never borrows an earlier ref, even for the same document. */
export function useProjectScreen(
	client: EumenesClient,
	conversationId: string,
	report: ReportProjectView | undefined,
	view: ProjectView | undefined | null,
	choice: string,
) {
	const [sessionId] = useState(() => crypto.randomUUID());
	const selection = useRef({
		choice,
		localSelection: Symbol(),
		key: "",
		generation: 0,
	});
	// Only the target and filter define a new selection. Pure list refreshes preserve the generation.
	const key =
		view?.kind === "workspace"
			? JSON.stringify([
					view.kind,
					view.project,
					view.folderId,
					view.query,
					view.history !== null,
				])
			: JSON.stringify(view ?? "loading");
	const observed = JSON.stringify(view);
	useLayoutEffect(() => {
		if (!report) return;
		const previous = selection.current;
		if (previous.key !== key || previous.choice !== choice)
			selection.current = {
				choice,
				localSelection:
					previous.choice === choice ? previous.localSelection : Symbol(),
				key,
				generation: previous.generation + 1,
			};
		const { generation, localSelection } = selection.current;
		if (!observed || observed === "null") {
			report({
				sessionId,
				localSelection,
				selection: observed ? "error" : "loading",
			});
			return;
		}
		const snapshot: ProjectView = JSON.parse(observed);
		const selected =
			snapshot.kind !== "workspace" ||
			!!snapshot.folderId ||
			!!snapshot.project;
		const controller = new AbortController();
		const { signal } = controller;
		let timer: ReturnType<typeof setTimeout>;
		report({ sessionId, localSelection, selection: "loading" });
		const refresh = async () => {
			try {
				const { focus, contentRevision } = await client.projects.screen(
					{ sessionId, conversationId, generation, view: snapshot },
					signal,
				);
				if (!signal.aborted)
					report({
						sessionId,
						localSelection,
						selection: selected ? "selected" : "none",
						focus,
						contentRevision,
					});
			} catch {
				if (!signal.aborted)
					report({ sessionId, localSelection, selection: "error" });
			}
			if (!signal.aborted) timer = setTimeout(refresh, 30_000);
		};
		void refresh();
		return () => {
			controller.abort();
			clearTimeout(timer);
		};
	}, [sessionId, choice, conversationId, client, report, key, observed]);
}

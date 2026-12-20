import { useEffect, useRef, useState } from "react";
import type { Run } from "../../../api/domains/dialogue/contracts";
import { artifactIdOf } from "../domains/toolchain-artifacts/launcher";

type OpenRun = Pick<
	Run,
	"id" | "status" | "updatedAt" | "artifactOpenRevisionId" | "projectOpen"
>;

/** Follow completed runs while this workspace is open. A reload does not reopen old tabs. */
export function useConversationArtifactOpens(
	runs: readonly OpenRun[] | undefined,
	openById: (artifactId: string, revisionId: string) => Promise<boolean>,
	notify: (message: string) => void,
	openProject?: (target: NonNullable<Run["projectOpen"]>) => void,
) {
	const [loadedAt] = useState(() => Date.now());
	const opened = useRef(new Set<string>());
	useEffect(() => {
		for (const run of runs ?? []) {
			const revisionId = run.artifactOpenRevisionId;
			if (
				(!revisionId && !run.projectOpen) ||
				run.status !== "completed" ||
				opened.current.has(run.id) ||
				!(Date.parse(run.updatedAt) >= loadedAt)
			)
				continue;
			opened.current.add(run.id);
			if (run.projectOpen) {
				openProject?.(run.projectOpen);
				continue;
			}
			if (!revisionId) continue;
			void openById(artifactIdOf(revisionId), revisionId).then((opened) => {
				if (!opened) notify("指定された画面を開けませんでした。");
			});
		}
	}, [loadedAt, notify, openById, openProject, runs]);
}

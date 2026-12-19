import { useCallback, useMemo } from "react";
import type { WebArtifactAdapter } from "../toolchain-artifacts/registry";
import { ProjectWorkspace } from "./workspace";

export const projectsWebAdapter: WebArtifactAdapter = {
	adapterRef: "adapter:projects@1",
	useArtifact({
		client,
		artifact,
		conversationId = "main",
		visible,
		openResource,
	}) {
		const source = artifact.sourceBindings[0]?.source ?? "projects";
		const render = useCallback(
			() =>
				visible && (
					<ProjectWorkspace
						key={conversationId}
						client={client}
						conversationId={conversationId}
						openResource={openResource}
					/>
				),
			[client, conversationId, visible, openResource],
		);
		return {
			phase: { kind: "ready" },
			snapshot: { [source]: { kind: "projects-workspace", revision: 1 } },
			hostViews: useMemo(() => ({ "projects-workspace": render }), [render]),
			local: async () => ({
				status: "rejected",
				message: "この操作は利用できません。",
			}),
			targetOf: () => undefined,
			settled: () => {},
			refresh: () => {},
		};
	},
};

export { projectDocumentsWebAdapter } from "./document";

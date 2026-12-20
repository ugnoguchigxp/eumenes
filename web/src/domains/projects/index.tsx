import { useAction } from "@eumenes/artifact-ui";
import { useCallback, useMemo, useState, type ComponentProps } from "react";
import { ApiError } from "../../../../client/transport";
import type { WebArtifactAdapter } from "../toolchain-artifacts/registry";
import { ProjectWorkspace, projectFocus } from "./workspace";
import type { PublicScreenState } from "../toolchain-artifacts/screen-observation";

const browseAction = "projects-browse-folder";

const browseErrors: Record<string, string> = {
	project_folder_browse_busy: "フォルダーを選ぶ画面はすでに開いています。",
	project_folder_browse_unsupported: "この環境ではパスを直接入力してください。",
	project_folder_invalid:
		"登録できる Git リポジトリのフォルダーを選んでください。",
};

function RegisteredProjectsWorkspace({
	source,
	browseRegistered,
	folderPath,
	changeFolderPath,
	...workspace
}: Omit<ComponentProps<typeof ProjectWorkspace>, "folderBrowser"> & {
	source: string;
	browseRegistered: boolean;
	folderPath: string;
	changeFolderPath(path: string): void;
}) {
	const action = useAction({ view: "projects-workspace", source });
	return (
		<ProjectWorkspace
			{...workspace}
			folderBrowser={
				browseRegistered
					? {
							path: folderPath,
							change: changeFolderPath,
							choose: () => void action.send(browseAction, {}),
							pending: action.pending,
							message: action.pending ? "" : action.message,
						}
					: undefined
			}
		/>
	);
}

export const projectsWebAdapter: WebArtifactAdapter = {
	adapterRef: "adapter:projects@1",
	focus: projectFocus,
	useArtifact({
		client,
		artifact,
		conversationId = "main",
		visible,
		openResource,
	}) {
		const source = artifact.sourceBindings[0]?.source ?? "projects";
		const browseRegistered = artifact.actionBindings.some(
			(binding) =>
				binding.eventAction === browseAction &&
				binding.source === source &&
				binding.effect === "local",
		);
		const [folderPath, setFolderPath] = useState("");
		const [screenState, reportView] = useState<PublicScreenState>({
			selection: "loading",
		});
		const render = useCallback(
			() =>
				visible && (
					<RegisteredProjectsWorkspace
						key={conversationId}
						client={client}
						reportView={reportView}
						conversationId={conversationId}
						openResource={openResource}
						source={source}
						folderPath={folderPath}
						changeFolderPath={setFolderPath}
						browseRegistered={browseRegistered}
					/>
				),
			[
				client,
				conversationId,
				visible,
				openResource,
				source,
				folderPath,
				browseRegistered,
			],
		);
		return {
			phase: { kind: "ready" },
			screenState,
			snapshot: { [source]: { kind: "projects-workspace", revision: 1 } },
			hostViews: useMemo(() => ({ "projects-workspace": render }), [render]),
			async local(binding, event) {
				if (
					binding.eventAction !== browseAction ||
					binding.source !== source ||
					event.source !== source ||
					event.action !== browseAction ||
					Object.keys(event.values).length
				)
					return { status: "rejected", message: "この操作は利用できません。" };
				try {
					const { path } = await client.projects.browseFolder();
					if (path !== null) setFolderPath(path);
					return { status: "accepted", message: "" };
				} catch (error) {
					const message =
						error instanceof ApiError ? browseErrors[error.message] : undefined;
					return {
						status: "rejected",
						message: message ?? "フォルダーを選ぶ画面を開けませんでした。",
					};
				}
			},
			targetOf: () => undefined,
			settled: () => {},
			refresh: () => {},
		};
	},
};

export { projectDocumentsWebAdapter } from "./document";

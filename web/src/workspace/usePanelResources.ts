import type { Run } from "../../../api/domains/dialogue/contracts";
import {
	PROJECT_DOCUMENT_KIND,
	projectDocumentTarget,
} from "../../../api/domains/projects/contracts";
import { formatResourceUri } from "../../../api/domains/resources/contracts";
import { useMemo, useState } from "react";
import { SCRATCH_ADAPTER_REF } from "../../../api/domains/scratch/contracts";
import { cloudImagePreviewAdapterRef } from "../../../api/domains/image/contracts";
import type { EumenesClient } from "../../../client";
import {
	MUSIC_PLAYLIST_ADAPTER_REF,
	musicPlaylistScreen,
} from "../domains/music/playlist-screen";
import {
	useConversationResources,
	useResourceNotice,
	useResourceOpener,
	type ResourceLauncher,
} from "../domains/resources";
import {
	DRAWING_ADAPTER_REF,
	drawingScreen,
} from "../domains/excalidraw/resource-screen";
import {
	prepareToolchainAdapter,
	toolchainWebAdapters,
} from "./toolchain-adapters";
import type { WorkspaceState } from "./useWorkspace";
import { useShownNotes } from "./useShownNotes";
import { useConversationArtifactOpens } from "./useConversationArtifactOpens";
import { prototypeScreenRef } from "../../../api/domains/prototype/contracts";
import { worksScreen } from "../domains/prototype/resource-screen";

const CONVERSATION_ID = "main";
const NO_VIEWER = () => {};

/**
 * How a resource reaches a screen: the registered artifact of its adapter, the playlist or drawing tab, or the
 * shared-file viewer.
 */
export function useWorkspaceLauncher(
	state: Pick<WorkspaceState, "toolchain" | "openPlaylist" | "openDrawing">,
	openScratch: (id: string) => void = NO_VIEWER,
	openCloudImage: (id: string) => void = NO_VIEWER,
): ResourceLauncher {
	const { openByAdapter } = state.toolchain;
	const { openPlaylist, openDrawing } = state;
	return useMemo<ResourceLauncher>(
		() => ({
			open: async (adapterRef, targetRef) => {
				if (adapterRef === prototypeScreenRef)
					return worksScreen.focus(targetRef);
				if (adapterRef === SCRATCH_ADAPTER_REF) {
					openScratch(targetRef);
					return true;
				}
				if (adapterRef === cloudImagePreviewAdapterRef) {
					openCloudImage(targetRef);
					return true;
				}
				if (adapterRef === MUSIC_PLAYLIST_ADAPTER_REF) {
					openPlaylist(targetRef);
					return true;
				}
				if (adapterRef === DRAWING_ADAPTER_REF) {
					openDrawing();
					return true;
				}
				if (!(await openByAdapter(adapterRef, targetRef))) return false;
				return (await prepareToolchainAdapter(adapterRef)) !== "unavailable";
			},
			screen: (adapterRef) =>
				adapterRef === MUSIC_PLAYLIST_ADAPTER_REF
					? musicPlaylistScreen
					: adapterRef === DRAWING_ADAPTER_REF
						? drawingScreen
						: toolchainWebAdapters.get(adapterRef),
		}),
		[openByAdapter, openPlaylist, openDrawing, openScratch, openCloudImage],
	);
}

/** The resources of the conversation, the way one is opened, and the notice shown when it cannot be. */
export function usePanelResources(
	client: EumenesClient,
	state: WorkspaceState,
) {
	const [scratchId, setScratchId] = useState<string | null>(null);
	const [cloudImageId, setCloudImageId] = useState<string | null>(null);
	const launcher = useWorkspaceLauncher(state, setScratchId, setCloudImageId);
	const notice = useResourceNotice();
	const openResource = useResourceOpener({
		client,
		launcher,
		notify: notice.show,
	});
	type Target = NonNullable<Run["projectOpen"]>;
	const [deferred, setDeferred] = useState<Target | null>(null);
	async function openProject(target: Target, manual = false) {
		const screen = state.currentViewing()?.screen;
		if (
			!manual &&
			(screen?.dirty ||
				state.draft ||
				screen?.sessionId !== target.sessionId ||
				screen?.focus !== target.focus)
		) {
			setDeferred(target);
			return;
		}
		setDeferred(null);
		if (
			target.kind === "plan" ||
			target.kind === "report" ||
			target.kind === "preparation"
		) {
			await openResource(
				formatResourceUri(
					PROJECT_DOCUMENT_KIND,
					projectDocumentTarget(target.kind, target.ref),
				),
			);
			return;
		}
		const adapter = "adapter:projects@1";
		if (
			!target.revisionId ||
			!(await state.toolchain.openById(
				"projects.workspace",
				target.revisionId,
			)) ||
			(await prepareToolchainAdapter(adapter)) === "unavailable" ||
			!(await launcher.screen(adapter)?.focus?.(target.ref))
		) {
			notice.show(
				"対象を表示できませんでした。プロジェクトの一覧を確認してください。",
			);
		}
	}
	useConversationArtifactOpens(
		state.runs.data,
		state.toolchain.openById,
		notice.show,
		(target) => void openProject(target),
	);
	const resources = useConversationResources(client, CONVERSATION_ID);
	useShownNotes(
		state.conversation.data?.messages,
		resources.data,
		openResource,
	);
	return {
		openDeferred: deferred ? () => void openProject(deferred, true) : undefined,
		resources,
		openResource,
		notice,
		/** The shared file open in the viewer, if any. */
		scratch: { id: scratchId, close: () => setScratchId(null) },
		cloudImage: { id: cloudImageId, close: () => setCloudImageId(null) },
	};
}

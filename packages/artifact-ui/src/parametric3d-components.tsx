import {
	Parametric3dWorkspace,
	type Parametric3dDownloads,
	type Parametric3dWorkspaceProps,
} from "@eumenes/design-system";
import { useAction } from "./action";
import type { ArtifactRequest } from "./contracts";
import { useArtifactRuntime } from "./runtime";

/** What the host supplies for the parametric 3D screen; operations come from dispatch. */
export type Parametric3dWorkspaceResource = Omit<
	Parametric3dWorkspaceProps,
	"preview" | "onSelect" | "onSave" | "onDelete" | "onRename" | "onReturn"
> & {
	kind: "parametric3d";
	revision: number;
	/** A specialist session is live, so the screen can hand the conversation back. */
	canReturn?: boolean;
};

const contentPath =
	/^\/api\/parametric3d\/(?:projects|works)\/[A-Za-z0-9-]{1,64}\/content\?format=(?:glb|stl|3mf|obj|step|png)$/;
/** Download URLs are supplied by the authorized host, never by the UI JSON. */
const safeDownloads = (
	downloads: Parametric3dDownloads | undefined,
): Parametric3dDownloads => {
	const safe: Parametric3dDownloads = {};
	for (const [format, url] of Object.entries(downloads ?? {}))
		if (url && contentPath.test(url))
			safe[format as keyof Parametric3dDownloads] = url;
	return safe;
};

export function Parametric3dWorkspaceView({
	request,
}: {
	request: ArtifactRequest;
}) {
	const action = useAction(request);
	const runtime = useArtifactRuntime();
	const resource = action.resource;
	if (resource?.kind !== "parametric3d") return null;
	const viewer = runtime.hostViews?.["parametric3d-viewer"];
	const shownId = resource.work?.workRef ?? resource.viewing?.id;
	const shownKind = resource.work ? "works" : "projects";
	return (
		<Parametric3dWorkspace
			available={resource.available}
			unavailableReason={resource.unavailableReason}
			work={
				resource.work
					? {
							...resource.work,
							downloads: safeDownloads(resource.work.downloads),
						}
					: null
			}
			viewing={
				resource.viewing
					? {
							...resource.viewing,
							downloads: safeDownloads(resource.viewing.downloads),
						}
					: null
			}
			history={resource.history}
			preview={
				shownId && viewer ? (
					viewer({ targetKind: shownKind, targetId: shownId })
				) : (
					<p>表示できるモデルがありません。</p>
				)
			}
			pending={action.pending}
			message={action.message}
			onSelect={(id) => {
				void action.send("parametric3d-select", { id });
			}}
			onSave={() => {
				if (resource.work)
					void action.send("parametric3d-save", {
						workRef: resource.work.workRef,
						expectedRevision: String(resource.work.revision),
					});
			}}
			onDelete={(id, savedRevision) => {
				void action.send("parametric3d-delete", {
					projectId: id,
					expectedSavedRevision: String(savedRevision),
				});
			}}
			onReturn={
				resource.canReturn
					? () => {
							void action.send("parametric3d-return", {});
						}
					: undefined
			}
			onRename={(id, savedRevision, title) => {
				void action.send("parametric3d-rename", {
					projectId: id,
					expectedSavedRevision: String(savedRevision),
					title,
				});
			}}
		/>
	);
}

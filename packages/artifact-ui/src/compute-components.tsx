import {
	ComputeWorkspace,
	type ComputeWorkspaceProps,
} from "@eumenes/design-system";
import { useEffect, useState } from "react";
import { useAction } from "./action";
import type { ArtifactRequest } from "./contracts";
import { useArtifactRuntime } from "./runtime";

export type ComputeWorkspaceResource = Pick<
	ComputeWorkspaceProps,
	"jobs" | "selectedJobId" | "loadError"
> & {
	kind: "compute";
	revision: number;
	focusRevision?: number;
	visible?: boolean;
	previewVersion?: number;
};

const MAX_PNG_BYTES = 5 * 1024 * 1024;

function ComputePreview({
	jobId,
	artifactId,
	name,
}: {
	jobId: string;
	artifactId: string;
	name: string;
}) {
	const { fetchMedia } = useArtifactRuntime();
	const [url, setUrl] = useState<string>();
	useEffect(() => {
		if (!fetchMedia) return;
		const controller = new AbortController();
		let objectUrl: string | undefined;
		const path = `/api/compute/jobs/${encodeURIComponent(jobId)}/artifacts/${encodeURIComponent(artifactId)}`;
		void fetchMedia(path, controller.signal)
			.then((blob) => {
				if (
					controller.signal.aborted ||
					blob.type !== "image/png" ||
					blob.size > MAX_PNG_BYTES
				)
					return;
				objectUrl = URL.createObjectURL(blob);
				setUrl(objectUrl);
			})
			.catch(() => {
				// The saved result and the download are independent of the preview.
			});
		return () => {
			controller.abort();
			if (objectUrl) URL.revokeObjectURL(objectUrl);
		};
	}, [fetchMedia, jobId, artifactId]);
	return url ? <img src={url} alt={name} /> : null;
}

export function ComputeWorkspaceView({
	request,
}: {
	request: ArtifactRequest;
}) {
	const action = useAction(request);
	const resource = action.resource;
	if (resource?.kind !== "compute") return null;
	return (
		<ComputeWorkspace
			key={`${resource.selectedJobId ?? ""}:${resource.focusRevision ?? 0}`}
			jobs={resource.jobs}
			selectedJobId={resource.selectedJobId}
			initialTab={resource.selectedJobId ? "result" : "history"}
			loadError={resource.loadError}
			pending={action.pending}
			message={action.message}
			renderPreview={(jobId, artifact) =>
				resource.visible !== false && (
					<ComputePreview
						key={`${jobId}:${artifact.id}:${resource.previewVersion ?? 0}`}
						jobId={jobId}
						artifactId={artifact.id}
						name={artifact.name}
					/>
				)
			}
			onRefresh={() => {
				void action.send("compute-refresh", {});
			}}
			onDownload={(jobId, artifactId, name) => {
				void action.send("compute-download", { jobId, artifactId, name });
			}}
		/>
	);
}

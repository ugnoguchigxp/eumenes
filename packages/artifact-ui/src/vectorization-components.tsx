import {
	VectorizationWorkspace,
	type VectorizationWorkspaceProps,
} from "@eumenes/design-system";
import { useAction } from "./action";
import type { ArtifactRequest } from "./contracts";

export type VectorizationResource = Omit<
	VectorizationWorkspaceProps,
	| "onConvert"
	| "onCancel"
	| "onDownload"
	| "onSelectJob"
	| "onRefreshImages"
	| "pending"
> & { kind: "vectorization-workspace"; revision: number };

const rasterPath = /^\/api\/(?:scratch|images)\/[\w.%-]+\/content$/;
function raster(url?: string) {
	return url?.startsWith("blob:") || (url && rasterPath.test(url))
		? url
		: undefined;
}
export function VectorizationWorkspaceView({
	request,
}: {
	request: ArtifactRequest;
}) {
	const action = useAction(request);
	const resource = action.resource;
	if (resource?.kind !== "vectorization-workspace") return null;
	const { selectedJob } = resource;
	const job = selectedJob
		? {
				...selectedJob,
				source: { ...selectedJob.source, url: raster(selectedJob.source.url) },
				artifact: selectedJob.artifact
					? {
							...selectedJob.artifact,
							url: selectedJob.artifact.url?.startsWith("blob:")
								? selectedJob.artifact.url
								: undefined,
						}
					: undefined,
			}
		: undefined;
	return (
		<VectorizationWorkspace
			key={job?.id}
			{...resource}
			attachments={resource.attachments.map((item) => ({
				...item,
				url: raster(item.url),
			}))}
			savedImages={resource.savedImages.map((item) => ({
				...item,
				thumbnailUrl: raster(item.thumbnailUrl),
			}))}
			selectedJob={job}
			pending={action.pending}
			message={action.message || resource.message}
			onConvert={(input) => {
				void action.send("vectorization-convert", {
					imageRef: input.imageRef,
					maxNewTokens: String(input.maxNewTokens),
					temperature: String(input.temperature),
				});
			}}
			onCancel={(jobId) => {
				void action.send("vectorization-cancel", { jobId });
			}}
			onDownload={(jobId) => {
				void action.send("vectorization-download", { jobId });
			}}
			onSelectJob={(jobId) => {
				void action.send("vectorization-select", { jobId });
			}}
			onRefreshImages={() => {
				void action.send("vectorization-refresh", {});
			}}
		/>
	);
}

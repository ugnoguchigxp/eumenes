import { z } from "zod";
import {
	conversionWorkspace,
	vectorizationMedia,
} from "../api/domains/image-vectorization/contracts";
import { callJson, withQuery, type Transport } from "./transport";

const root = "/api/image-vectorizations";
export function imageVectorizationArtifactPath(
	conversationId: string,
	id: string,
	kind: "source" | "svg",
) {
	return withQuery(`${root}/${z.uuid().parse(id)}/${kind}`, { conversationId });
}

export function imageVectorizationClient(t: Transport) {
	return {
		imageVectorization: {
			workspace(conversationId: string, focus?: string, signal?: AbortSignal) {
				return callJson(
					t,
					conversionWorkspace,
					withQuery(root, { conversationId, focus }),
					{ signal },
				);
			},
			async artifact(
				conversationId: string,
				id: string,
				kind: "source" | "svg",
				signal?: AbortSignal,
			) {
				const response = await t.call(
					imageVectorizationArtifactPath(conversationId, id, kind),
					{ signal },
				);
				const blob = await response.blob();
				const mime = blob.type.split(";")[0];
				if (
					kind === "svg"
						? mime !== "image/svg+xml"
						: !vectorizationMedia.safeParse(mime).success
				)
					throw new Error("vectorization_invalid_content");
				return blob;
			},
		},
	};
}

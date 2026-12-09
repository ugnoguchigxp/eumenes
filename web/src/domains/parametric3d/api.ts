import type { EumenesClient } from "../../../../client";
import { createTransport, type Transport } from "../../../../client/transport";

export const MAX_GLB_BYTES = 64 * 1024 * 1024;

export class GlbTooLargeError extends Error {
	constructor() {
		super("parametric3d_glb_too_large");
	}
}

/** Stream the body and stop as soon as it passes the cap, instead of buffering it all. */
async function readCapped(response: Response, limit: number) {
	if (!response.body) {
		const bytes = await response.arrayBuffer();
		if (bytes.byteLength > limit) throw new GlbTooLargeError();
		return bytes;
	}
	const reader = response.body.getReader();
	const chunks: Uint8Array[] = [];
	let size = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		size += value.byteLength;
		if (size > limit) {
			await reader.cancel();
			throw new GlbTooLargeError();
		}
		chunks.push(value);
	}
	const bytes = new Uint8Array(size);
	let offset = 0;
	for (const chunk of chunks) {
		bytes.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return bytes.buffer;
}

export function parametric3dApi(t: Transport) {
	return {
		/** The GLB of a work draft or a saved project (one saved version of it when given), through the authenticated API. */
		content: async (
			kind: "works" | "projects",
			id: string,
			signal?: AbortSignal,
			version?: number,
		) =>
			readCapped(
				await t.call(
					`/api/parametric3d/${kind}/${encodeURIComponent(id)}/content?format=glb${version !== undefined ? `&version=${version}` : ""}`,
					{
						signal,
					},
				),
				MAX_GLB_BYTES,
			),
	};
}
export type Parametric3dApi = ReturnType<typeof parametric3dApi>;

const apis = new WeakMap<EumenesClient, Parametric3dApi>();
export function parametric3dApiFor(client: EumenesClient): Parametric3dApi {
	let api = apis.get(client);
	if (!api) {
		api = parametric3dApi(createTransport(client.identity));
		apis.set(client, api);
	}
	return api;
}

import type { Database } from "bun:sqlite";
import {
	createImageResourceAdapter,
	type ImageService,
} from "../../domains/image";
import { createImageVectorization } from "../../domains/image-vectorization";
import { vectorizationMedia } from "../../domains/image-vectorization/contracts";
import { createImageVectorizationClient } from "../../domains/larm";
import { formatResourceUri, parseResourceUri } from "../../domains/resources";
import { scratchUri } from "../../domains/scratch";
import type { ChildExecution } from "../../domains/tool-runtime";
import type { Config } from "../../infrastructure/config";
import type { Core } from "../server-core";

export function buildImageVectorization(
	config: Config,
	core: Pick<Core, "settings" | "scratch" | "store" | "queue">,
	image: () => Pick<ImageService, "content">,
	authorize: (db: Database, child: ChildExecution) => boolean,
) {
	const { settings, scratch, store, queue } = core;
	let connection:
		| { key: string; port: ReturnType<typeof createImageVectorizationClient> }
		| undefined;
	const library = createImageResourceAdapter({ store });
	const attached = (conversationId: string, id: string) => {
		const item = scratch.get(id);
		return item?.conversationId === conversationId &&
			item.origin === "attached" &&
			vectorizationMedia.safeParse(item.mime).success
			? item
			: null;
	};
	return createImageVectorization<ChildExecution>({
		store,
		queue,
		authorize,
		port() {
			const { baseUrl, audience } = settings.get().larm;
			if (!baseUrl || !config.larmToken) return null;
			const key = JSON.stringify([baseUrl, audience]);
			if (connection?.key !== key) {
				try {
					connection = {
						key,
						port: createImageVectorizationClient({
							baseUrl,
							audience,
							token: config.larmToken,
							providerHosts: config.larmProviderHosts,
						}),
					};
				} catch {
					return null;
				}
			}
			return connection.port;
		},
		inputs: {
			attachments(conversationId) {
				return scratch
					.list(conversationId)
					.filter(
						(item) =>
							item.origin === "attached" &&
							vectorizationMedia.safeParse(item.mime).success,
					)
					.slice(0, 40)
					.map((item) => ({ ref: scratchUri(item.id), name: item.name }));
			},
			describe(db, conversationId, ref) {
				const resource = parseResourceUri(ref)!;
				if (resource.kind === "scratch") {
					const item = attached(conversationId, resource.id);
					return item ? { ref: resource.uri, name: item.name } : null;
				}
				return {
					ref: formatResourceUri("image", resource.id),
					name:
						library.getInTransaction(db, resource.id)?.label ??
						`画像-${resource.id}`,
				};
			},
			async load(conversationId, ref, signal) {
				const resource = parseResourceUri(ref)!;
				try {
					if (resource.kind === "scratch") {
						const item = attached(conversationId, resource.id);
						if (!item) throw new Error("vectorization_image_unavailable");
						return { bytes: await scratch.bytes(item.id), mime: item.mime };
					}
					const value = await image().content(resource.id, signal);
					if (value.bytes && value.mime)
						return { bytes: value.bytes, mime: value.mime };
				} catch {
					signal.throwIfAborted();
				}
				throw new Error("vectorization_image_unavailable");
			},
		},
	});
}

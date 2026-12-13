import type { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { z } from "zod";
import type { SqliteStore } from "../../../api/infrastructure/sqlite";
import type { ModelArchive } from "../../contracts";
import {
	saved,
	sceneId,
	digest,
	legacyList,
	importFor,
	projectVersion,
	version,
} from "../domain";
import { feedFor, remoteError } from "./client";

export function registerBlender(
	app: Hono,
	store: SqliteStore,
	models?: ModelArchive,
) {
	const feed = feedFor(store);
	const { client } = feed;
	app.get("/api/web-blender/events", (c) =>
		streamSSE(c, async (stream) => {
			const { resolve, promise } = Promise.withResolvers<void>();
			const off = feed.subscribe(() => {
				void stream
					.writeSSE({ data: feed.latest() ? "refresh" : "offline" })
					.catch(() => resolve());
			});
			const timer = setInterval(
				() => void stream.write(": heartbeat\n\n").catch(() => resolve()),
				10000,
			);
			try {
				stream.onAbort(() => resolve());
				c.req.raw.signal.addEventListener("abort", () => resolve(), {
					once: true,
				});
				if (!stream.aborted && !c.req.raw.signal.aborted) await promise;
			} finally {
				clearInterval(timer);
				off();
			}
		}),
	);
	app.get("/api/web-blender/legacy", (c) => {
		const conversation = c.req.query("conversation") ?? "";
		const snapshot = feed.latest();
		const pin = snapshot?.scene.sceneId ?? "";
		return c.json(
			store.read((db) => {
				const all = models?.list(db, conversation) ?? [];
				const rows = legacyList(db, pin, all);
				const ref = c.req.query("reference");
				// A historical link remains readable after removal. It must not restore an entry to the shelf.
				const reference = ref
					? all.find((item) => item.id === ref && !item.draft)
					: undefined;
				return {
					rows,
					reference,
					imports:
						snapshot?.candidates.filter(
							(c) => importFor(db, pin, c.id)?.conversationId === conversation,
						) ?? [],
				};
			}),
			200,
			{ "Cache-Control": "no-store" },
		);
	});
	app.get("/api/web-blender/legacy/:id", (c) => {
		const id = z.uuid().safeParse(c.req.param("id"));
		if (!id.success || !models) return c.json({ error: "item_not_found" }, 404);
		const conversation = c.req.query("conversation") ?? "";
		const draft = c.req.query("draft") === "true";
		const raw = c.req.query("version");
		const number = z.coerce.number().int().positive().safeParse(raw);
		if (!raw && !draft)
			return c.json(store.read((db) => models.versions(db, id.data)));
		if (!number.success) return c.json({ error: "invalid_version" }, 400);
		const value = store.read((db) =>
			models.read(db, conversation, id.data, number.data, draft),
		);
		return value
			? c.json(value, 200, { "Cache-Control": "no-store" })
			: c.json({ error: "item_not_found" }, 404);
	});
	app.get("/api/web-blender/:scene/projects/:id", async (c) => {
		const pin = sceneId.safeParse(c.req.param("scene"));
		const id = z.coerce.number().int().positive().safeParse(c.req.param("id"));
		const cursor = z.coerce
			.number()
			.int()
			.positive()
			.optional()
			.safeParse(c.req.query("before"));
		if (!id.success || !pin.success || !cursor.success)
			return c.json({ error: "invalid_project" }, 400);
		try {
			const path = `projects/${id.data}/versions${cursor.data ? `?before=${cursor.data}` : ""}`;
			const items = z
				.array(projectVersion)
				.parse(
					await (
						await client.call(path, pin.data, undefined, c.req.raw.signal)
					).json(),
				);
			if (items.some((v) => v.projectId !== id.data))
				throw Error("content_changed");
			return c.json(items);
		} catch (e) {
			return c.json({ error: remoteError(e) }, 502);
		}
	});
	app.get("/api/web-blender/:scene/version/:revision", async (c) => {
		try {
			return c.json(
				await client.read(
					sceneId.parse(c.req.param("scene")),
					version.parse(Number(c.req.param("revision"))),
					c.req.raw.signal,
				),
			);
		} catch (e) {
			return c.json({ error: remoteError(e) }, 502);
		}
	});
	app.get("/api/web-blender/saved/:id", async (c) => {
		const pin = store.read((db) => saved(db, c.req.param("id")));
		if (!pin) return c.json({ error: "item_not_found" }, 404);
		try {
			const scene = await client.read(
				pin.sceneId,
				pin.revision,
				c.req.raw.signal,
			);
			if (scene.glbHash !== pin.glbHash)
				return c.json({ error: "content_changed" }, 409);
			return c.json(scene);
		} catch (e) {
			return c.json({ error: remoteError(e) }, 502);
		}
	});
	app.get("/api/web-blender/:scene/candidate/:id", async (c) => {
		const { scene, id } = c.req.param();
		const job = store.read((db) => importFor(db, scene, id));
		if (job && job.conversationId !== c.req.query("conversation"))
			return c.json({ error: "candidate_missing" }, 404);
		try {
			const result = await client.inspect(scene, id, c.req.raw.signal);
			const legacy = job?.legacy;
			const row =
				job &&
				legacy &&
				store.read((db) =>
					models?.read(
						db,
						job.conversationId,
						legacy.id,
						legacy.version,
						legacy.draft,
					),
				);
			return c.json(
				{
					...result,
					...(row && legacy
						? {
								original: {
									title: row.title,
									version: legacy.version,
									draft: legacy.draft,
									parts:
										row.inspect?.parts.map(({ name, size, volume }) => ({
											name,
											size,
											volume,
										})) ?? [],
								},
							}
						: {}),
				},
				200,
				{ "Cache-Control": "no-store" },
			);
		} catch (e) {
			return c.json({ error: remoteError(e) }, 502);
		}
	});
	app.get("/api/web-blender/:scene/:kind/:id/:format", async (c) => {
		const input = z
			.object({
				scene: sceneId,
				kind: z.enum(["revision", "candidate"]),
				id: z.string(),
				format: z.enum(["glb", "png", "stl", "3mf", "obj", "step"]),
			})
			.safeParse(c.req.param());
		if (!input.success) return c.json({ error: "invalid_file" }, 400);
		const { scene, kind, id, format } = input.data;
		const hash = digest.safeParse(c.req.query("hash"));
		if (!hash.success) return c.json({ error: "invalid_digest" }, 400);
		try {
			let path: string;
			if (kind === "candidate") {
				const job = store.read((db) => importFor(db, scene, id));
				if (job && job.conversationId !== c.req.query("conversation"))
					return c.json({ error: "candidate_missing" }, 404);
				if (format !== "glb" && format !== "png")
					return c.json({ error: "invalid_file" }, 400);
				const item = await client.inspect(scene, id, c.req.raw.signal);
				if (item.hash !== hash.data)
					return c.json({ error: "content_changed" }, 409);
				path = `candidates/${item.id}/files/${format}`;
			} else {
				const number = z.coerce.number().int().positive().parse(id);
				if (
					format !== "glb" &&
					(await client.read(scene, number, c.req.raw.signal)).glbHash !==
						hash.data
				)
					return c.json({ error: "content_changed" }, 409);
				path = `revisions/${number}/${format}`;
			}
			const res = await client.call(path, scene, undefined, c.req.raw.signal);
			const mime = {
				png: "image/png",
				glb: "model/gltf-binary",
				stl: "model/stl",
				"3mf": "model/3mf",
				obj: "model/obj",
				step: "model/step",
			}[format];
			if (res.headers.get("content-type")?.split(";")[0]?.trim() !== mime) {
				await res.body?.cancel();
				return c.json({ error: "content_changed" }, 409);
			}
			const bytes = await res.arrayBuffer();
			if (bytes.byteLength > 64 * 1024 * 1024)
				return c.json({ error: "file_too_large" }, 413);
			if (
				kind === "revision" &&
				format === "glb" &&
				new Bun.CryptoHasher("sha256").update(bytes).digest("hex") !== hash.data
			)
				return c.json({ error: "content_changed" }, 409);
			return new Response(bytes, {
				headers: {
					"Content-Type": mime,
					"Cache-Control": "no-store",
					"X-Content-Type-Options": "nosniff",
				},
			});
		} catch (e) {
			return c.json({ error: remoteError(e) }, 502);
		}
	});
}

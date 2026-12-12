import type { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { z } from "zod";
import type { SqliteStore } from "../../../api/infrastructure/sqlite";
import { saved, sceneId, digest } from "../domain";
import { feedFor, remoteError } from "./client";

export function registerBlender(app: Hono, store: SqliteStore) {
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
		try {
			return c.json(
				await client.inspect(
					c.req.param("scene"),
					c.req.param("id"),
					c.req.raw.signal,
				),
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
				format: z.enum(["glb", "png"]),
			})
			.safeParse(c.req.param());
		if (!input.success) return c.json({ error: "invalid_file" }, 400);
		const { scene, kind, id, format } = input.data;
		const hash = digest.safeParse(c.req.query("hash"));
		if (!hash.success) return c.json({ error: "invalid_digest" }, 400);
		try {
			let path: string;
			if (kind === "candidate") {
				const item = await client.inspect(scene, id, c.req.raw.signal);
				if (item.hash !== hash.data)
					return c.json({ error: "content_changed" }, 409);
				path = `candidates/${item.id}/files/${format}`;
			} else {
				const number = z.coerce.number().int().positive().parse(id);
				if (
					format === "png" &&
					(await client.read(scene, number, c.req.raw.signal)).glbHash !==
						hash.data
				)
					return c.json({ error: "content_changed" }, 409);
				path = `revisions/${number}/${format}`;
			}
			const res = await client.call(path, scene, undefined, c.req.raw.signal);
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
					"Content-Type": format === "glb" ? "model/gltf-binary" : "image/png",
					"Cache-Control": "no-store",
					"X-Content-Type-Options": "nosniff",
				},
			});
		} catch (e) {
			return c.json({ error: remoteError(e) }, 502);
		}
	});
}

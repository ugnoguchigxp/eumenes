import { afterEach, expect, test } from "bun:test";
import sharp from "sharp";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore, type SqliteStore } from "../../../infrastructure/sqlite";
import { sha256Hex } from "../../../infrastructure/digest";
import { createLarmPlayground } from "../../larm";
import { migrations as queueMigrations } from "../../queue";
import { migrations } from "..";
import { createImageUpload } from "../service/imports";

const signal = new AbortController().signal;
const dirs: string[] = [],
	stores: SqliteStore[] = [];
afterEach(async () => {
	for (const s of stores.splice(0)) await s.close();
	for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
async function setup(
	mode: "normal" | "lost-after" | "lost-before" | "failed" = "normal",
) {
	const dir = mkdtempSync(join(tmpdir(), "image-import-"));
	dirs.push(dir);
	const path = join(dir, "db");
	const open = () => {
		const s = openStore(path, [...queueMigrations, ...migrations]);
		stores.push(s);
		return s;
	};
	let store = open();
	let writes = 0;
	const wrap = (s: SqliteStore): SqliteStore => ({
		...s,
		write: (fn, opts) => {
			writes++;
			return s.write(fn, opts);
		},
	});
	let countedStore = wrap(store);
	let token = "first-token",
		now = Date.now(),
		posts = 0,
		gets = 0,
		deleted = false;
	const receipts = new Map<string, unknown>(),
		bodies: Uint8Array[] = [];
	const gateway = () =>
		createLarmPlayground({
			baseUrl: "http://127.0.0.1:1234",
			token,
			audience: "same-host",
			fetch: (async (url, init) => {
				const route = new URL(String(url)).pathname;
				if (route === "/v1/image-artifacts/imports") {
					posts++;
					const id = new Headers(init!.headers).get("Idempotency-Key")!;
					// In-progress upload bytes stay in memory and are never written to SQLite before completion.
					expect(
						store.read((db) =>
							db
								.query("SELECT bytes FROM image_imports WHERE request_id=?")
								.get(id),
						),
					).toBeNull();
					const bytes = new Uint8Array(
						await ((init!.body as FormData).get("file") as File).arrayBuffer(),
					);
					bodies.push(bytes);
					const meta = await sharp(Buffer.from(bytes)).metadata();
					expect(meta.format).toBe("webp");
					expect(meta.width).toBeLessThanOrEqual(2000);
					if (mode === "lost-before" && posts === 1)
						throw new TypeError("lost");
					const common = {
						requestId: id,
						createdAt: new Date(now).toISOString(),
						expiresAt: new Date(now + 7 * 86400_000).toISOString(),
						statusUrl: `/v1/image-imports/${id}`,
					};
					const artifactId = `image_${"a".repeat(32)}`;
					const receipt =
						mode === "failed"
							? {
									...common,
									status: "failed",
									error: { code: "invalid_image", message: "invalid" },
								}
							: {
									...common,
									status: "succeeded",
									deleted: false,
									artifact: {
										id: artifactId,
										createdAt: common.createdAt,
										format: "webp",
										mimeType: "image/webp",
										width: meta.width,
										height: meta.height,
										hasAlpha: meta.hasAlpha,
										bytes: bytes.length,
										sha256: sha256Hex(bytes),
										contentUrl: `/v1/image-artifacts/${artifactId}/content`,
									},
								};
					receipts.set(id, receipt);
					if (mode === "lost-after" && posts === 1) throw new TypeError("lost");
					return Response.json(receipt, {
						status: mode === "failed" ? 400 : 201,
					});
				}
				gets++;
				const id = route.split("/").at(-1)!;
				const r = receipts.get(id) as Record<string, unknown> | undefined;
				if (!r)
					return Response.json(
						{ error: { code: "image_import_not_found", message: "missing" } },
						{ status: 404 },
					);
				return Response.json(
					deleted
						? {
								...r,
								deleted: true,
								artifact: undefined,
								artifactId: `image_${"a".repeat(32)}`,
							}
						: r,
				);
			}) as typeof fetch,
		});
	const service = () =>
		createImageUpload({ store: countedStore, gateway, now: () => now });
	const file = new File(
		[
			await sharp({
				create: {
					width: 2400,
					height: 1200,
					channels: 4,
					background: { r: 40, g: 100, b: 180, alpha: 0.5 },
				},
			})
				.png()
				.toBuffer(),
		],
		"private-name.png",
		{ type: "image/png" },
	);
	return {
		file,
		service,
		bodies,
		store: () => store,
		writes: () => writes,
		resetWrites: () => {
			writes = 0;
		},
		stats: () => ({ posts, gets }),
		rotate: () => {
			token = "second-token";
		},
		expire: () => {
			now += 8 * 86400_000;
		},
		remove: () => {
			deleted = true;
		},
		restart: async () => {
			await store.close();
			stores.splice(stores.indexOf(store), 1);
			store = open();
			countedStore = wrap(store);
		},
	};
}

test("upload keeps binary in memory, writes metadata once on success, coalesces UUIDs, and GET never writes", async () => {
	const h = await setup();
	const s = h.service(),
		id = crypto.randomUUID();
	const [a, b] = await Promise.all([
		s.upload(id, h.file, signal),
		s.upload(id, h.file, signal),
	]);
	expect(a.status).toBe("succeeded");
	expect(b.artifact?.id).toBe(a.artifact?.id);
	expect(h.stats().posts).toBe(1);
	// Persisted metadata carries no binary bytes.
	expect(
		h
			.store()
			.read((db) =>
				db.query("SELECT bytes FROM image_imports WHERE request_id=?").get(id),
			),
	).toEqual({ bytes: null });
	h.resetWrites();
	expect((await s.read(id, signal)).status).toBe("succeeded");
	expect(h.writes()).toBe(0);
	await expect(
		s.upload(
			id,
			new File(["different"], "other.png", { type: "image/png" }),
			signal,
		),
	).rejects.toThrow("idempotency_conflict");
	// Succeeded metadata survives restart for resource resolution.
	await h.restart();
	const restarted = h.service();
	h.resetWrites();
	expect((await restarted.read(id, signal)).artifact?.id).toBe(a.artifact?.id);
	expect(h.writes()).toBe(0);
});

test("an expected connection is enforced for new and previously accepted imports", async () => {
	const h = await setup();
	const service = h.service(),
		id = crypto.randomUUID();
	await expect(
		service.upload(id, h.file, signal, "different-connection"),
	).rejects.toThrow("image_import_connection_changed");
	expect(h.stats().posts).toBe(0);
	expect((await service.upload(id, h.file, signal)).status).toBe("succeeded");
	await expect(
		service.upload(id, h.file, signal, "different-connection"),
	).rejects.toThrow("image_import_connection_changed");
	expect(h.stats().posts).toBe(1);
});

test("lost completion is queried on resume without another POST; deleted receipt never recreates", async () => {
	const h = await setup("lost-after"),
		service = h.service(),
		id = crypto.randomUUID();
	expect((await service.upload(id, h.file, signal)).status).toBe("unknown");
	expect(h.writes()).toBe(0);
	expect((await service.resume(id, signal)).status).toBe("succeeded");
	expect(h.writes()).toBe(1);
	expect(h.stats().posts).toBe(1);
	h.remove();
	expect((await service.resume(id, signal)).status).toBe("deleted");
	expect(h.stats().posts).toBe(1);
});

test("GET read never writes to SQLite; only a queried 404 on resume resends the exact same WebP bytes", async () => {
	const h = await setup("lost-before"),
		service = h.service(),
		id = crypto.randomUUID();
	await service.upload(id, h.file, signal);
	expect(h.writes()).toBe(0);
	expect((await service.read(id, signal)).status).toBe("ready");
	expect(h.writes()).toBe(0);
	expect(h.stats().posts).toBe(1);
	expect((await service.resume(id, signal)).status).toBe("succeeded");
	expect(h.writes()).toBe(1);
	expect(h.stats().posts).toBe(2);
	expect(Buffer.from(h.bodies[0]!).equals(Buffer.from(h.bodies[1]!))).toBe(
		true,
	);
});

test("a failed receipt, expired UUID or changed authentication never silently sends again or writes to SQLite", async () => {
	const failed = await setup("failed"),
		failedService = failed.service(),
		id = crypto.randomUUID();
	expect((await failedService.upload(id, failed.file, signal)).status).toBe(
		"failed",
	);
	expect(failed.writes()).toBe(0);
	await failedService.resume(id, signal);
	expect(failed.stats().posts).toBe(1);
	failed.expire();
	expect((await failedService.read(id, signal)).status).toBe("expired");
	expect(failed.writes()).toBe(0);
	const changed = await setup("lost-before"),
		changedService = changed.service(),
		next = crypto.randomUUID();
	await changedService.upload(next, changed.file, signal);
	changed.rotate();
	expect((await changedService.resume(next, signal)).status).toBe("blocked");
	expect(changed.stats()).toEqual({ posts: 1, gets: 0 });
	changed.expire();
	expect((await changedService.resume(next, signal)).status).toBe("expired");
	expect(changed.stats().posts).toBe(1);
	expect(changed.writes()).toBe(0);
});

import { z } from "zod";
import type { SqliteStore } from "../../../api/infrastructure/sqlite";
import {
	project,
	projectVersion,
	extent,
	candidate,
	savedScene,
	sceneId,
	summary,
	version,
	type Live,
	type Job,
	type Outcome,
} from "../domain";

const event = z.object({
	sceneId,
	revision: version,
	candidateVersion: z.int().nonnegative(),
	libraryVersion: version.optional(),
});
export const remoteError = (e: unknown) =>
	e instanceof Error &&
	[
		"revision_conflict",
		"candidate_missing",
		"invalid_candidate",
		"screen_closed",
		"candidate_timeout",
		"content_changed",
	].includes(e.message)
		? e.message
		: "studio_unavailable";

export function createStudioClient(
	send: (url: string, init: RequestInit) => Promise<Response> = fetch,
) {
	async function call(
		path: string,
		pin?: string,
		body?: unknown,
		signal?: AbortSignal,
	) {
		const port = Number(process.env.WB_PORT ?? 4318);
		if (!Number.isInteger(port) || port < 1 || port > 65535)
			throw Error("studio_unavailable");
		const url = new URL(`http://127.0.0.1:${port}/api/${path}`);
		if (pin) url.searchParams.set("sceneId", sceneId.parse(pin));
		const res = await send(url.href, {
			redirect: "error",
			signal:
				path === "events"
					? signal
					: AbortSignal.any([
							...(signal ? [signal] : []),
							AbortSignal.timeout(10000),
						]),
			...(body === undefined
				? {}
				: {
						method: "POST",
						headers: { "content-type": "application/json" },
						body: JSON.stringify(body),
					}),
		});
		if (!res.ok) {
			await res.body?.cancel();
			throw Error(
				(
					{
						409: "revision_conflict",
						404: "candidate_missing",
						400: "invalid_candidate",
						422: "invalid_candidate",
					} as Record<number, string>
				)[res.status] ?? "studio_unavailable",
			);
		}
		return res;
	}
	async function read(pin: string, revision: number, signal?: AbortSignal) {
		const s = savedScene.parse(
			await (
				await call(
					`revisions/${version.parse(revision)}`,
					pin,
					undefined,
					signal,
				)
			).json(),
		);
		if (s.sceneId !== pin || s.revision !== revision)
			throw Error("content_changed");
		return s;
	}
	async function inspect(pin: string, id: string, signal?: AbortSignal) {
		const item = candidate.parse(
			await (
				await call(`candidates/${z.uuid().parse(id)}`, pin, undefined, signal)
			).json(),
		);
		if (item.id !== id) throw Error("content_changed");
		return item;
	}
	async function execute(
		job: Job,
		signal: AbortSignal,
		current: () => boolean,
	): Promise<Outcome> {
		const { sceneId: pin, candidateId: id, operation: op } = job;
		const path = `candidates/${z.uuid().parse(id)}`;
		const get = () => inspect(pin, id, signal);
		const wasSaved = async (revision: number) => {
			const saved = await read(pin, revision, signal);
			return {
				status: "adopted",
				revision,
				glbHash: saved.glbHash,
				projectId: saved.projectId,
				projectTitle: saved.projectTitle,
				size: extent(saved.report),
				label: saved.label,
			};
		};
		const check = () => {
			signal.throwIfAborted();
			if (!current()) throw Error("screen_closed");
		};
		const stop = async () => {
			const item = await inspect(pin, id);
			if (item.status === "running") await call(`${path}/cancel`, pin, {});
		};
		if (op === "manage" && job.manage) {
			check();
			const result = project
				.extend({ deleted: z.boolean() })
				.omit({ size: true })
				.parse(
					await (
						await call(
							"projects/manage",
							pin,
							{ ...job.manage, id: job.id, baseRevision: job.revision },
							signal,
						)
					).json(),
				);
			if (result.id !== job.manage.projectId) throw Error("revision_conflict");
			return {
				status: result.deleted ? "deleted" : "renamed",
				projectId: result.id,
				projectTitle: result.title,
			};
		}
		if (!current()) {
			const existing = await get().catch(() => null);
			if (existing?.adoptedRevision) return wasSaved(existing.adoptedRevision);
			if (job.proposal && existing?.status === "running") await stop();
			return { status: "cancelled", error: "screen_closed" };
		}
		if (op === "cancel" || op === "discard") {
			check();
			const ended = candidate.parse(
				await (await call(`${path}/${op}`, pin, {}, signal)).json(),
			);
			return { status: ended.status };
		}
		let item;
		if (job.proposal) {
			check();
			const body = {
				...job.proposal,
				id,
				actor: "web",
				baseRevision: job.revision,
				selectedId: job.selectedId,
				scope: job.selectedId ? [job.selectedId] : undefined,
			};
			item = candidate.parse(
				await (await call("candidates", pin, body, signal)).json(),
			);
			const until = Date.now() + 30000;
			while (item.status === "running") {
				if (!current() || signal.aborted || Date.now() > until) {
					await stop();
					throw Error(
						Date.now() > until ? "candidate_timeout" : "screen_closed",
					);
				}
				await Bun.sleep(65);
				item = await get();
			}
		} else item = await get();
		if (
			item.id !== id ||
			item.baseRevision !== job.revision ||
			(op === "adopt" && job.hash !== item.hash)
		)
			throw Error("revision_conflict");
		if (item.adoptedRevision) return wasSaved(item.adoptedRevision);
		if (op === "propose" || item.status !== "ready" || !item.hash)
			return {
				status: item.status,
				...(item.error ? { error: "invalid_candidate" } : {}),
			};
		check();
		// A lost response is reconciled against the durable candidate, including on replay after a crash.
		try {
			const result = z
				.object({ revision: version })
				.parse(
					await (
						await call(`${path}/adopt`, pin, { hash: item.hash }, signal)
					).json(),
				);
			return await wasSaved(result.revision);
		} catch (error) {
			const result = await get();
			if (result.adoptedRevision && result.hash === item.hash)
				return wasSaved(result.adoptedRevision);
			throw error;
		}
	}
	return { read, inspect, execute, call };
}
export type StudioClient = ReturnType<typeof createStudioClient>;

// One ordered subscription per host, only while the screen has a subscriber.
export function createFeed(client: StudioClient) {
	let snapshot: Live | undefined;
	let controller: AbortController | undefined;
	const listeners = new Set<() => void>();
	const changed = () => {
		for (const listener of listeners) listener();
	};
	async function consume(signal: AbortSignal) {
		while (!signal.aborted) {
			const attempt = new AbortController();
			const active = AbortSignal.any([signal, attempt.signal]);
			let timer = setTimeout(() => attempt.abort(), 25000);
			try {
				const stream = await client.call(
					"events",
					undefined,
					undefined,
					active,
				);
				if (!stream.body) throw Error("missing_stream");
				let pending = "";
				const reader = stream.body
					.pipeThrough(new TextDecoderStream())
					.getReader();
				while (!active.aborted) {
					const { value, done } = await reader.read();
					if (done) break;
					clearTimeout(timer);
					timer = setTimeout(() => attempt.abort(), 25000);
					pending += value;
					if (pending.length > 65536) throw Error("invalid_stream");
					const lines = pending.split("\n");
					pending = lines.pop()!;
					for (const line of lines) {
						if (!line.startsWith("data:")) continue;
						const next = event.parse(JSON.parse(line.slice(5)));
						const {
							sceneId: pin,
							revision,
							candidateVersion,
							libraryVersion,
						} = next;
						const same =
							snapshot?.scene.sceneId === pin &&
							snapshot.scene.revision === revision
								? snapshot
								: undefined;
						if (
							same &&
							same.candidateVersion >= candidateVersion &&
							same.libraryVersion === libraryVersion
						)
							continue;
						const projects =
							libraryVersion === undefined
								? undefined
								: same?.libraryVersion === libraryVersion
									? same.projects
									: z
											.array(project)
											.parse(
												await (
													await client.call("projects", pin, undefined, active)
												).json(),
											);
						const stored =
							same?.scene ?? (await client.read(pin, revision, active));
						const current = projects?.find((p) => p.id === stored.projectId);
						const scene = current
							? { ...stored, projectTitle: current.title }
							: stored;
						const versions = current
							? (same?.versions ??
								z
									.array(projectVersion)
									.max(50)
									.parse(
										await (
											await client.call(
												"projects/" + current.id + "/versions",
												pin,
												undefined,
												active,
											)
										).json(),
									))
							: undefined;
						if (versions?.some((v) => v.projectId !== scene.projectId))
							throw Error("content_changed");
						const candidates = z
							.array(summary)
							.max(30)
							.parse(
								await (
									await client.call("candidates", pin, undefined, active)
								).json(),
							);
						active.throwIfAborted();
						snapshot = {
							versions,
							scene,
							candidates,
							candidateVersion,
							projects,
							libraryVersion,
						};
						changed();
					}
				}
			} catch {
				/* A fresh stream starts with a full snapshot. */
			} finally {
				clearTimeout(timer);
				attempt.abort();
			}
			if (signal.aborted) return;
			snapshot = undefined;
			changed();
			await Bun.sleep(1200);
		}
	}
	return {
		client,
		latest: () => snapshot,
		changed,
		subscribe(listener: () => void) {
			listeners.add(listener);
			if (!controller) {
				controller = new AbortController();
				void consume(controller.signal);
			}
			listener();
			return () => {
				listeners.delete(listener);
				if (!listeners.size) {
					controller?.abort();
					controller = undefined;
					snapshot = undefined;
				}
			};
		},
	};
}
const feeds = new WeakMap<SqliteStore, ReturnType<typeof createFeed>>();
export function feedFor(store: SqliteStore) {
	let feed = feeds.get(store);
	if (!feed) {
		feed = createFeed(createStudioClient());
		feeds.set(store, feed);
	}
	return feed;
}

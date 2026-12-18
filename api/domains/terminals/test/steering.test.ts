import { expect, test } from "bun:test";
import { Hono } from "hono";
import { registerTerminals } from "../controller";
import type { SteerHookMessage } from "../service/steer-hook";
import { hooked } from "./terminals.fixture";

const environment = {
	owner: "direct",
	target: "current",
	origin: "conversation",
	conversationId: "main",
	exclusiveGroup: undefined,
} as const;

test("the selected queue entry is delivered once to the same turn and stays out of the regular dispatcher", async () => {
	const h = hooked();
	try {
		const a = await h.enqueue({
			...environment,
			prompt: "元の作業 A",
			task: "A",
		});
		await h.begin(0, "turn-a", a.prompt);
		const b = await h.enqueue({
			...environment,
			prompt: "通常の依頼 B",
			task: "B",
		});
		const c = await h.enqueue({
			...environment,
			prompt: "追加する依頼 C",
			task: "C",
		});
		const foreign = await h.enqueue({
			...environment,
			conversationId: "other",
		});
		expect(h.terminals.requestQueue("main")).toMatchObject({
			target: { id: a.attemptId },
			requests: [
				{ id: b.attemptId, status: "queued", selectable: true },
				{ id: c.attemptId, status: "queued", selectable: true },
			],
		});
		await expect(
			h.terminals.reserveSteer(foreign.attemptId, a.attemptId, "main"),
		).rejects.toThrow("terminal_not_found");
		await expect(
			h.terminals.reserveSteer(c.attemptId, crypto.randomUUID(), "main"),
		).rejects.toThrow("terminal_steer_target_changed");

		const app = new Hono();
		app.onError((error, context) =>
			context.json(
				{ error: error.message },
				error.message === "terminal_hook_forbidden" ? 403 : 500,
			),
		);
		registerTerminals(app, h.terminals);
		const reserve = () =>
			app.request(`/api/terminals/requests/${c.attemptId}/steer`, {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ targetId: a.attemptId, conversationId: "main" }),
			});
		for (const response of await Promise.all([reserve(), reserve()])) {
			expect(response.status).toBe(200);
			expect(await response.json()).toMatchObject({
				id: c.attemptId,
				status: "steer_waiting",
				selectable: false,
			});
		}
		const session = h.spawned[0]!;
		expect(session.settings?.hooks.PostToolBatch).toBeDefined();
		const claim = {
			kind: "claim",
			sessionId: session.claudeId,
			promptId: "turn-a",
			batchId: "a".repeat(64),
		} as const;
		const send = (
			message: Omit<SteerHookMessage, "expiresAt"> & { requestId?: string },
			token = session.token!,
		) =>
			app.request(`/hooks/terminals/${session.sessionId}/steer`, {
				method: "POST",
				headers: {
					"content-type": "application/json",
					"x-eumenes-hook-token": token,
				},
				body: JSON.stringify({ ...message, expiresAt: Date.now() + 1000 }),
			});
		expect((await send(claim, "wrong")).status).toBe(403);
		expect((await send({ ...claim, promptId: "older" })).status).toBe(204);
		expect((await send({ ...claim, sessionId: "foreign" })).status).toBe(204);
		const replies = await Promise.all([send(claim), send(claim)]);
		expect(replies.map((response) => response.status).sort()).toEqual([
			200, 204,
		]);
		expect(
			await replies.find((response) => response.status === 200)!.json(),
		).toEqual({ requestId: c.attemptId, text: c.prompt });
		expect(session.writes).toEqual([]);
		expect(h.state(b.attemptId)).toBe("queued");
		expect(h.state(a.attemptId)).toBe("started");
		expect(
			(await send({ ...claim, kind: "received", requestId: c.attemptId }))
				.status,
		).toBe(204);
		const queue = await app.request(
			"/api/terminals/requests?conversationId=main",
		);
		expect(await queue.json()).toMatchObject({
			requests: [
				{ id: b.attemptId, status: "queued" },
				{ id: c.attemptId, status: "steer_handed_over" },
			],
		});
		const reported: string[] = [];
		h.terminals.onFinishedCommitted((event) => reported.push(event.attemptId));
		await h.hook(0, { hook_event_name: "Stop", prompt_id: "turn-a" });
		expect(reported).toEqual([a.attemptId]);
		expect(h.state(c.attemptId)).toBe("completed");
		expect(session.writes.join("")).toContain(b.prompt);
		expect(session.writes.join("")).not.toContain(c.prompt);
	} finally {
		await h.finish();
	}
});

test("a conversation correction reserves its exact terminal turn in the enqueue transaction", async () => {
	const h = hooked();
	try {
		const parent = await h.enqueue(environment);
		await h.begin(0, "turn-a", parent.prompt);
		const session = h.spawned[0]!;
		const input = {
			...parent,
			attemptId: crypto.randomUUID(),
			target: "conversation" as const,
			claudeSessionId: session.claudeId,
			prompt: "色の変更だけ先に",
			task: "作業範囲を変更",
		};
		for (let replay = 0; replay < 2; replay++)
			await h.store.write((db) => {
				h.terminals.enqueueInTransaction(db, input);
				h.terminals.reserveCorrectionInTransaction(
					db,
					input.attemptId,
					parent.attemptId,
					"main",
				);
			});
		const hook = {
			kind: "claim" as const,
			sessionId: session.claudeId,
			promptId: "turn-a",
			batchId: "a".repeat(64),
			expiresAt: Date.now() + 5_000,
		};
		expect(
			await h.terminals.steerHook(session.sessionId!, session.token!, hook),
		).toEqual({ requestId: input.attemptId, text: input.prompt });
		expect(
			await h.terminals.steerHook(session.sessionId!, session.token!, hook),
		).toBeUndefined();
		expect(session.writes).toEqual([]);
	} finally {
		await h.finish();
	}
});

test("a missed steer returns to ordinary delivery, while an unconfirmed delivery is held", async () => {
	const h = hooked();
	try {
		const a = await h.enqueue(environment);
		await h.begin(0, "turn-a", a.prompt);
		const b = await h.enqueue({
			...environment,
			prompt: "引き渡しを確認できない B",
		});
		const c = await h.enqueue({
			...environment,
			prompt: "追加先が先に終わる C",
		});
		for (const request of [b, c])
			await h.terminals.reserveSteer(request.attemptId, a.attemptId, "main");
		const session = h.spawned[0]!;
		const message = {
			kind: "claim",
			sessionId: session.claudeId,
			promptId: "turn-a",
			batchId: "b".repeat(64),
			expiresAt: Date.now() + 1000,
		} as const;
		expect(
			await h.terminals.steerHook(session.sessionId!, session.token!, message),
		).toMatchObject({ requestId: b.attemptId });
		expect(
			await h.terminals.steerHook(session.sessionId!, session.token!, message),
		).toBeUndefined();
		await h.hook(0, { hook_event_name: "Stop", prompt_id: "turn-a" });
		expect(h.view(b.attemptId)).toMatchObject({
			state: "unknown",
			reason: "steer_unconfirmed",
		});
		expect(h.terminals.requestQueue("main").requests).toMatchObject([
			{ id: b.attemptId, status: "steer_unknown" },
			{ id: c.attemptId, status: "steer_missed" },
		]);
		expect(session.writes.join("")).toContain(c.prompt);
		expect(session.writes.join("")).not.toContain(b.prompt);
	} finally {
		await h.finish();
	}
});

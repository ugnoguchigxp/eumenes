import { expect, test, vi } from "bun:test";
import { deferredClient } from "../deferred";

test("optional methods share their first load and keep the original arguments", async () => {
	const read = vi.fn(async (id: string, signal: AbortSignal) => ({
		id,
		signal,
	}));
	const list = vi.fn(async () => ["one"]);
	const load = vi.fn(async () => ({ read, list }));
	const client = deferredClient(load, { read: true, list: true });
	const { signal } = new AbortController();

	expect(load).not.toHaveBeenCalled();
	await expect(
		Promise.all([client.read("one", signal), client.list()]),
	).resolves.toEqual([{ id: "one", signal }, ["one"]]);
	expect(load).toHaveBeenCalledOnce();
	expect(read).toHaveBeenCalledExactlyOnceWith("one", signal);
	await client.list();
	expect(load).toHaveBeenCalledOnce();
});

test("a failed initializer is shared by waiting calls and can be retried", async () => {
	const status = vi.fn(async () => "ready");
	const failure = new Error("Optional client failed to load");
	const load = vi.fn(async () => ({ status })).mockRejectedValueOnce(failure);
	const client = deferredClient(load, { status: true });

	await expect(
		Promise.allSettled([client.status(), client.status()]),
	).resolves.toEqual([
		{ status: "rejected", reason: failure },
		{ status: "rejected", reason: failure },
	]);
	expect(load).toHaveBeenCalledOnce();
	expect(status).not.toHaveBeenCalled();
	await expect(client.status()).resolves.toBe("ready");
	expect(load).toHaveBeenCalledTimes(2);
});

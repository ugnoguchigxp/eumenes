import { expect, test } from "bun:test";
import { waitFor } from "../../../infrastructure/wait-for";
import { createQueue } from "../../queue";
import { executionRow } from "../repository/executions";
import { createTaskExecutions } from "../service/executions";
import { done, invoke, plan, setup } from "./task-execution-harness";

test("waiting_child survives close and recover when port preserves/continues and settles on restart", async () => {
	const running = {
		state: "running" as const,
		ref: { id: "attempt-1" },
		summary: "working",
		modelCalls: 0,
		references: [],
	};
	const h = await setup(
		[
			plan("run"),
			{ name: "find_toolchain", arguments: { query: "lookup" } },
			invoke("lookup"),
			(ctx) => ({
				name: "complete_task",
				arguments: {
					summary: "Completed after restart",
					fulfilled: ["done"],
					missing: [],
					refs: ctx.results.flatMap((r) => r.refs),
				},
			}),
			plan("run2"),
			{ name: "find_toolchain", arguments: { query: "lookup" } },
			invoke("lookup"),
		],
		running,
	);
	let preserveClose = true;
	let continueRestart = true;
	h.port.preservesOnCloseInTransaction = () => preserveClose;
	h.port.continuesAfterRestartInTransaction = () => continueRestart;

	const started = await h.start();
	await waitFor(
		() =>
			h.store.read((db) => executionRow(db, started.id)?.state) ===
			"waiting_child",
		{ timeout: 1500 },
	).catch((e) => {
		throw new Error(
			`step1 state=${h.store.read((db) => executionRow(db, started.id)?.state)}: ${e}`,
		);
	});

	// 1. Shutdown preserves waiting_child instead of backend_stopped.
	await h.runtime.close();
	await h.queue.close();
	expect(h.store.read((db) => executionRow(db, started.id)?.state)).toBe(
		"waiting_child",
	);

	// 2. While API was down, child completed. Restart recover() preserves it and reconciles.
	h.setResult(done("finished offline"));
	const queue2 = createQueue(h.store);
	const restarted = createTaskExecutions({
		store: h.store,
		queue: queue2,
		inference: h.inference,
		now: Date.now,
	});
	restarted.configure(h.port);
	try {
		await restarted.recover();
		expect(h.store.read((db) => executionRow(db, started.id)?.state)).toBe(
			"waiting_child",
		);
		restarted.start();
		queue2.start();
		await waitFor(
			() =>
				h.store.read((db) => executionRow(db, started.id)?.state) ===
				"completed",
			{ timeout: 1500 },
		).catch((e) => {
			throw new Error(
				`step2 state=${h.store.read((db) => executionRow(db, started.id)?.state)}: ${e}`,
			);
		});
		expect(h.get(started.id).result?.summary).toBe("Completed after restart");

		// 3. When preserve/continue are false, close interrupts as before.
		preserveClose = false;
		continueRestart = false;
		h.setResult(running);
		const second = await h.store.write((db) =>
			restarted.startInTransaction(db, {
				source: { ...h.source, messageId: "message-2", runId: "second-run-id" },
				request: "second-run-request",
				references: [],
			}),
		);
		await waitFor(
			() =>
				h.store.read((db) => executionRow(db, second.id)?.state) ===
				"waiting_child",
			{ timeout: 1500 },
		).catch((e) => {
			throw new Error(
				`step3 state=${h.store.read((db) => executionRow(db, second.id)?.state)}: ${e}`,
			);
		});
		await restarted.close();
		const secondRow = h.store.read((db) => executionRow(db, second.id)!);
		expect(secondRow.state).toBe("interrupted");
		expect(JSON.parse(secondRow.result_json!)).toMatchObject({
			status: "interrupted",
			code: "backend_stopped",
		});
	} finally {
		await restarted.close();
		await queue2.close();
	}
});

import { join } from "node:path";
import {
	createGoalStore,
	goalMigrations,
	type GoalObservation,
} from "eumenes-agency/agenda/runtime";
import {
	createConversationService,
	migrations as conversationMigrations,
} from "../../domains/conversation";
import {
	createGoalsService,
	migrations as goalsMigrations,
} from "../../domains/goals";
import {
	createQueue,
	migrations as queueMigrations,
} from "../../domains/queue";
import { openStore } from "../../infrastructure/sqlite";
import { createGoalProgress, type GoalOwnerPort } from "./goal-progress";

// A fresh scheduler with no access to the previous scheduler's in-memory maps. The owner returns one final receipt.
if (import.meta.main) {
	const [dir, clock] = process.argv.slice(2);
	if (!dir || !clock) throw new Error("missing_fixture");
	const now = Number(clock);
	const result: GoalObservation = await Bun.stdin.json();
	const store = openStore(join(dir, "goal.sqlite"), [
		...conversationMigrations,
		...goalsMigrations,
		...goalMigrations,
		...queueMigrations,
	]);
	const goals = createGoalStore(
		store,
		createGoalsService(() => new Date(now).toISOString()),
	);
	const conversation = createConversationService(store);
	const queue = createQueue(store, { now: () => now });
	let starts = 0;
	let lookups = 0;
	const owner: GoalOwnerPort = {
		startInTransaction() {
			starts++;
			throw new Error("unexpected_start");
		},
		lookupInTransaction(_db, _row, attempt) {
			lookups++;
			if (result.attempt?.dispatchId !== attempt.dispatchId)
				throw new Error("wrong_dispatch");
			return { status: "known", observation: result };
		},
		cancelInTransaction: () => false,
		wake() {},
	};
	const progress = createGoalProgress({
		store,
		goals,
		queue,
		enabled: () => true,
		nowMs: () => now,
		owners: { research: owner, edit: owner },
		llm: () => ({
			async complete() {
				throw new Error("unexpected_model");
			},
		}),
		sourcesCurrent: (db, _row, refs) =>
			refs.every(
				(ref) =>
					conversation.sourceInTransaction(db, ref).state === "available",
			),
		surface: () => ({ checks: [], watches: [], capabilities: [] }),
	});
	try {
		await queue.recover();
		await progress.recover();
		await queue.tick();
		const deadline = performance.now() + 2000;
		while (
			store.read(
				(db) => goals.progressRowsInTransaction(db)[0]?.currentWorkId,
			) &&
			performance.now() < deadline
		)
			await Bun.sleep(5);
		const row = store.read((db) => goals.progressRowsInTransaction(db)[0]!);
		console.log(
			JSON.stringify({
				starts,
				lookups,
				phase: row.phase,
				work: row.currentWorkId,
			}),
		);
	} finally {
		progress.close();
		await queue.close(1000);
		await store.close();
	}
}

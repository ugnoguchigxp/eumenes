import { expect, test } from "bun:test";
import { openStore, WriterBusyError } from "../../../infrastructure/sqlite";
import { waitFor } from "../../../infrastructure/wait-for";
import { createConversationService } from "../../conversation";
import type { Receipt } from "../../inference";
import { byId } from "../repository";
import { answerRun } from "../repository/answer-adoption";
import { GENERATE_KIND } from "../service/context";
import { dialogueMigrationList } from "./store.fixture";
import { fixtureAnswer, textAnswerFixture } from "./text-answer.fixture";

test("a text receipt rolls back with its answer and can then be adopted once", async () => {
	let rolledBack = false;
	let retried = false;
	const fixture = await textAnswerFixture({
		configureQueue(queue) {
			const register = queue.registerHandler;
			queue.registerHandler = (handler) => {
				if (handler.kind !== GENERATE_KIND) {
					register(handler);
					return;
				}
				register({
					...handler,
					settleInTransaction(db, claim, input, outcome) {
						if (outcome.type !== "success" || !claim.subjectRef)
							return handler.settleInTransaction(db, claim, input, outcome);
						if (rolledBack) {
							expect(
								answerRun(db, claim.subjectRef)?.answer_adoption,
							).toBeNull();
							expect(byId(db, claim.subjectRef)?.status).toBe("running");
							expect(fixture.inference.lastAccepted().llm).toBeNull();
							retried = true;
							return handler.settleInTransaction(db, claim, input, outcome);
						}
						db.exec("SAVEPOINT fixture_adoption");
						expect(handler.settleInTransaction(db, claim, input, outcome)).toBe(
							"applied",
						);
						expect(
							answerRun(db, claim.subjectRef)?.answer_adoption,
						).toBeTruthy();
						expect(fixture.inference.lastAccepted().llm).toBeNull();
						db.exec("ROLLBACK TO fixture_adoption");
						db.exec("RELEASE fixture_adoption");
						expect(answerRun(db, claim.subjectRef)?.answer_adoption).toBeNull();
						expect(byId(db, claim.subjectRef)?.status).toBe("running");
						rolledBack = true;
						expect(handler.settleInTransaction(db, claim, input, outcome)).toBe(
							"applied",
						);
						// Abort the outer write so the queue retries this same outcome.
						throw new WriterBusyError();
					},
				});
			};
		},
	});
	try {
		fixture.queue.start();
		const run = await fixture.submit("Adopt this reply.");
		const completed = await fixture.dialogue.waitForTerminal(run.id, {
			pollMs: 2,
		});
		expect(rolledBack).toBe(true);
		expect(retried).toBe(true);
		expect(completed?.status).toBe("completed");
		expect(fixture.dialogue.answerText(run.id)).toBe(fixtureAnswer);
		const proof = fixture.store.read(
			(db) => answerRun(db, run.id)?.answer_adoption,
		);
		expect(proof).toBeTruthy();
		const { requestId, attemptId } = JSON.parse(proof!) as {
			requestId: string;
			attemptId: string;
		};
		await waitFor(() => fixture.inference.lastAccepted().llm !== null);
		expect(
			fixture.inference
				.inspectAttempts(requestId)
				.filter((attempt) => attempt.accepted === 1)
				.map((attempt) => attempt.id),
		).toEqual([attemptId]);
		expect(fixture.inference.validRequest(requestId)).toBe(true);
		expect(fixture.inference.lastAccepted().llm).toBeTruthy();

		await fixture.close();
		const reopened = openStore(fixture.dbPath, dialogueMigrationList());
		try {
			expect(
				reopened.read((db) => answerRun(db, run.id)?.answer_adoption),
			).toBe(proof);
			const conversation = createConversationService(reopened);
			expect(conversation.message(completed!.answerMessageId!)?.text).toBe(
				fixtureAnswer,
			);
		} finally {
			await reopened.close();
		}
	} finally {
		await fixture.close();
		fixture.remove();
	}
});

test("SQLite cancellation refuses a successful receipt held before settlement", async () => {
	const fixture = await textAnswerFixture();
	let received: Receipt | undefined;
	const release = Promise.withResolvers<void>();
	const execute = fixture.inference.executeStream;
	fixture.inference.executeStream = async (...args) => {
		const receipt = await execute(...args);
		if (args[3] && receipt.value === fixtureAnswer) {
			received = receipt;
			await release.promise;
		}
		return receipt;
	};
	try {
		fixture.queue.start();
		const run = await fixture.submit("Hold the receipt until cancellation.");
		await waitFor(() => received !== undefined);
		const receipt = received!;
		expect(
			fixture.store.read((db) =>
				fixture.inference.validateReceiptInTransaction(db, receipt),
			),
		).toBe(true);
		expect((await fixture.dialogue.cancel(run.id))?.status).toBe("cancelled");
		release.resolve();
		await waitFor(() => fixture.queue.get(run.jobId!)?.state === "cancelled");
		expect(fixture.dialogue.answerText(run.id)).toBeNull();
		expect(
			fixture.store.read((db) => answerRun(db, run.id)?.answer_adoption),
		).toBeNull();
		expect(fixture.inference.inspectRequest(receipt.requestId)?.status).toBe(
			"pending",
		);
		expect(
			fixture.inference.inspectRequest(receipt.requestId)?.completedAt,
		).not.toBeNull();
		expect(
			fixture.store.read((db) =>
				fixture.inference.validateReceiptInTransaction(db, receipt),
			),
		).toBe(false);
		expect(fixture.inference.lastAccepted().llm).toBeNull();
	} finally {
		release.resolve();
		await fixture.close();
		fixture.remove();
	}
});

test("cancelling a typed edit before its first claim uses the run's SQLite state", async () => {
	const fixture = await textAnswerFixture();
	try {
		const original = await fixture.submit("Original question.");
		const edit = await fixture.dialogue.resubmit(
			"main",
			original.inputMessageId,
			{
				requestId: crypto.randomUUID(),
				text: "Edited question.",
			},
		);
		if (!edit.ok) throw new Error(edit.code);
		const requestFor = (runId: string) =>
			fixture.store.read((db) =>
				fixture.inference.requestFor(db, runId, "llm"),
			)!;
		const editedRequest = requestFor(edit.run.id);
		expect(fixture.dialogue.get(original.id)?.status).toBe("cancelled");
		expect(fixture.inference.liveRequest(requestFor(original.id))).toBe(false);
		expect(fixture.inference.liveRequest(editedRequest)).toBe(true);
		expect(edit.run.status).toBe("queued");

		expect((await fixture.dialogue.cancel(edit.run.id))?.status).toBe(
			"cancelled",
		);
		expect(fixture.queue.get(edit.run.jobId!)?.state).toBe("cancelled");
		expect(fixture.inference.liveRequest(editedRequest)).toBe(false);
		const inspected = fixture.inference.inspectRequest(editedRequest);
		expect(inspected?.status).toBe("pending");
		expect(inspected?.completedAt).toEqual(expect.any(Number));
	} finally {
		await fixture.close();
		fixture.remove();
	}
});

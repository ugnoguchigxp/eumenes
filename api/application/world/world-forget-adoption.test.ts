import { expect, test } from "bun:test";
import {
	boot,
	CLAIM_TEXT,
	finish,
	happy,
	QUESTION,
	SCOPE,
	workerError,
} from "./world-research.fixture";

test("a World claim forgotten after the worker read it cannot support a report while the intake is pending", async () => {
	let forget: () => Promise<void>;
	const h = await boot(
		[
			happy[0]!,
			happy[1]!,
			async (packet) => {
				const report = finish(packet, CLAIM_TEXT);
				await forget();
				return report;
			},
		],
		{ feed: false },
	);
	let intake: string | undefined;
	forget = async () => {
		const result = await h.store.write((db) =>
			h.world.curation.forgetClaimsInTransaction(db, {
				scope: SCOPE,
				claimIds: ["claim-1"],
			}),
		);
		if (result.status !== "accepted") throw new Error(result.status);
		intake = result.forgetId;
	};
	const { execution } = await h.ask(QUESTION);
	expect(intake).toBeDefined();
	expect(h.world.lifecycle.forgetStatus(intake!)).toMatchObject({
		state: "pending",
		complete: false,
	});
	expect(execution.status).toBe("failed");
	expect(workerError(h)).toEqual({ error_code: "evidence_invalidated" });
	expect(h.reported()).not.toContain('"kind":"world_claim"');
	expect(h.reported()).not.toContain(CLAIM_TEXT);
});

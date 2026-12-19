import { expect, test } from "bun:test";
import {
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ClaudeService } from "../src/claude-service";
import type { ClaudeObservation, ClaudeStart } from "../src/claude-contracts";

test("a protected turn exposes live text without writing question, scope or output into runner records", async () => {
	const root = mkdtempSync(join(realpathSync(tmpdir()), "runner-project-"));
	const cwd = join(root, "checkout");
	const data = join(root, "runner");
	mkdirSync(cwd);
	const marker = "PRIVATE_PROJECT_ONLY";
	const file = join(cwd, marker);
	writeFileSync(file, "");
	const workId = crypto.randomUUID();
	const questionId = crypto.randomUUID();
	const deadline = Date.now() + 3000;
	const spec: ClaudeStart = {
		id: crypto.randomUUID(),
		workId,
		generation: 0,
		instruction: marker,
		priorExecutionId: null,
		maxTurns: 2,
		readOnly: true,
		deadline,
		projectRun: {
			projectId: crypto.randomUUID(),
			requestId: crypto.randomUUID(),
			versionId: crypto.randomUUID(),
			taskId: crypto.randomUUID(),
		},
		supervised: {
			lease: {
				ownerRef: `claude-code-work:${workId}`,
				executorId: "fixture",
				epoch: workId,
				slot: "read",
			},
			authorization: {
				mode: "read",
				workspaceRef: "fixture",
				targetRevision: "v1",
				readablePaths: [file],
				writablePaths: [],
				checks: [],
				deadline,
			},
		},
	};
	const rendered: string[] = [];
	let verified = false;
	const make = () =>
		new ClaudeService(
			data,
			cwd,
			() => ({
				cwd,
				executable: "fixture",
				env: {},
				instruction: marker,
				projectInstructions: "",
				deadline,
				maxTurns: 2,
				tools: ["Read"],
				authorize: () => true,
				validateAccount: () => true,
			}),
			async (input, signal) => {
				expect(input.projectPrivate).toBe(true);
				input.onSession(marker);
				input.onNarration?.(marker);
				input.onEvidence("1", marker, {
					kind: "read",
					path: file,
					targetRevision: "v1",
					text: marker,
				});
				await input.ask(
					{
						id: questionId,
						prompt: marker,
						options: [marker],
						expiresAt: deadline,
					},
					signal,
				);
				return {
					result: {
						text: marker,
						ok: true,
						turns: 1,
						subtype: marker,
						errorDetail: marker,
					},
					stderrExcerpt: marker,
					managedExecutionStopped: true,
					aborted: signal.aborted,
					evidenceCount: 1,
				};
			},
			undefined,
			{
				allowed: () => verified,
				output: (_id, text) => rendered.push(text),
			},
		);
	let service = make();
	const inspect = () =>
		service.request({ operation: "inspect", id: spec.id }) as ClaudeObservation;
	const assertOnlyReceipt = () => {
		const dir = join(data, spec.id);
		expect(readdirSync(dir)).toEqual(["receipt.json"]);
		const text = readFileSync(join(dir, "receipt.json"), "utf8");
		expect(text).not.toContain(marker);
		expect(JSON.parse(text).spec.projectRun).toEqual(spec.projectRun);
	};
	try {
		expect(() => service.request({ operation: "start", spec })).toThrow(
			"claude_project_runner_unverified",
		);
		verified = true;
		service.request({ operation: "start", spec });
		expect(inspect().question?.prompt).toBe(marker);
		expect(rendered).toEqual([marker, marker]);
		assertOnlyReceipt();
		service.request({
			operation: "present",
			id: spec.id,
			questionId,
			expiresAt: deadline,
		});
		service.request({
			operation: "reply",
			id: spec.id,
			questionId,
			operationId: crypto.randomUUID(),
			answer: marker,
		});
		for (let i = 0; i < 30 && inspect().state !== "finished"; i++)
			await Bun.sleep(10);
		expect(inspect().summary).toBe(marker);
		assertOnlyReceipt();
		await service.close();
		service = make();
		expect(inspect().state).toBe("finished");
		expect(inspect().summary).toBeUndefined();
		expect(inspect().structuredEvidence).toBeUndefined();
		expect(
			service.request({ operation: "narration", id: spec.id, after: 0 }),
		).toEqual({ items: [], next: 0 });
	} finally {
		await service.close();
		rmSync(root, { recursive: true, force: true });
	}
});

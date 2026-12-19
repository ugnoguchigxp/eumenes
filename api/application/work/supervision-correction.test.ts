import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import {
	mkdtempSync,
	realpathSync,
	writeFileSync,
	rmSync,
	readFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	fixture,
	plan,
	proposal,
} from "../../domains/development-supervision/test/fixture";
import { migrations } from "../../domains/kanban";
import { claudeInputDigest } from "../../domains/coding";
import { supervisionWorkspace } from "./supervision-workspace";

test("a released boundary edit can be corrected after restart without touching the operator's diff", async () => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "eumenes-acceptance-")));
	try {
		const git = (...args: string[]) =>
			execFileSync("git", ["-C", root, ...args], { encoding: "utf8" }).trim();
		const file = join(root, "boundary.ts"),
			testFile = join(root, "boundary.test.ts"),
			other = join(root, "draft.txt");
		git("init", "-q");
		writeFileSync(file, "export const inside = (x:number) => x < 1;");
		writeFileSync(
			testFile,
			'import { expect, test } from "bun:test"; import { inside } from "./boundary"; test("inclusive end", () => {expect(inside(2)).toBe(true); expect(inside(3)).toBe(false)});',
		);
		writeFileSync(other, "base");
		git("add", ".");
		git(
			"-c",
			"user.email=test@example.invalid",
			"-c",
			"user.name=Fixture",
			"-c",
			"commit.gpgsign=false",
			"commit",
			"-qm",
			"base",
		);
		writeFileSync(other, "operator");
		const targetRevision = git("rev-parse", "HEAD");
		const author = proposal("edit", "Boundary", {
			assignee: "claude",
			readablePaths: [file],
			writablePaths: [file],
			checks: [],
			instruction: "Include the end.",
			acceptance: ["End included"],
		});
		const reviewer = proposal("read", "Review", {
			assignee: "codex",
			readablePaths: [file],
			dependencies: [0],
		});
		const check = {
			executable: process.execPath,
			args: ["test", "boundary.test.ts"],
			cwd: root,
		};
		const regression = proposal("verify", "Regression", {
			assignee: "claude",
			readablePaths: [file, testFile],
			checks: [check],
			dependencies: [0, 1],
		});
		const runCheck = () =>
			Bun.spawnSync([check.executable, ...check.args], { cwd: root });
		const request =
			"Please fix the source, review it, correct findings and run the regression check.";
		const evidence: string[] = [];
		const f = await fixture(
			(d) => {
				if ("amendments" in d)
					return {
						mode: "edit",
						requirements: [
							{ kind: "check", label: "Regression", assignee: "claude" },
							{ kind: "read", label: "Review", assignee: "codex" },
							{ kind: "edit", label: "Include the end", assignee: "claude" },
						],
						repairQuote: "correct findings",
					};
				if ("researchRemaining" in d)
					return plan([author, reviewer, regression]);
				if ("audit" in d)
					return evidence.length === 2
						? {
								matches: [],
								remaining: ["End excluded"],
								repair: { edit: 0, finding: 1, ref: evidence[1] },
							}
						: {
								matches: [
									{ condition: 0, task: 2, ref: evidence[4] },
									{ condition: 1, task: 1, ref: evidence[3] },
									{ condition: 2, task: 0, ref: evidence[2] },
								],
								remaining: [],
								repair: null,
							};
				return evidence.length === 2
					? { action: "finish", status: "partial", reason: "End excluded" }
					: { action: "accept", reason: "Observed.", refs: [evidence.at(-1)] };
			},
			request,
			false,
			undefined,
			supervisionWorkspace(root, "test"),
			migrations,
		);
		try {
			for (let i = 0; i < 4; i++) {
				await f.waitFor(() => f.children.size === i + 1);
				const child = [...f.children.values()].at(-1)!;
				if (i === 1) {
					const before = runCheck();
					expect(before.exitCode).toBe(1);
					expect(before.stderr.toString()).toContain("(fail) inclusive end");
					await f.restart();
				}
				if (i === 2) expect(child.start.request).toContain("End excluded");
				if (i % 2 === 0)
					writeFileSync(
						file,
						"export const inside = (x:number) => x " +
							(i === 2 ? "<=" : "<") +
							" 2;",
					);
				const executionId = child.executionId!;
				evidence.push(executionId);
				f.complete(child, [
					{
						executionId,
						ref: executionId,
						kind: i % 2 ? "read" : "edit",
						path: file,
						inputDigest: claudeInputDigest([file])!,
						targetRevision,
						text: "Boundary observation",
					},
				]);
			}
			await f.waitFor(() => f.children.size === 5);
			const verifier = [...f.children.values()].at(-1)!;
			const executionId = verifier.executionId!;
			const approved = f.grant(verifier, "continue")?.scope.checks;
			expect(approved).toEqual([check]);
			const after = runCheck();
			expect(after.exitCode).toBe(0);
			evidence.push(executionId);
			f.complete(verifier, [
				{
					kind: "check",
					executionId,
					ref: executionId,
					check,
					passed: after.exitCode === 0,
					inputDigest: claudeInputDigest([file, testFile])!,
					targetRevision,
					text: "Inclusive end passed.",
				},
			]);
			await f.waitFor(() => !!f.view().result);
			expect(
				f.view().result?.developmentSource?.supervision?.checks,
			).toContainEqual(
				expect.objectContaining({ ref: executionId, status: "passed" }),
			);
			expect(f.view().result?.status).toBe("completed");
			expect(f.children.size).toBe(5);
			expect(readFileSync(other, "utf8")).toBe("operator");
			expect(readFileSync(file, "utf8")).toContain("<= 2");
		} finally {
			await f.close();
		}
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
}, 15000);

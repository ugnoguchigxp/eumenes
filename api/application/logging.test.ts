import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { waitFor } from "../infrastructure/wait-for";

test("real backend persists startup, correlated job failure and final shutdown without credentials or conversation text", async () => {
	const dir = mkdtempSync(join(tmpdir(), "eumenes-log-process-"));
	const file = join(dir, "logs/api.jsonl");
	const token = "fixture-token-for-logging-process-only";
	const child = Bun.spawn([process.execPath, "api/application/server.ts"], {
		cwd: resolve(import.meta.dir, "../.."),
		stdout: "pipe",
		stderr: "pipe",
		env: {
			...process.env,
			EUMENES_DB: join(dir, "db.sqlite3"),
			EUMENES_TOOLCHAIN_ENABLED: "0",
			EUMENES_CLAUDE_WORK_RUNNER_AUTOSTART: "0",
			EUMENES_PORT: "0",
			EUMENES_HOST: "127.0.0.1",
			EUMENES_API_TOKEN: token,
			EUMENES_SECRET_KEY: "",
			EUMENES_LOG_FILE: "",
			EUMENES_LOG_LEVEL: "info",
			LARM_API_TOKEN: "",
			LARM_CONTROL_TOKEN: "",
		},
	});
	const stderr = new Response(child.stderr).text();
	const stdout = new Response(child.stdout).text();
	function entries() {
		return existsSync(file)
			? readFileSync(file, "utf8")
					.trim()
					.split("\n")
					.filter(Boolean)
					.map((line) => JSON.parse(line))
			: [];
	}
	try {
		// The server listens first and answers only "starting" until recovery and start are done.
		let ready = false;
		await waitFor(
			() => {
				ready = entries().some((entry) => entry.event === "server.ready");
				return ready || child.exitCode !== null;
			},
			{ timeout: 10000 },
		);
		expect(ready).toBe(true);
		const { port } = entries().find(
			(entry) => entry.event === "server.listening",
		);
		const base = `http://127.0.0.1:${port}`;
		const requestId = crypto.randomUUID();
		const response = await fetch(`${base}/api/runs`, {
			method: "POST",
			headers: {
				Authorization: `Bearer ${token}`,
				"Content-Type": "application/json",
			},
			body: JSON.stringify({
				requestId,
				conversationId: "main",
				text: "PRIVATE-CONVERSATION-FIXTURE",
			}),
		});
		expect(response.status).toBe(202);
		const run = (await response.json()) as { id: string; jobId: string };
		await waitFor(() =>
			entries().some(
				(entry) => entry.event === "queue.settled" && entry.jobId === run.jobId,
			),
		);
		const records = entries();
		expect(
			records.find((entry) => entry.event === "dialogue.accepted"),
		).toMatchObject({
			httpRequestId: response.headers.get("X-Request-Id"),
			requestId,
			runId: run.id,
			jobId: run.jobId,
		});
		expect(
			records.find((entry) => entry.event === "dialogue.generation_started"),
		).toMatchObject({ requestId, runId: run.id, jobId: run.jobId });
		expect(
			// The memory agent's background job also fails on the unconfigured LARM; select the run's own job.
			records.find(
				(entry) =>
					entry.event === "inference.attempt_failed" &&
					entry.jobId === run.jobId,
			),
		).toMatchObject({
			runId: run.id,
			subjectId: run.id,
			jobId: run.jobId,
			reason: "larm_base_url_unconfigured",
		});
		expect(
			records.find(
				(entry) => entry.event === "queue.settled" && entry.jobId === run.jobId,
			),
		).toMatchObject({ jobId: run.jobId, status: "failed" });
		child.kill("SIGTERM");
		expect(await child.exited).toBe(0);
		expect(entries().at(-1).event).toBe("server.shutdown_completed");
		expect(await stdout).toBe("");
		const text = readFileSync(file, "utf8") + (await stderr);
		expect(text).not.toContain(token);
		expect(text).not.toContain("PRIVATE-CONVERSATION-FIXTURE");
		expect(
			records.filter(
				(entry) => entry.event === "http.completed" && entry.method === "GET",
			),
		).toHaveLength(0);
	} finally {
		if (child.exitCode === null) child.kill("SIGKILL");
		await child.exited;
		rmSync(dir, { recursive: true, force: true });
	}
}, 15000);

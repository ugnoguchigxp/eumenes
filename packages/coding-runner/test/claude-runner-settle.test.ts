import { afterEach, expect, test } from "bun:test";
import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ClaudeService } from "../src/claude-service";
import { atomicWrite } from "../src/storage";
import { RUNNER_CODE } from "../src/runner-code";

const dirs: string[] = [];
const services: ClaudeService[] = [];
afterEach(async () => {
	for (const service of services.splice(0)) await service.close();
	for (const dir of dirs.splice(0))
		rmSync(dir, { recursive: true, force: true });
});

const unused = () => {
	throw new Error("unused");
};

/** A runner root holding one receipt a previous runner left unconfirmed. */
function leftBehind(extra: Record<string, unknown>, observation = {}) {
	const dir = realpathSync(
		mkdtempSync(join(tmpdir(), "eumenes-claude-settle-")),
	);
	dirs.push(dir);
	const root = join(dir, "root");
	mkdirSync(join(dir, "workspace"));
	mkdirSync(root, { mode: 0o700 });
	const id = crypto.randomUUID();
	mkdirSync(join(root, id), { mode: 0o700 });
	atomicWrite(join(root, id, "receipt.json"), {
		spec: { id, workId: "w", readOnly: false, generation: 1 },
		digest: "d",
		observation: {
			executionId: id,
			seq: 3,
			state: "unknown",
			managedExecutionStopped: false,
			...observation,
		},
		...extra,
	});
	const open = (idle?: { exit(): void }) => {
		const service = new ClaudeService(
			root,
			join(dir, "workspace"),
			unused,
			unused,
			idle,
		);
		services.push(service);
		return service;
	};
	const receipt = () =>
		JSON.parse(readFileSync(join(root, id, "receipt.json"), "utf8")) as {
			observation: { state: string; managedExecutionStopped: boolean };
			recovery?: string;
		};
	return { open, receipt };
}
const ready = (service: ClaudeService) =>
	(service.request({ operation: "health" }) as { ready: boolean }).ready;

test("an execution whose CLI never started no longer quarantines the next runner", () => {
	// 2026-12-05: the CLI had been deleted by its update; the SDK failed before spawning.
	const h = leftBehind(
		{},
		{
			resultSubtype: "error_exception",
			errorDetail: "ReferenceError",
			eventCount: 0,
		},
	);
	expect(ready(h.open())).toBe(true);
	expect(h.receipt().observation).toMatchObject({
		state: "failed",
		managedExecutionStopped: true,
	});
	expect(h.receipt().recovery).toBe("process_exit");
});

test("an execution whose CLI process is gone is settled; one still alive keeps the runner quarantined", () => {
	const gone = leftBehind({ processId: 2_147_483_000 });
	expect(ready(gone.open())).toBe(true);
	expect(gone.receipt().observation.state).toBe("stopped");
	const alive = leftBehind({ processId: process.pid });
	expect(ready(alive.open())).toBe(false);
	expect(alive.receipt().observation.state).toBe("unknown");
});

test("health names the runner's code, and a stale runner leaves when told, only when idle", () => {
	const h = leftBehind({ processId: 2_147_483_000 });
	let exited = 0;
	const service = h.open({ exit: () => exited++ });
	const health = service.request({ operation: "health" }) as {
		code: string;
		instance: string;
	};
	expect(health.code).toBe(RUNNER_CODE);
	expect(
		service.request({
			operation: "retire_stale",
			instance: crypto.randomUUID(),
		}),
	).toEqual({ accepted: false });
	expect(
		service.request({ operation: "retire_stale", instance: health.instance }),
	).toEqual({ accepted: true });
	expect(exited).toBe(1);
	// A runner without idleMs never leaves for being idle.
	expect(
		service.request({ operation: "retire_idle", instance: health.instance }),
	).toEqual({ accepted: false });
});

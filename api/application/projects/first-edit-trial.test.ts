import { test, expect, afterEach } from "bun:test";
import {
	mkdtempSync,
	mkdirSync,
	realpathSync,
	readFileSync,
	renameSync,
	writeFileSync,
	rmSync,
	lstatSync,
	existsSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { TaskRuntime } from "./execution";
import { firstEditTrial } from "./first-edit-trial";

const clean: (() => Promise<void>)[] = [];
afterEach(async () => {
	for (const close of clean.splice(0)) await close();
});

function fixture(mode = "normal") {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "trial-gate-")));
	const root = join(dir, "work");
	const id = crypto.randomUUID(),
		control = join(dir, id);
	mkdirSync(control, { mode: 0o700 });
	mkdirSync(root);
	const info = lstatSync(root, { bigint: true });
	const spec = {
		projectId: crypto.randomUUID(),
		requestId: crypto.randomUUID(),
		versionId: crypto.randomUUID(),
		itemId: "T1",
		file: "board.js",
		workspace: "folder:" + id,
		root,
		device: String(info.dev),
		inode: String(info.ino),
		until: Date.now() + 60_000,
	};
	writeFileSync(join(control, "arm.json"), JSON.stringify(spec));
	const task = {
		...spec,
		id: crypto.randomUUID(),
		runId: crypto.randomUUID(),
		executionId: crypto.randomUUID(),
		assignee: "claude-code" as const,
		state: "starting" as const,
		seq: 0,
		observed: Date.now(),
		questionId: null,
	};
	const run = {
		...spec,
		id: task.runId,
		deadline: spec.until,
		settled: 0,
		revoked: 0,
	};
	const item = {
		id: "T1",
		workspaceRef: task.workspace,
		mode: "edit",
		after: [],
		readablePaths: ["board.js"],
		writablePaths: ["board.js"],
	};
	const args = [
		task,
		run,
		item,
		{ version: { payload: { tasks: [item] } } },
		[],
		[],
		() => true,
	] as unknown as Parameters<TaskRuntime["start"]>;
	const count = { starts: 0, stops: 0, cancels: 0, grants: 0 };
	const observation = {
		executionId: task.executionId,
		seq: 1,
		state: "running" as const,
		managedExecutionStopped: false,
	};
	const firstRequest = crypto.randomUUID();
	const runtime: TaskRuntime = {
		available: () => true,
		current: () => true,
		answer: async () => {},
		async start() {
			count.starts++;
			if (mode === "failure") throw Error("launch_failed");
			if (mode === "exit")
				return {
					...observation,
					state: "finished",
					managedExecutionStopped: true,
				};
			if (mode === "question") return { ...observation, state: "waiting" };
			return observation;
		},
		async inspect(_, allowed) {
			const toolRequests = Array.from(
				{ length: mode === "parallel" ? 2 : 1 },
				() => ({
					id: mode === "replaced" ? crypto.randomUUID() : firstRequest,
					tool:
						mode === "shell"
							? ("Bash" as const)
							: mode === "read" && !count.grants
								? ("Read" as const)
								: ("Write" as const),
				}),
			);
			for (const request of toolRequests) if (allowed(request)) count.grants++;
			return { ...observation, toolRequests };
		},
		async stop() {
			count.stops++;
			return mode === "missing"
				? null
				: { ...observation, state: "stopped", managedExecutionStopped: true };
		},
	};
	const create = () =>
		firstEditTrial(
			runtime,
			dir,
			() => root,
			async () => {
				count.cancels++;
			},
			() => run,
		);
	const guard = create();
	clean.push(async () => {
		await guard.stop(task, run).catch(() => {});
		rmSync(dir, { recursive: true, force: true });
	});
	const reason = () =>
		JSON.parse(readFileSync(join(control, "stop.json"), "utf8")).reason;
	return { guard, create, count, task, run, args, reason, root, control };
}

test("one grant survives delayed file events; first real write stops and cancels before another approval", async () => {
	const f = fixture();
	await f.guard.start(...f.args);
	await Promise.all([
		f.guard.inspect(f.task, () => true),
		f.guard.inspect(f.task, () => true),
	]);
	expect(f.count.grants).toBe(1);
	writeFileSync(join(f.root, "board.js"), "");
	await Bun.sleep(40);
	expect(f.count.stops).toBe(0);
	writeFileSync(join(f.root, "board.js"), "fixture-change");
	for (let n = 0; n < 100 && !f.count.stops; n++) await Bun.sleep(10);
	expect(f.count).toEqual({ starts: 1, grants: 1, stops: 1, cancels: 1 });
	expect(f.reason()).toBe("first_edit");
	expect((await f.guard.stop(f.task, f.run))?.managedExecutionStopped).toBe(
		true,
	);
	expect(existsSync(join(f.control, "confirmed.json"))).toBe(true);
});

test.each(["parallel", "shell", "failure", "exit", "question"] as const)(
	"refuse further work after %s",
	async (mode) => {
		const f = fixture(mode);
		await f.guard.start(...f.args);
		if (["parallel", "shell"].includes(mode))
			await f.guard.inspect(f.task, () => true);
		expect(f.count).toEqual({ starts: 1, grants: 0, stops: 1, cancels: 1 });
		expect(f.reason()).toBe(
			mode === "failure"
				? "start_failed"
				: mode === "exit"
					? "exited_before_stop"
					: mode === "question"
						? "question"
						: "unexpected_tool",
		);
		await expect(f.create().start(...f.args)).rejects.toThrow(
			"project_trial_denied",
		);
		expect(f.count.starts).toBe(1);
	},
);

test("a scoped read before Write does not count as an edit or consume the grant", async () => {
	const f = fixture("read");
	await f.guard.start(...f.args);
	await f.guard.inspect(f.task, () => true);
	expect(f.count.grants).toBe(1);
	expect(existsSync(join(f.control, "grant.json"))).toBe(false);
	await f.guard.inspect(f.task, () => true);
	await f.guard.inspect(f.task, () => true);
	expect(f.count.grants).toBe(2);
	expect(existsSync(join(f.control, "grant.json"))).toBe(true);
	expect(f.count.stops).toBe(0);
});

test("a substituted approval request cannot use the one grant", async () => {
	const f = fixture("replaced");
	await f.guard.start(...f.args);
	await f.guard.inspect(f.task, () => true);
	expect(f.count.grants).toBe(0);
	expect(f.reason()).toBe("grant_changed");
});

test("a restart cannot issue another grant or manufacture stop confirmation", async () => {
	const f = fixture("missing");
	await f.guard.start(...f.args);
	const restart = f.create();
	expect(await restart.inspect(f.task, () => true)).toBeNull();
	expect(f.count.grants).toBe(0);
	await expect(restart.start(...f.args)).rejects.toThrow(
		"project_trial_denied",
	);
	expect(existsSync(join(f.control, "confirmed.json"))).toBe(false);
	expect(f.count.starts).toBe(1);
});

test("a different project, worker or version cannot start", async () => {
	const f = fixture();
	for (const patch of [
		{ versionId: crypto.randomUUID() },
		{ projectId: crypto.randomUUID() },
	]) {
		await expect(
			f.guard.start(
				f.task,
				{ ...f.run, ...patch },
				f.args[2],
				f.args[3],
				[],
				[],
				() => true,
			),
		).rejects.toThrow("project_trial_denied");
	}
	await expect(
		f.guard.start(
			{ ...f.task, assignee: "codex-cli" },
			f.run,
			f.args[2],
			f.args[3],
			[],
			[],
			() => true,
		),
	).rejects.toThrow("project_trial_denied");
	expect(f.count.starts).toBe(0);
});

test("an ordinary folder is unchanged, while an unarmed trial is closed", async () => {
	const f = fixture();
	rmSync(join(f.control, "arm.json"));
	await expect(f.guard.start(...f.args)).rejects.toThrow(
		"project_trial_denied",
	);
	expect(f.count.starts).toBe(0);
	const other = { ...f.task, workspace: "folder:" + crypto.randomUUID() };
	await f.guard.start(other, f.run, f.args[2], f.args[3], [], [], () => true);
	await f.guard.inspect(other, () => true);
	expect(f.count.starts).toBe(1);
	expect(f.count.grants).toBe(1);
});

test("a recreated folder with the same name is not the authorized directory", async () => {
	const f = fixture();
	renameSync(f.root, f.root + "-old");
	mkdirSync(f.root);
	await expect(f.guard.start(...f.args)).rejects.toThrow(
		"project_trial_denied",
	);
	expect(f.count.starts).toBe(0);
});

test("deadline stops the idle worker even if the supervisor stops polling", async () => {
	const f = fixture();
	await f.guard.start(
		f.task,
		{ ...f.run, deadline: Date.now() + 40 },
		f.args[2],
		f.args[3],
		[],
		[],
		() => true,
	);
	for (let n = 0; n < 100 && !f.count.stops; n++) await Bun.sleep(10);
	expect(f.reason()).toBe("deadline");
	expect(f.count).toEqual({ starts: 1, grants: 0, stops: 1, cancels: 1 });
});

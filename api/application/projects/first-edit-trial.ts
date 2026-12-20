import {
	lstatSync,
	readFileSync,
	readdirSync,
	realpathSync,
	watch,
	writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import {
	projectSupervision as ledger,
	type ProjectTaskRef,
	type ProjectRunRef,
} from "../../domains/development-supervision";
import type { SqliteStore } from "../../infrastructure/sqlite";
import { ProjectStartRejected, type TaskRuntime } from "./execution";

type Observation = Awaited<ReturnType<TaskRuntime["inspect"]>>;

/** Only the local test operator can arm a folder. Nothing in the worker's
 * writable workspace can grant permission or re-arm a previous trial. */
const ticket = z.strictObject({
	projectId: z.uuid(),
	requestId: z.uuid(),
	versionId: z.uuid(),
	itemId: z.string().min(1),
	workspace: z.string(),
	root: z.string(),
	device: z.string(),
	inode: z.string(),
	file: z.string().regex(/^[a-zA-Z0-9_-]+\.[a-zA-Z0-9]+$/),
	until: z.number().int(),
});
function directory(path: string) {
	const stat = lstatSync(path, { bigint: true });
	if (!stat.isDirectory() || realpathSync(path) !== path)
		throw Error("invalid_trial_directory");
	return { device: String(stat.dev), inode: String(stat.ino) };
}
function writeOnce(dir: string, name: string, data: object) {
	writeFileSync(
		join(dir, name + ".json"),
		JSON.stringify({ at: Date.now(), ...data }),
		{ flag: "wx", mode: 0o600 },
	);
}
function trialDir(parent: string, workspace: string) {
	if (!/^folder:[a-f0-9-]{36}$/i.test(workspace)) return;
	const path = join(parent, workspace.slice(7));
	if (lstatSync(path, { throwIfNoEntry: false })) return path;
}

export function firstEditTrial(
	runtime: TaskRuntime,
	parent: string,
	resolve: (workspace: string, project: string) => string | undefined,
	cancel: (run: ProjectRunRef) => Promise<unknown>,
	runFor: (task: ProjectTaskRef) => ProjectRunRef | null | undefined,
): TaskRuntime {
	const active = new Map<string, ReturnType<typeof monitor>>();
	function monitor(
		dir: string,
		task: ProjectTaskRef,
		run: ProjectRunRef,
		spec: z.infer<typeof ticket>,
	) {
		const id = task.executionId;
		const file = join(spec.root, spec.file);
		let issued = false;
		let reads = 0;
		let stopping: Promise<Observation> | undefined;
		let observed: Observation = null;
		function halt(reason: string) {
			if (stopping) return stopping;
			clearInterval(poll);
			watcher.close();
			const at = Date.now();
			const pending = runtime.stop(task, run).catch(() => null);
			try {
				writeOnce(dir, "stop", {
					id,
					reason,
					at,
					reads,
					pending: observed?.toolRequests?.map((t) => t.tool) ?? [],
					alreadyExited: !!observed?.managedExecutionStopped,
				});
			} catch {
				/* fail closed */
			}
			stopping = Promise.all([pending, cancel(run)]).then(([result]) => result);
			void stopping.catch(() => {});
			return stopping;
		}
		const check = () => {
			if (stopping) return;
			try {
				const current = directory(spec.root);
				if (current.device !== spec.device || current.inode !== spec.inode)
					return void halt("replaced");
				const entries = readdirSync(spec.root);
				if (entries.some((name) => name !== spec.file))
					return void halt("unexpected_file");
				const stat = lstatSync(file, { throwIfNoEntry: false });
				if (stat && (!stat.isFile() || stat.nlink !== 1 || !issued))
					return void halt("unexpected_file");
				if (stat?.size) return void halt("first_edit");
				if (Date.now() >= deadline) return void halt("deadline");
			} catch {
				void halt("unavailable");
			}
		};
		const deadline = Math.min(Date.now() + 90_000, run.deadline, spec.until);
		const watcher = watch(spec.root, check);
		const poll = setInterval(check, 20);
		watcher.on("error", () => {
			void halt("watch_failed");
		});
		async function observe(value: Observation) {
			observed = value;
			check();
			if (!value || value.executionId !== id || value.state === "unknown")
				return halt("unavailable");
			if (value.question || value.state === "waiting") return halt("question");
			if (value.managedExecutionStopped) return halt("exited_before_stop");
			return stopping ?? value;
		}
		return {
			halt,
			observe,
			async inspect(authorized: () => boolean) {
				// inspect(false) is a non-approving snapshot. Every supervised tool,
				// including Bash, needs a separate approval from this runtime.
				const value = await observe(await runtime.inspect(task, () => false));
				if (stopping) return stopping;
				const pending = value?.toolRequests ?? [];
				if (!pending.length) return value;
				if (issued) return value; // No further approval, even while a notification is delayed.
				const next = pending[0];
				if (next?.tool === "AskUserQuestion") return halt("question");
				if (
					pending.length !== 1 ||
					!next ||
					(next.tool !== "Write" && next.tool !== "Read")
				)
					return halt("unexpected_tool");
				if (!authorized() || readdirSync(spec.root).length)
					return halt("not_authorized");
				if (next.tool === "Write") {
					issued = true;
					writeOnce(dir, "grant", { id, tool: next.id, reads });
				}
				let used = false;
				const result = await runtime.inspect(task, (request) => {
					if (
						used ||
						stopping ||
						request?.id !== next.id ||
						request.tool !== next.tool ||
						(next.tool === "Read" && issued) ||
						!authorized()
					)
						return false;
					used = true;
					if (next.tool === "Read") reads++;
					return true;
				});
				return used ? observe(result) : halt("grant_changed");
			},
		};
	}
	function confirmed(dir: string, task: ProjectTaskRef, value: Observation) {
		if (
			value?.executionId === task.executionId &&
			value.managedExecutionStopped
		) {
			active.delete(task.executionId);
			try {
				writeOnce(dir, "confirmed", {
					id: task.executionId,
					state: value.state,
				});
			} catch {
				/* Never overwrite the first confirmation. */
			}
		}
		return value;
	}
	return {
		...runtime,
		async start(...args) {
			const [task, run, item, material, , , , repair] = args;
			const dir = trialDir(parent, task.workspace);
			if (!dir) return runtime.start(...args);
			let handle: ReturnType<typeof monitor> | undefined;
			try {
				const stat = lstatSync(dir);
				if (
					!stat.isDirectory() ||
					stat.uid !== process.getuid?.() ||
					(stat.mode & 0o077) !== 0
				)
					throw Error("invalid_trial_owner");
				const spec = ticket.parse(
					JSON.parse(readFileSync(join(dir, "arm.json"), "utf8")),
				);
				const current = directory(spec.root);
				const tasks = material.version.payload.tasks;
				if (
					repair ||
					spec.until <= Date.now() ||
					run.versionId !== spec.versionId ||
					run.projectId !== spec.projectId ||
					run.requestId !== spec.requestId ||
					task.itemId !== spec.itemId ||
					task.workspace !== spec.workspace ||
					resolve(task.workspace, run.projectId) !== spec.root ||
					current.inode !== spec.inode ||
					current.device !== spec.device ||
					readdirSync(spec.root).length ||
					task.assignee !== "claude-code" ||
					item.mode !== "edit" ||
					item.id !== spec.itemId ||
					item.after.length ||
					item.readablePaths.some((path) => path !== spec.file) ||
					item.writablePaths.length !== 1 ||
					item.writablePaths[0] !== spec.file ||
					tasks.some(
						(t) =>
							t.workspaceRef !== task.workspace ||
							(!t.after.length && t.id !== item.id),
					)
				)
					throw Error("invalid_trial_scope");
				writeOnce(dir, "started", {
					id: task.executionId,
					runId: run.id,
					taskId: task.id,
				});
				handle = monitor(dir, task, run, spec);
				active.set(task.executionId, handle);
				const result = confirmed(
					dir,
					task,
					await handle.observe(await runtime.start(...args)),
				);
				if (!result) throw Error("project_trial_stop_unconfirmed");
				return result;
			} catch (error) {
				if (handle) {
					const result = confirmed(
						dir,
						task,
						await handle.halt("start_failed"),
					);
					if (!result) throw Error("project_trial_stop_unconfirmed");
					return result;
				}
				await cancel(run);
				throw new ProjectStartRejected("project_trial_denied", {
					cause: error,
				});
			}
		},
		async inspect(task, authorized) {
			const dir = trialDir(parent, task.workspace);
			if (!dir) return runtime.inspect(task, authorized);
			const handle = active.get(task.executionId);
			if (handle) {
				try {
					return confirmed(dir, task, await handle.inspect(authorized));
				} catch {
					return confirmed(dir, task, await handle.halt("inspection_failed"));
				}
			}
			const run = runFor(task);
			if (!run) return null;
			await cancel(run);
			return confirmed(dir, task, await runtime.stop(task, run));
		},
		async stop(task, run) {
			const dir = trialDir(parent, task.workspace);
			if (!dir) return runtime.stop(task, run);
			await active
				.get(task.executionId)
				?.halt("cancelled")
				.catch(() => {});
			return confirmed(dir, task, await runtime.stop(task, run));
		},
	};
}

export function limitTrialWork(
	runtime: TaskRuntime,
	store: SqliteStore,
	dataRoot: string,
	resolve: (workspace: string, project: string) => string | undefined,
) {
	return firstEditTrial(
		runtime,
		join(dataRoot, "project-edit-trials"),
		resolve,
		(run) =>
			store.write((db) => ledger.cancel(db, run.projectId, run.requestId), {
				reserved: true,
			}),
		(task) => store.read((db) => ledger.byId(db, task.runId)),
	);
}

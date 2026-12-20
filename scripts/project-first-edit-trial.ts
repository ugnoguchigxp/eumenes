/** Local operator for the Kanban trial. No project approval or runner proof is created here. */
import { strict as assert } from "node:assert";
import {
	existsSync,
	lstatSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	realpathSync,
	writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { z } from "zod";
import { readApiToken } from "../api/infrastructure/auth-config";
import { projectLists } from "../api/domains/projects/contracts";
import { createClient } from "../client";

const [command, id, versionId, itemId] = process.argv.slice(2);
const parent = resolve(import.meta.dir, "../../kanban");
const db = resolve(
	process.env.EUMENES_DB?.trim() ||
		resolve(import.meta.dir, "../data/eumenes.sqlite3"),
);
const controls = join(realpathSync(dirname(db)), "project-edit-trials");
const port = Number(process.env.EUMENES_PORT?.trim() || 8787);
const projects = createClient(
	`http://127.0.0.1:${port}`,
	readApiToken(process.env, db),
).projects;

function identity(root: string) {
	const stat = lstatSync(root, { bigint: true });
	assert(
		stat.isDirectory() &&
			realpathSync(root) === root &&
			dirname(root) === parent,
	);
	return { root, device: String(stat.dev), inode: String(stat.ino) };
}
function save(path: string, value: object) {
	writeFileSync(path, JSON.stringify(value), { flag: "wx", mode: 0o600 });
}

async function prepare() {
	assert(realpathSync(parent) === parent);
	const name = "repair-" + crypto.randomUUID().slice(0, 8);
	const root = join(parent, name);
	mkdirSync(root, { mode: 0o700 });
	const entry = identity(root);
	const folder = await projects.registerFolder({ root, name });
	assert(folder.available && folder.root === root);
	const dir = join(controls, z.uuid().parse(folder.id));
	mkdirSync(controls, { recursive: true, mode: 0o700 });
	assert(realpathSync(controls) === controls);
	mkdirSync(dir, { mode: 0o700 });
	const conversationId = "kb-" + crypto.randomUUID();
	save(join(dir, "prepared.json"), { ...entry, conversationId });
	return { folderId: folder.id, root, conversationId };
}

async function inspect(folderId: string) {
	const dir = join(controls, folderId);
	assert(realpathSync(dir) === dir);
	const prepared = JSON.parse(readFileSync(join(dir, "prepared.json"), "utf8"));
	const { folder, visibleTasks } = projectLists(
		await projects.workspace(""),
		folderId,
		null,
	);
	assert(folder?.available && folder.root === prepared.root);
	const target = identity(folder.root);
	assert(target.inode === prepared.inode && target.device === prepared.device);
	if (command === "status") {
		const receipts = ["started", "grant", "stop", "confirmed"].map((name) => {
			const file = join(dir, name + ".json");
			return [
				name,
				existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null,
			];
		});
		return {
			...Object.fromEntries(receipts),
			active: visibleTasks.length,
			files: readdirSync(target.root).length,
		};
	}
	assert(
		versionId &&
			itemId &&
			!visibleTasks.length &&
			!readdirSync(target.root).length,
	);
	assert.deepEqual(readdirSync(dir), ["prepared.json"]);
	const links = (await projects.workspace("")).folderLinks.filter(
		(link) => link.folderId === folderId,
	);
	assert(links.length === 1 && links[0]?.isDefault);
	const detail = await projects.detail(links[0].projectId);
	const request = detail.requests.find(
		(r) =>
			r.versionId === versionId && r.conversationId === prepared.conversationId,
	);
	const version = detail.versions.find((v) => v.id === versionId);
	assert(
		request?.presentationId &&
			detail.available.planner &&
			version &&
			version.requestId === request.id,
	);
	const workspace = "folder:" + folderId;
	const { tasks, delegations } = version.payload;
	const first = tasks[0];
	assert(
		!delegations.length &&
			first?.id === itemId &&
			first.assignee === "claude-code" &&
			first.mode === "edit" &&
			!first.after.length,
	);
	assert(
		tasks.every(
			(t) =>
				t.workspaceRef === workspace && (t === first || t.after.length > 0),
		),
	);
	assert.deepEqual(first.writablePaths, ["board.js"]);
	assert(first.readablePaths.every((name) => name === "board.js"));
	const arm = {
		...target,
		workspace,
		projectId: detail.project.id,
		requestId: request.id,
		versionId,
		itemId,
		file: "board.js",
		until: Date.now() + 600_000,
	};
	save(join(dir, "arm.json"), arm);
	return arm;
}
if (!command || !["prepare", "arm", "status"].includes(command))
	throw Error(
		"expected prepare | arm <folderId> <versionId> <taskId> | status <folderId>",
	);
console.log(
	JSON.stringify(
		command === "prepare" ? await prepare() : await inspect(z.uuid().parse(id)),
	),
);

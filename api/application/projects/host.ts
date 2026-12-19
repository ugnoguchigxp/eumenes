import { createProjectOutput, createProjects } from "../../domains/projects";
import {
	CONVERSATION_DEFAULT_PRINCIPAL,
	type ConversationService,
} from "../../domains/conversation";
import type { Config } from "../../infrastructure/config";
import type { SqliteStore } from "../../infrastructure/sqlite";
import { projectDialogue } from "./dialogue";
import { createProjectExecution } from "./execution";
import { projectModels, type ProjectControl } from "./models";
import { projectRunners } from "./runner";
import { projectFolderHost } from "./folders";

export function createProjectHost(
	config: Config,
	store: SqliteStore,
	inference: ProjectControl,
	conversation: ConversationService,
) {
	const output = createProjectOutput();
	const folderHost = projectFolderHost(config, process.cwd());
	const runners = projectRunners(
		config,
		(id, text) => {
			if (execution.mayPublish(id)) output.push(id, text);
		},
		(ref, projectId): string | undefined =>
			projects.folders.resolve(CONVERSATION_DEFAULT_PRINCIPAL, ref, projectId),
	);
	const models = projectModels(config, store, inference, runners);
	const execution = createProjectExecution({
		store,
		projects: () => projects,
		runtime: runners.runtime,
		dropOutput: output.drop,
	});
	const projects: ReturnType<typeof createProjects> = createProjects({
		store,
		output,
		folderHost,
		planner: models.planner,
		execution: execution.port,
	});
	const dialogue = projectDialogue(
		projects,
		models.classify,
		(id) => conversation.get(id).messages.slice(-4),
		{
			wake: execution.wake,
			answer: (input) =>
				projects.workflow.answer(CONVERSATION_DEFAULT_PRINCIPAL, input),
			cancel: (input) =>
				projects.workflow.cancel(
					CONVERSATION_DEFAULT_PRINCIPAL,
					input,
					execution.port.cancelInTransaction!,
				),
		},
	);
	return {
		projects,
		dialogue,
		register(
			workspace?: { workspaceRef: string; root: string },
			reserved: readonly string[] = [],
		) {
			folderHost.protect(workspace ? [...reserved, workspace.root] : reserved);
			const allowCodex = !!workspace;
			if (!workspace)
				workspace = { workspaceRef: "eumenes", root: process.cwd() };
			runners.register(workspace, allowCodex);
		},
		start() {
			execution.start();
		},
		async close() {
			await execution.close();
			await runners.close();
		},
	};
}

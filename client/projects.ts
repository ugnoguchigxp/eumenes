import { z } from "zod";
import {
	folderRegistration,
	intakeInput,
	projectFolder,
	projectFolderLink,
	projectPlan,
	requirementsPending,
} from "../api/domains/projects/contracts";
import { callJson, json, type Transport } from "./transport";
import { readSse } from "./sse";

const project = z.object({
	id: z.uuid(),
	title: z.string(),
	purpose: z.string(),
	updatedAt: z.string(),
});
const message = z.object({
	id: z.uuid(),
	projectId: z.uuid(),
	requestId: z.uuid(),
	conversationId: z.string(),
	role: z.enum(["user", "assistant"]),
	text: z.string(),
	createdAt: z.string(),
});
const request = z.object({
	id: z.uuid(),
	projectId: z.uuid(),
	inputId: z.uuid(),
	conversationId: z.string(),
	contactGeneration: z.number().int(),
	presentationId: z.uuid().nullable(),
	versionId: z.uuid().nullable(),
	previousId: z.uuid().nullable(),
	sourceState: z.enum(["current", "superseded", "withdrawn"]).optional(),
});
const version = z.object({
	id: z.uuid(),
	projectId: z.uuid(),
	requestId: z.uuid(),
	previousId: z.uuid().nullable(),
	hash: z.string(),
	payload: projectPlan,
});
const task = z.object({
	projectId: z.uuid(),
	workspaceRef: z.string().optional(),
	requestId: z.uuid(),
	taskId: z.string(),
	executionId: z.string().nullable(),
	label: z.string(),
	projectTitle: z.string(),
	assignee: z.enum(["claude-code", "codex-cli"]),
	status: z.string(),
	observedAt: z.string(),
});
const outputFrame = z.discriminatedUnion("type", [
	z.object({
		type: z.literal("open"),
		epoch: z.uuid(),
		sequence: z.number().int(),
		gap: z.boolean(),
	}),
	z.object({
		type: z.literal("line"),
		epoch: z.uuid(),
		sequence: z.number().int(),
		text: z.string(),
	}),
	z.object({ type: z.literal("ended") }),
]);
export type ProjectOutputFrame = z.infer<typeof outputFrame>;

export function projectsClient(transport: Transport) {
	const projectPath = (id: string) => `/api/projects/${encodeURIComponent(id)}`;
	const requestPath = (id: string, requestId: string) =>
		`${projectPath(id)}/requests/${encodeURIComponent(requestId)}`;
	return {
		projects: {
			workspace: (query: string, signal?: AbortSignal) =>
				callJson(
					transport,
					z.object({
						projects: z.array(project),
						active: z.array(task),
						requirementsPending: z.array(requirementsPending).default([]),
						folders: z.array(projectFolder).default([]),
						folderLinks: z.array(projectFolderLink).default([]),
						canBrowseFolders: z.boolean().default(false),
						plannerAvailable: z.boolean(),
					}),
					`/api/projects?${new URLSearchParams({ q: query })}`,
					{ signal },
				),
			detail: (id: string, signal?: AbortSignal) =>
				callJson(
					transport,
					z.object({
						project,
						requests: z.array(request),
						versions: z.array(version),
						messages: z.array(message),
						reports: z
							.array(
								z.object({
									id: z.uuid(),
									versionId: z.uuid(),
									createdAt: z.string(),
									status: z.enum(["completed", "remaining"]),
									body: z.string(),
								}),
							)
							.default([]),
						available: z.object({ planner: z.boolean() }),
					}),
					projectPath(id),
					{ signal },
				),
			submit: (input: z.input<typeof intakeInput>) =>
				callJson(transport, message, "/api/projects/intake", json(input)),
			browseFolder: () =>
				callJson(
					transport,
					z.object({ path: z.string().nullable() }),
					"/api/projects/folders/browse",
					{ method: "POST" },
				),
			registerFolder: (input: z.input<typeof folderRegistration>) =>
				callJson(
					transport,
					projectFolder,
					"/api/projects/folders",
					json(input),
				),
			async retireFolder(id: string) {
				await transport.call(
					`/api/projects/folders/${encodeURIComponent(id)}`,
					{ method: "DELETE" },
				);
			},
			async linkFolder(
				projectId: string,
				folderId: string,
				makeDefault: boolean,
			) {
				await transport.call(
					`${projectPath(projectId)}/folders/${encodeURIComponent(folderId)}`,
					json({ makeDefault }, "PUT"),
				);
			},
			async unlinkFolder(projectId: string, folderId: string) {
				await transport.call(
					`${projectPath(projectId)}/folders/${encodeURIComponent(folderId)}`,
					{ method: "DELETE" },
				);
			},
			plan: (id: string, requestId: string) =>
				callJson(
					transport,
					z.object({ version, presentationId: z.uuid() }),
					`${requestPath(id, requestId)}/plan`,
					json({}),
				),
			moveContact: (
				id: string,
				requestId: string,
				input: { conversationId: string; generation: number },
			) =>
				callJson(
					transport,
					request,
					`${requestPath(id, requestId)}/contact`,
					json(input),
				),
			async withdraw(projectId: string, requestId: string) {
				await transport.call(`${requestPath(projectId, requestId)}/withdraw`, {
					method: "POST",
				});
			},
			async forgetSource(projectId: string, sourceId: string) {
				await transport.call(
					`${projectPath(projectId)}/sources/${encodeURIComponent(sourceId)}`,
					{ method: "DELETE" },
				);
			},
			async forget(projectId: string) {
				await transport.call(projectPath(projectId), { method: "DELETE" });
			},
			output: (
				projectId: string,
				executionId: string,
				cursor: { epoch: string; sequence: number } | null,
				signal: AbortSignal,
				update: (value: ProjectOutputFrame) => void,
			) => {
				const query = new URLSearchParams(
					cursor
						? {
								epoch: cursor.epoch,
								sequence: String(cursor.sequence),
							}
						: {},
				);
				const path = `${projectPath(projectId)}/executions/${encodeURIComponent(executionId)}/events?${query}`;
				return readSse((signal) => transport.call(path, { signal }), {
					signal,
					idleMs: 45_000,
					connectMs: 10_000,
					maxFrame: 524_288,
					errors: { invalid: "project_output_unavailable" },
					onEvent(event) {
						if (event.data === undefined) return;
						const value = outputFrame.parse(JSON.parse(event.data));
						update(value);
						return value.type === "ended";
					},
				});
			},
		},
	};
}

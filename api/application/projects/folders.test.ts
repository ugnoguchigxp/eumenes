import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	renameSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createProjects, registerProjects } from "../../domains/projects";
import { openStore } from "../../infrastructure/sqlite";
import { createApp } from "../app";
import { migrations } from "../migrations";
import { projectFolderHost } from "./folders";

function repository(root: string) {
	mkdirSync(root);
	for (const args of [
		["init", "-q"],
		[
			"-c",
			"user.name=Fixture",
			"-c",
			"user.email=fixture@example.test",
			"commit",
			"--allow-empty",
			"--no-gpg-sign",
			"-qm",
			"Fixture",
		],
	])
		execFileSync("git", ["-C", root, ...args], { stdio: "ignore" });
	writeFileSync(join(root, "example.ts"), "export const value = 1;\n");
}

test("folder registration binds a canonical external repository and survives app reconstruction without granting a replaced path", async () => {
	const workspace = mkdtempSync(join(tmpdir(), "eumenes-folder-registration-"));
	const data = join(workspace, "data");
	const first = join(workspace, "first");
	const second = join(workspace, "second");
	const alias = join(workspace, "alias");
	mkdirSync(data);
	const dbPath = join(data, "state.sqlite");
	const releasePicker = Promise.withResolvers<string | null>();
	const pickerOpened = Promise.withResolvers<void>();
	const choices = [null, data, alias];
	const folderHost = {
		...projectFolderHost({ dbPath, env: {} }, process.cwd()),
		async choose() {
			if (choices.length > 0) return choices.shift() ?? null;
			pickerOpened.resolve();
			return releasePicker.promise;
		},
	};
	try {
		repository(first);
		repository(second);
		symlinkSync(first, alias);
		expect(() => folderHost.inspect(process.cwd())).toThrow(
			"project_folder_invalid",
		);
		const store = openStore(dbPath, migrations);
		const prepared: Array<string | undefined> = [];
		const create = () =>
			createProjects({
				store,
				folderHost,
				planner: {
					verifiedInTransaction: () => true,
					async prepare({ workspace }) {
						prepared.push(workspace?.root);
						return {
							design: "Keep the change inside the chosen repository.",
							plan: "Read example.ts",
							conditions: [{ id: "C1", text: "Source is readable." }],
							tasks: [
								{
									id: "T1",
									label: "Read source",
									mode: "read",
									assignee: "codex-cli",
									workspaceRef: workspace?.workspaceRef,
									after: [],
									conditions: ["C1"],
									readablePaths: ["example.ts"],
									writablePaths: [],
								},
							],
							delegations: [],
						};
					},
				},
			});
		const owner = "folder-test-owner";
		const app = createApp({
			origin: "http://localhost",
			token: "fixture-access",
			modules: [{ mount: (app) => registerProjects(app, create(), owner) }],
		});
		const req = (path: string, method = "GET", body?: unknown) =>
			app.request(path, {
				method,
				headers: {
					Authorization: "Bearer fixture-access",
					"Content-Type": "application/json",
				},
				body: body === undefined ? undefined : JSON.stringify(body),
			});
		try {
			expect(
				(await app.request("/api/projects/folders", { method: "POST" })).status,
			).toBe(401);
			expect(
				(await req("/api/projects/folders", "POST", { root: data })).status,
			).toBe(422);
			const browse = "/api/projects/folders/browse";
			expect((await app.request(browse, { method: "POST" })).status).toBe(401);
			expect(await (await req("/api/projects")).json()).toMatchObject({
				folders: [],
				canBrowseFolders: true,
			});
			expect(await (await req(browse, "POST")).json()).toEqual({ path: null });
			expect((await req(browse, "POST")).status).toBe(422);
			const selected = await (await req(browse, "POST")).json();
			expect(selected).toEqual({ path: folderHost.inspect(first).root });
			expect(create().workspace(owner).folders).toEqual([]);
			const pendingPicker = req(browse, "POST");
			await pickerOpened.promise;
			const concurrent = await req(browse, "POST");
			releasePicker.resolve(null);
			expect(concurrent.status).toBe(409);
			expect(await (await pendingPicker).json()).toEqual({ path: null });
			const registered = await req("/api/projects/folders", "POST", {
				root: selected.path,
				name: "First",
			});
			expect(registered.status).toBe(201);
			const a = await registered.json();
			expect(
				(
					await (
						await req("/api/projects/folders", "POST", { root: first })
					).json()
				).id,
			).toBe(a.id);
			const b = await (
				await req("/api/projects/folders", "POST", { root: second })
			).json();
			const input = await (
				await req("/api/projects/intake", "POST", {
					requestId: crypto.randomUUID(),
					conversationId: "one",
					text: "Open the first folder",
					folderId: a.id,
				})
			).json();
			const path = `/api/projects/${input.projectId}`;
			expect(
				(await req(`${path}/requests/${input.requestId}/plan`, "POST", {}))
					.status,
			).toBe(200);
			expect(
				(await req(`${path}/folders/${b.id}`, "PUT", { makeDefault: true }))
					.status,
			).toBe(204);
			const continued = await (
				await req("/api/projects/intake", "POST", {
					requestId: crypto.randomUUID(),
					conversationId: "two",
					text: "Continue the same project",
					projectId: input.projectId,
				})
			).json();
			expect(
				(
					await create().plan(
						owner,
						input.projectId,
						continued.requestId,
						new AbortController().signal,
					)
				).workspaceName,
			).toBe("second");
			expect(prepared).toEqual([a.root, b.root]);
			expect(create().workspace("somebody-else").folders).toEqual([]);

			const renamed = join(workspace, "relocated");
			renameSync(second, renamed);
			repository(second);
			expect(create().workspace(owner).folders).toContainEqual({
				...b,
				available: false,
			});
			await expect(
				create().plan(
					owner,
					input.projectId,
					continued.requestId,
					new AbortController().signal,
				),
			).rejects.toThrow("project_folder_required");
			expect(
				(await req(`/api/projects/folders/${b.id}`, "DELETE")).status,
			).toBe(204);
			expect(create().detail(owner, input.projectId).versions).toHaveLength(2);
			expect(readFileSync(join(renamed, "example.ts"), "utf8")).toContain(
				"value = 1",
			);
		} finally {
			await store.close();
		}
	} finally {
		rmSync(workspace, { recursive: true, force: true });
	}
});

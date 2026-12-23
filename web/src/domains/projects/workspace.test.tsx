import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import { afterEach, beforeAll, expect, test, vi } from "bun:test";
import type { EumenesClient } from "../../../../client";
import { ProjectWorkspace } from "./workspace";

afterEach(cleanup);
beforeAll(() => {
	Element.prototype.scrollIntoView ??= () => {};
});

test("the CLI screen replaces the list and restores the folder, scroll and focus on return", async () => {
	const projectId = "a-project";
	const rows = ["first-run", "second-run"].map((executionId, index) => ({
		projectId,
		executionId,
		requestId: "request",
		taskId: String(index),
		label: index === 0 ? "検索" : "画面",
		projectTitle: "履歴",
		assignee: index === 0 ? "claude-code" : "codex-cli",
		status: "実行中",
		observedAt: "2026-12-19",
	}));
	type ProjectAPI = EumenesClient["projects"];
	const listeners = new Map<
		string,
		{
			signal: AbortSignal;
			update: Parameters<ProjectAPI["output"]>[4];
		}
	>();
	const output = vi.fn<ProjectAPI["output"]>(
		(_projectId, executionId, _cursor, signal, update) => {
			listeners.set(executionId, { signal, update });
			update({ type: "open", epoch: executionId, sequence: 0, gap: false });
			return new Promise<"aborted">((resolve) =>
				signal.addEventListener("abort", () => resolve("aborted"), {
					once: true,
				}),
			);
		},
	);
	const client = {
		identity: "fixture",
		projects: {
			workspace: async () => ({
				projects: [
					{ id: projectId, title: "履歴" },
					{ id: "other-project", title: "他の案件" },
				],
				folders: [
					{
						id: "folder-a",
						name: "履歴フォルダー",
						root: "/projects/history",
						available: true,
					},
					{
						id: "folder-b",
						name: "別のフォルダー",
						root: "/projects/other",
						available: true,
					},
				],
				folderLinks: [
					{ projectId, folderId: "folder-a", isDefault: true },
					{ projectId: "other-project", folderId: "folder-b", isDefault: true },
				],
				active: [
					...rows,
					{
						...rows[0],
						projectId: "other-project",
						projectTitle: "他の案件",
						label: "他のタスク",
						executionId: "other-run",
					},
				],
				plannerAvailable: false,
			}),
			output,
		},
	} as unknown as EumenesClient;
	const cache = new QueryClient({
		defaultOptions: { queries: { retry: false } },
	});
	const { container } = render(
		<QueryClientProvider client={cache}>
			<ProjectWorkspace client={client} conversationId="another-conversation" />
		</QueryClientProvider>,
	);
	expect(
		await screen.findByRole("button", { name: /他のタスク/ }),
	).toBeTruthy();
	const folder = screen.getByRole("combobox", { name: "作業フォルダー" });
	const selectFolder = async (name: string) => {
		fireEvent.keyDown(folder, { key: "ArrowDown" });
		fireEvent.click(await screen.findByRole("option", { name }));
	};
	await selectFolder("履歴フォルダー");
	expect(screen.queryByRole("button", { name: /他のタスク/ })).toBeNull();
	expect(screen.queryByRole("button", { name: "他の案件" })).toBeNull();
	const list = container.querySelector<HTMLElement>(".projects-list-scroll")!;
	const first = screen.getByRole("button", { name: /Claude Code/ });
	list.scrollTop = 240;
	fireEvent.click(first);
	expect(screen.queryByRole("combobox", { name: "作業フォルダー" })).toBeNull();
	expect(screen.queryByRole("button", { name: /Codex CLI/ })).toBeNull();
	const back = screen.getByRole("button", { name: "一覧に戻る" });
	expect(document.activeElement).toBe(back);
	await waitFor(() => expect(listeners.has("first-run")).toBe(true));
	listeners.get("first-run")!.update({
		type: "line",
		epoch: "first-run",
		sequence: 1,
		text: "FIRST_ONLY",
	});
	expect(await screen.findByText("FIRST_ONLY")).toBeTruthy();
	list.scrollTop = 0;
	fireEvent.click(back);
	expect(folder.textContent).toBe("履歴フォルダー");
	expect(list.scrollTop).toBe(240);
	expect(document.activeElement).toBe(first);
	expect(screen.queryByText("FIRST_ONLY")).toBeNull();
	expect(screen.queryByRole("button", { name: /他のタスク/ })).toBeNull();
	await waitFor(() =>
		expect(listeners.get("first-run")?.signal.aborted).toBe(true),
	);
	fireEvent.click(screen.getByRole("button", { name: /Codex CLI/ }));
	listeners.get("first-run")!.update({
		type: "line",
		epoch: "first-run",
		sequence: 2,
		text: "LATE_FIRST",
	});
	listeners.get("second-run")!.update({
		type: "line",
		epoch: "second-run",
		sequence: 1,
		text: "SECOND_ONLY",
	});
	expect(await screen.findByText("SECOND_ONLY")).toBeTruthy();
	expect(screen.queryByText("FIRST_ONLY")).toBeNull();
	expect(screen.queryByText("LATE_FIRST")).toBeNull();
	cache.setQueryData<Awaited<ReturnType<ProjectAPI["workspace"]>>>(
		["projects-workspace", client.identity, ""],
		(prior) =>
			prior && {
				...prior,
				active: prior.active.filter(
					({ executionId }) => executionId !== "second-run",
				),
			},
	);
	await waitFor(() =>
		expect(listeners.get("second-run")?.signal.aborted).toBe(true),
	);
	expect(screen.queryByText("SECOND_ONLY")).toBeNull();
	expect(screen.getByRole("region", { name: "CLI表示" })).toBeTruthy();
	fireEvent.click(screen.getByRole("button", { name: "一覧に戻る" }));
	expect(document.activeElement).toBe(list);
	expect(folder.textContent).toBe("履歴フォルダー");
	expect(screen.queryByRole("button", { name: /Codex CLI/ })).toBeNull();
	await selectFolder("別のフォルダー");
	expect(screen.getByRole("button", { name: /他のタスク/ })).toBeTruthy();
});

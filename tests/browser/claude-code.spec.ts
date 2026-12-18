import { expect, test } from "@playwright/test";
import { createFixture } from "./fixture";

test.setTimeout(60000);
test.use({ launchOptions: { args: ["--mute-audio"] } });
const fixture = createFixture();
let origin: string;
let apiOrigin: string;
test.beforeAll(async () => {
	const [apiPort, webPort] = (await fixture.ports(2)) as [number, number];
	origin = `http://127.0.0.1:${webPort}`;
	apiOrigin = `http://127.0.0.1:${apiPort}`;
	await fixture.launch(
		["scripts/claude-code-fixture-server.ts"],
		{ EUMENES_PORT: String(apiPort), EUMENES_ORIGIN: origin },
		{ ports: [apiPort] },
	);
	await fixture.ready(`http://127.0.0.1:${apiPort}/api/status`);
	await fixture.launchWeb({
		webPort,
		apiPort,
		token: "fixture-token-for-toolchain-browser",
		cacheDir: `/tmp/eumenes-claude-code-vite-${webPort}`,
	});
	await fixture.ready(origin);
});
test.afterAll(() => fixture.stopAll());

test("the launcher offers Claude Code without a task board or legacy board requests", async ({
	page,
	request,
}) => {
	const legacyRequests: string[] = [];
	page.on("request", (r) => {
		const path = decodeURIComponent(new URL(r.url()).pathname);
		if (
			/\/api\/(kanban|codex-tasks)\b|artifact:(kanban\.board|codex-tasks\.settings)@/.test(
				path,
			)
		)
			legacyRequests.push(path);
	});
	await page.goto(origin);
	await page.getByRole("button", { name: "アーティファクトを開く" }).click();
	const claude = page.getByText("Claude Code", { exact: true });
	await expect(claude).toBeVisible();
	await expect(page.getByText("タスクボード", { exact: true })).toHaveCount(0);
	await claude.click();
	await expect(page.getByRole("tab", { name: "Claude Code" })).toBeVisible();
	expect(legacyRequests).toEqual([]);
	for (const path of [
		"/api/kanban/notices/archive",
		"/api/kanban/notices/" + crypto.randomUUID() + "/read",
	]) {
		const res = await request.post(apiOrigin + path, {
			headers: { authorization: "Bearer fixture-token-for-toolchain-browser" },
			data: {},
		});
		expect(res.status(), path).toBe(404);
	}
	for (const path of [
		"/api/kanban/notices",
		...["artifact:kanban.board@5", "artifact:codex-tasks.settings@1"].map(
			(id) => "/api/toolchain-artifacts/" + encodeURIComponent(id),
		),
	]) {
		const res = await request.get(apiOrigin + path, {
			headers: { authorization: "Bearer fixture-token-for-toolchain-browser" },
		});
		expect(res.status(), path).toBe(404);
	}
});

async function ask(page: import("@playwright/test").Page, text: string) {
	await page.getByRole("textbox").first().fill(text);
	await page.getByRole("button", { name: "送信", exact: true }).click();
}

test("a conversation request opens Claude Code, and the finished task is reported by name", async ({
	page,
}) => {
	const evidence = test.info().outputDir;
	await page.setViewportSize({ width: 1500, height: 950 });
	await page.goto(origin);
	// Chat messages only (the live region repeats the latest one for screen readers).
	const said = (text: string) => page.locator("p").filter({ hasText: text });
	const streams: string[] = [];
	page.on("request", (r) => {
		if (/\/api\/terminals\/[^/]+\/output$/.test(r.url())) streams.push(r.url());
	});

	// Not open yet: the conversation's hand-over opens it.
	await expect(page.getByRole("tab", { name: "Claude Code" })).toHaveCount(0);
	await ask(page, "Claude Code で README の手順を直して");
	await expect(page.getByRole("tab", { name: "Claude Code" })).toBeVisible();
	await expect(said("承知しました。終わったらお知らせします。")).toBeVisible();
	const pane = page.locator(".terminal-pane");
	await expect(pane).toHaveCount(1);
	await expect.poll(() => streams.length).toBeGreaterThan(0);
	await expect(pane.locator(".xterm-screen")).toBeVisible();
	await page.screenshot({ path: `${evidence}/conversation-started.png` });

	// Completion is reported by the conversation agent. Internal notices stay hidden.
	await expect(
		said("README の手順修正が終わりました。テストは未実行"),
	).toBeVisible();
	await expect(page.getByText("【通知】")).toHaveCount(0);
	await page.screenshot({ path: `${evidence}/conversation-reported.png` });

	// A follow-up is typed into the same session, shown in the same pane.
	await ask(page, "続けてテストも直して");
	await expect(said("承知しました。終わったらお知らせします。")).toHaveCount(2);
	await expect(said("テストの修正も終わりました。テストは未実行")).toHaveCount(
		1,
	);
	await expect(
		said("README の手順修正が終わりました。テストは未実行"),
	).toHaveCount(1);
	await expect(pane).toHaveCount(1);
	await page.screenshot({ path: `${evidence}/conversation-followup.png` });
});

test("one queued request is steered into the current Claude Code turn from the registered screen", async ({
	page,
	request,
}) => {
	await page.goto(origin);
	await page.getByRole("button", { name: "アーティファクトを開く" }).click();
	await page.getByText("Claude Code", { exact: true }).click();
	await expect(page.getByRole("tab", { name: "Claude Code" })).toBeVisible();
	const accepted = await request.post(
		`${apiOrigin}/api/fixture/claude-steer-requests`,
		{
			headers: { authorization: "Bearer fixture-token-for-toolchain-browser" },
		},
	);
	expect(accepted.status()).toBe(204);
	const queue = page.getByRole("region", { name: "Claude Code の依頼一覧" });
	const ordinary = queue
		.getByRole("listitem")
		.filter({ hasText: "通常の依頼 B" });
	const selected = queue
		.getByRole("listitem")
		.filter({ hasText: "追加する依頼 C" });
	await expect(ordinary).toContainText("送信待ち");
	await expect(selected).toContainText("送信待ち");
	await selected.getByRole("button", { name: "進行中の作業に追加" }).click();
	await expect(selected).toContainText("進行中の作業へ引き渡し済み");
	await expect(ordinary).toContainText("送信待ち");
});

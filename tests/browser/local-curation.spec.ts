import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ArtifactDefinitionV1 } from "../../api/domains/capabilities/contracts";
import { settingsFixture } from "../../web/src/domains/settings/sections/fixture";

let directory: string;
const bundle = (name: string) =>
	JSON.parse(
		readFileSync(
			new URL(
				`../../api/domains/capabilities/bundles/${name}.bundle.json`,
				import.meta.url,
			),
			"utf8",
		),
	) as { artifacts: ArtifactDefinitionV1[] };
test.use({ launchOptions: { args: ["--mute-audio"] } });
test.beforeAll(() => {
	directory = mkdtempSync(join(tmpdir(), "eumenes-local-curation-"));
	const config = join(directory, "vite.config.mjs");
	const entry = join(process.cwd(), "tests/browser/local-curation.fixture.tsx");
	writeFileSync(
		join(directory, "index.html"),
		`<!doctype html><html lang="ja">
		<div id="root"></div><script type="module" src="${entry}"></script></html>`,
	);
	writeFileSync(
		config,
		`export default ${JSON.stringify({
			root: directory,
			cacheDir: join(directory, "cache"),
			esbuild: { jsx: "automatic" },
			build: { outDir: join(directory, "output"), minify: false },
		})}`,
	);
	execFileSync("bun", ["x", "vite", "build", "--config", config]);
});
test.afterAll(() => rmSync(directory, { recursive: true, force: true }));

test.beforeEach(async ({ page }) => {
	page.on("pageerror", (error) => {
		throw error;
	});
	await page.route(/^http:\/\/127\.0\.0\.1:43172\/(\?settings)?$/, (route) =>
		route.fulfill({
			contentType: "text/html",
			path: join(directory, "output", "index.html"),
		}),
	);
	await page.route(/^http:\/\/127\.0\.0\.1:43172\/assets\/[\w.-]+$/, (route) =>
		route.fulfill({
			path: join(directory, "output", new URL(route.request().url()).pathname),
		}),
	);
	await page.route(
		"http://127.0.0.1:43172/api/conversations/main/history/topics",
		(route) =>
			route.fulfill({
				json: [
					{
						id: "item-1",
						topicId: "topic-1",
						title: "出張",
						kind: "decision",
						text: "金曜に出発",
						sources: [
							{
								id: "message-1",
								at: "2026-12-19T06:00:00Z",
								text: "出張は金曜に出発します。",
							},
						],
					},
				],
			}),
	);
});

async function renderFixture(
	page: import("@playwright/test").Page,
	settings = false,
) {
	await page.goto(`http://127.0.0.1:43172/${settings ? "?settings" : ""}`);
}

test("a topic opens the original utterance", async ({ page }) => {
	await renderFixture(page);
	await page.getByText("話題から会話を探す", { exact: true }).click();
	await page.getByText("出張", { exact: true }).click();
	await expect(
		page.getByText("決定　金曜に出発", { exact: true }),
	).toBeVisible();
	await page.getByText(/の原文$/).click();
	await expect(page.getByText("出張は金曜に出発します。")).toBeVisible();
});

test("the World review shows both sources and requires confirmation before sending a choice", async ({
	page,
}) => {
	await renderFixture(page);
	await page.getByRole("tab", { name: "主張の点検" }).click();
	await page
		.getByRole("table", { name: "主張の点検" })
		.getByRole("button", { name: /の詳細/ })
		.click();
	const detail = page.getByRole("dialog", { name: "主張の点検の詳細" });
	await expect(
		detail.getByText("受付中であると本人が報告した。"),
	).toBeVisible();
	await expect(detail.getByText("同じ日に稼働を確認した。")).toBeVisible();
	await page.keyboard.press("Escape");
	await page.getByRole("button", { name: /^左の主張を外す/ }).click();
	await expect(page.locator("body")).not.toHaveAttribute("data-review-action");
	await page.getByRole("button", { name: "実行する" }).click();
	await expect(page.locator("body")).toHaveAttribute(
		"data-review-action",
		/review-left/,
	);
});

test("the automatic consolidation history offers an explicit undo through its registered action", async ({
	page,
}) => {
	await renderFixture(page);
	await page.getByRole("tab", { name: "主張の点検" }).click();
	const history = page.getByRole("table", { name: "自動整理の履歴" });
	await expect(
		history.getByText("適用済み", { exact: true }).first(),
	).toBeVisible();
	await history.getByRole("button", { name: /^別々に保持/ }).click();
	await expect(page.locator("body")).not.toHaveAttribute("data-review-action");
	await page.getByRole("button", { name: "実行する" }).click();
	await expect(page.locator("body")).toHaveAttribute(
		"data-review-action",
		/undo-consolidation/,
	);
});

test("curation profile and all three targets can be applied, reloaded and cleared", async ({
	page,
}) => {
	const saved = settingsFixture();
	saved.larm.baseUrl = "http://127.0.0.1:9001";
	saved.world.enabled = true;
	const artifacts = [
		bundle("settings.voice-and-model-selection").artifacts.at(-1)!,
		bundle("settings").artifacts.find(
			(a) => a.id === "settings.changes" && a.revision === 4,
		)!,
	];
	const revisions = artifacts.map((a) => `artifact:${a.id}@${a.revision}`);
	await page.route("http://127.0.0.1:43172/api/**", async (route) => {
		const { pathname, searchParams } = new URL(route.request().url());
		if (pathname === "/api/settings") return route.fulfill({ json: saved });
		if (
			pathname === "/api/inference/larm/profiles" &&
			searchParams.get("purpose") === "curation"
		)
			return route.fulfill({
				json: [{ profile: "fixture-curation", model: "整理モデル" }],
			});
		if (pathname === "/api/world/review-subjects")
			return route.fulfill({
				json: {
					items:
						searchParams.get("search") === "予定"
							? [{ id: "entity-2", label: "予定（entity-2）" }]
							: [{ id: "entity-1", label: "知識（entity-1）" }],
				},
			});
		if (pathname === "/api/steward/local-curation")
			return route.fulfill({
				json: {
					reason: saved.curationLarmProfile
						? "connection_unavailable"
						: "unconfigured",
					model: null,
					lastModel: null,
					active: false,
					extraction: null,
					uncheckedReview: true,
					holds: [
						{
							step: "review-world",
							count: 1,
							reason: "context_budget_exceeded",
							oldestAt: "2026-12-19T03:00:00Z",
						},
					],
					history: {
						count: 3,
						oldestAt: "2026-12-19T03:00:00Z",
						hasRevisits: false,
					},
				},
			});
		if (pathname === "/api/toolchain-artifacts")
			return route.fulfill({
				json: {
					artifacts: artifacts.map((artifact, i) => ({
						artifactRevisionId: revisions[i],
						title: artifact.title,
						adapterRef: "adapter:settings@1",
						launcher: artifact.launcher,
					})),
				},
			});
		if (pathname.startsWith("/api/toolchain-artifacts/")) {
			const [, , , ref, sub] = pathname.split("/");
			const index = revisions.indexOf(decodeURIComponent(ref!));
			if (sub)
				return route.fulfill({
					json: { revision: saved.revision, data: { items: [], targets: [] } },
				});
			if (index >= 0)
				return route.fulfill({
					json: {
						artifact: artifacts[index],
						artifactRevisionId: revisions[index],
						digest: "fixture",
						scopeRef: "scope:main",
					},
				});
		}
		if (
			pathname === "/api/toolchain-actions" &&
			route.request().method() === "POST"
		) {
			const event = route.request().postDataJSON();
			expect(event.input.expectedRevision).toBe(saved.revision);
			for (const change of event.input.changes) {
				const value = change.unset ? undefined : change.value;
				switch (change.fieldId) {
					case "curation.larm-profile":
						saved.curationLarmProfile = value ?? null;
						break;
					case "curation.world-local":
						saved.world.localCuration = value === "true";
						break;
					case "curation.world-conversation":
						saved.world.localCurationConversationId = value;
						break;
					case "curation.world-review-subjects":
						saved.world.reviewSubjects = value ? JSON.parse(value) : undefined;
						break;
					case "curation.history-conversation":
						saved.historyTopicCuration = value
							? { conversationId: value }
							: undefined;
						break;
					case "curation.history-backfill-from":
						if (saved.historyTopicCuration)
							saved.historyTopicCuration.backfillFrom = value;
						break;
					default:
						throw new Error(`Unexpected setting ${change.fieldId}`);
				}
			}
			saved.revision++;
			return route.fulfill({
				json: {
					eventId: event.eventId,
					status: "accepted",
					createdAt: new Date().toISOString(),
					result: {
						version: 1,
						executionId: "fixture",
						artifactRevisionId: revisions[1],
						outcome: "completed",
						resultRefs: [],
						artifactRefs: [],
						receipt: {
							version: 1,
							requestId: event.eventId,
							revision: saved.revision,
						},
					},
				},
			});
		}
		if (pathname === "/api/toolchain-actions")
			return route.fulfill({ json: { requests: [] } });
		return route.fulfill({ status: 404, json: { error: "not_found" } });
	});
	await renderFixture(page, true);
	const primary = page.getByRole("textbox", {
		name: "主会話のLARMプロフィール",
	});
	const curation = page.getByRole("combobox", {
		name: "整理用のLARMプロフィール",
	});
	const openCuration = async () => {
		await expect(primary).toHaveValue("test-profile");
		await page
			.getByRole("button", { name: "会話後の整理", exact: true })
			.click();
	};
	await openCuration();
	await expect(curation).toHaveValue("");
	const apply = async () => {
		await page.getByRole("button", { name: "変更一覧を開く" }).click();
		const settled = page.waitForResponse(
			(response) =>
				response.request().method() === "POST" &&
				response.url().endsWith("/api/toolchain-actions"),
			{ timeout: 5000 },
		);
		await page.getByRole("button", { name: "設定の変更をすべて適用" }).click();
		expect(await (await settled).json()).toMatchObject({ status: "accepted" });
	};
	const localWorld = page.getByRole("checkbox", {
		name: "World抽出をローカル整理で行う",
	});
	const extraction = page.getByRole("textbox", {
		name: "World抽出の対象会話ID",
	});
	const history = page.getByRole("textbox", {
		name: "会話履歴の話題整理の対象会話ID",
	});
	const backfill = page.getByRole("textbox", {
		name: "話題整理の過去分開始日時",
	});
	const search = page.getByRole("textbox", {
		name: "知識グラフ点検の対象（最大10件）を探す",
	});
	await curation.selectOption("fixture-curation");
	await localWorld.check();
	await extraction.fill("main");
	await search.fill("予定");
	await page.getByRole("checkbox", { name: "予定（entity-2）" }).check();
	await history.fill("main");
	await backfill.fill("2026-12-01T00:00:00Z");
	await apply();
	await expect.poll(() => saved.curationLarmProfile).toBe("fixture-curation");
	await renderFixture(page, true);
	await openCuration();
	await expect(curation).toHaveValue("fixture-curation");
	await expect(localWorld).toBeChecked();
	await expect(extraction).toHaveValue("main");
	await expect(history).toHaveValue("main");
	await expect(backfill).toHaveValue("2026-12-01T00:00:00Z");
	await search.fill("予定");
	const subject = page.getByRole("checkbox", { name: "予定（entity-2）" });
	await expect(subject).toBeChecked();
	await expect(page.getByText(/保留中（知識グラフ点検） 1 件/)).toBeVisible();
	await expect(page.getByText(/LARMに再接続できるまで待機/)).toBeVisible();
	await expect(page.getByText(/履歴の変更通知 3 件/)).toBeVisible();
	await curation.selectOption("");
	await localWorld.uncheck();
	await extraction.clear();
	await subject.uncheck();
	await history.clear();
	await apply();
	await expect.poll(() => saved.curationLarmProfile).toBeNull();
	expect(saved.world.reviewSubjects).toBeUndefined();
	expect(saved.historyTopicCuration).toBeUndefined();
	await renderFixture(page, true);
	await openCuration();
	await expect(curation).toHaveValue("");
});

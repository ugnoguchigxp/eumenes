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
	await page.getByRole("button", { name: /の詳細/ }).click();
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

test("curation has an independent choice that can be applied, reloaded and cleared", async ({
	page,
}) => {
	const saved = settingsFixture();
	saved.larm.baseUrl = "http://127.0.0.1:9001";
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
			expect(event.input.changes).toHaveLength(1);
			const [change] = event.input.changes;
			expect(change.fieldId).toBe("curation.larm-profile");
			saved.curationLarmProfile = change.unset ? null : change.value;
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
	await curation.selectOption("fixture-curation");
	await apply();
	await expect.poll(() => saved.curationLarmProfile).toBe("fixture-curation");
	await renderFixture(page, true);
	await openCuration();
	await expect(curation).toHaveValue("fixture-curation");
	await expect(page.getByText(/LARMに再接続できるまで待機/)).toBeVisible();
	await expect(page.getByText(/履歴の変更通知 3 件/)).toBeVisible();
	await curation.selectOption("");
	await apply();
	await expect.poll(() => saved.curationLarmProfile).toBeNull();
	await renderFixture(page, true);
	await openCuration();
	await expect(curation).toHaveValue("");
});

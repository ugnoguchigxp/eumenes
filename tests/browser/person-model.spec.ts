import { expect, test, type Locator } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { resolve, sep } from "node:path";
import {
	afterUtterance,
	searchThenDelegate,
	toolResults,
} from "../../api/application/toolchain/conversation-script.fixture";
import { harness } from "../../api/application/toolchain/toolchain.fixture";
import {
	createContinuityService,
	historyOnlyEvent,
	hypotheticalEvent,
} from "../../api/domains/continuity";
import { closeArtifact, openFromLauncher } from "./artifact-launcher";

// Serve the built page and the real, in-process API through browser interception.
// This fixture opens neither an API port nor a development-server port.
const origin = "http://localhost:41773";
const topic = "予定変更時の連絡";
const example = "向かっている人には、次の場所を決める前に一報します。";
const question = "もし誰も出発していなかったら、いつ知らせますか？";
const shortAnswer = "それなら変更先を決めてから知らせます。";
const startRequest =
	"私の判断や受け答えを、会話を続けながら人物モデルに残したいです。";
const savedQuestion = "何を保存しましたか？";
const sharedResult = "人物モデルの確認版を保存した。";
const emptyUpdate = {
	evidence: [],
	trees: [],
	questions: [],
	resolved: [],
	deferred: [],
	deferredTopics: [],
};
const mime: Record<string, string> = {
	".html": "text/html",
	".js": "text/javascript",
	".css": "text/css",
	".svg": "image/svg+xml",
	".json": "application/json",
	".wasm": "application/wasm",
	".png": "image/png",
	".woff2": "font/woff2",
};

async function expectStoppedReport(model: Locator) {
	await model
		.getByRole("combobox", { name: "人物モデル", exact: true })
		.selectOption("");
	await model.getByLabel("表示名").fill("中断した採録の検証");
	await model.getByLabel("知りたい観点（1行に1件）").fill(topic);
	await model.getByRole("button", { name: "モデルを作成" }).click();
	await model.getByRole("button", { name: "評価", exact: true }).click();
	const cases = [
		...Array.from({ length: 6 }, (_, pair) =>
			[0, 1].map((side) => ({
				id: `case-${pair}-${side}`,
				pairId: `pair-${pair}`,
				kind: pair < 3 ? "condition" : "surface",
				scene: `評価場面 ${pair} の ${side}`,
				clues: [],
			})),
		).flat(),
		{
			id: "outside",
			pairId: null,
			kind: "outside",
			scene: "範囲外",
			clues: [],
		},
		{
			id: "insufficient",
			pairId: null,
			kind: "insufficient",
			scene: "情報不足",
			clues: [],
		},
	];
	await model.getByLabel("評価計画（JSON）").fill(
		JSON.stringify({
			studyId: "stopped-fixture",
			participant: 1,
			topic: "B",
			cases,
			styleCaseIds: ["case-0-0"],
			fixedQuestions: [],
		}),
	);
	await model.getByRole("button", { name: "評価計画を登録" }).click();
	await model.getByLabel("独立した評価者が確認した判断点").fill("0");
	await model.getByLabel("うち自発的な発言で得た判断点").fill("0");
	await model.getByLabel("同じ質問を繰り返した回数").fill("0");
	await model.getByLabel("本人が感じた質問の自然さ").selectOption("4");
	await model.getByLabel("本人が感じた答えやすさ").selectOption("4");
	await model.getByLabel("会話を途中で終了した").check();
	await model.getByRole("button", { name: "採録と下書きを確定" }).click();
	const report = model
		.locator("details")
		.filter({ hasText: "集計用の採録結果" });
	await expect(report.getByText("比較評価は保留中です。")).toBeVisible();
	await expect(report.locator("pre")).toContainText('"rounds": 0');
	await expect(report.locator("pre")).toContainText('"replay": null');
}

test("conversation opens the workspace, which captures a question, replays, shares, and saves a correction", async ({
	playwright,
}) => {
	test.setTimeout(60000);
	const dist = resolve(
		process.env.EUMENES_PERSON_MODEL_BROWSER_DIST ?? "dist-web",
	);
	const replySchemas: Array<Record<string, unknown> | undefined> = [];
	const h = await harness({
		origin,
		firstRound: (tools, question, messages) => {
			if (question === startRequest)
				return searchThenDelegate(
					({ id }) => id === "person-model.workspace",
					startRequest,
				)(messages);
			if (question !== savedQuestion) return;
			const [result] = toolResults(afterUtterance(messages), "read_memory");
			if (result !== undefined)
				return {
					text: result.includes(sharedResult)
						? sharedResult
						: "保存結果が見つかりません。",
				};
			if (tools.some((tool) => tool.function.name === "read_memory"))
				return {
					calls: [{ name: "read_memory", args: { query: "人物モデル" } }],
				};
		},
		specialist: (messages, _signal, options) => {
			replySchemas.push(options?.jsonSchema);
			const hasCandidate = messages.some(
				({ content }) =>
					content.startsWith("WORK_DATA=") &&
					content.includes('"id":"if_none"'),
			);
			if (!hasCandidate)
				return { action: "reply", text: "連絡の順番が分かりました。" };
			const repaired = messages.some(({ content }) =>
				content.includes("質問文を proposal.excerpt の一か所にだけ入れます"),
			);
			return {
				action: "reply",
				...(repaired
					? { preface: "連絡の順番を確かめたいです。" }
					: {
							text: `事情が分かりました。連絡の順番を確かめたいです。${question}`,
						}),
				proposal: { id: "if_none", excerpt: question, hypothetical: true },
			};
		},
		personModel: (messages) => {
			const { input, premises } = JSON.parse(messages.at(-1)!.content) as {
				input: { turnId: string; text: string };
				premises?: Array<{ id: string; role: string; text: string }>;
			};
			if (messages[0]?.content.includes("初めての場面を考える")) {
				return {
					trees: [
						{
							treeId: "notice",
							facts: [
								{
									nodeId: "travel",
									value: "yes",
									source: { turnId: input.turnId, quote: input.text },
								},
							],
						},
					],
				};
			}
			if (input.text === example)
				return {
					...emptyUpdate,
					evidence: [
						{ id: "note", kind: "experience", passageId: "p1", contextIds: [] },
					],
					questions: [
						{
							id: "if_none",
							topic,
							question,
							condition: "すでに移動中の人がいる",
							difference: "知らせる順番",
							opportunity: "集合場所の変更",
							evidenceIds: ["note"],
						},
					],
				};
			if (input.text !== shortAnswer) return emptyUpdate;
			return {
				...emptyUpdate,
				evidence: [
					{
						id: "alternative",
						kind: "conditional",
						passageId: "p1",
						contextIds:
							premises
								?.filter(({ text }) => text === question)
								.map(({ id }) => id) ?? [],
					},
				],
				trees: [
					{
						id: "notice",
						topic,
						scene: "集合場所を変更する",
						root: "travel",
						nodes: [
							{
								kind: "condition",
								id: "travel",
								focus: "移動中の人",
								condition: "旧集合場所へ向かっている人がいる",
								yes: "first",
								no: "later",
								unknown: null,
								ask: null,
								evidenceIds: ["note", "alternative"],
							},
							{
								kind: "answer",
								id: "first",
								focus: "個別の連絡",
								response: "先にその人へ一報します。",
								reason: null,
								evidenceIds: ["note"],
							},
							{
								kind: "answer",
								id: "later",
								focus: "変更先",
								response: "変更先を決めてから知らせます。",
								reason: null,
								evidenceIds: ["alternative"],
							},
						],
					},
				],
				resolved: [{ id: "if_none", evidenceIds: ["alternative"] }],
			};
		},
	});
	const browser = await playwright.chromium.launch({ args: ["--mute-audio"] });
	try {
		await h.memory!.setEnabled(true);
		const page = await browser.newPage({
			viewport: { width: 1280, height: 850 },
		});
		page.setDefaultTimeout(8000);
		await page.route("**/*", async (route) => {
			const request = route.request();
			const url = new URL(request.url());
			if (url.origin !== origin) return route.abort();
			if (url.pathname === "/api/events")
				return route.fulfill({
					contentType: "text/event-stream",
					body: ": no updates\n\n",
				});
			if (url.pathname.startsWith("/api/")) {
				const body = request.postDataBuffer();
				const response = await h.app.request(request.url(), {
					method: request.method(),
					body: body && Uint8Array.from(body),
					headers: {
						...request.headers(),
						origin,
						authorization: "Bearer fixture-token-for-toolchain-browser",
					},
				});
				const headers = Object.fromEntries(response.headers);
				delete headers["content-length"];
				await route.fulfill({
					status: response.status,
					headers,
					body: Buffer.from(await response.arrayBuffer()),
				});
				return;
			}
			const path = resolve(
				dist,
				`.${url.pathname === "/" ? "/index.html" : url.pathname}`,
			);
			if (!path.startsWith(dist + sep)) return route.abort();
			try {
				const extension = path.slice(path.lastIndexOf("."));
				await route.fulfill({
					contentType: mime[extension] ?? "application/octet-stream",
					body: await readFile(path),
				});
			} catch {
				await route.fulfill({ status: 404 });
			}
		});
		await page.goto(origin);
		const conversation = page.getByRole("region", { name: "会話" });
		async function send(text: string) {
			await conversation
				.getByRole("textbox", { name: "メッセージ" })
				.fill(text);
			const accepted = page.waitForResponse(
				(response) =>
					new URL(response.url()).pathname === "/api/runs" &&
					response.request().method() === "POST",
			);
			await conversation
				.getByRole("button", { name: "送信", exact: true })
				.click();
			const response = await accepted;
			expect(response.status()).toBe(202);
			const { id } = (await response.json()) as { id: string };
			const completed = await h.dialogue.waitForTerminal(id, {
				timeoutMs: 5000,
			});
			expect(completed?.status).toBe("completed");
			return completed!;
		}
		const entry = await send(startRequest);
		expect(entry.artifactOpenRevisionId).toBe(
			"artifact:person-model.workspace@1",
		);
		expect(h.queue.list({ kind: "person-model.capture" }).items).toHaveLength(
			0,
		);
		const model = page.locator(".person-model-workspace");
		await model.getByLabel("表示名").fill("継承モデルの検証");
		await model.getByLabel("知りたい観点（1行に1件）").fill(topic);
		await model.getByRole("button", { name: "モデルを作成" }).click();
		await model.getByRole("checkbox", { name: /この観点について/ }).check();
		await model.getByRole("button", { name: "採録を始める" }).click();
		await expect(model.getByText(/採録中/)).toBeVisible();
		replySchemas.splice(0);
		const first = await send(example);
		expect(first.artifactOpenRevisionId).toBeUndefined();
		expect(replySchemas[0]?.properties).toBeDefined();
		expect(replySchemas[0]?.properties).not.toHaveProperty("proposal");
		await expect(model.getByText(question, { exact: true })).toBeVisible();
		const asked = await send("さっきの連絡の話の続きです。");
		expect(replySchemas[1]).toMatchObject({
			properties: { proposal: { properties: { id: { enum: ["if_none"] } } } },
		});
		expect(replySchemas[2]).toEqual(replySchemas[1]);
		await expect(
			conversation.getByRole("paragraph").filter({ hasText: question }),
		).toBeVisible();
		const answered = await send(shortAnswer);
		const events = createContinuityService().events;
		expect(
			h.store.read((db) =>
				events
					.ofMessageInTransaction(db, asked.answerMessageId!)
					.some((event) => hypotheticalEvent(event, "question")),
			),
		).toBe(true);
		expect(
			h.store.read((db) =>
				events
					.ofMessageInTransaction(db, answered.inputMessageId)
					.some(
						(event) =>
							hypotheticalEvent(event, "answer") && historyOnlyEvent(event),
					),
			),
		).toBe(true);
		await model.getByRole("button", { name: "確認と保存" }).click();
		await model
			.getByRole("checkbox", { name: "先にその人へ一報します。" })
			.check();
		await model
			.getByRole("checkbox", { name: "変更先を決めてから知らせます。" })
			.check();
		await model.getByRole("button", { name: "選んだ経路を保存" }).click();
		await model.getByRole("button", { name: "再現利用を許可" }).click();
		await model.getByRole("button", { name: "成果を通常会話へ共有" }).click();
		await expect(
			model.getByRole("button", { name: "成果共有を取り消す" }),
		).toBeVisible();
		await model.getByRole("button", { name: "再現", exact: true }).click();
		await model.getByRole("button", { name: "保存版 1 で開始" }).click();
		await model
			.getByLabel("人物モデルに伝える場面")
			.fill("社内見学で旧集合場所へ向かっている人がいます。");
		await model.getByRole("button", { name: "人物モデルに送信" }).click();
		await expect(
			model
				.getByRole("paragraph")
				.filter({ hasText: /^先にその人へ一報します。$/ }),
		).toBeVisible();
		await model.getByText("使った判断の経路", { exact: true }).click();
		await expect(
			model
				.getByRole("listitem")
				.filter({ hasText: /^旧集合場所へ向かっている人がいる$/ }),
		).toBeVisible();
		await closeArtifact(page, "人物モデル");
		await expect(page.locator(".conversation-addressee")).toContainText("通常");
		const ordinary = await send(savedQuestion);
		expect(ordinary.specialistSessionId).toBeNull();
		await expect(
			conversation.getByText(sharedResult, { exact: true }),
		).toBeVisible();

		await openFromLauncher(page, "人物モデル");
		await model
			.getByRole("combobox", { name: "人物モデル", exact: true })
			.selectOption({
				label: "継承モデルの検証",
			});
		await model.getByRole("button", { name: "確認と保存" }).click();
		const branch = model
			.locator(".person-model-branch")
			.filter({
				has: page.getByRole("checkbox", { name: "先にその人へ一報します。" }),
			})
			.last();
		await branch.getByText("訂正", { exact: true }).click();
		await branch.getByLabel("訂正する項目").selectOption("response");
		const correction = "向かっている人に、最初に電話で伝えます。";
		await branch.getByLabel("本人の訂正").fill(correction);
		await branch.getByRole("button", { name: "訂正を保存" }).click();
		await model.getByRole("checkbox", { name: correction }).check();
		await model.getByRole("button", { name: "選んだ経路を保存" }).click();
		await expect(model.getByText("保存版 2", { exact: true })).toBeVisible();
		await expectStoppedReport(model);
	} finally {
		await browser.close();
		await h.close();
	}
});

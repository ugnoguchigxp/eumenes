import { expect, test, type Page } from "@playwright/test";
import { closeArtifact, openFromLauncher } from "./artifact-launcher";
import { createFixture } from "./fixture";

/**
 * The parametric 3D studio's screen decides who listens (spec dedicated-agents-shared-memory-and-3d-agent
 * 2026-12-09 §4.4・§4.8). Fixture contract: scripts/parametric3d-fixture-server.ts (its header comment): the agent
 * is named "ルリ"; the specialist builds a stand for `台座を作ってください` and passes `今日は何曜日ですか`; the
 * conversation agent answers `今日は何曜日ですか` with "水曜日です。" and anything else with "かしこまりました。".
 */
test.setTimeout(120000);
async function launch(
	fixture: ReturnType<typeof createFixture>,
	scenario: "ordinary" | "joint" | "gap",
) {
	const [apiPort, webPort] = (await fixture.ports(2)) as [number, number];
	const origin = `http://127.0.0.1:${webPort}`;
	await fixture.launch(
		["scripts/parametric3d-fixture-server.ts", scenario],
		{ EUMENES_PORT: String(apiPort), EUMENES_ORIGIN: origin },
		{ ports: [apiPort] },
	);
	await fixture.ready(`http://127.0.0.1:${apiPort}/api/status`);
	await fixture.launchWeb({
		webPort,
		apiPort,
		token: "fixture-token-for-toolchain-browser",
		cacheDir: `/tmp/eumenes-parametric3d-vite-${webPort}`,
	});
	await fixture.ready(origin);
	return origin;
}

const TITLE = "パラメトリック3Dモデリング";
const conversation = (page: Page) => page.getByRole("region", { name: "会話" });
async function say(page: Page, text: string) {
	await conversation(page)
		.getByRole("textbox", { name: "メッセージ" })
		.fill(text);
	await conversation(page)
		.getByRole("button", { name: "送信", exact: true })
		.click();
}
const addressee = (page: Page) => page.locator(".conversation-addressee");
/** The studio's screen has its data (an empty draft shows how to ask): only a ready screen decides who listens. */
const studioReady = (page: Page) =>
	expect(
		page.getByText("ここに形状と実測寸法が表示されます", { exact: false }),
	).toBeVisible();
const answered = (page: Page, text: string) =>
	expect(
		conversation(page).getByText(text, { exact: true }).last(),
	).toBeVisible();

test("on the 3D screen the same agent takes the words at the work; away from it the conversation agent does, and the work waits", async ({
	playwright,
}) => {
	const browser = await playwright.chromium.launch({ args: ["--mute-audio"] });
	const fixture = createFixture();
	const page = await browser.newPage({
		viewport: { width: 1400, height: 900 },
	});
	try {
		await page.goto(await launch(fixture, "ordinary"));
		await expect(addressee(page)).toContainText("通常");

		await openFromLauncher(page, TITLE);
		// The same agent, at the screen's work: no specialist name and no switch notice.
		await expect(addressee(page)).toContainText(`ルリ（${TITLE}）`);
		await studioReady(page);

		await say(page, "台座を作ってください");
		await answered(page, "台座を作りました。");
		await expect(addressee(page)).toContainText(`ルリ（${TITLE}）`);
		// The draft the specialist wrote is on the screen, measured by Forma.
		await expect(page.locator(".parametric3d-summary")).toBeVisible();

		// Not about the work: that one utterance goes to the conversation agent; the screen keeps its work.
		await say(page, "今日は何曜日ですか");
		await answered(page, "水曜日です。");
		await expect(addressee(page)).toContainText(`ルリ（${TITLE}）`);

		// Away from the screen the conversation agent listens, and the work waits.
		await closeArtifact(page, TITLE);
		await expect(addressee(page)).toContainText("通常");
		await expect(addressee(page)).toContainText(`（${TITLE}は一時保留）`);
		await say(page, "ありがとう");
		await answered(page, "かしこまりました。");

		// Back on the screen: the same work goes on.
		await openFromLauncher(page, TITLE);
		await expect(addressee(page)).toContainText(`ルリ（${TITLE}）`);
		await expect(page.locator(".parametric3d-summary")).toBeVisible();
		await say(page, "縁を丸めてください");
		await answered(page, "承知しました。");
		await expect(page.locator(".parametric3d-summary")).toBeVisible();
	} finally {
		await browser.close();
		await fixture.stopAll();
	}
});

for (const scenario of ["joint", "gap"] as const) {
	test(
		"verified 3D draft and measured report agree: " + scenario,
		async ({ playwright }) => {
			const fixture = createFixture();
			const browser = await playwright.chromium.launch({
				args: ["--mute-audio"],
			});
			try {
				const page = await browser.newPage({
					viewport: { width: 1400, height: 900 },
				});
				await page.goto(await launch(fixture, scenario));
				await openFromLauncher(page, TITLE);
				await studioReady(page);
				await say(page, "背もたれを後ろに15度傾けた椅子を作って");
				const reply = conversation(page)
					.getByText(/指定方向への傾きは15度/)
					.last();
				await expect(reply).toBeVisible();
				await expect(reply).toContainText(
					scenario === "joint" ? "下書きの第2版" : "隙間",
				);
				await expect(reply).not.toContainText("保存");
				await expect(
					page.getByText("未保存", { exact: true }).first(),
				).toBeVisible();
				await expect(page.locator(".parametric3d-summary")).toContainText(
					"すべて水密",
				);
				await page.getByText("Formaスクリプト", { exact: true }).click();
				const code = page.locator(".parametric3d-script code");
				await expect(code).toContainText(
					"# [tilt] topToward=+y degrees=15 keep=bottom",
				);
				await expect(code).toContainText(
					scenario === "joint" ? "z0=420" : "z0=440",
				);
				const size = page.locator("tr").filter({
					has: page.getByRole("button", { name: "back", exact: true }),
				});
				await expect(size).toContainText("400 × 135");
				if (scenario === "gap") await expect(reply).toContainText("止めました");
			} finally {
				await browser.close();
				await fixture.stopAll();
			}
		},
	);
}

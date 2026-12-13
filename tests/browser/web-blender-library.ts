import { expect, type Page } from "@playwright/test";

export async function inspectDisconnectedLibrary(page: Page) {
	const root = page.locator(".wb-studio");
	await expect(root.getByText(/接続待ちです/)).toBeVisible();
	await root
		.getByRole("navigation", { name: "作品" })
		.getByRole("button")
		.filter({ hasText: "保存版52" })
		.click();
	const versions = page.getByLabel("移行前の保存版");
	await expect(versions.locator("option")).toHaveCount(52);
	await versions.selectOption("7");
	await expect(root).toContainText("7 × 20 × 6 mm");
	await expect(
		root.getByRole("button", { name: "再検査して候補を作る" }),
	).toBeDisabled();
}

export async function exerciseLibrary(
	page: Page,
	wb: Page,
	rendered: (n: number) => Promise<void>,
	base: number,
	say: (text: string) => Promise<void>,
) {
	const root = page.locator(".wb-studio");
	const button = (name: string) =>
		root.getByRole("button", { name, exact: true });
	const shelf = root.getByRole("navigation", { name: "作品" });
	const row = (text: string) =>
		shelf.getByRole("button").filter({ hasText: text });
	const confirm = (title?: string) =>
		page.once("dialog", (d) => d.accept(title));
	const compare = async () => {
		await button("候補を比較").click({ timeout: 15000 });
		await expect(button("採用")).toBeEnabled({ timeout: 10000 });
	};
	const choose = async () => {
		await compare();
		await button("採用").click();
		await rendered(++base);
	};
	await button("作品一覧（4）").click();
	await expect(row("下書き")).toHaveCount(1);
	await expect(row("試作の椅子")).toHaveCount(2);
	await row("保存版52").click();
	const old = page.getByLabel("移行前の保存版");
	await expect(old.locator("option")).toHaveCount(52);
	await old.selectOption("1");
	await button("再検査して候補を作る").click();
	await compare();
	await expect(root).toContainText("保存時 1 × 20 × 6 mm");
	await rendered(base);
	await button("破棄").click();
	await expect(page.getByLabel("変更候補")).toHaveCount(0);
	await old.selectOption("2");
	await button("再検査して候補を作る").click();
	await choose();
	await expect(row("試作の椅子")).toHaveCount(2);
	await expect(root.getByText("実測 · 1 部品")).toBeVisible();
	await expect(button("削除")).toBeDisabled();
	confirm("復元した座面");
	await button("名前を変更").click();
	await expect(row("復元した座面")).toHaveCount(1);
	await expect(
		wb.getByRole("button", { name: "作品ライブラリ" }),
	).toHaveAttribute("title", "復元した座面");
	await old.selectOption("3");
	await button("再検査して候補を作る").click();
	await choose();
	const versions = page.getByLabel("作品の保存版");
	await expect(versions.locator("option")).toHaveCount(2);
	await versions.selectOption(String(base - 1));
	await button("この版を表示").click();
	await expect(root.locator(".wb-model")).toHaveAttribute(
		"data-rendered",
		String(base - 1),
	);
	await expect(wb.locator("canvas")).toHaveAttribute(
		"data-revision",
		String(base),
	);
	await button("作業を再開").click();
	await rendered(base);
	confirm();
	await button("この版に戻す").click();
	await rendered(++base);
	await expect(root).toContainText("外形 2 × 20 × 6 mm");
	confirm("空の作品");
	await button("新規作成").click();
	await rendered(++base);
	await expect(root).toContainText("部品のない作品です。");
	await row("作品 1").click();
	await button("最新版で編集を再開").click();
	await rendered(++base);
	await row("空の作品").click();
	confirm();
	await button("削除").click();
	await expect(row("空の作品")).toHaveCount(0);
	await expect(row("復元した座面")).toHaveCount(1);
	await expect(row("下書き")).toHaveCount(1);
	await wb.getByRole("button", { name: "作品ライブラリ" }).click();
	const native = wb.getByRole("navigation", { name: "保存した作品" });
	await expect(native.getByRole("button")).toHaveCount(2);
	await native.getByText("復元した座面").click();
	await expect(wb.locator(".projectShelf option")).toHaveCount(3);
	await expect
		.poll(() =>
			wb
				.locator(".projectPreview")
				.evaluate((e) => (e as HTMLImageElement).naturalWidth),
		)
		.toBeGreaterThan(0);
	await wb
		.getByRole("dialog")
		.getByRole("button", { name: "閉じる", exact: true })
		.click();
	const visibility = wb.getByRole("button", {
		name: "restを表示",
		exact: true,
	});
	await visibility.click();
	await expect(visibility).toHaveAttribute("aria-pressed", "false");
	await visibility.click();
	await row("復元した座面").click();
	await button("最新版で編集を再開").click();
	await rendered(++base);
	await row("下書き").click();
	await button("再検査して候補を作る").click();
	await compare();
	await expect(root).toContainText("外形 60 × 20 × 6 mm");
	await button("破棄").click();
	await expect(page.getByLabel("変更候補")).toHaveCount(0);
	await expect(root).toContainText("外形 2 × 20 × 6 mm");
	await button("seat").click();
	await expect(button("seat")).toHaveAttribute("aria-pressed", "true");
	await say("別の作品として、80 mm 四方で厚さ 5 mm の台座を作って。");
	await choose();
	await expect(root.locator("header")).toContainText("検査用の台座");
	await expect(root).toContainText("外形 80 × 80 × 5 mm");
	await expect(row("復元した座面")).toHaveCount(1);
	await expect(row("下書き")).toHaveCount(1);
}

import { chromium } from "@playwright/test";
import { evidencePath } from "../../../tests/browser/evidence.ts";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { mkdirSync, rmSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { strict as assert } from "node:assert";

// 計画第1版で生成された画面用。Eumenesのルートから手動で実行する。
const start = Date.now();
const reportName = "kanban-" + start;
const results = resolve(
	"verification-reports/project-consultation",
	reportName,
);
mkdirSync(results, { recursive: true });
const target = resolve("../kanban/repair-board/index.html");
const address = pathToFileURL(target).href;
mkdirSync(evidencePath(reportName), { recursive: true });
const storage = mkdtempSync(join(tmpdir(), "repair-board-chromium-"));
const errors = [],
	requests = [],
	outcomes = [];
const save = (name, val = true, extra) => {
	outcomes.push({
		name,
		passed: !!val,
		...(extra === undefined ? {} : { detail: extra }),
	});
	console.log((val ? "ok " : "FAILED ") + name);
};
const open = async (dir = join(storage, "reception")) => {
	const c = await chromium.launchPersistentContext(dir, {
		channel: "chromium",
		headless: true,
		args: ["--mute-audio"],
		offline: true,
		serviceWorkers: "block",
		locale: "ja-JP",
		viewport: { width: 1366, height: 768 },
	});
	await c.route(/^https?:/, async (route) => {
		requests.push(route.request().resourceType());
		await route.abort();
	});
	c.on("page", (p) => p.on("pageerror", (e) => errors.push(e.name)));
	c.setDefaultTimeout(3200);
	return c;
};
const capture = async (page, name) => {
	await page.screenshot({
		path: evidencePath(reportName + "/" + name + ".png"),
		animations: "disabled",
		fullPage: true,
	});
};
let context;
let completed = false;
try {
	context = await open();
	let page = await context.newPage();
	await page.goto(address);
	await page.emulateMedia({ reducedMotion: "reduce" });

	const cols = ["受付", "作業中", "部品待ち", "完了"],
		details = new Map(),
		rows = [[], [], [], []];
	const read = () =>
		page.evaluate(() => ({
			free: document.querySelector("#benches").textContent,
			groups: [...document.querySelectorAll("#board section")].map((s) => ({
				label: s.querySelector("h2").firstChild.data,
				count: s.querySelector("h2 span").textContent,
				cards: [...s.querySelectorAll("li")].map((el) => [
					el.querySelector("h3").textContent,
					el.querySelector("p").textContent,
					el.querySelector("select").value,
				]),
			})),
		}));
	const compare = async () => {
		const actual = await read();
		assert.deepEqual(
			actual.groups,
			cols.map((label, i) => ({
				label,
				count: rows[i].length + "件",
				cards: rows[i].map((n) => [n, details.get(n), label]),
			})),
		);
		assert.ok(await page.locator("#benches").isVisible());
		assert.match(
			actual.free,
			new RegExp("空き作業台\\s*" + (2 - rows[1].length) + "\\s*/\\s*2\\s*台"),
		);
	};
	const err = () => page.locator("#error").innerText();
	const add = async (number, description, expectError) => {
		await page.locator("#ticket").fill(number);
		await page.locator("#description").fill(description);
		await page.getByRole("button", { name: /受付に追加/ }).click();
		if (expectError) assert.match(await err(), expectError);
		else {
			assert.equal(await err(), "");
			rows[0].push(number.trim());
			details.set(number.trim(), description.trim());
		}
		await compare();
	};
	const move = async (number, destination, full = false) => {
		const old = rows.findIndex((row) => row.includes(number));
		assert.ok(old >= 0);
		await page
			.getByRole("combobox", {
				name: "受付番号 " + number + " の移動先",
				exact: true,
			})
			.selectOption({ label: cols[destination] });
		if (full) {
			assert.match(await err(), /満台/);
			assert.ok(await page.locator("#error").isVisible());
		} else {
			assert.equal(await err(), "");
			rows[old].splice(rows[old].indexOf(number), 1);
			rows[destination].push(number);
		}
		await compare();
	};
	const morning = async () => {
		await add("A01", "ブレーキ調整");
		await add("A02", "パンク修理");
		await add("A03", "チェーン交換");
		await move("A01", 1);
		await move("A02", 1);
	};
	await compare();
	await capture(page, "01-start");
	save(
		"初回は4列が空、空き2台・日本語",
		(await page.locator("html").getAttribute("lang")) === "ja",
	);
	for (const [n, d] of [
		["", ""],
		["X1", ""],
		["", "タイヤ"],
		["　", "点検"],
		["X2", "   "],
	])
		await add(n, d, /入力/);
	save("必須入力・半角と全角空白の拒否");
	await morning();
	await add(" A01 ", "別の依頼", /登録|重複/);
	await page.locator("#ticket").fill("");
	await page.locator("#description").fill("");
	save("3件を登録し、別列にある番号の重複も拒否");
	await move("A03", 1, true);
	save("満台時に3台目を拒否、理由と列と選択欄を維持");
	await move("A01", 2);
	await capture(page, "02-one-free");
	await move("A03", 1);
	save("部品待ちで1台空き、次の1台が着手できる");
	await move("A01", 1, true);
	await capture(page, "03-full");
	save("満台時の入荷、部品待ちの車体を作業中に移せない");
	await move("A01", 0);
	await move("A02", 3);
	await move("A01", 1);
	await capture(page, "04-handover");
	save("受付へ手動で戻り完了で空いた台へ再開、勝手な移動・並び替えなし");
	await context.close();
	context = await open();
	page = await context.newPage();
	await page.goto(address);
	await compare();
	await capture(page, "05-reopened");
	save(
		"Chromiumを閉じ同じプロファイルで再起動、3件の内容・列・順序・空き台数が一致",
	);
	await move("A03", 0);
	await move("A01", 0);
	await add("001", "数値でない受付番号");
	await add("1", "先頭ゼロと区別");
	save("受付番号の先頭ゼロを保持");
	let routes = 0;
	for (let src = 0; src < 4; src++)
		for (let dest = 0; dest < 4; dest++)
			if (src !== dest) {
				if (!rows[src].includes("001")) await move("001", src);
				await move("001", dest);
				routes++;
			}
	save("異なる列の全12通りで順序と内容を照合", routes === 12);
	await add("A04", "泥除け <後輪> & ライト交換");
	save("記号を含む修理内容を文字として表示");
	save(
		"顧客情報・ログイン用の入力なし",
		(await page.locator("input,textarea").count()) === 2,
	);
	save(
		"受付PCで4列を横スクロールせず表示",
		await page.evaluate(
			() =>
				document.documentElement.scrollWidth <= innerWidth &&
				new Set(
					[...document.querySelectorAll("section")].map(
						(s) => s.getBoundingClientRect().top,
					),
				).size === 1,
		),
	);
	await page.evaluate(() => {
		window.scrollTo(0, document.body.scrollHeight);
	});
	await page.waitForFunction(() => window.scrollY > 0);
	save(
		"縦にスクロールしても空き台数を読める",
		await page
			.locator("#benches")
			.evaluate(
				(e) =>
					e.getBoundingClientRect().top >= 0 &&
					e.getBoundingClientRect().bottom <= innerHeight,
			),
	);
	await page.evaluate(() => {
		Storage.prototype.setItem = function () {
			throw new DOMException("fixture", "QuotaExceededError");
		};
	});
	await add("A05", "保存不可の確認");
	save(
		"保存が拒否されたら利用者に警告",
		/保存でき|保存失敗/.test(await page.locator("#warning").innerText()),
	);

	// 別の勤務日。優先順位を決めつけず、交代後の人が読める情報を記録する。
	await context.close();
	const shift = join(storage, "shift");
	context = await open(shift);
	page = await context.newPage();
	await page.goto(address);
	for (const row of rows) row.length = 0;
	details.clear();
	await compare();
	await morning();
	await move("A01", 2);
	await move("A03", 1);
	await add("A04", "ライト交換");
	await move("A01", 1, true);
	await move("A01", 0);
	await move("A02", 3);
	await context.close();
	context = await open(shift);
	page = await context.newPage();
	await page.goto(address);
	await compare();
	assert.deepEqual(rows, [["A04", "A01"], ["A03"], [], ["A02"]]);
	await capture(page, "06-returned");
	save(
		"交代後は新規受付と入荷分がこの順に並び、空きは1台",
		true,
		await page.locator("#board section").first().locator("li").allInnerTexts(),
	);
	save("通信要求なし", requests.length === 0, requests.length);
	save("未処理の例外なし", errors.length === 0, errors);
	completed = true;
} finally {
	await context?.close().catch(() => {});
	rmSync(storage, { recursive: true, force: true });
	console.log("Results", results);
	console.log("Screenshots", evidencePath(reportName));
	writeFileSync(
		join(results, "browser-result.json"),
		JSON.stringify(
			{ timestamp: start, durationMs: Date.now() - start, completed, outcomes },
			null,
			2,
		),
	);
}
if (outcomes.some((r) => !r.passed)) process.exitCode = 1;

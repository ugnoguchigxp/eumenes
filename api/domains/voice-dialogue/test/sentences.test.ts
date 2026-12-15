import { expect, test } from "bun:test";
import { SpeechSentences } from "../service/sentences";
test("punctuation clauses and decimal numbers survive every token split without repeated tails", () => {
	const source = "承知しました。値は3.14です、次を確認します。末尾";
	for (let split = 0; split <= source.length; split++) {
		const sentences = new SpeechSentences();
		const chunks = [
			...sentences.append(source.slice(0, split)),
			...sentences.append(source),
			...sentences.append(source, true),
		];
		expect(chunks).toEqual([
			"承知しました。",
			"値は3.14です、",
			"次を確認します。",
			"末尾",
		]);
		expect(sentences.append(source, true)).toEqual([]);
	}
});
test("long unpunctuated output is bounded and conflicting final text is rejected", () => {
	const sentences = new SpeechSentences();
	expect(sentences.append("あ".repeat(600))).toEqual([
		"あ".repeat(240),
		"あ".repeat(240),
	]);
	expect(() => sentences.append("別の回答", true)).toThrow(
		"speech_stream_diverged",
	);
});
test("no clause exceeds 240 characters even when the first boundary is far away", () => {
	const long = "あ".repeat(500) + "。";
	const chunks = new SpeechSentences().append(long, true);
	expect(chunks.every((c) => c.length <= 240)).toBe(true);
	expect(chunks.join("")).toBe(long);
	const url = "https://example.com/a,b,c " + "x".repeat(300) + ".";
	const urlChunks = new SpeechSentences().append(url, true);
	expect(urlChunks.length).toBeGreaterThan(1);
	expect(urlChunks.every((c) => c.length <= 240)).toBe(true);
});
test("a forced cut never splits an emoji into broken halves", () => {
	const long = "あ".repeat(239) + "😀" + "い".repeat(100) + "。";
	const chunks = new SpeechSentences().append(long, true);
	expect(chunks.join("")).toBe(long);
	expect(chunks.some((c) => /[\uD800-\uDBFF]$|^[\uDC00-\uDFFF]/.test(c))).toBe(
		false,
	);
});
test("mixed clauses stay intact across every token split", () => {
	const source =
		"設定は Open the settings で変えます。API キーは Docker に入れます。Thank you for waiting.";
	for (let split = 0; split <= source.length; split++) {
		const sentences = new SpeechSentences();
		const chunks = [
			...sentences.append(source.slice(0, split)),
			...sentences.append(source, true),
		];
		expect(chunks).toEqual([
			"設定は Open the settings で変えます。",
			"API キーは Docker に入れます。",
			"Thank you for waiting.",
		]);
	}
});

test.each([
	"the men は来ました",
	"これは version 2.0 of the app です",
	"これは Docker と Open the settings です。",
	"彼は「Thank you so much」と言った",
	"（see the docs）を参照",
	"日本語のあとにEnglish wordsが続く",
	"Open the door「API」look at it です",
	"Café au lait は好き",
	"ＡＢＣ は全角です",
	"API キーを入れます",
	"iPhone と JavaScript と GitHub",
	"MP3 と H2O の話",
	"OK",
	"Hello!",
])("one spoken clause preserves the original text: %s", (clause) => {
	expect(new SpeechSentences().append(clause, true)).toEqual([clause]);
});

test("punctuation does not create standalone speech requests", () => {
	expect(new SpeechSentences().append("…！？Hello!。…", true)).toEqual([
		"Hello!",
	]);
});

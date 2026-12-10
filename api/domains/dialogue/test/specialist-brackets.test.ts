import { expect, test } from "bun:test";
import {
	dropStrayClosers,
	dropTrailingCloseTags,
	rejectedShape,
} from "../service/specialist-brackets";

const parsed = (text: string) => JSON.parse(dropStrayClosers(text).text);

test("a root object closed early before its next field, or a closer after the root, is taken out", () => {
	// The two shapes the live specialist wrote (spec specialist-over-asking-improvement §9.1).
	const early =
		'{"action":"invoke","tool":"doc.write","arguments":{"content":"a = box(1,1,1)"},"text":"作りました。"},"stateUpdate":{"upserts":[],"removals":[]}}';
	expect(dropStrayClosers(early).dropped).toBe(1);
	expect(parsed(early)).toEqual({
		action: "invoke",
		tool: "doc.write",
		arguments: { content: "a = box(1,1,1)" },
		text: "作りました。",
		stateUpdate: { upserts: [], removals: [] },
	});
	const trailing =
		'{"action":"reply","text":"はい。","stateUpdate":{"upserts":[]}}}';
	expect(dropStrayClosers(trailing).dropped).toBe(1);
	expect(parsed(trailing)).toEqual({
		action: "reply",
		text: "はい。",
		stateUpdate: { upserts: [] },
	});
});

test("brackets inside strings are text; nothing is added and a valid output is left as it is", () => {
	const script =
		'{"action":"invoke","tool":"doc.write","arguments":{"content":"b = box(80,8,5,at=(0,-36,32)) | rot(10,0,0)\\n\\"}}\\""}}';
	expect(dropStrayClosers(script)).toEqual({ text: script, dropped: 0 });
	// Cut off: a missing closer is not supplied, so the output still fails.
	const cut = '{"action":"invoke","arguments":{"edits":[{"old":"a"}';
	expect(dropStrayClosers(cut).dropped).toBe(0);
	expect(() => parsed(cut)).toThrow();
	// A closer of the wrong kind is not turned into another.
	expect(() => parsed('{"a":[1,2}')).toThrow();
});

test("closing tags behind a complete root are taken out; anything else is left as it is", () => {
	const object = '{"action":"reply","text":"a</final>"}';
	for (const tail of ["</final>", "\n</final>\n", "</answer></final>"])
		expect(dropTrailingCloseTags(object + tail).text).toBe(object);
	for (const text of [
		`${object} 以上です`,
		`<final>${object}</final>`,
		'{"action":"reply"</final>',
		`${object}<final>`,
		object,
	])
		expect(dropTrailingCloseTags(text)).toEqual({ text, dropped: 0 });
});

test("a rejected output's form is read from positions only", () => {
	expect(rejectedShape("  \n")).toBe("empty");
	expect(rejectedShape("角度は何度にしますか？")).toBe("not_object");
	expect(rejectedShape('{"action":"reply"} 以上です')).toBe("trailing_text");
	expect(rejectedShape('{"action":"reply"')).toBe("syntax");
	expect(rejectedShape('<think>x</think>\n```json\n{"a":[1} \n```')).toBe(
		"syntax",
	);
});

test("a leading thought is skipped as the decoder does; a fenced or array output is not called prose", () => {
	const object = '{"action":"reply","text":"はい"}';
	expect(
		dropTrailingCloseTags(`<think>考え</think>\n${object}</final>`).text,
	).toBe(`<think>考え</think>\n${object}`);
	expect(rejectedShape('```json\n{"a":1\n```')).toBe("syntax");
	expect(rejectedShape('[{"a":1}]</final>')).toBe("trailing_text");
	expect(rejectedShape("<THINK>x</THINK>はい")).toBe("not_object");
});

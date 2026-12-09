import { expect, test } from "bun:test";
import { dropStrayClosers } from "../service/specialist-brackets";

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

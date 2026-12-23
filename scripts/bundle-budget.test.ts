import { expect, test } from "bun:test";
import {
	compare,
	entryScript,
	formatTopChunks,
	importedScripts,
	RATCHET_NOTICE,
	TOLERANCE,
} from "./bundle-budget";

test("the page loads one module script", () => {
	expect(
		entryScript(
			'<link rel="stylesheet" href="/assets/index-D.css"><script type="module" crossorigin src="/assets/index-A.js"></script>',
		),
	).toBe("assets/index-A.js");
	expect(() => entryScript("<html></html>")).toThrow();
	expect(() =>
		entryScript(
			'<script type="module" src="/a.js"></script><script type="module" src="/b.js"></script>',
		),
	).toThrow();
});

test("a script counts with what it imports, not with what it may ask for later", () => {
	expect(
		importedScripts(
			'import{a}from"/assets/react-B.js";import"/assets/query-C.js";import{b}from"/assets/react-B.js";const later=()=>import("/assets/editor-D.js");',
		),
	).toEqual(["assets/react-B.js", "assets/query-C.js"]);
});

test("growth within the tolerance passes and growth beyond it fails", () => {
	const baseline = { entryGzip: 100_000, initialGzip: 250_000 };
	expect(
		compare(
			{
				entryGzip: Math.floor(100_000 * (1 + TOLERANCE)),
				initialGzip: 250_000,
			},
			baseline,
		).failures,
	).toEqual([]);
	const over = compare({ entryGzip: 103_000, initialGzip: 260_000 }, baseline);
	expect(over.failures).toHaveLength(2);
});

test("a build that shrinks well below the baseline asks to ratchet", () => {
	const baseline = { entryGzip: 100_000, initialGzip: 250_000 };
	const shrunk = compare(
		{
			entryGzip: Math.floor(100_000 * (1 - RATCHET_NOTICE)) - 1,
			initialGzip: 250_000,
		},
		baseline,
	);
	expect(shrunk.failures).toEqual([]);
	expect(shrunk.notices).toHaveLength(1);
});

test("formatTopChunks lists the largest initial chunks first up to the limit", () => {
	const top = formatTopChunks(
		{
			"assets/a.js": 10_000,
			"assets/b.js": 50_000,
			"assets/c.js": 25_000,
		},
		2,
	);
	expect(top).toEqual(["  50000 B  assets/b.js", "  25000 B  assets/c.js"]);
});

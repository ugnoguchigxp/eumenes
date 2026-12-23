import { expect, test } from "bun:test";
import { type ArtifactTab } from "..";
import {
	emptyArtifactWorkspace,
	maxArtifactTabs,
	reduceArtifactWorkspace,
} from "../store";

const tab = (id: string, content = id): ArtifactTab => ({
	id,
	title: id,
	kind: "markdown",
	content,
});

test("open activates a tab and replaces content of an existing id", () => {
	let state = reduceArtifactWorkspace(emptyArtifactWorkspace(), {
		type: "open",
		tab: tab("a"),
	});
	state = reduceArtifactWorkspace(state, { type: "open", tab: tab("b") });
	state = reduceArtifactWorkspace(state, {
		type: "open",
		tab: tab("a", "new"),
	});
	expect(state.tabs.map((t) => t.id)).toEqual(["a", "b"]);
	expect(state.tabs[0]?.kind === "markdown" && state.tabs[0].content).toBe(
		"new",
	);
	expect(state.activeTabId).toBe("a");
});

test("closing the active tab selects the last remaining tab, then none", () => {
	let state = emptyArtifactWorkspace();
	for (const id of ["a", "b", "c"])
		state = reduceArtifactWorkspace(state, { type: "open", tab: tab(id) });
	state = reduceArtifactWorkspace(state, { type: "close", tabId: "c" });
	expect(state.activeTabId).toBe("b");
	state = reduceArtifactWorkspace(state, { type: "close", tabId: "a" });
	expect(state.activeTabId).toBe("b");
	state = reduceArtifactWorkspace(state, { type: "close", tabId: "b" });
	expect(state).toEqual(emptyArtifactWorkspace());
});

test("select ignores unknown ids and tab count is capped", () => {
	let state = emptyArtifactWorkspace();
	for (let i = 0; i < maxArtifactTabs + 3; i++)
		state = reduceArtifactWorkspace(state, {
			type: "open",
			tab: tab(`t${i}`),
		});
	expect(state.tabs).toHaveLength(maxArtifactTabs);
	expect(reduceArtifactWorkspace(state, { type: "select", tabId: "zz" })).toBe(
		state,
	);
});

test("the opening survives a repeated launch and a target change, but not closure or eviction", () => {
	const open = (openingId: string) => ({
		type: "open" as const,
		tab: {
			id: "board",
			kind: "toolchain" as const,
			artifactRevisionId: "artifact:board@1",
			title: "盤面",
			openingId,
		},
	});
	let state = reduceArtifactWorkspace(emptyArtifactWorkspace(), open("one"));
	state = reduceArtifactWorkspace(state, {
		type: "set-target",
		tabId: "board",
		targetRef: "new",
	});
	state = reduceArtifactWorkspace(state, open("two"));
	expect(state.tabs[0]).toMatchObject({ openingId: "one" });
	state = reduceArtifactWorkspace(state, { type: "close", tabId: "board" });
	state = reduceArtifactWorkspace(state, open("three"));
	expect(state.tabs[0]).toMatchObject({ openingId: "three" });
	for (let i = 0; i < maxArtifactTabs; i++)
		state = reduceArtifactWorkspace(state, {
			type: "open",
			tab: tab(String(i)),
		});
	expect(state.tabs.some((t) => t.id === "board")).toBe(false);
	state = reduceArtifactWorkspace(state, open("four"));
	expect(state.tabs.at(-1)).toMatchObject({ openingId: "four" });
});

test("local OpenUI and Markdown keep one opening until their own tab is closed", () => {
	for (const local of [
		tab("doc"),
		{ kind: "openui" as const, id: "view", title: "編集", definition: "{}" },
	]) {
		const open = (openingId: string) => ({
			type: "open" as const,
			tab: { ...local, openingId },
		});
		let state = reduceArtifactWorkspace(
			emptyArtifactWorkspace(),
			open("first"),
		);
		state = reduceArtifactWorkspace(state, open("again"));
		expect(state.tabs[0]?.openingId).toBe("first");
		state = reduceArtifactWorkspace(state, { type: "close", tabId: local.id });
		state = reduceArtifactWorkspace(state, open("reopened"));
		expect(state.tabs[0]?.openingId).toBe("reopened");
	}
});

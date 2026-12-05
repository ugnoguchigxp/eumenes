import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "../../infrastructure/sqlite";
import { migrations } from "../migrations";
import {
	createAdapterRegistry,
	type DomainAdapter,
} from "../../domains/tool-runtime";
import { createCapabilities } from "../../domains/capabilities";
import {
	sessionBundle,
	commandAgentBundle,
} from "../../domains/capabilities/test/toolchain-routing.fixture";
import { createToolchainHistory } from "../../domains/toolchain-history";
import { createSchemaProvider, offlineBundleHost } from "./toolchain-adapters";
import { createToolchainRouting } from "./toolchain-routing";

const dirs: string[] = [];
afterEach(() => {
	for (const dir of dirs.splice(0))
		rmSync(dir, { recursive: true, force: true });
});

const SESSION_REVISION = "toolchain:timers.manage@7";
const COMMAND_REVISION = "toolchain:timers.manage@6";

async function setup(available = true, withAgent = false) {
	const dir = mkdtempSync(join(tmpdir(), "eumenes-routing-"));
	dirs.push(dir);
	const store = openStore(join(dir, "db"), migrations);
	const capabilities = createCapabilities(store, new Set(["timer"]), {
		bundleHost: offlineBundleHost,
	});
	await capabilities.seed();
	await store.write((db) => {
		const result = capabilities.importBundleInTransaction(
			db,
			sessionBundle("builtin:timerCancel"),
			offlineBundleHost(),
		);
		expect(result.issues).toEqual([]);
		if (withAgent)
			expect(
				capabilities.importBundleInTransaction(
					db,
					commandAgentBundle(),
					offlineBundleHost(),
				).issues,
			).toEqual([]);
	});
	const adapter = {
		ref: "adapter:timers@1",
		availableInTransaction: () => available,
	} as unknown as DomainAdapter;
	const routing = createToolchainRouting(
		capabilities,
		createToolchainHistory(store),
		async () => undefined,
		createAdapterRegistry([adapter]),
		createSchemaProvider(capabilities),
	);
	const publish = (revisionId: string) =>
		store.write((db) =>
			capabilities.publishToolchainRevisionInTransaction(
				db,
				"timers.manage",
				revisionId,
			),
		);
	return { store, routing, publish, capabilities };
}

test("a session toolchain's runtime says session and its set carries the binding's contract", async () => {
	const { store, routing } = await setup();
	try {
		store.read((db) => {
			const runtime = routing
				.catalogInTransaction(db)
				.find((c) => c.revisionId === SESSION_REVISION)?.runtime;
			expect(runtime).toMatchObject({
				execution: "session",
				binding: {
					bindingRevisionId: "binding:timers.session@1",
					adapterRef: "adapter:timers@1",
					artifactRevisionId: "artifact:timers.workspace@3",
					available: true,
				},
			});
			const set = routing.sessionSetInTransaction!(db, SESSION_REVISION);
			const published = routing.screenInTransaction!(
				db,
				"artifact:timers.workspace@3",
			);
			expect(published?.adapterRefs).toContain("adapter:timers@1");
			expect(published?.variants).toContain(published?.defaultVariant);
			expect(
				routing.screenInTransaction!(db, "artifact:timers.workspace@999"),
			).toBeNull();
			expect(set).toMatchObject({
				toolchainId: "timers.manage",
				toolchainRevisionId: SESSION_REVISION,
				bindingRevisionId: "binding:timers.session@1",
				adapterRef: "adapter:timers@1",
				artifactRevisionId: "artifact:timers.workspace@3",
				packageRevisionId: "package:timers.manage@2",
				targetSchemaRef: "builtin:timerCancel",
			});
			expect(set.title.length).toBeGreaterThan(0);
			expect(set.profile.length).toBeGreaterThan(0);
			expect(set.skills.length).toBeGreaterThan(0);
			expect(set.tools.map((t) => t.operationName)).toEqual([
				"timers.start",
				"timers.list-with-receipt",
				"timers.cancel",
			]);
			for (const tool of set.tools) {
				expect(tool.schema.type).toBe("object");
				expect(tool.inputSchemaRef.startsWith("builtin:")).toBe(true);
				expect(tool.summary.length).toBeGreaterThan(0);
			}
		});
	} finally {
		await store.close();
	}
});

test("the command set refuses a session toolchain and the session set refuses command and unavailable ones", async () => {
	const { store, routing, publish } = await setup();
	try {
		store.read((db) =>
			expect(() =>
				routing.commandSetInTransaction(db, SESSION_REVISION),
			).toThrow("capability_unavailable"),
		);
		await publish(COMMAND_REVISION);
		store.read((db) => {
			const runtime = routing
				.catalogInTransaction(db)
				.find((c) => c.revisionId === COMMAND_REVISION)?.runtime;
			expect(runtime?.execution).toBe("command");
			expect(() =>
				routing.sessionSetInTransaction!(db, COMMAND_REVISION),
			).toThrow("capability_unavailable");
			expect(
				routing.commandSetInTransaction(db, COMMAND_REVISION).binding,
			).toBeDefined();
			// A revision that is no longer the published one cannot start a session.
			expect(() =>
				routing.sessionSetInTransaction!(db, SESSION_REVISION),
			).toThrow("toolchain_unavailable");
		});
	} finally {
		await store.close();
	}
	const down = await setup(false);
	try {
		down.store.read((db) => {
			expect(() =>
				down.routing.sessionSetInTransaction!(db, SESSION_REVISION),
			).toThrow("capability_unavailable");
			expect(
				down.routing
					.catalogInTransaction(db)
					.find((c) => c.revisionId === SESSION_REVISION)?.runtime.binding
					?.available,
			).toBe(false);
		});
	} finally {
		await down.store.close();
	}
});

test("a command binding's agent turn reaches the command set; a binding without one carries none", async () => {
	const { store, routing, publish } = await setup(true, true);
	try {
		store.read((db) =>
			expect(
				routing.commandSetInTransaction(db, "toolchain:timers.manage@8").binding
					?.agentTurn,
			).toEqual({ maxModelCalls: 12, retries: { default: 1 } }),
		);
		await publish(COMMAND_REVISION);
		store.read((db) => {
			const plain = routing.commandSetInTransaction(db, COMMAND_REVISION);
			expect(plain.binding).toBeDefined();
			expect(plain.binding).not.toHaveProperty("agentTurn");
		});
	} finally {
		await store.close();
	}
});

test("rehydrating an exact revision preserves its redirect conditions without expanding the offered context", async () => {
	const { store, routing, capabilities } = await setup();
	try {
		await store.write((db) => {
			const bundle = sessionBundle("builtin:timerCancel");
			const source = bundle.definitions[0];
			const redirectBundle = {
				...bundle,
				bundleId: "retained-redirect-fixture",
				definitions: [
					{
						...source,
						id: "timers.other",
						revision: 1,
						functionName: "timer_other",
						redirects: [],
					},
					{
						...source,
						revision: 9,
						redirects: [{ when: "別の用途", toolchainId: "timers.other" }],
					},
				],
			};
			expect(
				capabilities.importBundleInTransaction(
					db,
					redirectBundle,
					offlineBundleHost(),
					{ dryRun: true },
				).issues,
			).toEqual([]);
			expect(
				capabilities.importBundleInTransaction(
					db,
					redirectBundle,
					offlineBundleHost(),
				).issues,
			).toEqual([]);
		});
		store.read((db) => {
			const available = new Set(
				routing.catalogInTransaction(db).map((item) => item.id),
			);
			const route = routing.routeInTransaction(db, {
				runId: "reference",
				text: "",
				available,
			});
			const expected = route.cards.find((card) => card.redirects.length > 0);
			expect(expected).toBeDefined();
			const retained = routing.cardInTransaction(db, expected!.revisionId);
			expect(retained?.revisionId).toBe(expected!.revisionId);
			expect(retained?.redirects).toEqual(expected!.redirects);
			expect(retained?.useWhen).toEqual(expected!.useWhen);
			expect(
				routing.cardInTransaction(db, "toolchain:missing@1"),
			).toBeUndefined();
		});
	} finally {
		await store.close();
	}
});

test("the catalog is computed once per pass, and a write on the connection is seen at once", async () => {
	const h = await setup(true);
	const store = h.store;
	await h.publish(SESSION_REVISION);
	const before = store.write((db) => {
		const first = h.routing.catalogInTransaction(db);
		const second = h.routing.catalogInTransaction(db);
		// Same pass, unchanged data: the same entries (a fresh array each time).
		expect(second).not.toBe(first);
		expect(second).toEqual(first);
		expect(first.some((e) => e.id === "timers.manage")).toBe(true);
		// A write in the same pass makes the next answer read the registry again.
		db.query(
			"UPDATE capability_items SET enabled=0 WHERE kind='toolchain' AND id='timers.manage'",
		).run();
		return h.routing.catalogInTransaction(db);
	});
	expect((await before).some((e) => e.id === "timers.manage")).toBe(false);
});

test("a toolchain the user named by an alias is offered first, even where the search finds nothing", async () => {
	const h = await setup(true);
	try {
		await h.publish(SESSION_REVISION);
		h.store.read((db) => {
			const available = new Set(
				h.routing.catalogInTransaction(db).map((item) => item.id),
			);
			const search = (mentions?: readonly string[]) =>
				h.routing
					.routeInTransaction(db, {
						runId: "named",
						text: "",
						available,
						strict: true,
						...(mentions ? { mentions } : {}),
					})
					.cards.map((card) => card.id);
			expect(search()).toEqual([]);
			// Named two utterances before, in full-width letters and with a space.
			expect(
				search(["はい、お願い。", "それでいい。", "ﾀｲﾏｰ で 5分 測って"]),
			).toEqual(["timers.manage"]);
			expect(search(["お願い。"])).toEqual([]);
			// Named but unavailable: not offered, and reported as such.
			const unavailable = h.routing.routeInTransaction(db, {
				runId: "named",
				text: "",
				available: new Set(),
				strict: true,
				mentions: ["タイマーで測って"],
			});
			expect(unavailable.cards).toEqual([]);
			expect(unavailable.unavailable?.map((u) => u.id)).toEqual([
				"timers.manage",
			]);
		});
	} finally {
		await h.store.close();
	}
});

test("the standing development assignee is offered by every search, or reported when unavailable", async () => {
	const h = await setup(true);
	try {
		await h.publish(SESSION_REVISION);
		h.store.read((db) => {
			const available = new Set(
				h.routing.catalogInTransaction(db).map((item) => item.id),
			);
			const route = (ids: ReadonlySet<string>) =>
				h.routing.routeInTransaction(db, {
					runId: "standing",
					text: "",
					available: ids,
					strict: true,
					standing: ["timers.manage"],
				});
			expect(route(available).cards.map((card) => card.id)).toEqual([
				"timers.manage",
			]);
			expect(route(available).unavailable).toBeUndefined();
			const gone = route(new Set());
			expect(gone.cards).toEqual([]);
			expect(gone.unavailable).toEqual([
				{ id: "timers.manage", title: expect.any(String) },
			]);
		});
	} finally {
		await h.store.close();
	}
});

import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	capabilityBundleV1,
	createCapabilities,
	dormantBundleFile,
} from "../../domains/capabilities";
import { hash } from "../../domains/capabilities/contracts";
import { openStore } from "../../infrastructure/sqlite";
import { migrations } from "../migrations";
import {
	bundleHostOf,
	hostAdapterDescriptions,
	offlineBundleHost,
} from "./toolchain-adapters";

const bundle = (name: string) =>
	capabilityBundleV1.parse(
		JSON.parse(
			readFileSync(
				new URL(
					`../../domains/capabilities/bundles/${name}.bundle.json`,
					import.meta.url,
				),
				"utf8",
			),
		),
	);

test("seed publishes the selectable source inspection task from an existing hidden revision", async () => {
	const dir = mkdtempSync(join(tmpdir(), "eumenes-source-upgrade-"));
	const store = openStore(join(dir, "db"), migrations);
	const caps = createCapabilities(store, new Set(["inspect-source"]), {
		bundleHost: offlineBundleHost,
	});
	try {
		const previous = bundle("inspect-source");
		previous.definitions = previous.definitions.filter(
			(d) => !(d.kind === "toolchain" && d.revision === 4),
		);
		await store.write((db) => {
			expect(
				caps.importBundleInTransaction(db, previous, offlineBundleHost())
					.issues,
			).toEqual([]);
		});
		const offered = () =>
			store.read((db) =>
				caps
					.toolchainCandidatesInTransaction(db, {
						text: "",
						available: () => true,
					})
					.find(({ id }) => id === "inspect.source"),
			);
		const archived = () =>
			store.read((db) =>
				caps.getDefinitionInTransaction(db, "toolchain:inspect.source@3"),
			);
		const before = archived();
		expect(before?.revisionId).toBe("toolchain:inspect.source@3");
		expect(
			store.read((db) =>
				caps.toolchainsInTransaction(db).find((d) => d.id === "inspect.source"),
			),
		).toMatchObject({
			revisionId: "toolchain:inspect.source@3",
			selectable: false,
		});
		expect(offered()).toBeUndefined();
		await caps.seed();
		expect(offered()?.revisionId).toBe("toolchain:inspect.source@4");
		expect(
			store.read((db) =>
				caps.toolchainSetInTransaction(db, "toolchain:inspect.source@4"),
			).binding?.document,
		).toMatchObject({ execution: "task" });
		expect(archived()).toEqual(before);
	} finally {
		await store.close();
		rmSync(dir, { recursive: true, force: true });
	}
});

test("seed upgrades the deployed terminal schemas without replacing archived definitions", async () => {
	const dir = mkdtempSync(join(tmpdir(), "eumenes-catalog-upgrade-"));
	const store = openStore(join(dir, "db"), migrations);
	const caps = createCapabilities(
		store,
		new Set([
			"web",
			"history",
			"timer",
			"music",
			"dots",
			"image",
			"ui-compositions",
			"excalidraw",
			"object-recognition",
			"ocr",
			"claude-code",
			"steward",
			"world-query",
		]),
		{ bundleHost: offlineBundleHost },
	);
	try {
		const oldTerminal = capabilityBundleV1.parse(
			JSON.parse(
				JSON.stringify(bundle("terminals-screen")).replace(
					/(tool|package|binding|toolchain):claude-code\.request@2/g,
					"$1:claude-code.request@1",
				),
			),
		);
		// The deployed bundle had one request toolchain and no repair toolchain.
		oldTerminal.definitions = oldTerminal.definitions.filter(
			(d) =>
				d.id === "claude-code.request" &&
				d.revision === (d.kind === "profile" || d.kind === "skill" ? 1 : 2),
		);
		oldTerminal.bindings = oldTerminal.bindings.filter(
			(b) => b.id === "claude-code.request" && b.revision === 2,
		);
		for (const d of [...oldTerminal.definitions, ...oldTerminal.bindings])
			if (["tool", "package", "binding", "toolchain"].includes(String(d.kind)))
				d.revision = 1;
		await store.write((db) => {
			expect(
				caps.importBundleInTransaction(db, oldTerminal, offlineBundleHost())
					.issues,
			).toEqual([]);
			// An earlier validator produced a different schemaHash under these same revision IDs.
			for (const id of [
				"tool:claude-code.request@1",
				"package:claude-code.request@1",
			]) {
				const row = db
					.query<{ definition_json: string }, [string]>(
						"SELECT definition_json FROM capability_revisions WHERE id=?",
					)
					.get(id)!;
				const definition = {
					...JSON.parse(row.definition_json),
					schemaHash: "a".repeat(64),
				};
				db.query(
					"UPDATE capability_revisions SET definition_json=?,definition_hash=? WHERE id=?",
				).run(JSON.stringify(definition), hash(definition), id);
			}
		});
		const archived = () =>
			store.read((db) => ({
				revisions: db
					.query(
						"SELECT * FROM capability_revisions WHERE id IN ('tool:claude-code.request@1','package:claude-code.request@1') ORDER BY id",
					)
					.all(),
			}));
		const before = archived();
		await caps.seed();
		expect(archived()).toEqual(before);
		await store.write((db) => {
			expect(
				caps.importBundleInTransaction(
					db,
					bundle("terminals-screen"),
					offlineBundleHost(),
					{ dryRun: true },
				),
			).toMatchObject({ issues: [], registered: [] });
		});
		const published = () =>
			store.read((db) => ({
				toolchains: caps
					.toolchainsInTransaction(db)
					.filter((t) =>
						["kanban.manage", "claude-code.request"].includes(t.id),
					)
					.map((t) => t.revisionId)
					.sort(),
				board: caps
					.artifactsInTransaction(db)
					.filter((a) => a.artifactId === "kanban.board")
					.map((a) => a.artifactRevisionId),
			}));
		expect(published()).toEqual({
			toolchains: ["toolchain:claude-code.request@10"],
			board: [],
		});
		await caps.seed();
		expect(archived()).toEqual(before);
		expect(published().board).toEqual([]);
	} finally {
		await store.close();
		rmSync(dir, { recursive: true, force: true });
	}
});

test.each(["original", "revised"] as const)(
	"terminal toolchains upgrade a catalog with the %s repair skill at revision 3",
	async (variant) => {
		const dir = mkdtempSync(join(tmpdir(), "eumenes-terminal-repair-upgrade-"));
		const store = openStore(join(dir, "db"), migrations);
		const terminalHost = () =>
			bundleHostOf(
				hostAdapterDescriptions.filter(
					(adapter) => adapter.ref !== "adapter:claude-code-task@1",
				),
			);
		const caps = createCapabilities(store, new Set(["claude-code"]), {
			bundleHost: terminalHost,
		});
		try {
			const previous = bundle("terminals-screen");
			const revised = previous.definitions.find(
				(d) =>
					d.kind === "skill" &&
					d.id === "claude-code.repair" &&
					d.revision === 4,
			)!;
			previous.definitions = previous.definitions.filter(
				(d) =>
					!(d.id === "claude-code.repair" && d.revision !== 2) &&
					d.publishFromRevision === undefined,
			);
			previous.bindings = previous.bindings.filter(
				(b) => b.id !== "claude-code.request" || b.revision < 3,
			);
			const archived = capabilityBundleV1.parse(
				dormantBundleFile("terminals-repair-v3"),
			);
			if (variant === "revised")
				archived.definitions.find((d) => d.kind === "skill")!.body =
					revised.body;
			await store.write((db) => {
				caps.importBundleInTransaction(db, previous, terminalHost());
				caps.importBundleInTransaction(db, archived, terminalHost());
			});
			const oldSkill = () =>
				store.read((db) =>
					caps.getDefinitionInTransaction(db, "skill:claude-code.repair@3"),
				);
			const active = () =>
				store.read((db) =>
					caps
						.toolchainsInTransaction(db)
						.filter(({ id }) => id.startsWith("claude-code."))
						.map(({ revisionId, bindingRevisionId }) => [
							revisionId,
							bindingRevisionId,
						])
						.sort(),
				);
			const before = oldSkill();
			expect(before?.body).toBe(String(archived.definitions[0]!.body));
			expect(active()).toEqual([
				["toolchain:claude-code.repair@3", "binding:claude-code.repair@3"],
				["toolchain:claude-code.request@4", "binding:claude-code.request@2"],
			]);
			await caps.seed();
			expect(active()).toEqual([
				["toolchain:claude-code.repair@7", "binding:claude-code.repair@4"],
				["toolchain:claude-code.request@10", "binding:claude-code.request@5"],
			]);
			expect(oldSkill()).toEqual(before);
			const after = active();
			await caps.seed();
			expect(active()).toEqual(after);
			expect(oldSkill()).toEqual(before);
		} finally {
			await store.close();
			rmSync(dir, { recursive: true, force: true });
		}
	},
);

test.each([6, 7, 8, 9, 4])(
	"the direct terminal handoff upgrades the intended published revision from @%i",
	async (revision) => {
		const dir = mkdtempSync(join(tmpdir(), "eumenes-direct-terminal-upgrade-"));
		const store = openStore(join(dir, "db"), migrations);
		const caps = createCapabilities(store, new Set(["claude-code"]), {
			bundleHost: offlineBundleHost,
		});
		try {
			const next = bundle("terminals-screen");
			const previous = bundle("terminals-screen");
			previous.definitions = previous.definitions.filter(
				(d) =>
					d.artifactRevisionId !== "artifact:terminals.workspace@3" &&
					!(
						d.kind === "toolchain" &&
						d.id === "claude-code.request" &&
						d.revision === 9 &&
						revision !== 9
					),
			);
			previous.bindings = previous.bindings.filter(
				(b) =>
					!("artifactRevisionId" in b) ||
					b.artifactRevisionId !== "artifact:terminals.workspace@3",
			);
			previous.artifacts = previous.artifacts.filter((a) => a.revision < 3);
			await store.write((db) => {
				for (const definition of [bundle("claude-code-task"), previous])
					expect(
						caps.importBundleInTransaction(db, definition, offlineBundleHost())
							.issues,
					).toEqual([]);
				caps.publishToolchainRevisionInTransaction(
					db,
					"claude-code.request",
					`toolchain:claude-code.request@${revision}`,
				);
				const old = caps.getDefinitionInTransaction(
					db,
					`toolchain:claude-code.request@${revision}`,
				);
				expect(
					caps.importBundleInTransaction(db, next, offlineBundleHost()).issues,
				).toEqual([]);
				const active = caps
					.toolchainsInTransaction(db)
					.find((chain) => chain.id === "claude-code.request");
				expect(active?.revisionId).toBe(
					`toolchain:claude-code.request@${revision === 4 ? 4 : 10}`,
				);
				if (revision !== 4)
					expect(active?.artifactRevisionId).toBe(
						"artifact:terminals.workspace@3",
					);
				expect(caps.getDefinitionInTransaction(db, old!.revisionId)?.hash).toBe(
					old!.hash,
				);
			});
		} finally {
			await store.close();
			rmSync(dir, { recursive: true, force: true });
		}
	},
);

test("a card upgrade preserves the administrator's selected terminal or managed execution binding", async () => {
	const dir = mkdtempSync(join(tmpdir(), "eumenes-claude-card-upgrade-"));
	const store = openStore(join(dir, "db"), migrations);
	const caps = createCapabilities(store, new Set(["claude-code"]), {
		bundleHost: offlineBundleHost,
	});
	try {
		await store.write((db) => {
			for (const name of ["terminals-screen", "claude-code-task"]) {
				const previous = bundle(name);
				previous.definitions = previous.definitions.filter(
					(d) => d.publishFromRevision === undefined,
				);
				expect(
					caps.importBundleInTransaction(db, previous, offlineBundleHost())
						.issues,
				).toEqual([]);
			}
			caps.publishToolchainRevisionInTransaction(
				db,
				"claude-code.request",
				"toolchain:claude-code.request@5",
			);
			for (const name of ["terminals-screen", "claude-code-task"])
				expect(
					caps.importBundleInTransaction(db, bundle(name), offlineBundleHost())
						.issues,
				).toEqual([]);
			expect(
				caps.getDefinitionInTransaction(db, "toolchain:claude-code.request@6"),
			).toBeDefined();
			expect(
				caps
					.toolchainsInTransaction(db)
					.find((c) => c.id === "claude-code.request")?.revisionId,
			).toBe("toolchain:claude-code.request@7");
			expect(
				caps
					.toolchainsInTransaction(db)
					.find((c) => c.id === "claude-code.repair")?.revisionId,
			).toBe("toolchain:claude-code.repair@4");
		});
	} finally {
		await store.close();
		rmSync(dir, { recursive: true, force: true });
	}
});

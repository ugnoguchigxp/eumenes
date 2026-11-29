import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { openStore } from "../../infrastructure/sqlite";
import {
	createCapabilities,
	bundleFiles,
	capabilityBundleV1,
} from "../../domains/capabilities";
import { migrations } from "../migrations";
import { offlineBundleHost } from "../toolchain/toolchain-adapters";
const bundle = capabilityBundleV1.parse(
	bundleFiles().find((b) => b.name === "markdown.bundle.json")!.raw,
);
const composeBundle = capabilityBundleV1.parse(
	bundleFiles().find((b) => b.name === "markdown-compose.bundle.json")!.raw,
);

test("seeding upgrades the published editor without rewriting v1, and repeated seeding is stable", async () => {
	const dir = mkdtempSync(join(tmpdir(), "eumenes-markdown-registration-")),
		store = openStore(join(dir, "test.sqlite"), migrations);
	try {
		const capabilities = createCapabilities(
			store,
			new Set(["markdown", "task-execution"]),
			{ bundleHost: offlineBundleHost },
		);
		const artifact = structuredClone(bundle.artifacts[0]!);
		artifact.revision = 1;
		artifact.actionBindings = artifact.actionBindings.filter(
			(a) => a.actionId !== "reconcile",
		);
		for (const action of artifact.actionBindings)
			action.inputSchemaRef = action.inputSchemaRef.replace(/@2$/, "@1");
		const old = {
			formatVersion: 1,
			bundleId: "markdown-published-fixture",
			pins: [],
			definitions: [],
			artifacts: [artifact],
			schemas: bundle.schemas
				.filter((s) => s.revision <= 2)
				.map((s) => ({ ...s, revision: 1 })),
		};
		const imported = await store.write((db) =>
			capabilities.importBundleInTransaction(db, old, offlineBundleHost(), {}),
		);
		expect(imported.issues).toEqual([]);
		const before = store.read((db) =>
			capabilities.documentInTransaction(db, "artifact:markdown.workspace@1"),
		);
		expect(before).not.toBeNull();
		await capabilities.seed();
		await capabilities.seed();
		const after = store.read((db) =>
			capabilities.documentInTransaction(db, "artifact:markdown.workspace@1"),
		);
		expect(after).toEqual(before);
		expect(
			store
				.read((db) => capabilities.artifactsInTransaction(db))
				.filter((a) => a.artifactId === "markdown.workspace")
				.map((a) => a.artifactRevisionId),
		).toEqual(["artifact:markdown.workspace@6"]);
		expect(
			store
				.read((db) => capabilities.toolchainsInTransaction(db))
				.find((t) => t.id === "markdown.collaborate"),
		).toMatchObject({
			revisionId: "toolchain:markdown.collaborate@7",
			bindingRevisionId: "binding:markdown.collaborate@7",
			artifactRevisionId: "artifact:markdown.workspace@6",
		});
		expect(
			store
				.read((db) => capabilities.toolchainsInTransaction(db))
				.find((t) => t.id === "markdown.compose"),
		).toMatchObject({
			revisionId: "toolchain:markdown.compose@3",
			bindingRevisionId: "binding:markdown.compose@2",
			packageRevisionId: "package:markdown.compose@2",
		});
	} finally {
		await store.close();
		rmSync(dir, { recursive: true, force: true });
	}
});

test.each([1, 2])(
	"seeding publishes the composer over an installed v%i",
	async (version) => {
		const dir = mkdtempSync(
			join(tmpdir(), "eumenes-markdown-compose-upgrade-"),
		);
		const store = openStore(join(dir, "test.sqlite"), migrations);
		try {
			const capabilities = createCapabilities(store, new Set(["markdown"]), {
				bundleHost: offlineBundleHost,
			});
			const old = structuredClone(composeBundle);
			const oldToolchain = old.definitions.find((d) => d.kind === "toolchain")!;
			const oldBindingId = `binding:markdown.compose@${version}`;
			oldToolchain.revision = version;
			oldToolchain.bindingRevisionId = oldBindingId;
			oldToolchain.packageRevisionId = "package:markdown.compose@1";
			oldToolchain.dependencies = ["package:markdown.compose@1"];
			const oldPackage = old.definitions.find((d) => d.kind === "package")!;
			oldPackage.revision = 1;
			oldPackage.requiredSkillRevisionIds = ["skill:markdown.compose@1"];
			oldPackage.dependencies = [
				"profile:markdown.compose@1",
				"skill:markdown.compose@1",
			];
			const oldSkill = old.definitions.find((d) => d.kind === "skill")!;
			oldSkill.revision = 1;
			const oldSkillBody =
				"選んだ資料から文書を作る。文書が取得できたかはホストの保存結果で伝える。";
			oldSkill.body = oldSkillBody;
			const oldBinding = old.bindings.find(
				(binding) => binding.execution === "task",
			)!;
			oldBinding.revision = version;
			if (version === 1) delete oldBinding.limits.materials;
			const before = await store.write((db) => {
				const result = capabilities.importBundleInTransaction(
					db,
					old,
					offlineBundleHost(),
				);
				expect(result.issues).toEqual([]);
				return capabilities.documentInTransaction(db, oldBindingId);
			});
			expect(before).not.toBeNull();

			const snapshot = () =>
				store.read((db) => ({
					active: capabilities
						.toolchainsInTransaction(db)
						.find((t) => t.id === "markdown.compose"),
					previous: capabilities.documentInTransaction(db, oldBindingId),
					previousSkillBody: capabilities.getDefinitionInTransaction(
						db,
						"skill:markdown.compose@1",
					)?.body,
					published: capabilities.documentInTransaction(
						db,
						"binding:markdown.compose@2",
					),
				}));
			await capabilities.seed();
			const upgraded = snapshot();
			expect(upgraded.previous).toEqual(before);
			expect(upgraded.previousSkillBody).toBe(oldSkillBody);
			expect(upgraded.active).toMatchObject({
				revisionId: "toolchain:markdown.compose@3",
				bindingRevisionId: "binding:markdown.compose@2",
				packageRevisionId: "package:markdown.compose@2",
			});
			store.read((db) => {
				const skill = capabilities.getDefinitionInTransaction(
					db,
					"skill:markdown.compose@2",
				);
				const set = capabilities.toolchainSetInTransaction(
					db,
					"toolchain:markdown.compose@3",
				);
				expect(set.skills).toHaveLength(1);
				expect(set.skills[0]).toBeTruthy();
				expect(skill?.body).toBe(set.skills[0]);
			});
			expect(upgraded.published?.document).toMatchObject({
				limits: {
					materials: {
						notes: expect.any(Number),
						historyPages: expect.any(Number),
						bytes: expect.any(Number),
					},
				},
			});
			await capabilities.seed();
			expect(snapshot()).toEqual(upgraded);
		} finally {
			await store.close();
			rmSync(dir, { recursive: true, force: true });
		}
	},
);

import { expect, test } from "bun:test";
import type { Evaluation, ProjectFinding } from "../../domains/projects";
import { sha256Hex } from "../../infrastructure/digest";
import { assessPreparation } from "./preparation-evaluation";

function file(path: string, lines: string[]) {
	return { path, lines, digest: sha256Hex(lines.join("\n")) };
}

const origin = file("src/limit.ts", [
	"export const accepts = (n: number) => n <= 100;",
]);
const changed = file(origin.path, [
	"export const accepts = (n: number) => n < 100;",
]);
const dependency = file("src/store.ts", [
	"export const writeAccepted = () => {};",
]);
const issue: ProjectFinding = {
	id: "F1",
	path: origin.path,
	symbol: "accepts",
	text: "100 is accepted.",
	state: "open",
	revision: "old",
	digest: origin.digest,
	dependencies: [dependency.path],
};
const prior: Evaluation = {
	stamp: "baseline",
	scope: { [origin.path]: origin.digest, [dependency.path]: dependency.digest },
	findings: [issue],
	source: { revision: "old", basis: "before", local: [] },
};

test("discovering a common contract at the same fingerprint reuses unrelated evaluation", async () => {
	const contract = file("contracts/public.ts", ["export type Limit = number;"]);
	const result = await assessPreparation({
		prior,
		source: prior.source!,
		delta: { paths: [], uncertain: false },
		selected: [contract.path],
		sampled: [contract.path],
		sources: new Map([[contract.path, contract]]),
		async invoke() {
			throw new Error("No changed evidence");
		},
	});
	expect(result.update.snapshot).toEqual(prior);
	expect(result.update.changes).toEqual([]);
	expect(result.related).toEqual([]);
});

test("a recheck cannot resolve a finding until all its original dependencies are supplied", async () => {
	for (const hasDependency of [false, true]) {
		const sources = new Map([[changed.path, changed]]);
		if (hasDependency) sources.set(dependency.path, dependency);
		const result = await assessPreparation({
			prior,
			source: { revision: "new", basis: "after", local: [changed.path] },
			delta: { paths: [changed.path], uncertain: false },
			selected: [changed.path],
			sampled: [changed.path, dependency.path],
			sources,
			async invoke(_role, data) {
				expect(data).toMatchObject({ impacted: hasDependency ? [issue] : [] });
				return {
					rechecked: [
						{
							id: issue.id,
							verdict: "resolved",
							observation: "100 is rejected.",
						},
					],
					newFindings: [],
				};
			},
		});
		expect(result.update.snapshot.findings).toMatchObject([
			{
				text: issue.text,
				state: hasDependency ? "resolved" : "recheck",
				revision: hasDependency ? "new" : "old",
			},
		]);
	}
});

test("partial files and originals omitted by the review limit remain pending", async () => {
	const files = Array.from({ length: 32 }, (_, i) =>
		file(
			`src/file${i}.ts`,
			Array(i === 0 ? 500 : 1).fill("export const value = 1;"),
		),
	);
	const paths = files.map(({ path }) => path);
	const source = { revision: "new", basis: "after", local: paths };
	const input = {
		prior,
		source,
		delta: { paths, uncertain: false },
		selected: paths,
		sampled: paths,
		sources: new Map(files.map((item) => [item.path, item])),
		async invoke() {
			return { rechecked: [], newFindings: [] };
		},
	};
	const result = await assessPreparation(input);
	const { pending, scope, source: baseline } = result.update.snapshot;
	expect(pending).toEqual([paths[0]!, paths[30]!, paths[31]!]);
	expect(scope[paths[0]!]).toBeUndefined();
	expect(scope[paths[30]!]).toBeUndefined();
	expect(scope[paths[29]!]).toBe(files[29]!.digest);
	expect(baseline?.observed?.[paths[31]!]).toBe(files[31]!.digest);
	const repeated = await assessPreparation({
		...input,
		prior: result.update.snapshot,
		delta: { paths: [], uncertain: false },
		async invoke() {
			throw new Error("Same fingerprint with outstanding coverage");
		},
	});
	expect(repeated.update.snapshot.pending).toEqual(pending);
});

test("an old evaluation without revision evidence is rechecked as an uncertain baseline", async () => {
	const result = await assessPreparation({
		prior: { ...prior, source: undefined },
		source: { revision: "new", basis: "after", local: [] },
		delta: { paths: [], uncertain: false },
		selected: [origin.path],
		sampled: [origin.path],
		sources: new Map([[origin.path, origin]]),
		async invoke(_role, data) {
			expect(data).toMatchObject({
				sharedContractsChanged: true,
				impacted: [],
			});
			return { rechecked: [], newFindings: [] };
		},
	});
	expect(result.changed).toBe(true);
	expect(result.update.snapshot.findings[0]?.state).toBe("recheck");
});

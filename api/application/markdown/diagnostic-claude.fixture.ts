import { mkdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { claudeObservation } from "../../../packages/coding-runner/src/claude-contracts";
import { runClaudeExecution } from "../../../packages/coding-runner/src/claude-engine";
import { createDefaultClaudePrepare } from "../../../packages/coding-runner/src/claude-policy";
import { ClaudeService } from "../../../packages/coding-runner/src/claude-service";
import type { Runner } from "../../domains/claude-code";

/** A local, read-only Claude Code run against an empty workspace, using the production runner without its server. */
export function liveDiagnosticRunner(directory: string) {
	const canonical = realpathSync(directory);
	const root = join(canonical, "runner"),
		workspace = join(canonical, "workspace");
	mkdirSync(workspace);
	const { prepare, workspace: resolved } = createDefaultClaudePrepare({
		root,
		workspace,
	});
	const service = new ClaudeService(
		root,
		resolved,
		(spec) => ({ ...prepare(spec), tools: [] }),
		runClaudeExecution,
	);
	return {
		ready: () => true,
		async start(spec) {
			if (!spec.readOnly || spec.supervised)
				throw new Error("diagnostic_fixture_requires_read_only");
			return claudeObservation.parse(
				await service.request({
					operation: "start",
					spec: {
						...spec,
						deadline: Math.min(spec.deadline, Date.now() + 45_000),
					},
				}),
			);
		},
		async inspect(id) {
			return claudeObservation
				.nullable()
				.parse(await service.request({ operation: "inspect", id }));
		},
		async reply() {
			throw new Error("fixture_unexpected_reply");
		},
		async stop(id, operationId) {
			return claudeObservation.parse(
				await service.request({ operation: "stop", id, operationId }),
			);
		},
		close: () => service.close(),
	} satisfies Runner & { close(): Promise<void> };
}

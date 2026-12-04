import { rm } from "node:fs/promises";
import { runCodexTurn } from "../../../packages/coding-runner/src/codex-turn";
import {
	codexRuntime,
	disabledFeatures,
	requestHeadOverrides,
	type InferencePort,
} from "../../domains/inference";
import type { WebNoteDeps } from "../../domains/web-note";
import { codexTemporaries, isolateCodex } from "./codex-isolation";
import { createCodexSourceInspect } from "./codex-source-inspect";

const temporaries = codexTemporaries("eumenes-web-note-");

/**
 * The research note task's Codex, kept light: each turn starts from nothing (`isolateCodex`: a new empty Codex home,
 * no user config, rules, AGENTS.md, skills, memories or kept thread) with the only environment it may see
 * (`codexRuntime`), no native tools (the code mode host stays: the search needs it), MCP, plugins, project docs,
 * history, or the skills, permission, collaboration, multi-agent and environment text Codex adds to a request. What reaches the
 * model is Codex's own instructions, the search tool and the task's prompt. The model is the web note's own (its
 * policy), not a setting. No executable: no turn is offered, and the task is not offered either.
 */
export function createCodexWebNote(
	environment: Readonly<Record<string, string | undefined>>,
	executable: string | undefined,
	inference: Pick<InferencePort, "recordExternalCodexAttempt">,
	/** Test seam for the Codex SDK entry point. */
	run: typeof runCodexTurn = runCodexTurn,
): Pick<WebNoteDeps, "turn" | "record"> {
	const runtime = codexRuntime(environment, executable);
	// Codex's web search runs through its code mode host: with that off, the turn has no search and answers that it
	// could not search (2026-11-11, codex-sdk 0.160 and the research model: 0 searches with it off, 1-3 with it on). With the shell,
	// JS REPL and the rest off, the host has no tool but the search to call.
	const { code_mode_host: _searchHost, ...features } = disabledFeatures;
	let recovered: Promise<void> | undefined;
	return {
		...(runtime
			? {
					turn: async (call) => {
						recovered ??= temporaries.recover().catch(() => {});
						await recovered;
						const temporary = await temporaries.prepare();
						try {
							const codex = await isolateCodex(temporary, runtime);
							return await run({
								command: codex.command,
								env: codex.env,
								model: call.model,
								reasoning: call.reasoning,
								webSearch: call.webSearch,
								config: {
									features: {
										...features,
										skip_host_skill_discovery: true,
										// The research model's catalog entry turns multi-agent v2 on whatever the flags say; its
										// role and mode text are the only part a setting can take out (2026-12-04, codex 0.162.1).
										multi_agent_v2: {
											root_agent_usage_hint_text: "",
											multi_agent_mode_hint_text: "",
										},
									},
									project_doc_max_bytes: 0,
									history: { persistence: "none" },
								},
								configOverrides: ["mcp_servers={}", ...requestHeadOverrides],
								prompt: call.prompt,
								signal: call.signal,
							});
						} finally {
							await rm(temporary, { recursive: true, force: true });
						}
					},
				}
			: {}),
		record: async (attempt) => inference.recordExternalCodexAttempt?.(attempt),
	};
}

export async function createCodexInspection(
	environment: Readonly<Record<string, string | undefined>>,
	executable: string,
	inference: Pick<InferencePort, "recordExternalCodexAttempt">,
) {
	return {
		...createCodexWebNote(environment, executable, inference),
		inspectSource: await createCodexSourceInspect(
			environment,
			executable,
			process.cwd(),
		),
	};
}

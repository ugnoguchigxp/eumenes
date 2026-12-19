import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { runCodexTurn } from "../../../packages/coding-runner/src/codex-turn";
import { codexRuntime, disabledFeatures } from "../../domains/inference";
import { codexTemporaries, isolateCodex } from "./codex-isolation";
import type { InspectSource } from "../../domains/web-note";
import { sourceReportSchema, sourceResult } from "./source-report";
import {
	allowedProjectSourcePath,
	copySourceSnapshot,
	resolveSourceCommit,
} from "./source-snapshot";
import { copySourceWorktree } from "./source-worktree";
import { sourceExcerpt } from "./source-excerpt";

const temporaries = codexTemporaries("eumenes-source-inspect-");
const permission = "eumenes-source";

function permissions(directory: string) {
	return [
		`default_permissions="${permission}"`,
		`permissions.${permission}.filesystem={":minimal"="read",${JSON.stringify(directory)}="read"}`,
		`permissions.${permission}.network.enabled=false`,
	];
}

async function verifyPermissions(
	command: string,
	env: Record<string, string>,
	directory: string,
	outside: string,
	signal: AbortSignal,
) {
	const probe = Bun.spawn(
		[
			command,
			"sandbox",
			"-P",
			permission,
			"-C",
			directory,
			...permissions(directory).flatMap((value) => ["-c", value]),
			"--",
			"/bin/sh",
			"-c",
			[
				'/bin/cat "$1" >/dev/null',
				'! /bin/cat "$2" >/dev/null 2>&1',
				'! /usr/bin/touch "$3" 2>/dev/null',
				'/usr/bin/nc -zv -G 1 127.0.0.1 9 2>&1 | /usr/bin/grep -Fq "Operation not permitted"',
			].join(" && "),
			"source-permission-check",
			join(directory, "read-check"),
			outside,
			join(directory, "write-check"),
		],
		{
			cwd: directory,
			env: { ...env, LC_ALL: "C" },
			stdin: "ignore",
			stdout: "ignore",
			stderr: "ignore",
			signal,
		},
	);
	if ((await probe.exited) !== 0)
		throw new Error("inspect_source_isolation_unavailable");
	signal.throwIfAborted();
}

export async function createCodexProjectInspect(
	environment: Readonly<Record<string, string | undefined>>,
	executable: string,
	repository: string,
	run = runCodexTurn,
	copyDirectory?: (destination: string, signal: AbortSignal) => void,
): Promise<
	| (InspectSource & {
			inspectPlan(input: {
				commit?: string;
				prompt: string;
				schema: object;
				signal: AbortSignal;
			}): Promise<unknown>;
	  })
	| undefined
> {
	const runtime = codexRuntime(environment, executable);
	if (!runtime || process.platform !== "darwin") return;
	const selectedRuntime = runtime;
	await temporaries.recover().catch(() => {});

	// Probe the effective profile before making the capability selectable.
	const probe = await temporaries.prepare().catch(() => null);
	if (!probe) return;
	try {
		const directory = join(probe, "source");
		const outside = join(probe, "denied");
		await mkdir(directory);
		await Promise.all([
			writeFile(join(directory, "read-check"), ""),
			writeFile(outside, ""),
		]);
		await verifyPermissions(
			runtime.command,
			runtime.env,
			directory,
			outside,
			AbortSignal.timeout(3000),
		);
		if (!copyDirectory)
			await resolveSourceCommit(repository, AbortSignal.timeout(3000));
	} catch {
		return;
	} finally {
		await rm(probe, { recursive: true, force: true }).catch(() => {});
	}

	async function inspectSnapshot<T>(
		{
			commit,
			prompt,
			signal,
		}: {
			commit?: string;
			prompt: string;
			signal: AbortSignal;
		},
		schema: object,
		instruction: string,
		finish: (
			turn: Awaited<ReturnType<typeof runCodexTurn>>,
			args: {
				baseline: string;
				sources: string;
				lineCounts: Map<string, number>;
				current: Map<string, number>;
				previous: Map<string, number>;
			},
		) => Promise<T>,
		allows?: (path: string) => boolean,
	) {
		const temporary = await temporaries.prepare();
		try {
			const directory = join(temporary, "workspace");
			const sources = join(directory, "source");
			const baseline = join(directory, "before");
			const codex = await isolateCodex(temporary, selectedRuntime);
			const previous = commit
				? await copySourceSnapshot(repository, baseline, commit, signal, allows)
				: new Map<string, number>();
			if (!commit) {
				if (!copyDirectory) throw new Error("inspect_source_git_unavailable");
				await mkdir(sources, { recursive: true });
				copyDirectory(sources, signal);
			}
			const { current, removed } = commit
				? await copySourceWorktree(
						repository,
						sources,
						previous,
						signal,
						allows,
					)
				: { current: new Map<string, number>(), removed: new Set<string>() };
			const lineCounts = new Map(current);
			for (const path of removed) lineCounts.set(path, previous.get(path)!);
			const turn = await run({
				command: codex.command,
				env: codex.env,
				reasoning: "low",
				webSearch: "disabled",
				inspection: { directory, outputSchema: schema },
				config: {
					features: {
						...disabledFeatures,
						code_mode_host: true,
						shell_tool: true,
						shell_snapshot: false,
						hooks: false,
						request_permissions_tool: false,
						skip_host_skill_discovery: true,
					},
					project_doc_max_bytes: 0,
					history: { persistence: "none" },
					allow_login_shell: false,
					shell_environment_policy: {
						inherit: "none",
						set: { PATH: "/usr/bin:/bin" },
					},
				},
				configOverrides: [...permissions(directory), "mcp_servers={}"],
				prompt: `${prompt}\n\n${
					commit
						? "現在のコードは source/、比較用の元コードは before/ にあります。"
						: "作業フォルダーのコードは source/ にあります。空の場合は、新しく作成するファイルを計画に記載してください。"
				}\n${instruction}`,
				signal,
			});
			if (turn.searches)
				throw new Error("inspect_source_unexpected_web_search");
			return await finish(turn, {
				baseline,
				sources,
				lineCounts,
				current,
				previous,
			});
		} finally {
			await rm(temporary, { recursive: true, force: true });
		}
	}
	return {
		resolveCommit: (signal) => resolveSourceCommit(repository, signal),
		inspect: (call) =>
			inspectSnapshot(
				call,
				sourceReportSchema,
				"根拠の行番号は現在のコードを使い、削除されたファイルだけ元コードを使います。path は source/ や before/ を含めないリポジトリ相対パスです。symbol は根拠が属する関数や型の名前です。該当しなければ null にします。depth は依頼に応じて small・medium・large を選び、指定がなければ medium とします。概要はパス、ハッシュ、コード抜粋を含めない短い日本語にします。",
				async (turn, { baseline, sources, lineCounts, current, previous }) => ({
					result: await sourceResult(
						turn.text,
						lineCounts,
						({ path, startLine, endLine }) =>
							sourceExcerpt(
								baseline,
								sources,
								path,
								previous.has(path),
								current.has(path),
								startLine,
								endLine,
								call.signal,
							),
						call.commit,
					),
					usage: turn.usage,
				}),
			),
		inspectPlan: (call) =>
			inspectSnapshot(
				call,
				call.schema,
				"参照するファイル名は source/ からの相対パスを使ってください。実装・編集・検査の実行は行わず、計画と根拠を返してください。",
				async (turn) => JSON.parse(turn.text) as unknown,
				allowedProjectSourcePath,
			),
	};
}

export async function createCodexSourceInspect(
	environment: Readonly<Record<string, string | undefined>>,
	executable: string,
	repository: string,
	run = runCodexTurn,
): Promise<InspectSource | undefined> {
	return createCodexProjectInspect(environment, executable, repository, run);
}

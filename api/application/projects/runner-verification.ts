import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { z } from "zod";
import { currentRunnerCode } from "../../../packages/coding-runner/src/runner-code";
import { sha256Hex } from "../../infrastructure/digest";

const proofDocument = z.strictObject({
	runner: z.string().regex(/^[a-f0-9]{32}$/),
	launchProfile: z.string().regex(/^[a-f0-9]{64}$/),
	proofs: z
		.array(
			z.strictObject({
				role: z.enum([
					"plan",
					"claude-code",
					"codex-cli",
					"claude-code-session",
					"codex-cli-session",
				]),
				sessionProfile: z.hash("sha256").optional(),
				approvalWaitMs: z.int().positive().optional(),
				executable: z.string(),
				sha256: z.string().regex(/^[a-f0-9]{64}$/),
				version: z.string().min(1).max(160),
				workspace: z.string(),
				evidence: z.object({
					active: z.literal(true),
					normalExit: z.literal(true),
					killed: z.literal(true),
					restart: z.literal(true),
				}),
			}),
		)
		.max(40),
});
type Role = z.infer<typeof proofDocument>["proofs"][number]["role"];
const launchFiles = [
	"./runner.ts",
	"./models.ts",
	"./folders.ts",
	"./directory.ts",
	"./runner-verification.ts",
	"../web-note/codex-source-inspect.ts",
	"../web-note/codex-isolation.ts",
	"../web-note/source-snapshot.ts",
	"../web-note/source-worktree.ts",
].map((path) => new URL(path, import.meta.url));
export const projectLaunchProfile = () =>
	sha256Hex(
		JSON.stringify(launchFiles.map((url) => sha256Hex(readFileSync(url)))),
	);

/** The integration never treats an ephemeral command-line switch as test evidence. */
export function verifiedProjectRunner(
	file: string,
	sessionProfile?: () => string,
) {
	const cached = new Map<
		string,
		{ stamp: string; hash: string; version: string }
	>();
	const find = (role: Role, command: string | undefined, workspace: string) => {
		try {
			if (!command) return false;
			const meta = lstatSync(file);
			if (
				!meta.isFile() ||
				meta.uid !== process.getuid?.() ||
				(meta.mode & 0o077) !== 0 ||
				meta.size > 32_768
			)
				return false;
			const parsed = proofDocument.safeParse(
				JSON.parse(readFileSync(file, "utf8")),
			);
			if (
				!parsed.success ||
				parsed.data.runner !== currentRunnerCode() ||
				parsed.data.launchProfile !== projectLaunchProfile()
			)
				return false;
			const path = realpathSync(command);
			const status = lstatSync(path);
			const stamp = [
				status.dev,
				status.ino,
				status.size,
				status.mtimeMs,
				status.ctimeMs,
			].join(":");
			if (cached.get(path)?.stamp !== stamp) {
				const version = spawnSync(path, ["--version"], {
					timeout: 1500,
					encoding: "utf8",
					stdio: ["ignore", "pipe", "ignore"],
				});
				if (version.status !== 0) return false;
				cached.set(path, {
					stamp,
					hash: sha256Hex(readFileSync(path)),
					version: version.stdout.trim(),
				});
			}
			const expected = role.endsWith("-session")
				? sessionProfile?.()
				: undefined;
			if (role.endsWith("-session") && !expected) return false;
			const relevant = parsed.data.proofs.filter(
				(proof) =>
					proof.role === role &&
					proof.executable === path &&
					proof.workspace === workspace &&
					proof.sha256 === cached.get(path)?.hash &&
					proof.version === cached.get(path)?.version &&
					(!expected ||
						(expected === proof.sessionProfile && !!proof.approvalWaitMs)),
			);
			return relevant[0] ?? false;
		} catch {
			return false;
		}
	};
	return Object.assign(
		(role: Role, command: string | undefined, workspace: string) =>
			!!find(role, command, workspace),
		{
			approvalWait: (
				role: Role,
				command: string | undefined,
				workspace: string,
			) => {
				const result = find(role, command, workspace);
				return result ? result.approvalWaitMs : undefined;
			},
		},
	);
}

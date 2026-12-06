import {
	existsSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	fail,
	limits,
	type FormaEvalOutcome,
	type FormaExecutor,
	type FormaInspect,
	type FormaPartInspect,
} from "../contracts";

/** The generated inspect block appended to the work document (Forma `#` comments). */
export const INSPECT_MARK = "# [inspect]";

type RawPart = {
	size?: number[];
	bbox_min?: number[];
	bbox_max?: number[];
	volume?: number;
	surface_area?: number;
	watertight?: boolean;
	non_manifold_edges?: number;
	boundary_edges?: number;
	components?: number;
	tris?: number;
};
type RawObservation = {
	ok?: boolean;
	elapsed_ms?: number;
	parts?: Record<string, RawPart>;
	warnings?: string[];
	error?: string;
};

const triple = (value: number[] | undefined): [number, number, number] => [
	value?.[0] ?? 0,
	value?.[1] ?? 0,
	value?.[2] ?? 0,
];

export function parseObservation(raw: RawObservation): FormaEvalOutcome {
	if (!raw.ok)
		return {
			ok: false,
			error: (raw.error ?? "forma_eval_failed").slice(0, 500),
		};
	const parts: FormaPartInspect[] = Object.entries(raw.parts ?? {}).map(
		([name, part]) => ({
			name,
			size: triple(part.size),
			bboxMin: triple(part.bbox_min),
			bboxMax: triple(part.bbox_max),
			volume: part.volume ?? 0,
			surfaceArea: part.surface_area ?? 0,
			watertight: part.watertight === true,
			nonManifoldEdges: part.non_manifold_edges ?? 0,
			boundaryEdges: part.boundary_edges ?? 0,
			components: part.components ?? 0,
			tris: part.tris ?? 0,
		}),
	);
	const inspect: FormaInspect = {
		ok: true,
		elapsedMs: raw.elapsed_ms ?? 0,
		parts: parts.map((part) => ({ ...part, name: oneLine(part.name, 64) })),
		// The inspect block is one line per entry; measured text must never break it.
		warnings: (raw.warnings ?? []).slice(0, 8).map((w) => oneLine(w, 200)),
	};
	return { ok: true, inspect };
}

/** Collapse measured text to a single bounded line (names and warnings are Forma output). */
const oneLine = (text: string, max: number) =>
	text.replace(/[\r\n]+/g, " ").slice(0, max);

/** Remove the generated inspect block before a script is evaluated again. */
export function stripInspectBlock(text: string): string {
	return text
		.split("\n")
		.filter((line) => !line.startsWith(INSPECT_MARK))
		.join("\n")
		.trim();
}

const fmt = (n: number) =>
	Math.round(n * 1000) / 1000 === n
		? String(n)
		: String(Math.round(n * 1000) / 1000);

/** The inspect block the specialist reads on the next turn (measured, never authored). */
export function inspectBlock(inspect: FormaInspect): string {
	const lines = inspect.parts.map(
		(part) =>
			`${INSPECT_MARK} ${oneLine(part.name, 64)}: size=[${part.size.map(fmt).join(", ")}] volume=${fmt(part.volume)} watertight=${part.watertight} tris=${part.tris}`,
	);
	for (const warning of inspect.warnings.slice(0, 8))
		lines.push(`${INSPECT_MARK} warning: ${oneLine(warning, 200)}`);
	return lines.join("\n");
}

/**
 * Resolve the Forma CLI program: an explicit absolute path when the host passes
 * one, otherwise the pinned npm package's bin. PATH is never searched, so a
 * same-named program on PATH is never run with the backend's authority.
 */
export function resolveFormaCli(explicit?: string): string | null {
	if (explicit && existsSync(explicit)) return explicit;
	const packaged = join(
		import.meta.dir,
		"..",
		"..",
		"..",
		"..",
		"node_modules",
		"forma-3d",
		"bin",
		"forma.mjs",
	);
	return existsSync(packaged) ? packaged : null;
}

function runFormaCli(
	cli: string,
	args: string[],
	script: string,
): { stdout: string; stderr: string; exitCode: number } {
	const proc = Bun.spawnSync([process.execPath, cli, ...args, "-"], {
		stdin: Buffer.from(script),
		stdout: "pipe",
		stderr: "pipe",
		timeout: limits.formaTimeoutMs,
	});
	return {
		stdout: proc.stdout.toString(),
		stderr: proc.stderr.toString(),
		exitCode: proc.exitCode,
	};
}

/** Read an exported file only after its size is known to be within the cap. */
function readExported(out: string): Uint8Array {
	if (statSync(out).size > limits.exportBytes) fail("forma_export_too_large");
	return new Uint8Array(readFileSync(out));
}

/**
 * Bounded result caches: Forma is deterministic for a script, and the screen
 * re-reads the same exports often. Keyed by the script text itself.
 */
const CACHE_MAX = 32;
/** Exports larger than this are returned without being kept. */
const EXPORT_CACHE_BYTES = 4 * 1024 * 1024;
function cached<K, V>(
	cache: Map<K, V>,
	key: K,
	make: () => V,
	keep: (value: V) => boolean = () => true,
): V {
	const hit = cache.get(key);
	if (hit !== undefined) return hit;
	const value = make();
	if (!keep(value)) return value;
	if (cache.size >= CACHE_MAX) cache.clear();
	cache.set(key, value);
	return value;
}
const keepExport = (bytes: Uint8Array) =>
	bytes.byteLength <= EXPORT_CACHE_BYTES;

/** The default executor: Forma as a separate CLI program (never imported, GPL-3.0). */
export function createFormaCliExecutor(cliPath?: string): FormaExecutor {
	const cli = resolveFormaCli(cliPath);
	const evalCache = new Map<string, FormaEvalOutcome>();
	const exportCache = new Map<string, Uint8Array>();
	const run = (script: string, extra: string[]) => {
		if (!cli) fail("forma_unavailable");
		return runFormaCli(cli!, ["eval", "--strict", "--scene", ...extra], script);
	};
	const exported = (script: string, extra: string[], out: string) => {
		const { stderr, exitCode } = run(script, ["--json", ...extra]);
		if (exitCode !== 0)
			fail(`forma_export_failed:${stderr.trim().slice(0, 200)}`);
		return readExported(out);
	};
	return {
		available: () => cli !== null,
		eval: (script) =>
			cached(evalCache, script, () => {
				const { stdout, stderr, exitCode } = run(script, ["--json"]);
				try {
					return parseObservation(JSON.parse(stdout) as RawObservation);
				} catch {
					return {
						ok: false,
						error: (stderr.trim() || `forma_exit_${exitCode}`).slice(0, 500),
					};
				}
			}),
		export: (script, format) =>
			cached(
				exportCache,
				`${format}:${script}`,
				() => {
					const dir = mkdtempSync(join(tmpdir(), "eumenes-forma-"));
					const out = join(dir, `model.${format}`);
					try {
						return exported(script, ["--out", out], out);
					} finally {
						rmSync(dir, { recursive: true, force: true });
					}
				},
				keepExport,
			),
		preview: (script) =>
			cached(
				exportCache,
				`png:${script}`,
				() => {
					const dir = mkdtempSync(join(tmpdir(), "eumenes-forma-"));
					const out = join(dir, "preview.png");
					try {
						return exported(script, ["--render", out, "--view", "quad"], out);
					} finally {
						rmSync(dir, { recursive: true, force: true });
					}
				},
				keepExport,
			),
	};
}

/**
 * Validate and evaluate one script text through the executor. Size and the
 * generated inspect block are handled here so every caller agrees.
 */
export function checkFormaScript(
	executor: FormaExecutor,
	text: string,
):
	| { ok: true; script: string; inspect: FormaInspect }
	| { ok: false; error: string } {
	const script = stripInspectBlock(text);
	if (!script) return { ok: false, error: "script_empty" };
	if (Buffer.byteLength(script) > limits.scriptBytes)
		return { ok: false, error: "script_too_large" };
	if (!executor.available()) return { ok: false, error: "forma_unavailable" };
	const outcome = executor.eval(script);
	return outcome.ok
		? { ok: true, script, inspect: outcome.inspect }
		: { ok: false, error: outcome.error };
}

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
	type FormaContact,
	type FormaEvalOutcome,
	type FormaExecutor,
	type FormaFinding,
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
	/** The human report; its `query:` lines carry the script's section()/clearance() answers. */
	text?: string;
	lint?: {
		contacts?: Array<{
			a?: string;
			b?: string;
			kind?: string;
			min_distance?: number;
		}>;
		findings?: Array<{
			code?: string;
			message?: string;
			part?: string;
			severity?: string;
		}>;
	};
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
	const named = parts.map((part) => ({
		...part,
		name: oneLine(part.name, 64),
	}));
	const contacts: FormaContact[] = (raw.lint?.contacts ?? []).map((c) => ({
		a: oneLine(c.a ?? "", 64),
		b: oneLine(c.b ?? "", 64),
		kind: oneLine(c.kind ?? "", 32),
		minDistance: c.min_distance ?? 0,
	}));
	const touching = new Set(contacts.flatMap(({ a, b }) => [a, b]));
	const findings: FormaFinding[] = (raw.lint?.findings ?? [])
		.slice(0, limits.inspectFindings)
		.map((f) => ({
			severity: oneLine(f.severity ?? "", 16),
			code: oneLine(f.code ?? "", 64),
			part: oneLine(f.part ?? "", 64),
			message: oneLine(f.message ?? "", 200),
		}));
	const inspect: FormaInspect = {
		ok: true,
		elapsedMs: raw.elapsed_ms ?? 0,
		parts: named,
		// The inspect block is one line per entry; measured text must never break it.
		warnings: (raw.warnings ?? []).slice(0, 8).map((w) => oneLine(w, 200)),
		queries: (raw.text ?? "")
			.split("\n")
			.filter((line) => line.startsWith("query:"))
			.slice(0, limits.inspectQueries)
			.map((line) => oneLine(line.slice("query:".length).trim(), 200)),
		contacts: contacts.slice(0, limits.inspectContacts),
		// Forma says nothing of a part apart from the rest, so the host names it.
		isolated:
			named.length >= 2
				? named.map(({ name }) => name).filter((name) => !touching.has(name))
				: [],
		findings,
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
	for (const query of (inspect.queries ?? []).slice(0, limits.inspectQueries))
		lines.push(`${INSPECT_MARK} query: ${oneLine(query, 200)}`);
	for (const c of (inspect.contacts ?? []).slice(0, limits.inspectContacts))
		lines.push(
			`${INSPECT_MARK} contact: ${oneLine(c.a, 64)}<->${oneLine(c.b, 64)} kind=${oneLine(c.kind, 32)} min_distance=${fmt(c.minDistance)}`,
		);
	if (inspect.isolated?.length)
		lines.push(
			`${INSPECT_MARK} ${oneLine(`isolated: ${inspect.isolated.join(", ")}`, 200)}`,
		);
	for (const f of (inspect.findings ?? []).slice(0, limits.inspectFindings))
		lines.push(
			`${INSPECT_MARK} finding: ${oneLine(f.severity, 16)} ${oneLine(f.code, 64)} ${oneLine(f.part, 64)}: ${oneLine(f.message, 200)}`,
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
	timeout: number = limits.formaTimeoutMs,
): { stdout: string; stderr: string; exitCode: number } {
	const proc = Bun.spawnSync([process.execPath, cli, ...args, "-"], {
		stdin: Buffer.from(script),
		stdout: "pipe",
		stderr: "pipe",
		timeout,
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

/** Run the CLI for an export without blocking the event loop (exports are read per request). */
async function runFormaCliAsync(cli: string, args: string[], script: string) {
	const proc = Bun.spawn([process.execPath, cli, ...args, "-"], {
		stdin: Buffer.from(script),
		stdout: "ignore",
		stderr: "pipe",
		timeout: limits.formaTimeoutMs,
	});
	const [stderr, exitCode] = await Promise.all([
		new Response(proc.stderr).text(),
		proc.exited,
	]);
	return { stderr, exitCode };
}

/**
 * Bounded least-recently-used result caches: Forma is deterministic for a
 * script, and the screen re-reads the same exports often. Keyed by the script text.
 */
function lru<V>(max: number) {
	const entries = new Map<string, V>();
	return {
		get(key: string) {
			const hit = entries.get(key);
			if (hit === undefined) return undefined;
			entries.delete(key);
			entries.set(key, hit);
			return hit;
		},
		set(key: string, value: V) {
			entries.delete(key);
			entries.set(key, value);
			if (entries.size > max) entries.delete(entries.keys().next().value!);
		},
	};
}
/** Exports larger than this are returned without being kept. */
const EXPORT_CACHE_BYTES = 4 * 1024 * 1024;
/** Exports and previews run at most this many CLI processes at once; the rest wait. */
const EXPORT_CONCURRENCY = 2;

/** The default executor: Forma as a separate CLI program (never imported, GPL-3.0). */
export function createFormaCliExecutor(cliPath?: string): FormaExecutor {
	const cli = resolveFormaCli(cliPath);
	const observations = lru<unknown>(8);
	const evalCache = lru<FormaEvalOutcome>(32);
	const exportCache = lru<Uint8Array>(32);
	// Library thumbnails get their own room so downloads never evict them.
	const previewCache = lru<Uint8Array>(64);
	const inFlight = new Map<string, Promise<Uint8Array>>();
	let running = 0;
	const waiting: Array<() => void> = [];
	const slot = async () => {
		if (running >= EXPORT_CONCURRENCY)
			await new Promise<void>((resolve) => waiting.push(resolve));
		running++;
	};
	const release = () => {
		running--;
		waiting.shift()?.();
	};
	const exportOnce = async (
		script: string,
		extra: (out: string) => string[],
		file: string,
	) => {
		if (!cli) fail("forma_unavailable");
		await slot();
		const dir = mkdtempSync(join(tmpdir(), "eumenes-forma-"));
		const out = join(dir, file);
		try {
			const { stderr, exitCode } = await runFormaCliAsync(
				cli!,
				["eval", "--strict", "--scene", "--json", ...extra(out)],
				script,
			);
			if (exitCode !== 0)
				fail(`forma_export_failed:${stderr.trim().slice(0, 200)}`);
			return readExported(out);
		} finally {
			rmSync(dir, { recursive: true, force: true });
			release();
		}
	};
	/** One CLI run per key at a time; concurrent readers of the same export share it. */
	const exported = (
		cache: ReturnType<typeof lru<Uint8Array>>,
		key: string,
		run: () => Promise<Uint8Array>,
	) => {
		const hit = cache.get(key);
		if (hit) return Promise.resolve(hit);
		const pending = inFlight.get(key);
		if (pending) return pending;
		const job = run()
			.then((bytes) => {
				if (bytes.byteLength <= EXPORT_CACHE_BYTES) cache.set(key, bytes);
				return bytes;
			})
			.finally(() => inFlight.delete(key));
		inFlight.set(key, job);
		return job;
	};
	return {
		available: () => cli !== null,
		observe(script, deadline) {
			const remaining = deadline - Date.now();
			if (
				!cli ||
				remaining <= 0 ||
				Buffer.byteLength(script) > limits.scriptBytes
			)
				return null;
			const hit = observations.get(script);
			if (hit) return hit;
			const { stdout, exitCode } = runFormaCli(
				cli,
				["eval", "--strict", "--scene", "--json", "--critique"],
				script,
				Math.min(remaining, limits.formaTimeoutMs),
			);
			if (exitCode !== 0 || Date.now() >= deadline) return null;
			try {
				const raw: unknown = JSON.parse(stdout);
				observations.set(script, raw);
				return raw;
			} catch {
				return null;
			}
		},
		eval: (script) => {
			const hit = evalCache.get(script);
			if (hit) return hit;
			if (!cli) fail("forma_unavailable");
			const { stdout, stderr, exitCode } = runFormaCli(
				cli!,
				["eval", "--strict", "--scene", "--json", "--critique"],
				script,
			);
			let outcome: FormaEvalOutcome;
			try {
				outcome = parseObservation(JSON.parse(stdout) as RawObservation);
			} catch {
				outcome = {
					ok: false,
					error: (stderr.trim() || `forma_exit_${exitCode}`).slice(0, 500),
				};
			}
			evalCache.set(script, outcome);
			return outcome;
		},
		export: (script, format) =>
			exported(exportCache, `${format}:${script}`, () =>
				exportOnce(script, (out) => ["--out", out], `model.${format}`),
			),
		preview: (script, view = "quad") =>
			exported(previewCache, `png:${view}:${script}`, () =>
				exportOnce(
					script,
					(out) => ["--render", out, "--view", view],
					"preview.png",
				),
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

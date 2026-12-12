import { z } from "zod";

export const limits = {
	/** A Forma-Pipe script the specialist may keep as one work document. */
	scriptBytes: 64 * 1024,
	titleLength: 120,
	/** Saved projects offered to the command snapshot and the screen history. */
	choices: 20,
	history: 50,
	/** Saved versions handed to the specialist with its work. */
	versionsForAgent: 10,
	/** Saved versions listed on the screen. */
	versionsOnScreen: 50,
	/** Lines of each kind the inspect block keeps (Forma output is bounded here). */
	inspectQueries: 16,
	inspectContacts: 16,
	inspectFindings: 8,
	/** One Forma CLI invocation may not run longer than this. */
	formaTimeoutMs: 30_000,
	/** Exported mesh / preview bytes accepted from one Forma invocation. */
	exportBytes: 64 * 1024 * 1024,
} as const;

export type FormaPartInspect = {
	name: string;
	size: [number, number, number];
	bboxMin: [number, number, number];
	bboxMax: [number, number, number];
	volume: number;
	surfaceArea: number;
	/** watertight = closed manifold (no boundary / non-manifold edges). */
	watertight: boolean;
	nonManifoldEdges: number;
	boundaryEdges: number;
	components: number;
	tris: number;
};

/** Two parts Forma's critique found touching, overlapping or nearly touching. */
export type FormaContact = {
	a: string;
	b: string;
	/** Forma's own kind, as given: `FlushContact`, `Intersecting` or `NearGap`. */
	kind: string;
	minDistance: number;
};
/** One finding of Forma's critique (`severity` is `error` or `warn`). */
export type FormaFinding = {
	severity: string;
	code: string;
	part: string;
	message: string;
};

/**
 * The measured geometry of one evaluated script, as reported by Forma `inspect`
 * and `--critique`. The critique fields are absent on measurements stored
 * before the critique was taken.
 */
export type FormaInspect = {
	ok: boolean;
	elapsedMs: number;
	parts: FormaPartInspect[];
	warnings: string[];
	/** The `query:` lines of `section()` / `clearance()` written in the script, verbatim. */
	queries?: string[];
	contacts?: FormaContact[];
	/** With two or more parts: the parts in no contact at all (Forma reports nothing for them). */
	isolated?: string[];
	findings?: FormaFinding[];
};

export const formaExportFormats = ["glb", "stl", "3mf", "obj", "step"] as const;
export type FormaExportFormat = (typeof formaExportFormats)[number];

export const exportMime: Record<FormaExportFormat | "png", string> = {
	glb: "model/gltf-binary",
	stl: "model/stl",
	"3mf": "model/3mf",
	obj: "text/plain; charset=utf-8",
	step: "application/step",
	png: "image/png",
};

/** One Forma evaluation: the measured parts, or the engine's refusal text. */
export type FormaEvalOutcome =
	{ ok: true; inspect: FormaInspect } | { ok: false; error: string };

export const formaPreviewViews = ["quad", "iso"] as const;
export type FormaPreviewView = (typeof formaPreviewViews)[number];

/**
 * The Forma engine port. The domain never imports Forma (GPL-3.0); the default
 * implementation runs the Forma CLI as a separate program and only exchanges a
 * script on stdin for JSON observations and exported bytes.
 */
export interface FormaExecutor {
	available(): boolean;
	eval(script: string): FormaEvalOutcome;
	/** Verification only. Raw observations never enter the stored or model-facing inspection. */
	observe?(script: string, deadline: number): unknown;
	/** Exports run outside the event loop and are queued (the screen reads many at once). */
	export(script: string, format: FormaExportFormat): Promise<Uint8Array>;
	/** A PNG render: the four-view sheet, or one isometric view for thumbnails. */
	preview(script: string, view?: FormaPreviewView): Promise<Uint8Array>;
}

export class Parametric3dError extends Error {
	constructor(
		readonly code: string,
		/** A short repair hint for the specialist (never a definition). */
		readonly detail?: string,
	) {
		super(code);
	}
}
export function fail(code: string, detail?: string): never {
	throw new Parametric3dError(code, detail);
}

export const projectTitle = z.string().trim().min(1).max(limits.titleLength);
export const scriptText = z
	.string()
	.min(1)
	.max(limits.scriptBytes * 2);

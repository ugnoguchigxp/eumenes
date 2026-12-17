import { z } from "zod";
const mm = z.number().min(-1e6).max(1e6);
const vector = z.tuple([mm, mm, mm]);
const name = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/);
const partId = z.string().regex(/^part-[1-9]\d*-[a-zA-Z]\w{0,63}$/);
const part = z.union([name, partId]);
export const sceneId = z.string().regex(/^[a-f0-9]{32}$/);
export const digest = z.string().regex(/^[a-f0-9]{64}$/);
export const version = z.int().positive();
const change = z.discriminatedUnion("type", [
	z.strictObject({
		type: z.literal("params"),
		values: z
			.record(name, mm)
			.describe(
				"既存の変数名と変更後の絶対値。対象の寸法・角度を単独で指定できる場合に使う。",
			),
	}),
	z.strictObject({
		type: z.literal("translate"),
		part,
		deltaMm: vector.describe(
			"世界 XYZ の移動量。画面右への移動量は SCREEN の右ベクトルに距離を掛ける。",
		),
	}),
	z.strictObject({
		type: z.literal("rotate"),
		part,
		degrees: vector,
		pivot: z.enum(["center", "bottom", "origin"]),
	}),
	z.strictObject({ type: z.literal("scale"), part, factors: vector }),
	z.strictObject({
		type: z.literal("color"),
		part,
		hex: z.string().regex(/^#[0-9a-fA-F]{6}$/),
	}),
	z.strictObject({
		type: z.literal("add"),
		shape: z.enum(["box", "cyl", "sphere"]),
		name,
		sizeMm: vector,
		atMm: vector,
	}),
	z.strictObject({
		type: z.literal("replace"),
		source: z.string().min(1).max(65536),
	}),
	z.strictObject({
		type: z.literal("bevel"),
		part,
		edges: z.enum(["vertical", "all", "top_rim"]),
		widthMm: mm.positive(),
		segs: z.int().min(1).max(32),
	}),
	z.strictObject({
		type: z.literal("shell"),
		part,
		wallMm: mm.positive(),
		openTop: z.boolean(),
	}),
	z.strictObject({
		type: z.literal("boolean"),
		part,
		tool: part,
		operation: z.enum(["cut", "add", "intersect"]),
		keepTool: z.boolean(),
	}),
	z.strictObject({ type: z.literal("remove"), part }),
]);
const check = z.discriminatedUnion("kind", [
	z.strictObject({
		kind: z.literal("size"),
		part,
		mm: vector,
		toleranceMm: mm.nonnegative(),
	}),
	z.strictObject({ kind: z.literal("contact"), a: part, b: part }),
	z.strictObject({
		kind: z.literal("slope"),
		part,
		axis: z
			.enum(["x", "y"])
			.describe(
				"高さとともに断面中心が変位する方向。X 軸回りの傾きには y、Y 軸回りの傾きには x を指定。",
			),
		zMm: z
			.tuple([mm, mm])
			.describe("穴・端を避けた単一輪郭の二断面の世界 Z 座標を低い順に指定。"),
		degrees: mm.describe(
			"鉛直からの変更後の傾き。上側の断面中心が指定方向の正側なら正。",
		),
		toleranceDeg: mm.nonnegative(),
	}),
	z.strictObject({
		kind: z.literal("section"),
		part,
		zMm: mm,
		loops: z.int().nonnegative(),
	}),
]);
export const blenderPropose = z.strictObject({
	change,
	expectations: z.array(check).max(32),
});
const title = z.string().trim().min(1).max(120);
const createProject = z.strictObject({
	type: z.literal("createProject"),
	title,
	source: z.string().min(1).max(65536),
});
export const blenderProposeV2 = blenderPropose.extend({
	change: z.discriminatedUnion("type", [...change.options, createProject]),
});
export const blenderCandidate = z.strictObject({ id: z.uuid() });
const base = { sceneId, baseRevision: version, viewId: z.uuid() };
export const blenderReview = z.strictObject({
	...base,
	id: z.uuid(),
	hash: digest.nullable(),
	decision: z.enum(["adopt", "discard", "cancel"]),
});
export const blenderManual = z.strictObject({
	...base,
	selectedId: partId,
	type: z.enum(["translate", "rotate", "size"]),
	values: vector,
	pivot: z.enum(["center", "bottom", "origin"]),
});
// Saved scenes can contain additional dimension checks made in Web Blender.
// Keep proposal validation independent of the persisted report format.
const savedCheck = z.discriminatedUnion("kind", [
	...check.options,
	z.strictObject({
		kind: z.literal("span"),
		part,
		axis: z.enum(["x", "y", "z"]),
		mm: mm.positive(),
		toleranceMm: mm.nonnegative(),
	}),
]);
export const report = z
	.object({
		parts: z.record(
			name,
			z
				.object({
					size: vector,
					bbox_min: vector,
					bbox_max: vector,
					bottomCenter: vector.optional(),
					volume: z.number(),
					tris: version.optional(),
					surface_area: z.number().optional(),
					watertight: z.boolean().optional(),
				})
				.passthrough(),
		),
		isolated: z.array(name).optional(),
		warnings: z.array(z.string()).optional(),
		findings: z
			.array(
				z.object({
					severity: z.string(),
					code: z.string(),
					message: z.string(),
				}),
			)
			.optional(),
		contacts: z.array(
			z.object({ a: name, b: name, kind: z.string() }).passthrough(),
		),
		checks: z.array(
			z.object({
				expected: savedCheck,
				passed: z.boolean(),
				actual: z.union([z.number(), z.string(), vector, z.null()]),
			}),
		),
	})
	.passthrough();
export const project = z.object({
	id: version,
	title,
	latest: version,
	version,
	updatedAt: z.string(),
	size: vector.nullable(),
});
export const projectVersion = z.object({
	projectId: version,
	revision: version,
	title,
	createdAt: z.string(),
	size: vector.nullable(),
});
export const savedScene = z.object({
	projectId: version.optional(),
	projectTitle: title.optional(),
	sceneId,
	revision: version,
	source: z.string(),
	sourceHash: digest,
	glbHash: digest,
	partIds: z.record(name, partId),
	params: z.record(name, mm),
	constraints: z.array(savedCheck),
	label: z.string(),
	report,
});
export const summary = z.object({
	id: z.uuid(),
	status: z.enum([
		"running",
		"ready",
		"invalid",
		"failed",
		"cancelled",
		"discarded",
		"adopted",
	]),
	baseRevision: version,
	selectedId: partId.nullable(),
	label: z.string().nullable(),
	error: z.string().nullable(),
	adoptedRevision: version.nullable(),
});
export const candidate = summary.extend({
	hash: digest.nullable(),
	report: report.nullable(),
	differences: z.array(
		z.object({
			id: partId,
			name,
			fields: z.array(z.string()),
			kind: z.string(),
		}),
	),
	outsideScope: z.array(z.unknown()),
});
export type Snapshot = z.infer<typeof savedScene>;
export type Candidate = z.infer<typeof candidate>;
export type Live = {
	versions?: z.infer<typeof projectVersion>[];
	scene: Snapshot;
	candidates: z.infer<typeof summary>[];
	candidateVersion: number;
	libraryVersion?: number;
	projects?: z.infer<typeof project>[];
};
export type Job = {
	projectId?: number;
	id: string;
	sceneId: string;
	revision: number;
	viewId: string;
	conversationId: string;
	candidateId: string;
	workRef?: string;
	selectedId: string | null;
	operation: "manual" | "propose" | "adopt" | "cancel" | "discard" | "manage";
	legacy?: {
		id: string;
		draft: boolean;
		version: number;
		projectId: string | null;
	};
	manage?: {
		projectId: number;
		version: number;
		action: { type: "rename"; title: string } | { type: "delete" };
	};
	proposal?:
		| z.infer<typeof blenderProposeV2>
		| {
				change:
					| { type: "openProject"; projectId: number; revision: number }
					| { type: "restore"; revision: number };
				expectations: [];
		  };
	hash?: string | null;
};
export type Outcome = {
	projectId?: number;
	projectTitle?: string;
	size?: number[];
	status: string;
	revision?: number;
	glbHash?: string;
	label?: string;
	error?: string;
};
export type Saved = {
	id: string;
	sceneId: string;
	revision: number;
	glbHash: string;
	label: string;
	createdAt: string;
};

const screenFields = {
	sceneId,
	baseRevision: z.string().regex(/^[1-9]\d*$/),
	viewId: z.uuid(),
};
export const blenderReviewForm = z.strictObject({
	...screenFields,
	id: z.uuid(),
	hash: z.union([z.literal(""), digest]),
	decision: blenderReview.shape.decision,
});
const libraryAction = z.enum([
	"create",
	"open",
	"rename",
	"delete",
	"restore",
	"import",
	"renameOld",
	"deleteOld",
]);
const digits = z.string().regex(/^[1-9][0-9]*$/);
export const blenderProjectForm = z.strictObject({
	...screenFields,
	action: libraryAction,
	id: z.union([z.uuid(), digits]).optional(),
	version: digits.optional(),
	title: title.optional(),
	draft: z.enum(["true", "false"]).optional(),
});
export const blenderProject = z.strictObject({
	...base,
	action: libraryAction,
	id: z.union([z.uuid(), digits]).optional(),
	version: version.optional(),
	title: title.optional(),
	draft: z.boolean().optional(),
});
const decimal = z
	.string()
	.max(32)
	.regex(/^-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/);
export const blenderManualForm = z.strictObject({
	...screenFields,
	selectedId: partId,
	type: blenderManual.shape.type,
	pivot: blenderManual.shape.pivot,
	x: decimal,
	y: decimal,
	z: decimal,
});

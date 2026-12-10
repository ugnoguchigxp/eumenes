import { z } from "zod";

/** A saved parametric 3D project the user may start editing from (host-issued ref). */
export const parametric3dTargetRef = z.strictObject({
	target: z.string().uuid(),
});
/** Saving the work in progress from the screen. */
export const parametric3dWorkSave = z.strictObject({
	workRef: z.string().uuid(),
	expectedRevision: z.number().int().min(0),
});
/** Deleting a saved project; the screen names the saved revision it showed. */
export const parametric3dProjectDelete = z.strictObject({
	projectId: z.string().uuid(),
	expectedSavedRevision: z.number().int().positive(),
});
/** Renaming a saved project. */
export const parametric3dProjectRename = z.strictObject({
	projectId: z.string().uuid(),
	expectedSavedRevision: z.number().int().positive(),
	title: z.string().trim().min(1).max(120),
});
/** The specialist's restore_version tool: a saved version of the work's project becomes the next draft. */
export const parametric3dRestoreVersion = z.strictObject({
	version: z.number().int().min(1),
	discardDraft: z.boolean().optional(),
});
/** Restoring from the screen: the work and the draft revision it showed. */
export const parametric3dWorkRestore = z.strictObject({
	workRef: z.string().uuid(),
	expectedRevision: z.number().int().min(0),
	version: z.number().int().min(1),
	discardDraft: z.boolean().optional(),
});
/** The specialist's tilt-part tool: the host writes the rotation; the model names the part, the way its top goes, the angle and what stays. */
export const parametric3dTiltPart = z.strictObject({
	part: z
		.string()
		.regex(/^[A-Za-z][A-Za-z0-9_]{0,63}$/)
		.describe("倒す部品の名前。実測ブロックにある部品名"),
	topToward: z
		.enum(["+x", "-x", "+y", "-y"])
		.describe(
			"部品の上面の中心を動かす水平の向き（世界座標）。その向きの側が下がり、反対側が上がる",
		),
	degrees: z
		.number()
		.min(0.01)
		.max(90)
		.describe("今の姿勢から追加で倒す角度（度）"),
	keep: z
		.enum(["bottom", "top", "center"])
		.describe(
			"動かさない所。bottom: 最下点の高さと倒す側の下の縁。top: 最上点の高さと反対側の上の縁。center: 部品の中心",
		),
});

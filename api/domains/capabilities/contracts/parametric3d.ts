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

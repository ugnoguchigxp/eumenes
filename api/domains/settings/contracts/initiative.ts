import { z } from "zod";

// Absence keeps old installations on the previously supported path. No external grant is created by a stage flag.
export const initiativeSchema = z
	.strictObject({
		automaticReports: z.boolean().default(false),
		memoryChanges: z.boolean().default(false),
		goalInitiative: z.boolean().default(false),
		curiosity: z
			.enum(["off", "observe", "record", "local", "external", "share"])
			.default("off"),
		experience: z.boolean().default(false),
		// Permission to use the saved conversation route for discovery and experience.
		cloudInference: z.boolean().optional(),
		timeZone: z
			.string()
			.min(1)
			.max(80)
			.refine((value) => {
				try {
					new Intl.DateTimeFormat("en", { timeZone: value });
					return true;
				} catch {
					return false;
				}
			})
			.optional(),
		dailyCostLimit: z.number().int().nonnegative().max(1000000).default(0),
		runCostLimit: z.number().int().nonnegative().max(1000000).default(0),
	})
	.refine(
		(i) =>
			(!i.goalInitiative || i.memoryChanges) &&
			(i.curiosity === "off" || i.goalInitiative) &&
			(!i.experience ||
				["record", "local", "external", "share"].includes(i.curiosity)),
	);
export type InitiativeSettings = z.infer<typeof initiativeSchema>;

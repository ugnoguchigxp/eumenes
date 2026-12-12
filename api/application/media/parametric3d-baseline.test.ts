import { expect, test } from "bun:test";
import { createFormaCliExecutor } from "../../domains/parametric3d";
import {
	firstWrite,
	measureBox,
	rotate,
	specimens,
} from "../../domains/parametric3d/test/reliability.fixture";
import { replay3d } from "./parametric3d-replay.fixture";

for (const key of ["joint", "simple"] as const) {
	test.skipIf(!createFormaCliExecutor().available())(
		"F0 @5 ends with doc.write.text: " + key,
		async () => {
			const task = specimens[key];
			const steps = [firstWrite(task), rotate];
			const rig = await replay3d(steps);
			try {
				const { run, answer, work } = await rig.ask(task.request);
				expect(run.status).toBe("completed");
				expect(answer).toBe(task.text);
				expect(work).toMatchObject({
					revision: 1,
					dirty: true,
					savedRef: null,
					script: task.script,
				});
				expect(rig.prompts).toHaveLength(1);
				expect(steps).toEqual([rotate]);
				if (key === "joint") {
					expect(await measureBox(work.script)).toEqual({
						angle: 0,
						contact: true,
					});
				} else {
					expect(specimens.simple.size).toEqual(work.inspect!.parts[0]!.size);
				}
			} finally {
				await rig.h.close();
			}
		},
		45000,
	);
}

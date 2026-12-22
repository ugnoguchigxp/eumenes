import { expect, test } from "bun:test";
import {
	mkdirSync,
	mkdtempSync,
	realpathSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { sha256Hex } from "../../infrastructure/digest";
import { projectPlanningFiles } from "./session-files";

test("plan access closes immediately, cannot edit, and rejects replaced originals", () => {
	const directory = mkdtempSync(join(realpathSync(tmpdir()), "project-files-"));
	try {
		const root = join(directory, "source");
		mkdirSync(root);
		const file = join(root, "source.ts");
		const outside = join(directory, "outside.ts");
		writeFileSync(file, "const a = 0;");
		writeFileSync(outside, "other");
		let active = true;
		const plan = projectPlanningFiles(
			root,
			new Map([["source.ts", sha256Hex("const a = 0;")]]),
			() => active,
		);
		expect(plan.tools.call("read_source", { path: "source.ts" })).toBe(
			"const a = 0;",
		);
		expect(plan.opened.size).toBe(1);
		expect(
			plan.tools.call("edit_source", {
				path: "source.ts",
				old_string: "0",
				new_string: "1",
			}),
		).toBeNull();
		expect(
			plan.tools.request("edit", "Write", {
				file_path: file,
				content: "rejected",
			}),
		).toBeUndefined();
		active = false;
		expect(plan.tools.call("read_source", { path: "source.ts" })).toBeNull();
		expect(
			plan.tools.request("read", "Read", { file_path: file }),
		).toBeUndefined();
		active = true;
		writeFileSync(file, "changed after planning");
		expect(plan.tools.call("read_source", { path: "source.ts" })).toBeNull();
		rmSync(file);
		symlinkSync(outside, file);
		expect(plan.tools.call("read_source", { path: "source.ts" })).toBeNull();
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
});

import { expect, test } from "bun:test";
import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ClaudeStart } from "../src/claude-contracts";
import { stageClaudeImage } from "../src/claude-image";
import { digest } from "../src/storage";

test("stages just the selected immutable image under a read-only execution path", () => {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "claude-image-")));
	try {
		const boot = join(dir, "scratch", crypto.randomUUID());
		mkdirSync(boot, { recursive: true });
		const path = join(boot, crypto.randomUUID());
		const unrelated = join(boot, crypto.randomUUID());
		const data = Buffer.from("image fixture");
		writeFileSync(path, data);
		writeFileSync(unrelated, "another fixture");
		const root = join(dir, "runner");
		const spec: ClaudeStart = {
			id: crypto.randomUUID(),
			workId: crypto.randomUUID(),
			generation: 0,
			instruction: "read image",
			priorExecutionId: null,
			deadline: Date.now() + 10000,
			maxTurns: 1,
			readOnly: true,
			image: { path, format: "png", digest: digest(data) },
		};
		expect(() => stageClaudeImage(root, { ...spec, readOnly: false })).toThrow(
			"claude_image_scope_invalid",
		);
		expect(() =>
			stageClaudeImage(root, {
				...spec,
				image: { ...spec.image!, path: unrelated },
			}),
		).toThrow("claude_image_unavailable");
		const staged = stageClaudeImage(root, spec);
		expect(staged.file).toBe(join(root, spec.id, "attachment.png"));
		expect(readFileSync(staged.file)).toEqual(data);
		expect(statSync(staged.file).mode & 0o777).toBe(0o400);
		staged.cleanup();
		expect(() => readFileSync(staged.file)).toThrow();
		expect(readFileSync(unrelated, "utf8")).toBe("another fixture");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

import {
	closeSync,
	constants,
	fstatSync,
	openSync,
	readSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import type { ClaudeStart } from "./claude-contracts";
import { digest, privateDirectory } from "./storage";

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const MAX_BYTES = 3 * 1024 * 1024;

export function stageClaudeImage(root: string, spec: ClaudeStart) {
	const image = spec.image;
	if (!image || !spec.readOnly || spec.supervised || spec.priorExecutionId)
		throw new Error("claude_image_scope_invalid");
	const scratch = realpathSync(join(dirname(root), "scratch"));
	const path = realpathSync(image.path);
	const parts = relative(scratch, path).split(sep);
	if (parts.length !== 2 || !parts.every((part) => uuid.test(part)))
		throw new Error("claude_image_scope_invalid");
	const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
	let bytes;
	try {
		const stat = fstatSync(fd);
		if (
			!stat.isFile() ||
			stat.uid !== process.getuid?.() ||
			stat.size < 1 ||
			stat.size > MAX_BYTES
		)
			throw new Error("claude_image_unavailable");
		bytes = Buffer.alloc(stat.size + 1);
		let size = 0;
		while (size < bytes.length) {
			const count = readSync(fd, bytes, size, bytes.length - size, size);
			if (!count) break;
			size += count;
		}
		bytes = bytes.subarray(0, size);
		if (size !== stat.size || digest(bytes) !== image.digest)
			throw new Error("claude_image_unavailable");
	} finally {
		closeSync(fd);
	}
	const file = join(
		privateDirectory(join(root, spec.id)),
		`attachment.${image.format}`,
	);
	writeFileSync(file, bytes, { mode: 0o400, flag: "wx" });
	return { file, cleanup: () => rmSync(file, { force: true }) };
}

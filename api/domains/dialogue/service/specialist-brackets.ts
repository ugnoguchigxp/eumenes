/**
 * The closing brackets a specialist's JSON output has too many of, taken out (spec
 * specialist-over-asking-improvement 2026-12-09 §9.1): a closer with nothing open (after the root object), and a
 * root object closed early with its next field right behind it (`{"action":…,"text":"…"},"stateUpdate":{…}}`).
 * The model writes the fields; the brackets around them are the host's to get right. Nothing is added: a missing
 * closer, an unterminated string or a closer of the wrong kind still fails as before, so a cut-off output is never
 * taken as complete. Strings are copied as they are.
 */
export function dropStrayClosers(text: string): {
	text: string;
	dropped: number;
} {
	const open: string[] = [];
	let out = "";
	let dropped = 0;
	let inString = false;
	let escaped = false;
	for (let i = 0; i < text.length; i++) {
		const c = text[i]!;
		if (inString) {
			out += c;
			if (escaped) escaped = false;
			else if (c === "\\") escaped = true;
			else if (c === '"') inString = false;
			continue;
		}
		if (c === '"') inString = true;
		else if (c === "{" || c === "[") open.push(c === "{" ? "}" : "]");
		else if (c === "}" || c === "]") {
			const nothingOpen = open.length === 0;
			const rootClosedEarly =
				open.length === 1 &&
				open[0] === c &&
				text
					.slice(i + 1)
					.trimStart()
					.startsWith(",");
			if (nothingOpen || rootClosedEarly) {
				dropped++;
				continue;
			}
			if (open.at(-1) === c) open.pop();
		}
		out += c;
	}
	return { text: out, dropped };
}

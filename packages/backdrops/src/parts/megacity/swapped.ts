/** `text` with the one `part` in it replaced: how a town makes a shader of the city's its own. What the city's say may change under it. */
export function swapped(text: string, part: string, by: string) {
	const at = text.indexOf(part);
	if (at < 0 || text.indexOf(part, at + 1) >= 0)
		throw new Error(`Not once in the shader: ${part}`);
	return text.slice(0, at) + by + text.slice(at + part.length);
}

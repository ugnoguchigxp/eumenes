const entities: Readonly<Record<string, string>> = {
	amp: "&",
	lt: "<",
	gt: ">",
	quot: '"',
	apos: "'",
	nbsp: " ",
	hellip: "…",
	ndash: "–",
	mdash: "—",
	lsquo: "‘",
	rsquo: "’",
	ldquo: "“",
	rdquo: "”",
};

function plain(value: string) {
	return value
		.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, entity: string) => {
			if (!entity.startsWith("#")) return entities[entity] ?? whole;
			const hexadecimal = entity[1]?.toLowerCase() === "x";
			const code = Number.parseInt(
				entity.slice(hexadecimal ? 2 : 1),
				hexadecimal ? 16 : 10,
			);
			return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
		})
		.replace(/\s+/gu, " ")
		.trim();
}

type Section = {
	heading: string;
	level: number;
	parents: string[];
	text: string;
};

function sections(html: string) {
	let skipped = 0;
	let inTitle = false;
	let inHeading = false;
	let title = "";
	const blocks: Section[] = [];
	const hierarchy: Section[] = [];
	const append = (value: string) => {
		if (skipped) return;
		if (inTitle) title += value;
		else {
			const section = blocks.at(-1);
			if (!section) return;
			if (inHeading) section.heading += value;
			else section.text += value;
		}
	};
	new HTMLRewriter()
		.on("script, style, nav, footer, template, noscript, [role=navigation]", {
			element(element) {
				skipped++;
				element.onEndTag(() => {
					skipped--;
				});
			},
		})
		.on("title", {
			element(element) {
				inTitle = true;
				element.onEndTag(() => {
					inTitle = false;
				});
			},
		})
		.on("h1,h2,h3,h4,h5,h6", {
			element(element) {
				if (skipped) return;
				const level = Number(element.tagName.slice(1));
				while (hierarchy.length && hierarchy.at(-1)!.level >= level)
					hierarchy.pop();
				const section = {
					level,
					heading: "",
					parents: hierarchy.map(({ heading }) => heading),
					text: "",
				};
				blocks.push(section);
				hierarchy.push(section);
				inHeading = true;
				element.onEndTag(() => {
					inHeading = false;
				});
			},
		})
		.on("p,li,div,br,td,dt,dd,pre,section", {
			element(element) {
				append("\0");
				if (element.tagName !== "br") element.onEndTag(() => append("\0"));
			},
		})
		.onDocument({ text: (chunk) => append(chunk.text) })
		.transform(html);
	return { title: plain(title), blocks };
}

const versionsIn = (text: string) =>
	[
		...text.matchAll(
			/(?<![.\d])v?(\d{1,3}\.\d{1,3}(?:\.\d{1,4})?)(?![\d]|\.[\d]|[-+][\da-z])/gi,
		),
	].map((match) => match[1]!);

// Search results may represent inline HTML code as Markdown. Compare its text
// with the fetched section after stripping only the enclosing code delimiters.
const inlineCode = (value: string) => value.replace(/`([^`\n]+)`/gu, "$1");

const headingText = (value: string) => plain(value).replace(/\s*#$/, "");

function versionMatches(found: string, wanted: string) {
	return (
		found === wanted || (wanted.endsWith(".0") && found === wanted.slice(0, -2))
	);
}

function sourceVersion(section: Section, title: string, version: string) {
	// The closest versioned heading governs this section before the page title.
	const context = [
		headingText(section.heading),
		...section.parents.toReversed().map(plain),
		title,
	].find((text) => versionsIn(text).length);
	return context &&
		versionsIn(context).every((found) => versionMatches(found, version))
		? context
		: null;
}

function containsTopic(text: string, terms: readonly string[]) {
	const normalized = text.toLowerCase();
	return terms.some((term) => normalized.includes(term.toLowerCase()));
}

function paragraphs(section: Section) {
	return section.text.split("\0").map(plain).filter(Boolean);
}

function evidenceAt(
	heading: string,
	versionEvidence: string,
	text: string[],
	index: number,
	version: string,
) {
	const fact = text[index]!;
	const scope = text.slice(Math.max(0, index - 1), index + 1).join("\n");
	if (
		fact.length < 15 ||
		fact.length > 900 ||
		versionsIn(scope).some((found) => !versionMatches(found, version))
	) {
		return null;
	}
	return {
		heading,
		fact,
		versionEvidence,
		context: [
			text[index - 1]?.slice(-450),
			fact,
			text[index + 1]?.slice(0, 450),
		]
			.filter(Boolean)
			.join("\n"),
	};
}

export function verifyPublicExcerpt(input: {
	html: string;
	version: string;
	terms: readonly string[];
	heading: string;
	quote: string;
}) {
	const { title, blocks } = sections(input.html);
	const quote = plain(inlineCode(input.quote));
	const heading = plain(inlineCode(input.heading)).replace(
		/^#{1,6}\s+|\s*#$/g,
		"",
	);
	if (quote.length < 15 || !containsTopic(quote, input.terms)) return null;
	for (const section of blocks) {
		const exactHeading = headingText(section.heading);
		if (exactHeading !== heading) continue;
		const context = sourceVersion(section, title, input.version);
		if (!context) continue;
		const text = paragraphs(section);
		for (const [index, paragraph] of text.entries()) {
			if (!paragraph.includes(quote)) continue;
			const evidence = evidenceAt(
				exactHeading,
				context,
				text,
				index,
				input.version,
			);
			if (evidence) return evidence;
		}
	}
	return null;
}

export function candidatePublicExcerpts(input: {
	html: string;
	version: string;
	terms: readonly string[];
}) {
	const { title, blocks } = sections(input.html);
	const candidates = [];
	for (const block of blocks) {
		const heading = headingText(block.heading);
		const versionEvidence = sourceVersion(block, title, input.version);
		if (!heading || !versionEvidence) continue;
		const text = paragraphs(block);
		for (const [index, paragraph] of text.entries()) {
			if (!containsTopic(paragraph, input.terms)) continue;
			const evidence = evidenceAt(
				heading,
				versionEvidence,
				text,
				index,
				input.version,
			);
			if (evidence) candidates.push(evidence);
			if (candidates.length === 4) return candidates;
		}
	}
	return candidates;
}

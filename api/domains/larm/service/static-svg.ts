import { vectorizationLimits } from "../contracts/image-vectorization";

const svgNamespace = "http://www.w3.org/2000/svg";
const xmlns = "http://www.w3.org/2000/xmlns/";
const attributeNamespaces = new Set([
	xmlns,
	"http://www.w3.org/1999/xlink",
	"http://www.w3.org/XML/1998/namespace",
]);
const elements = new Set([
	"svg",
	"g",
	"path",
	"rect",
	"circle",
	"ellipse",
	"line",
	"polyline",
	"polygon",
	"text",
	"tspan",
	"defs",
	"linearGradient",
	"radialGradient",
	"stop",
	"clipPath",
	"mask",
	"pattern",
	"title",
	"desc",
	"use",
]);

type Scope = ReadonlyMap<string, string>;
const rootScope: Scope = new Map([
	["", ""],
	["xml", "http://www.w3.org/XML/1998/namespace"],
	["xmlns", xmlns],
]);

/** The namespaces in force inside an element, or nothing where a declaration is not allowed. */
function declared(
	outer: Scope,
	attributes: Record<string, string>,
): Scope | undefined {
	const scope = new Map(outer);
	for (const [name, uri] of Object.entries(attributes)) {
		if (name !== "xmlns" && !name.startsWith("xmlns:")) continue;
		if (uri !== svgNamespace && !attributeNamespaces.has(uri)) return;
		const prefix = name.slice("xmlns:".length);
		// XML's own two names cannot be given away, nor taken by another prefix.
		if (prefix === "xmlns" || uri === xmlns) return;
		if ((prefix === "xml") !== (uri === rootScope.get("xml"))) return;
		scope.set(prefix, uri);
	}
	return scope;
}

/** A name's namespace and local part, or nothing for a prefix that is not declared. */
function resolved(scope: Scope, name: string, fallback: string) {
	const [first, second, ...rest] = name.split(":");
	if (rest.length || !first || second === "") return;
	if (second === undefined) return { uri: fallback, local: first };
	const uri = scope.get(first);
	return uri === undefined ? undefined : { uri, local: second };
}

function safeAttributes(scope: Scope, attributes: Record<string, string>) {
	const seen = new Set<string>();
	for (const [name, value] of Object.entries(attributes)) {
		if (name === "xmlns") continue;
		const attribute = resolved(scope, name, "");
		if (!attribute) return false;
		const { uri, local } = attribute;
		if (seen.has(`${uri} ${local}`)) return false;
		seen.add(`${uri} ${local}`);
		if (
			/^on/i.test(local) ||
			local === "base" ||
			(uri && !attributeNamespaces.has(uri))
		)
			return false;
		if (local === "href" && !/^#[A-Za-z_][\w:.-]*$/.test(value)) return false;
		const css = value
			.replace(/\/\*[\s\S]*?\*\//g, "")
			.replace(/url\(\s*(['"]?)#[A-Za-z_][\w:.-]*\1\s*\)/gi, "");
		if (/url\s*\(|expression\s*\(|@|\\/i.test(css)) return false;
	}
	return true;
}

/** Validate against the LARM static subset while keeping the original SVG bytes and coordinates. */
export function isStaticSvg(svg: string): boolean {
	if (Buffer.byteLength(svg) > vectorizationLimits.outputBytes) return false;
	// The parsed tree shows neither a document type nor an instruction outside the root element.
	const body = svg.replace(/^\uFEFF?<\?xml\s[^?]*\?>/, "");
	if (body.includes("<!DOCTYPE") || body.includes("<?")) return false;
	let count = 0;
	const accepts = (
		node: Bun.XML.Node,
		outer: Scope,
		depth: number,
	): boolean => {
		if (++count > 10_000 || depth > 64) return false;
		const scope = declared(outer, node.attributes);
		const tag = scope && resolved(scope, node.name, scope.get("")!);
		if (
			!tag ||
			tag.uri !== svgNamespace ||
			!elements.has(tag.local) ||
			(depth === 1 && tag.local !== "svg") ||
			!safeAttributes(scope, node.attributes)
		)
			return false;
		return node.children.every(
			(child) =>
				typeof child === "string" ||
				!("name" in child) ||
				accepts(child, scope, depth + 1),
		);
	};
	try {
		const root = Bun.XML.parse(svg, { compact: false });
		return accepts(root, rootScope, 1) && count > 1;
	} catch {
		return false;
	}
}

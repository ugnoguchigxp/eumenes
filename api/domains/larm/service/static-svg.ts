import { SaxesParser } from "saxes";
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

/** Validate against the LARM static subset while keeping the original SVG bytes and coordinates. */
export function isStaticSvg(svg: string): boolean {
	if (Buffer.byteLength(svg) > vectorizationLimits.outputBytes) return false;
	let count = 0;
	let depth = 0;
	const parser = new SaxesParser({ xmlns: true });
	const reject = () => {
		throw new Error("vectorization_invalid_svg");
	};
	parser.on("doctype", reject);
	parser.on("processinginstruction", reject);
	parser.on("error", reject);
	parser.on("opentag", (tag) => {
		if (
			++count > 10_000 ||
			++depth > 64 ||
			tag.uri !== svgNamespace ||
			!elements.has(tag.local) ||
			(count === 1 && tag.local !== "svg")
		)
			reject();
		for (const { local, uri, value } of Object.values(tag.attributes)) {
			if (
				/^on/i.test(local) ||
				local === "base" ||
				(uri && !attributeNamespaces.has(uri))
			)
				reject();
			if (
				uri === xmlns &&
				value !== svgNamespace &&
				!attributeNamespaces.has(value)
			)
				reject();
			if (local === "href" && !/^#[A-Za-z_][\w:.-]*$/.test(value)) reject();
			const css = value
				.replace(/\/\*[\s\S]*?\*\//g, "")
				.replace(/url\(\s*(['"]?)#[A-Za-z_][\w:.-]*\1\s*\)/gi, "");
			if (/url\s*\(|expression\s*\(|@|\\/i.test(css)) reject();
		}
	});
	parser.on("closetag", () => {
		depth--;
	});
	try {
		parser.write(svg).close();
		return count > 1 && depth === 0;
	} catch {
		return false;
	}
}

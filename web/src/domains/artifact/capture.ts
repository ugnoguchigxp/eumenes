import { attachmentLimits as limits } from "../../../../api/domains/conversation/contracts";

// Only computed visual properties and geometric SVG attributes cross into the detached
// document. Source URLs, event handlers and secret values never enter the image document.
const properties =
	`display position inset z-index box-sizing width height min-width min-height max-width max-height
margin padding border-top border-bottom border-left border-right border-radius outline box-shadow
overflow-x overflow-y aspect-ratio float white-space word-break overflow-wrap text-overflow vertical-align
object-fit object-position text-indent tab-size border-collapse border-spacing table-layout writing-mode
align-content align-items align-self justify-content justify-items justify-self flex flex-direction flex-wrap
order gap grid-template-rows grid-template-columns grid-auto-flow grid-column grid-row
background-color background-image background-position background-size background-repeat
background-clip opacity visibility color color-scheme font-family font-weight font-size font-style line-height
letter-spacing text-align text-decoration text-transform text-shadow -webkit-text-stroke direction
list-style-type transform transform-origin translate rotate scale appearance
fill fill-rule fill-opacity stroke-opacity stroke stroke-linecap stroke-linejoin stroke-width stroke-dasharray stroke-dashoffset`.split(
		/\s+/,
	);
const geometry = [
	"viewBox",
	"preserveAspectRatio",
	"d",
	"x",
	"y",
	"x1",
	"x2",
	"y1",
	"y2",
	"cx",
	"cy",
	"r",
	"rx",
	"ry",
	"points",
	"textLength",
	"dx",
	"dy",
	"text-anchor",
	"dominant-baseline",
	"gradientUnits",
	"gradientTransform",
	"offset",
	"stop-color",
	"stop-opacity",
];
const privateControls =
	'input:is([type="password" i],[type="file" i],[autocomplete~="one-time-code" i],[autocomplete~="current-password" i],[autocomplete~="new-password" i]),[data-capture-private]';
const svgNS = "http://www.w3.org/2000/svg";
const unavailable = () => new Error("artifact_capture_unavailable");

function paint(element: Element, style: CSSStyleDeclaration) {
	const values: string[] = [];
	for (const property of properties) {
		const value = style.getPropertyValue(property);
		if (!value) continue;
		if (
			/url\(|image-set\(/i.test(value) &&
			!/^url\("#[a-zA-Z0-9_:-]+"\)$/.test(value)
		)
			continue;
		values.push(`${property}:${value}`);
	}
	element.setAttribute("style", values.join(";"));
}

/** Materialize decorative CSS such as legal-move dots on a game board. */
function decoration(el: Element, pseudo: string, target: Element) {
	const style = el.ownerDocument.defaultView!.getComputedStyle(el, pseudo);
	if (
		style.content === "none" ||
		style.content === "normal" ||
		style.display === "none"
	)
		return;
	const span = target.ownerDocument.createElement("span");
	if (style.content.startsWith('"'))
		span.textContent = style.content.slice(1, -1);
	paint(span, style);
	target.append(span);
}

/** Read the already displayed pixels. Never fetch media a second time or start any device. */
function mediaFrame(
	el: HTMLImageElement | HTMLCanvasElement | HTMLVideoElement,
) {
	const width =
		"videoWidth" in el
			? el.videoWidth
			: "naturalWidth" in el
				? el.naturalWidth
				: el.width;
	const height =
		"videoHeight" in el
			? el.videoHeight
			: "naturalHeight" in el
				? el.naturalHeight
				: el.height;
	if (!width || !height || !el.clientWidth || !el.clientHeight) return;
	const scale = Math.min(
		1,
		Math.max(el.clientWidth / width, el.clientHeight / height),
		limits.maxDimension / Math.max(width, height),
		Math.sqrt(limits.maxPixels / (width * height)),
	);
	const canvas = document.createElement("canvas");
	canvas.width = Math.max(1, Math.round(width * scale));
	canvas.height = Math.max(1, Math.round(height * scale));
	const ctx = canvas.getContext("2d");
	if (!ctx) throw unavailable();
	// The GL viewer redraws on demand. Read it in the very same task.
	if (el.localName === "canvas")
		el.dispatchEvent(new Event("eumenes:artifact-capture"));
	try {
		ctx.drawImage(el, 0, 0, canvas.width, canvas.height);
		return canvas.toDataURL("image/webp", 0.96);
	} catch (e) {
		if (
			e instanceof DOMException &&
			(e.name === "SecurityError" || e.name === "InvalidStateError")
		)
			return;
		throw e;
	}
}

/** The cloned document has no scroll position. Move the content within its existing clipping box. */
function offsetContent(el: Element, node: Element) {
	if (!el.scrollTop && !el.scrollLeft) return;
	for (const child of node.children) {
		const style = (child as HTMLElement).style;
		const transform = style.transform;
		style.transform = `translate(${-el.scrollLeft}px, ${-el.scrollTop}px) ${transform === "none" ? "" : transform}`;
	}
}

function panelMarkup(panel: HTMLElement) {
	const doc = document.implementation.createHTMLDocument();
	function box(style: CSSStyleDeclaration, message?: string) {
		const node = doc.createElement("div");
		paint(node, style);
		node.style.overflow = "hidden";
		if (message) {
			node.style.background = "#e4e7ec";
			node.style.color = "#475467";
			node.textContent = message;
		}
		return node;
	}
	function copy(el: Element): Element | null {
		const tag = el.localName;
		if (
			el.matches(
				"script,style,link,template,noscript,meta,base,head,source,track,input[type=hidden]",
			)
		)
			return null;
		const style = el.ownerDocument.defaultView!.getComputedStyle(el);
		if (style.display === "none") return null;
		if (el.matches(privateControls)) return box(style, "••••");
		if (tag === "iframe") {
			// contentDocument is null for a cross-origin or sandboxed frame.
			const frame = (el as HTMLIFrameElement).contentDocument;
			if (!frame?.body) return box(style, "埋め込み画面は非表示");
			const node = box(style);
			const root = copy(frame.documentElement);
			if (root) node.append(root);
			return node;
		}
		if (el.matches("embed,object")) return box(style, "埋め込み画面は非表示");
		if (el.matches("img,canvas,video")) {
			const frame = mediaFrame(
				el as HTMLImageElement | HTMLCanvasElement | HTMLVideoElement,
			);
			if (!frame) return box(style, "画像は非表示");
			const image = doc.createElement("img");
			paint(image, style);
			image.src = frame;
			return image;
		}
		if (tag === "textarea" || tag === "select") {
			const node = box(style);
			const text = doc.createElement("div");
			text.textContent =
				tag === "textarea"
					? (el as HTMLTextAreaElement).value
					: Array.from(
							(el as HTMLSelectElement).selectedOptions,
							(option) => option.label,
						).join(" ");
			node.append(text);
			offsetContent(el, node);
			return node;
		}
		const node =
			tag.includes("-") || el.matches("html,body,audio")
				? doc.createElement("div")
				: doc.createElementNS(el.namespaceURI, tag);
		paint(node, style);
		if (el.namespaceURI === svgNS) {
			for (const name of geometry) {
				const value = el.getAttribute(name);
				if (value !== null) node.setAttribute(name, value);
			}
			if (el.id && el.closest("defs")) node.id = el.id;
			const href = el.getAttribute("href") ?? el.getAttribute("xlink:href");
			if (tag === "use" && href?.startsWith("#"))
				node.setAttribute("href", href);
		}
		if (tag === "input") {
			const input = el as HTMLInputElement;
			node.setAttribute("type", input.type);
			if (input.checked) node.setAttribute("checked", "");
			if (input.type !== "image") node.setAttribute("value", input.value);
			return node;
		}
		decoration(el, "::before", node);
		for (const child of (el.shadowRoot ?? el).childNodes) {
			if (child.nodeType === Node.TEXT_NODE) {
				if (
					el !== panel &&
					(el.scrollTop || el.scrollLeft) &&
					child.textContent?.trim()
				) {
					const text = doc.createElement("span");
					text.style.display = "inline-block";
					text.textContent = child.textContent;
					node.append(text);
				} else node.append(child.textContent ?? "");
			} else if (child.nodeType === Node.ELEMENT_NODE) {
				const nested = copy(child as Element);
				if (nested) node.append(nested);
			}
		}
		decoration(el, "::after", node);
		if (el !== panel) offsetContent(el, node);
		return node;
	}
	const root = copy(panel) as HTMLElement | null;
	if (!root || !root.childElementCount) throw unavailable();
	root.style.margin = "0";
	root.style.overflow = "visible";
	return new XMLSerializer().serializeToString(root);
}

function canCapturePanel(panel: HTMLElement) {
	return (
		panel.isConnected &&
		!panel.closest("[hidden],[inert]") &&
		!document.querySelector(
			'dialog[open],[role="dialog"][data-state="open"],[role="alertdialog"][data-state="open"]',
		) &&
		panel.checkVisibility({ opacityProperty: true, visibilityProperty: true })
	);
}

export async function capturePanel(panel: HTMLElement, signal: AbortSignal) {
	signal.throwIfAborted();
	if (!canCapturePanel(panel)) throw unavailable();
	const rect = panel.getBoundingClientRect();
	const width = Math.round(rect.width),
		height = Math.round(rect.height);
	if (
		!width ||
		!height ||
		Math.max(width, height) > limits.maxDimension ||
		width * height > limits.maxPixels ||
		Math.max(width / height, height / width) > limits.maxAspect
	)
		throw new Error("image_dimensions_exceeded");
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><foreignObject x="${-panel.scrollLeft}" y="${-panel.scrollTop}" width="${panel.scrollWidth}" height="${panel.scrollHeight}">${panelMarkup(panel)}</foreignObject></svg>`;
	const image = new Image();
	image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
	const canvas = document.createElement("canvas");
	canvas.width = width;
	canvas.height = height;
	const ctx = canvas.getContext("2d");
	if (!ctx) throw unavailable();
	ctx.fillStyle = getComputedStyle(
		panel.parentElement ?? panel,
	).backgroundColor;
	ctx.fillRect(0, 0, width, height);
	await image.decode();
	signal.throwIfAborted();
	ctx.drawImage(image, 0, 0);
	const blob = await new Promise<Blob | null>((resolve) =>
		canvas.toBlob(resolve, "image/webp", 0.9),
	);
	signal.throwIfAborted();
	if (!blob?.size || blob.type !== "image/webp") throw unavailable();
	if (blob.size > limits.maxBytes) throw new Error("image_too_large");
	return blob;
}

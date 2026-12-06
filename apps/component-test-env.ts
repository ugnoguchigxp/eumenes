import { expect } from "vitest";

/**
 * The test environment the apps' component tests need under the workspace's vitest (the design-system package's
 * setup is not loaded there): the subset of jest-dom assertions they use, and a ResizeObserver jsdom lacks.
 */
if (typeof globalThis.ResizeObserver === "undefined")
	globalThis.ResizeObserver = class {
		observe() {}
		unobserve() {}
		disconnect() {}
	};
type Received = Element | null | undefined;
const describe = (el: Received) =>
	el ? `<${el.tagName.toLowerCase()}>` : String(el);

expect.extend({
	toBeInTheDocument(received: Received) {
		const pass = !!received && received.ownerDocument.contains(received);
		return {
			pass,
			message: () =>
				`expected ${describe(received)} ${pass ? "not " : ""}to be in the document`,
		};
	},
	toHaveTextContent(received: Received, expected: string | RegExp) {
		const text = (received?.textContent ?? "").replace(/\s+/g, " ");
		const pass =
			typeof expected === "string"
				? text.includes(expected)
				: expected.test(text);
		return {
			pass,
			message: () =>
				`expected "${text}" ${pass ? "not " : ""}to contain ${String(expected)}`,
		};
	},
	toHaveAttribute(received: Received, name: string, value?: string) {
		const actual = received?.getAttribute(name) ?? null;
		const pass = value === undefined ? actual !== null : actual === value;
		return {
			pass,
			message: () =>
				`expected ${describe(received)} ${pass ? "not " : ""}to have ${name}${value === undefined ? "" : `="${value}"`} (got ${actual})`,
		};
	},
	toBeDisabled(received: Received) {
		const pass =
			!!received && (received as HTMLButtonElement).disabled === true;
		return {
			pass,
			message: () =>
				`expected ${describe(received)} ${pass ? "not " : ""}to be disabled`,
		};
	},
	toBeChecked(received: Received) {
		const pass =
			!!received &&
			((received as HTMLInputElement).checked === true ||
				received.getAttribute("aria-checked") === "true");
		return {
			pass,
			message: () =>
				`expected ${describe(received)} ${pass ? "not " : ""}to be checked`,
		};
	},
});

declare module "vitest" {
	interface Assertion<T> {
		toBeInTheDocument(): T;
		toHaveTextContent(expected: string | RegExp): T;
		toHaveAttribute(name: string, value?: string): T;
		toBeDisabled(): T;
		toBeChecked(): T;
	}
}

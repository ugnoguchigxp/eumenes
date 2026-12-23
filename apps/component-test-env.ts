import { expect } from "bun:test";

/**
 * The test environment the apps' component tests need beside the Web's (the design-system package's setup is
 * not loaded there): the subset of jest-dom assertions they use, and a ResizeObserver jsdom lacks.
 */
if (typeof globalThis.ResizeObserver === "undefined")
	globalThis.ResizeObserver = class {
		observe() {}
		unobserve() {}
		disconnect() {}
	};
type Received = Element | null | undefined;
const element = (received: unknown) => received as Received;
const describe = (el: Received) =>
	el ? `<${el.tagName.toLowerCase()}>` : String(el);

expect.extend({
	toBeInTheDocument(actual) {
		const received = element(actual);
		const pass = !!received && received.ownerDocument.contains(received);
		return {
			pass,
			message: () =>
				`expected ${describe(received)} ${pass ? "not " : ""}to be in the document`,
		};
	},
	toHaveTextContent(actual, expected: string | RegExp) {
		const text = (element(actual)?.textContent ?? "").replace(/\s+/g, " ");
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
	toHaveAttribute(actual, name: string, value?: string) {
		const received = element(actual);
		const found = received?.getAttribute(name) ?? null;
		const pass = value === undefined ? found !== null : found === value;
		return {
			pass,
			message: () =>
				`expected ${describe(received)} ${pass ? "not " : ""}to have ${name}${value === undefined ? "" : `="${value}"`} (got ${found})`,
		};
	},
	toBeDisabled(actual) {
		const received = element(actual);
		const pass =
			!!received && (received as HTMLButtonElement).disabled === true;
		return {
			pass,
			message: () =>
				`expected ${describe(received)} ${pass ? "not " : ""}to be disabled`,
		};
	},
	toBeChecked(actual) {
		const received = element(actual);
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

declare module "bun:test" {
	// The name and its parameter must match Bun's own declaration to be merged with it.
	// eslint-disable-next-line @typescript-eslint/no-unused-vars
	interface Matchers<T> {
		toBeInTheDocument(): void;
		toHaveTextContent(expected: string | RegExp): void;
		toHaveAttribute(name: string, value?: string): void;
		toBeDisabled(): void;
		toBeChecked(): void;
	}
}

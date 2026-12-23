/// <reference types="bun" />
import type { TestingLibraryMatchers } from "@testing-library/jest-dom/matchers";

// What setupTests.ts adds to `expect`. Only the tests see this file: the build reads tsconfig.build.json.
declare module "bun:test" {
	interface Matchers<T> extends TestingLibraryMatchers<unknown, T> {}
	interface AsymmetricMatchers extends TestingLibraryMatchers<
		unknown,
		unknown
	> {}
}

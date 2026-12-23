import { expect, setDefaultTimeout, test } from "bun:test";
import {
	allSourceFiles,
	checkSource,
	checkTiers,
	unusedDependencies,
} from "./boundaries";
import { closure, dependsOf } from "./domains";

// One runs the whole unused-dependency check, which takes over five seconds.
setDefaultTimeout(30_000);

const check = (name: string, spec: string) =>
	checkSource(name, `import { x } from "${spec}";`);

test("application may use a domain public entry and contracts only", () => {
	expect(check("api/application/a.ts", "../domains/coding")).toEqual([]);
	expect(check("api/application/a.ts", "../domains/coding/index")).toEqual([]);
	expect(check("api/application/a.ts", "../domains/coding/contracts")).toEqual(
		[],
	);
	expect(
		check("api/application/a.ts", "../domains/coding/contracts/index"),
	).toEqual([]);
	expect(check("api/application/a.ts", "../domains/coding/adapters")).toEqual([
		"api/application/a.ts: application must use coding public entry (../domains/coding/adapters)",
	]);
	expect(
		check("api/application/a.ts", "../domains/coding/service"),
	).toHaveLength(1);
	expect(check("api/application/a.ts", "../infrastructure/sqlite")).toEqual([]);
});

test("application tests and fixtures may also use domain test helpers", () => {
	for (const name of [
		"api/application/a.test.ts",
		"api/application/a.fixture.ts",
	])
		expect(check(name, "../domains/coding/test/harness")).toEqual([]);
	expect(
		check("api/application/a.test.ts", "../domains/coding/service"),
	).toHaveLength(1);
	expect(
		check("api/application/a.ts", "../domains/coding/test/h"),
	).toHaveLength(1);
});

test("infrastructure must not import domains or application", () => {
	const message = (spec: string) =>
		`api/infrastructure/a.ts: infrastructure must not import domains/application (${spec})`;
	expect(check("api/infrastructure/a.ts", "../domains/coding")).toEqual([
		message("../domains/coding"),
	]);
	expect(check("api/infrastructure/a.ts", "../application/app")).toEqual([
		message("../application/app"),
	]);
	expect(check("api/infrastructure/sqlite/a.ts", "../logger")).toEqual([]);
	expect(check("api/infrastructure/sqlite/a.ts", "./b")).toEqual([]);
});

test("path aliases are forbidden but npm packages pass", () => {
	for (const spec of ["@/x", "~/x", "api/x", "web/x"])
		expect(check("api/application/a.ts", spec)).toEqual([
			`api/application/a.ts: boundary_alias_forbidden (${spec})`,
		]);
	for (const spec of ["zod", "node:path", "@hono/zod-validator", "bun:test"])
		expect(check("api/application/a.ts", spec)).toEqual([]);
});

test("domain dependencies are checked per layer", () => {
	// conversation -> avatar is a web-only edge.
	expect(dependsOf("conversation", "api")).not.toContain("avatar");
	expect(dependsOf("conversation", "web")).toContain("avatar");
	expect(closure("conversation", "api")).not.toContain("avatar");
	expect(closure("conversation", "test")).toContain("avatar");
	expect(check("web/src/domains/conversation/a.ts", "../avatar")).toEqual([]);
	expect(check("web/src/domains/audio/a.ts", "../avatar")).toEqual([
		"web/src/domains/audio/a.ts: forbidden dependency audio -> avatar",
	]);
	// world -> memory is test-only.
	expect(check("api/domains/world/service/a.ts", "../../memory")).toContain(
		"api/domains/world/service/a.ts: forbidden dependency world -> memory",
	);
	expect(check("api/domains/world/test/a.ts", "../../memory")).toEqual([]);
});

test("unused dependency detection", () => {
	// With no files every declared edge is unused.
	expect(unusedDependencies([])).toContain(
		"unused dependency task-reports -> tasks (api)",
	);
	expect(unusedDependencies(allSourceFiles())).toEqual([]);
});

test("web and client reach world only through contracts/view", () => {
	for (const name of ["web/src/domains/world/p.ts", "client/world.ts"]) {
		const up = name.startsWith("web") ? "../../../../api" : "../api";
		expect(check(name, `${up}/domains/world/contracts/view`)).toEqual([]);
		expect(check(name, `${up}/domains/world/contracts`)).toHaveLength(1);
		expect(check(name, `${up}/domains/world/contracts/index`)).toHaveLength(1);
		expect(check(name, `${up}/domains/world/contracts/host`)).toHaveLength(1);
	}
	expect(
		check(
			"web/src/domains/world/p.ts",
			"../../../../api/domains/conversation/contracts",
		),
	).toEqual([]);
});

test("declared dependencies point to a strictly lower tier", () => {
	expect(checkTiers()).toEqual([]);
	const depends = (api: string[]) => ({ api, web: [], test: [] });
	expect(
		checkTiers({
			low: { tier: 0, depends: depends(["high"]) },
			high: { tier: 1, depends: depends([]) },
		}),
	).toEqual([
		"tier violation low (tier 0) -> high (tier 1) (api): dependencies must point to a lower tier",
	]);
	expect(
		checkTiers({
			a: { tier: 1, depends: depends(["b"]) },
			b: { tier: 1, depends: depends([]) },
		}),
	).toHaveLength(1);
});

test("the host reaches the apps only through their registries, and an app reaches no other app", () => {
	expect(check("api/application/a.ts", "../../apps/server")).toEqual([]);
	expect(check("packages/artifact-ui/src/a.ts", "../../../apps/views")).toEqual(
		[],
	);
	expect(
		check(
			"api/application/a.ts",
			"../../apps/othello/application/othello-adapter",
		),
	).toEqual([
		"api/application/a.ts: the host may import apps only through apps/server, apps/schemas, apps/views, apps/web (../../apps/othello/application/othello-adapter)",
	]);
	// Each registry serves one host layer: the server's never reaches the Web or a domain.
	expect(check("web/src/a.ts", "../../apps/server")).toEqual([
		"web/src/a.ts: apps/server is for api/application, scripts only (../../apps/server)",
	]);
	expect(check("api/domains/memory/a.ts", "../../../apps/server")).toEqual([
		"api/domains/memory/a.ts: apps/server is for api/application, scripts only (../../../apps/server)",
	]);
	expect(
		check("packages/design-system/src/a.ts", "../../../apps/views"),
	).toEqual([
		"packages/design-system/src/a.ts: apps/views is for packages/artifact-ui/src only (../../../apps/views)",
	]);
	// Inside an app the server parts and the screen parts stay apart.
	expect(
		check("apps/othello/domain/a.ts", "../components/OthelloBoard"),
	).toEqual([
		"apps/othello/domain/a.ts: app domain must not import its components (../components/OthelloBoard)",
	]);
	expect(
		check("apps/othello/web/a.ts", "../application/othello-adapter"),
	).toEqual([
		"apps/othello/web/a.ts: app web must not import its application (../application/othello-adapter)",
	]);
	expect(check("apps/othello/web/a.ts", "../components/OthelloBoard")).toEqual(
		[],
	);
	expect(check("apps/othello/application/a.ts", "../domain")).toEqual([]);
	// Components use the host only through package entries.
	expect(
		check("apps/othello/components/X/a.tsx", "../../../../web/src/queryKeys"),
	).toEqual([
		"apps/othello/components/X/a.tsx: app components must use the host through package entries (../../../../web/src/queryKeys)",
	]);
	expect(check("apps/othello/components/X/a.tsx", "../../web/view")).toEqual([
		"apps/othello/components/X/a.tsx: app components must not import its web (../../web/view)",
	]);
	expect(check("apps/othello/application/a.ts", "../../contracts")).toEqual([]);
	expect(check("apps/othello/application/a.ts", "../domain")).toEqual([]);
	expect(
		check(
			"apps/drop-duel/application/a.ts",
			"../../othello/application/othello-adapter",
		),
	).toEqual([
		"apps/drop-duel/application/a.ts: app drop-duel must not import app othello (../../othello/application/othello-adapter)",
	]);
	// An app's application uses the host's domains like the host's application does.
	expect(
		check(
			"apps/othello/application/a.ts",
			"../../../api/domains/coding/service",
		),
	).toEqual([
		"apps/othello/application/a.ts: application must use coding public entry (../../../api/domains/coding/service)",
	]);
	// An app's screen code is Web code: the API only through contracts.
	expect(
		check("apps/othello/web/a.ts", "../../../api/domains/coding/service"),
	).toContain(
		"apps/othello/web/a.ts: web import ../../../api/domains/coding/service must use api/domains/<domain>/contracts",
	);
});

test("the backdrops' package is read by its name, only where it is declared, and reads nothing outside itself", () => {
	const entry = "@eumenes/backdrops/themes/space";
	expect(check("web/src/domains/avatar/a.ts", entry)).toEqual([]);
	expect(check("web/src/domains/settings/a.ts", entry)).toEqual([
		"web/src/domains/settings/a.ts: forbidden dependency settings -> backdrops",
	]);
	expect(
		check(
			"web/src/domains/avatar/a.ts",
			"../../../../packages/backdrops/src/themes/space/voyage",
		),
	).toContain(
		"web/src/domains/avatar/a.ts: import ../../../../packages/backdrops/src/themes/space/voyage must use an entry of @eumenes/backdrops",
	);
	for (const name of ["cli/a.ts", "client/a.ts", "api/application/a.ts"])
		expect(check(name, entry)).toEqual([
			`${name}: only a domain may read ${entry}`,
		]);
	const testing = "@eumenes/backdrops/testing";
	expect(check("web/src/domains/avatar/a.ts", testing)).toEqual([
		`web/src/domains/avatar/a.ts: ${testing} is for tests only`,
	]);
	expect(check("web/src/domains/avatar/test/a.test.ts", testing)).toEqual([]);
	const own = "packages/backdrops/src/themes/space/a.ts";
	expect(check(own, "../../parts/pixels")).toEqual([]);
	expect(
		check(own, "../../../../../web/src/components/domains/glb-scene"),
	).toHaveLength(1);
});

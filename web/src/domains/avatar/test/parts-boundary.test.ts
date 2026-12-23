import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { expect, test } from "vitest";

/**
 * The parts are what every theme may be put together from (docs/avatar-parts.md). They know nothing
 * of the themes, a theme knows nothing of the others, and what works a shape out needs neither
 * three.js nor a page.
 */
const root = resolve(import.meta.dirname, "..");
const themes = [
	"ai-lab",
	"flight",
	"snow-globe",
	"space",
	"submarine",
	"train",
	"walk",
];
const parts = [
	"birds",
	"buildings",
	"climate",
	"clouds",
	"corrosion",
	"craft",
	"creatures",
	"dunes",
	"grass",
	"mountains",
	"paths",
	"rocks",
	"shoal",
	"sky",
	"trees",
	"waters",
	"weather",
	// Files at the top that every part and theme may use.
	"backdrop-gl.ts",
	"colour.ts",
	"compile-ahead.ts",
	"making.ts",
	"noise.ts",
	"picture-stack.ts",
	"pixels.ts",
	"post.ts",
	"sun-shadows.ts",
	"value-noise.ts",
	"vector.ts",
];
/** The parts' files that draw with three.js. All others work without it. */
const drawing = [
	"birds/load.ts",
	"birds/three.ts",
	"buildings/three.ts",
	"climate/three.ts",
	"clouds/sky.ts",
	"compile-ahead.ts",
	"corrosion/three.ts",
	"craft/colony.ts",
	"craft/cruiser.ts",
	"craft/gate.ts",
	"craft/haulers.ts",
	"craft/kit.ts",
	"craft/parts.ts",
	"craft/pictures.ts",
	"craft/ships.ts",
	"craft/station.ts",
	"craft/swarm.ts",
	"creatures/load.ts",
	"creatures/poses.ts",
	"dunes/three.ts",
	"grass/atlas.ts",
	"grass/mat.ts",
	"grass/three.ts",
	"grass/uniforms.ts",
	"mountains/three.ts",
	"paths/three.ts",
	"post.ts",
	"rocks/three.ts",
	"shoal/three.ts",
	"sky/half.ts",
	"sky/three.ts",
	"sun-shadows.ts",
	"trees/bark.ts",
	"trees/impostor.ts",
	"trees/kit.ts",
	"trees/sprays.ts",
	"waters/three.ts",
	"weather/glass-drops.ts",
	"weather/precipitation.ts",
	"weather/three.ts",
];
/** Still to be undone (spec/avatar-scenery-parts-2026-12-22.md): take a line out when it is. */
const pending = [
	"ai-lab/performance.ts -> walk/walker",
	"walk/index.ts -> glb/gait",
];

const files = readdirSync(root, { recursive: true, encoding: "utf8" }).filter(
	(path) => path.endsWith(".ts") && !path.startsWith("test/"),
);
const home = (path: string) => path.split("/")[0]!;
/** What a file imports: other files as paths from the avatar's folder, packages by name. */
function imports(path: string) {
	const source = readFileSync(join(root, path), "utf8");
	return [
		...source.matchAll(/(?:\bfrom|\bimport)\s*\(?\s*"([^"]+)"/g),
		...source.matchAll(/new URL\(\s*"([^"]+\.ts)"/g),
	].map(([, name]) =>
		name!.startsWith(".")
			? relative(root, resolve(root, dirname(path), name!))
			: name!,
	);
}
const within = (path: string, homes: readonly string[]) =>
	homes.includes(home(path)) || homes.includes(`${path}.ts`);

test("every folder is a part, a theme, or the figure's own", () => {
	const known = [...parts, ...themes, "contracts", "glb", "ribbons"];
	const figure = ["bridge.ts", "framing.ts", "index.ts", "view.ts"];
	expect(
		[...new Set(files.map(home))].filter(
			(name) => !known.includes(name) && !figure.includes(name),
		),
	).toEqual([]);
});

test("parts import only parts, and no theme imports another", () => {
	const found = files
		.filter((path) => within(path, [...parts, ...themes]))
		.flatMap((path) =>
			imports(path)
				.filter((to) =>
					parts.includes(home(path))
						? !within(to, parts) && !/^three\b/.test(to)
						: within(to, [...themes, "glb"]) && home(to) !== home(path),
				)
				.map((to) => `${path} -> ${to}`),
		);
	expect(found.sort()).toEqual(pending);
});

test("only the parts' drawing files need three.js", () => {
	const found = files.filter(
		(path) =>
			parts.includes(home(path)) &&
			imports(path).some((name) => /^three\b/.test(name)),
	);
	expect(found.sort()).toEqual(drawing);
});

test("what the parts work out does not hang on chance or on the hour", () => {
	const found = files.filter(
		(path) =>
			parts.includes(home(path)) &&
			!drawing.includes(path) &&
			/Math\.random|Date\.now|performance\.now/.test(
				readFileSync(join(root, path), "utf8"),
			),
	);
	expect(found).toEqual([]);
});

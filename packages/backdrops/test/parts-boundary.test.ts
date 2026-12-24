import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { expect, test } from "bun:test";
import manifest from "../package.json";

/**
 * The parts are what every theme may be put together from (docs/avatar-parts.md of Eumenes). They
 * know nothing of the themes, a theme knows nothing of the others, and what works a shape out needs
 * neither three.js nor a page. The whole package knows nothing of what is drawn before it.
 */
const root = resolve(import.meta.dirname, "..");
const src = join(root, "src");
/** The parts' files that draw with three.js. All others work without it. */
const drawing = [
	"birds/load.ts",
	"birds/three.ts",
	"buildings/three.ts",
	"climate/noise-map.ts",
	"climate/three.ts",
	"clouds/sky.ts",
	"compile-ahead.ts",
	"corrosion/three.ts",
	"craft/colony.ts",
	"craft/cruiser.ts",
	"craft/gate.ts",
	"craft/haulers.ts",
	"craft/kit.ts",
	"craft/load.ts",
	"craft/moorings.ts",
	"craft/parts.ts",
	"craft/pictures.ts",
	"craft/ships.ts",
	"craft/station.ts",
	"craft/swarm.ts",
	"craft/three.ts",
	"crags/three.ts",
	"creatures/load.ts",
	"creatures/poses.ts",
	"dunes/three.ts",
	"grass/atlas.ts",
	"grass/mat.ts",
	"grass/three.ts",
	"grass/uniforms.ts",
	"hangar/floors.ts",
	"hangar/load.ts",
	"hangar/space.ts",
	"hangar/three.ts",
	"megacity/company.ts",
	"megacity/feet.ts",
	"megacity/load.ts",
	"megacity/morph.ts",
	"megacity/props.ts",
	"megacity/steam.ts",
	"megacity/strip.ts",
	"megacity/three.ts",
	"megacity/town.ts",
	"mist/three.ts",
	"mountains/three.ts",
	"paths/three.ts",
	"post.ts",
	"ringtown/bubbles.ts",
	"ringtown/buoy.ts",
	"ringtown/fishes-three.ts",
	"ringtown/gathered.ts",
	"ringtown/grove.ts",
	"ringtown/outside-three.ts",
	"ringtown/ponds.ts",
	"ringtown/sprinkle.ts",
	"ringtown/three.ts",
	"ringtown/turf.ts",
	"rocks/three.ts",
	"shoal/three.ts",
	"sky/half.ts",
	"sky/three.ts",
	"steamtown/airship.ts",
	"steamtown/orbs.ts",
	"steamtown/three.ts",
	"streams/three.ts",
	"sun-shadows.ts",
	"trees/bark.ts",
	"trees/close.ts",
	"trees/impostor.ts",
	"trees/kit.ts",
	"trees/shed-three.ts",
	"trees/sprays.ts",
	"undergrowth/atlas.ts",
	"undergrowth/three.ts",
	"vision/blocks-three.ts",
	"vision/boards.ts",
	"vision/fire-three.ts",
	"vision/manga-three.ts",
	"vision/three.ts",
	"waters/open.ts",
	"waters/three.ts",
	"weather/glass-drops.ts",
	"weather/precipitation.ts",
	"weather/three.ts",
	"woodland/canopy.ts",
	"woodland/shafts.ts",
	"works/three.ts",
];

const files = readdirSync(src, { recursive: true, encoding: "utf8" }).filter(
	(path) => path.endsWith(".ts"),
);
/** The part or the theme a file belongs to; a file right among the parts belongs to all of them. */
const home = (path: string) => path.split("/").slice(0, 2).join("/");
const isPart = (path: string) => path.startsWith("parts/");
/** What a file imports: other files as paths from src, packages by name. */
function imports(path: string) {
	const source = readFileSync(join(src, path), "utf8");
	return [
		...source.matchAll(/(?:\bfrom|\bimport)\s*\(?\s*"([^"]+)"/g),
		...source.matchAll(/new URL\(\s*"([^"]+\.ts)"/g),
	].map(([, name]) =>
		name!.startsWith(".")
			? relative(src, resolve(src, dirname(path), name!))
			: name!,
	);
}
const isThree = (name: string) => /^three(\/|$)/.test(name);

test("there are parts and themes, and what a test may ask for", () => {
	expect(readdirSync(src).sort()).toEqual(["parts", "testing.ts", "themes"]);
});

test("a part reads only parts, a theme only itself and parts, and nothing but three.js from outside", () => {
	const found = files
		.filter((path) => path !== "testing.ts")
		.flatMap((path) =>
			imports(path)
				.filter(
					(to) =>
						!isThree(to) &&
						!isPart(to) &&
						(isPart(path) || home(to) !== home(path)),
				)
				.map((to) => `${path} -> ${to}`),
		);
	expect(found).toEqual([]);
	expect(files.filter((path) => imports(path).includes("testing"))).toEqual([]);
});

test("its tests and its own pages stay within the package, and name every package they need", () => {
	const named = Object.keys(manifest.devDependencies);
	const found = ["test", "browser", "scripts"].flatMap((folder) =>
		readdirSync(join(root, folder), { recursive: true, encoding: "utf8" })
			.filter((path) => path.endsWith(".ts"))
			.flatMap((path) =>
				[
					...readFileSync(join(root, folder, path), "utf8").matchAll(
						/\b(?:from|import|mock)\s*\(?\s*"([^"]+)"/g,
					),
				]
					.map(([, to]) => to!)
					.filter((to) =>
						to.startsWith(".")
							? relative(
									root,
									resolve(root, folder, dirname(path), to),
								).startsWith("..")
							: !/^(node|bun):/.test(to) &&
								!named.some((name) => to === name || to.startsWith(`${name}/`)),
					)
					.map((to) => `${folder}/${path} -> ${to}`),
			),
	);
	expect(found).toEqual([]);
});

test("every entry the package names is there", () => {
	const themes = readdirSync(join(src, "themes"));
	const entries = Object.values(manifest.exports).flatMap((path) =>
		path.includes("*") ? themes.map((name) => path.replace("*", name)) : [path],
	);
	expect(entries.filter((path) => !existsSync(join(root, path)))).toEqual([]);
});

test("only the parts' drawing files need three.js", () => {
	const found = files.filter(
		(path) => isPart(path) && imports(path).some(isThree),
	);
	expect(found.sort()).toEqual(drawing.map((path) => `parts/${path}`));
});

test("what the parts work out does not hang on chance or on the hour", () => {
	const found = files.filter(
		(path) =>
			isPart(path) &&
			!drawing.includes(path.slice("parts/".length)) &&
			/Math\.random|Date\.now|performance\.now/.test(
				readFileSync(join(src, path), "utf8"),
			),
	);
	expect(found).toEqual([]);
});

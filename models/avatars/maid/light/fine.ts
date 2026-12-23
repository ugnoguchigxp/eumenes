// Apply the finer WEB export grid only for this invocation of glb:pack.
// Preserve the gold bezels' near-collinear cap vertices at source precision.
import { plugin } from "bun";
plugin({
	name: "maid-precision",
	setup(build) {
		build.onLoad({ filter: /\/tools\/glb\/pack\.ts$/ }, async ({ path }) => {
			const s = await Bun.file(path).text();
			const grid = "/ 2 ** 18 : 0;";
			const add = "positions.add(values);";
			if ([grid, add].some((key) => s.split(key).length !== 2)) {
				throw Error(
					"Check the position grid in tools/glb/pack.ts before exporting.",
				);
			}
			const contents = s
				.replace(grid, "/ 2 ** 23 : 0;")
				.replace(
					add,
					'if (primitive.getMaterial()?.getName() !== "Gold • vermeil") positions.add(values);',
				);
			return { contents, loader: "ts" };
		});
	},
});

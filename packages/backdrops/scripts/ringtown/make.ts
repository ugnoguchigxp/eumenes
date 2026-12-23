/**
 * The space station's props: builds them in Blender, packs them and checks the files (../props.ts).
 *   bun packages/backdrops/scripts/ringtown/make.ts [name...] [--work <directory>]
 */
import { makeProps } from "../props";
import { MOST, specs } from "./specs";

await makeProps("ringtown", specs, MOST);

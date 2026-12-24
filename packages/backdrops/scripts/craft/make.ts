/**
 * The rocks of the voyage through space: builds them in Blender, packs them and checks the files
 * (../props.ts).
 *   bun packages/backdrops/scripts/craft/make.ts [name...] [--work <directory>]
 */
import { makeProps } from "../props";
import { MOST, specs } from "./specs";

await makeProps("craft", specs, MOST);

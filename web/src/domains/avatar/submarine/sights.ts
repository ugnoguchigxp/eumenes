import { encrust } from "./growth/encrust";
import { heightAt } from "./ground";
import { random } from "./noise";
import { Parts } from "./parts";
import type { Sight } from "./dive";
import { ancient } from "./sights-ancient";
import { abyss } from "./sights-abyss";
import { city } from "./sights-city";
import { alien } from "./sights-alien";
import { warship } from "./sights-warship";
import { reef } from "./sights-reef";
import { volcano } from "./sights-volcano";
import { galleon } from "./sights-wrecks";
import { frameOf, type Build, type Context, type Point } from "./sight-kit";

/**
 * Each sight on the floor, put together from the unit shapes by its own number: the same
 * number always builds the same city, wreck or volcano, and no two numbers build quite the same.
 * Nothing is copied from a real place or ship: no names, flags, hull numbers or legible letters.
 */

export type { Build, Haunt, Lamp, Mover, Source } from "./sight-kit";

export function buildSight(sight: Sight): Build {
	const out = new Parts();
	const build: Build = {
		parts: out.list,
		movers: [],
		sources: [],
		haunts: [],
		lamps: [],
		tufts: [],
	};
	const next = random(sight.seed);
	const { at, yaw } = frameOf(sight);
	const [ax, az] = sight.axis;
	/** The floor's height above the base at a point of the sight's frame. */
	const floor = (x: number, z: number) =>
		heightAt(sight.ground, at[0] + ax * x - az * z, at[2] + az * x + ax * z);
	/** A point of the sight's frame in the world. */
	const world = (x: number, y: number, z: number): Point => [
		at[0] + ax * x - az * z,
		at[1] + y,
		at[2] + az * x + ax * z,
	];
	const context: Context = { out, build, next, floor, world, sight };
	out.within(at, [yaw, 0, 0], () => builders[sight.kind](context));
	encrust(build, sight, next);
	return build;
}

const builders: Record<Sight["kind"], (c: Context) => void> = {
	city,
	ancient,
	abyss,
	galleon,
	warship,
	alien,
	volcano,
	reef,
};

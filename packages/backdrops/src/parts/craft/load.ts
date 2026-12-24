import { Color, SRGBColorSpace, type BufferGeometry } from "three";
import { fetchProps, type PropShape } from "../megacity/load";

const files = {
	"asteroid-a": new URL("./assets/asteroid-a.glb?no-inline", import.meta.url),
	"asteroid-b": new URL("./assets/asteroid-b.glb?no-inline", import.meta.url),
	"asteroid-c": new URL("./assets/asteroid-c.glb?no-inline", import.meta.url),
	"asteroid-d": new URL("./assets/asteroid-d.glb?no-inline", import.meta.url),
	shattermoon: new URL("./assets/shattermoon.glb?no-inline", import.meta.url),
};
/** The rocks modelled in Blender (scripts/craft/build.py): four that drift in a belt, and a moon that has been struck. */
export type SpaceRock = keyof typeof files;
export const spaceRocks = Object.keys(files) as SpaceRock[];
export const asteroids = spaceRocks.filter(
	(name) => name !== "shattermoon",
) as Exclude<SpaceRock, "shattermoon">[];

/**
 * Round its own middle, its colours as light and not as they are to be seen: what draws it works in
 * light, and turns that into what is seen at the end. How open a place lies is worked into them.
 */
export function fitted(name: SpaceRock, shape: PropShape): PropShape {
	const colour = new Color();
	// The asteroids are 2 long and stand on the ground; of the moon the ball has a radius of 1.
	shape.near.computeBoundingBox();
	const up = name === "shattermoon" ? 1 : shape.near.boundingBox!.max.y / 2;
	for (const part of Object.values(shape) as BufferGeometry[]) {
		part.translate(0, -up, 0);
		const paint = part.getAttribute("aPaint");
		const look = part.getAttribute("aLook");
		for (let i = 0; i < paint.count; i++) {
			colour.setRGB(
				paint.getX(i),
				paint.getY(i),
				paint.getZ(i),
				SRGBColorSpace,
			);
			colour.multiplyScalar(0.35 + 0.65 * look.getY(i));
			paint.setXYZW(i, colour.r, colour.g, colour.b, 1);
		}
		part.setAttribute("color", paint);
		for (const own of Object.keys(part.attributes))
			if (own !== "position" && own !== "normal" && own !== "color")
				part.deleteAttribute(own);
		part.computeBoundingSphere();
	}
	return shape;
}

/** Fetches one. The caller disposes of its three shapes. */
export async function loadRock(name: SpaceRock): Promise<PropShape> {
	const shapes = await fetchProps({ [name]: files[name] });
	return fitted(name, shapes[name]!);
}

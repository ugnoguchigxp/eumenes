import { createWriter, Kind, shapes, Wall } from "../../parts/buildings/writer";
import { Sign } from "../../parts/buildings/signs";
import { scatter } from "../../parts/rocks/scatter";
import { turned, works } from "../../parts/works/shape";
import { STATION, type Chunk } from "./parts";
import { CARD } from "./verge";

/** So far under the land that nothing of it is ever seen. */
const DEEP = -500;

/**
 * A chunk with a little of all that chunks are drawn from, for the graphics card to make ready before the train
 * comes to the first of each (see `prepare` in ./scene.ts).
 */
export function sampleChunk(): Chunk {
	const out = createWriter();
	const put = (shape: (typeof shapes)[number], kind: number, flags = 0) =>
		out.put(shape, [0, DEEP, 0, 0], [0.1, 0.1, 0.1, kind], [0.5, 0.5, 0.5], 0, [
			3,
			3,
			0,
			flags,
		]);
	for (const shape of shapes) put(shape, Kind.plain);
	put("box", Kind.glass, Wall.clear);
	put("box", Kind.glow);
	put("box", Kind.sign);
	put("box", Kind.sign, Sign.cut);
	put("box", Kind.sign, STATION);
	const built = works();
	turned(
		built,
		[0, DEEP, 0],
		[
			[0.1, 0],
			[0.1, 0.1],
		],
		{ stuff: "steel", sides: 3 },
	);
	const at = [0, DEEP, 0];
	return {
		index: 0,
		box: Float32Array.from(out.values.box),
		prism: Float32Array.from(out.values.prism),
		cylinder: Float32Array.from(out.values.cylinder),
		trees: new Float32Array(),
		shades: new Float32Array(),
		rocks: scatter({
			kind: "granite",
			pattern: "single",
			at: [0, 0],
			across: 0.5,
			ground: () => DEEP,
			random: () => 0.5,
		}),
		blocks: Float32Array.of(...at, 0, 0.1, 0.1, 0.1, 0.5, 0.5, 0.5),
		lamps: Float32Array.of(...at, 1, 0.1),
		works: built,
		vents: Float32Array.of(...at, 0.1),
		verge: Float32Array.from({ length: CARD }, (_, i) => at[i] ?? 0),
	};
}

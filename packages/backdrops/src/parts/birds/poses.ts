import type { V } from "../vector";
import type { BirdName } from "./kinds";
import type { Bird } from "./passing";

/** A motion that comes round to where it began: `frames` poses, each `bones` matrices of three rows of four. */
export type Motion = { frames: number; poses: Float32Array };
/** A bird with its wings spread, as its file holds it. */
export type BirdShape = {
	corners: number;
	position: Float32Array;
	normal: Float32Array;
	uv: Float32Array;
	/** Four bones to a corner, and their shares in it. */
	bone: Uint8Array;
	weight: Float32Array;
	index: Uint16Array;
	bones: number;
	fly: Motion;
	glide: Motion;
};

/** The most bones a bird flies with, and the numbers in one bird's row: a matrix of three rows of four to a bone. */
export const BONES = 13;
const MATRIX = 12;
export const ROW = BONES * MATRIX;

/** Which rows are whose. */
export type Rows = { name: BirdName; from: number; count: number };

/**
 * Writes each bird's bones into its row, from the file's places straight to metres from the eye, so
 * that drawing them needs nothing else. The birds come each kind's together.
 */
export function writePoses(
	birds: readonly Bird[],
	shapes: Readonly<Record<BirdName, BirdShape>>,
	eye: V,
	into: Float32Array,
): Rows[] {
	const rows: Rows[] = [];
	const pose = new Float32Array(MATRIX);
	birds.forEach((bird, row) => {
		const last = rows.at(-1);
		if (last?.name === bird.name) last.count++;
		else rows.push({ name: bird.name, from: row, count: 1 });
		const { bones, fly, glide } = shapes[bird.name];
		const [ch, sh] = [Math.cos(bird.heading), Math.sin(bird.heading)];
		const [cp, sp] = [Math.cos(bird.pitch), Math.sin(bird.pitch)];
		const [cb, sb] = [Math.cos(bird.bank), Math.sin(bird.bank)];
		// Its head along +x, its back +y, its right wing +z; leaning right, that wing goes down.
		const forward = [ch * cp, sp, sh * cp] as const;
		const right = [-sh, 0, ch] as const;
		const back = [-ch * sp, cp, -sh * sp] as const;
		const mixed = [
			{ of: fly, at: bird.beat, share: bird.flap },
			{ of: glide, at: bird.glide, share: 1 - bird.flap },
		].filter(({ share }) => share > 0);
		for (let bone = 0; bone < bones; bone++) {
			pose.fill(0);
			for (const { of, at, share } of mixed) {
				const frame = (at % 1) * of.frames;
				const first = Math.floor(frame);
				const on = frame - first;
				for (const [k, part] of [
					[first % of.frames, share * (1 - on)],
					[(first + 1) % of.frames, share * on],
				] as const) {
					const start = (k * bones + bone) * MATRIX;
					for (let i = 0; i < MATRIX; i++)
						pose[i]! += of.poses[start + i]! * part;
				}
			}
			for (let r = 0; r < 3; r++) {
				const x = forward[r]! * bird.size;
				const y = (back[r]! * cb + right[r]! * sb) * bird.size;
				const z = (right[r]! * cb - back[r]! * sb) * bird.size;
				const out = row * ROW + bone * MATRIX + r * 4;
				for (let i = 0; i < 4; i++)
					into[out + i] = x * pose[i]! + y * pose[4 + i]! + z * pose[8 + i]!;
				into[out + 3]! += bird.at[r]! - eye[r]!;
			}
		}
	});
	return rows;
}

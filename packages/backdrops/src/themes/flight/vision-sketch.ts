import {
	createPicture,
	deletePictures,
	type Picture,
} from "../../parts/backdrop-gl";
import { broughtBack, type Sight } from "../../parts/vision/fire";
import { sketchFollows } from "../../parts/vision/manga";

/** What a manga page is drawn from (../../parts/vision/manga.ts), kept from one of the flight's frames to the next. */
export function createFlightSketch(gl: WebGL2RenderingContext) {
	/** This picture's and the one's before. */
	let pair: [Picture, Picture] | undefined;
	let last: { clock: number; sight: Sight } | undefined;
	function drop() {
		if (pair) deletePictures(gl, pair);
		pair = last = undefined;
	}
	function picturesOf(width: number, height: number) {
		if (pair?.[0].width === width && pair[0].height === height) return pair;
		drop();
		return (pair = [
			createPicture(gl, width, height),
			createPicture(gl, width, height),
		]);
	}
	return {
		/**
		 * Draws that of a picture of this size, seen so at `clock` seconds. `begin` sets out to draw it
		 * onto the picture it is given, and says where its program has what.
		 */
		make(
			{
				width,
				height,
				clock,
			}: { width: number; height: number; clock: number },
			sight: Sight,
			begin: (onto: Picture) => Record<string, WebGLUniformLocation | null>,
		): Picture {
			const pictures = picturesOf(width, height);
			const [now, before] = pictures;
			const at = begin(now);
			gl.activeTexture(gl.TEXTURE2);
			gl.bindTexture(gl.TEXTURE_2D, before.texture);
			gl.uniform1i(at.uSketchBefore!, 2);
			const follows = sketchFollows(clock, last?.clock);
			gl.uniform1f(at.uFollows!, follows ? 1 : 0);
			if (follows && last) {
				const { back, shift } = broughtBack(sight, last.sight);
				gl.uniformMatrix3fv(at.uSketchBack!, false, back);
				gl.uniform3fv(at.uSketchShift!, shift);
			}
			gl.drawArrays(gl.TRIANGLES, 0, 3);
			pictures.reverse();
			last = { clock, sight };
			return now;
		},
		drop,
	};
}

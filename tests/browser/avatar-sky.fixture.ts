import { plainAir, type Vec3 } from "../../web/src/domains/avatar/sky/air";
import { createDome } from "../../web/src/domains/avatar/sky/dome";
import { skyAt, skyOf } from "../../web/src/domains/avatar/sky/lamps";

const rad = Math.PI / 180;
const towards = (height: number, around: number): Vec3 => [
	Math.sin(around) * Math.cos(height * rad),
	Math.sin(height * rad),
	-Math.cos(around) * Math.cos(height * rad),
];
const WIDTH = 256;
const HEIGHT = 64;

/**
 * How far the sky the graphics card works out is from the processor's, by the sun's height and
 * the weather: the mean and the worst of the colours all over it, each 0 to 1.
 */
function compare() {
	const gl = document.createElement("canvas").getContext("webgl2")!;
	const dome = createDome(gl);
	const frame = gl.createFramebuffer();
	const found = [];
	for (const [sun, closed] of [
		[50, 0],
		[10, 0],
		[2, 0],
		[-3, 0],
		[-8, 0],
		[-30, 0],
		[24, 1],
	] as const) {
		const state = skyOf(
			plainAir,
			{ sun: towards(sun, 0.7), moon: towards(-sun, 2.5), month: 0.45 },
			{ grey: closed * 0.8, mist: closed * 0.3, cloud: closed },
		);
		dome.update(state);
		gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
		gl.framebufferTexture2D(
			gl.FRAMEBUFFER,
			gl.COLOR_ATTACHMENT0,
			gl.TEXTURE_2D,
			dome.map,
			0,
		);
		const pixels = new Float32Array(WIDTH * HEIGHT * 4);
		gl.readPixels(0, 0, WIDTH, HEIGHT, gl.RGBA, gl.FLOAT, pixels);
		let sum = 0;
		let worst = 0;
		let count = 0;
		for (let j = 0; j < HEIGHT; j += 3)
			for (let i = 0; i < WIDTH; i += 5) {
				const up = (j / (HEIGHT - 1)) ** 2;
				const around = ((i + 0.5) / WIDTH) * 2 * Math.PI;
				const flat = Math.sqrt(1 - up * up);
				skyAt(state, [
					Math.sin(around) * flat,
					up,
					-Math.cos(around) * flat,
				]).forEach((c, k) => {
					const off = Math.abs(c - pixels[(j * WIDTH + i) * 4 + k]!);
					sum += off;
					worst = Math.max(worst, off);
					count++;
				});
			}
		found.push({ sun, closed, mean: sum / count, worst });
	}
	const error = gl.getError();
	dome.dispose();
	return { found, error };
}
Object.assign(window, { compareSkies: compare });

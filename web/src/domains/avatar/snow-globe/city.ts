import { warm, white, pitch, B, rgba, rotate } from "./paint";
const { cos } = Math;
import type { Painter } from "./paint";
import type { makeBlocks } from "./plan";
import type { buildingKit } from "./buildings";
import type { createLake } from "./lake";
import { landmark } from "./tower";
function floorScene(brush: Painter) {
	const g = brush.gradient(0, 407, 0, 639, [
		["#495960", "#193639", "#55513c", "#a0b4c9"][brush.season]!,
		["#42584d", "#122f32", "#52412b", "#b7c7d6"][brush.season]!,
		"#172b43",
	]);
	brush.seed = 731;
	for (let j = 0; j < 1800; j++) {
		const x = brush.rnd(-294, 294),
			y = brush.rnd(424, 597);
		brush.ellipse(
			x,
			y,
			brush.rnd(1, 6),
			brush.rnd(0.12, 1),
			rgba(j % 2 ? "14,40,36" : white, 0.064 * brush.rand()),
		);
	}
	brush.rect(-336, 481, 672, 168, g);
	brush.ellipse(0, B, 302, 76, g);
}
export function drawTown(
	brush: Painter,
	cityLayer: HTMLCanvasElement,
	distance: HTMLCanvasElement,
	lake: ReturnType<typeof createLake>,
	buildings: ReturnType<typeof buildingKit>,
	plots: ReturnType<typeof makeBlocks>["plots"],
) {
	const main = brush.c;
	brush.c = cityLayer.getContext("2d")!;
	brush.c.setTransform(3, 0, 0, 3, 1008, 0);
	brush.c.clearRect(-336, 0, 672, 720);
	brush.c.lineJoin = "round";
	const list = plots
		.map((o) => {
			const [x, z] = rotate(o.x, o.z, brush.angle);
			return { x, z, o };
		})
		.sort((a, b) => a.z - b.z);
	const waterZ = 170 * cos(brush.angle);
	let waterDone = false;
	const haze = ["243,166,151", "167,148,165", "246,163,97", "150,174,208"][
		brush.season
	]!;
	const ranges = [-184, -121, -70, -32];
	brush.c.save();
	for (const { x, z, o } of list) {
		if (ranges.length && z > ranges[0]!) {
			ranges.shift();
			brush.c.globalCompositeOperation = "source-atop";
			brush.rect(
				-336,
				204,
				672,
				288,
				brush.gradient(0, 279, 0, 474, [
					rgba(haze, 0.058),
					rgba(haze, 0.113),
					rgba(haze, 0.15),
				]),
			);
			brush.c.globalCompositeOperation = "source-over";
		}
		if (!waterDone && z > waterZ) {
			lake.pond(cityLayer, distance);
			waterDone = true;
		}
		if ("landmark" in o) landmark(brush, x, z);
		else if ("tree" in o) {
			const y = B + pitch * z;
			brush.ellipse(x - o.h * 0.19, y, o.h * 0.43, o.h * 0.074, "#071b2759");
			buildings.leafy(x, y, o.h, o.id);
			if (o.id % 10 === 3) {
				const sx = x + 0.27 * o.h;
				brush.aura(sx, y - 2.2, 5.9, warm, 0.65);
				brush.dot(sx, y - 2.2, 0.68, "#ffe9b9");
			}
		} else buildings.skyscraper(o, x, z);
	}
	// Keep the snowy ground out of the reflection sampled by pond().
	brush.c.globalCompositeOperation = "destination-over";
	floorScene(brush);
	brush.c.restore();
	const mist = ["242,153,157", "38,88,117", "227,125,67", "154,182,214"][
		brush.season
	]!;
	brush.aura(31, 392, 121, mist, 0.12);
	brush.rect(
		-336,
		515,
		672,
		115,
		brush.gradient(0, 515, 0, 621, ["#08163200", "#0f26341a", "#0a1825dc"]),
	);
	brush.c = main;
}

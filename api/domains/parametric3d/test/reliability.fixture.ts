import { createFormaCliExecutor } from "..";

// Fixed before changing the specialist. The answer key never reads model conditions.
export const specimens = {
	joint: {
		request: "背もたれを後ろに15度傾けた椅子を作って",
		script: [
			'units("mm")',
			"seat = box(400,400,20,z0=400)",
			"leg1 = box(30,30,400,at=(-170,-170,0),z0=0)",
			"leg2 = box(30,30,400,at=(170,-170,0),z0=0)",
			"leg3 = box(30,30,400,at=(-170,170,0),z0=0)",
			"leg4 = box(30,30,400,at=(170,170,0),z0=0)",
			"back = box(400,20,450,at=(0,180,0),z0=420)",
		].join("\n"),
		text: "背もたれを後方へ15度傾けます。",
		target: 15,
	},
	simple: {
		request: "幅80mm、奥行き80mm、高さ5mmの台座を作って",
		script: 'units("mm")\nbase = box(80,80,5,z0=0)',
		text: "台座の下書きを作りました。",
		size: [80, 80, 5],
	},
};
export const tolerance = 0.05;
export const firstWrite = (
	specimen: (typeof specimens)[keyof typeof specimens],
) => ({
	action: "invoke",
	tool: "doc.write",
	arguments: { baseRevision: 0, title: "試験片", content: specimen.script },
	text: specimen.text,
});
export const rotate = {
	action: "invoke",
	tool: "parametric3d.tilt-part",
	arguments: { part: "back", topToward: "+y", degrees: 15, keep: "bottom" },
	text: "下書きの背もたれを15度傾けました。",
};

// Independent of section(), the tilt command and its markers. The fixtures are
// rectangular solids with the support parallel to the XY plane.
export async function measureBox(
	script: string,
	part = "back",
	support = "seat",
	direction: "+x" | "-x" | "+y" | "-y" = "+y",
) {
	const bytes = await createFormaCliExecutor().export(script, "obj");
	const vertices = new Map<string, number[][]>();
	let points: number[][] = [];
	for (const line of new TextDecoder().decode(bytes).split("\n")) {
		const [kind, ...rest] = line.split(/\s+/);
		if (kind === "o") vertices.set(rest[0]!, (points = []));
		if (kind === "v") points.push(rest.map(Number));
	}
	const block = vertices.get(part)?.sort((a, b) => a[2]! - b[2]!);
	if (block?.length !== 8 || block[3]![2]! >= block[4]![2]!)
		throw new Error("not_a_plate_fixture");
	const diff = (axis: number) =>
		block.reduce((sum, p, i) => sum + (i < 4 ? -1 : 1) * p[axis]!, 0) / 4;
	const axis = direction.endsWith("x") ? 0 : 1;
	const angle =
		(Math.atan2((direction.startsWith("+") ? 1 : -1) * diff(axis), diff(2)) *
			180) /
		Math.PI;
	const base = vertices.get(support);
	if (!base) return { angle, contact: false };
	const range = (i: number) => base.map((p) => p[i]!);
	const z = Math.max(...range(2));
	const contact =
		Math.abs(block[0]![2]! - z) < 0.00001 &&
		block.some(
			(p) =>
				Math.abs(p[2]! - z) < 0.00001 &&
				[0, 1].every(
					(i) =>
						p[i]! >= Math.min(...range(i)) && p[i]! <= Math.max(...range(i)),
				),
		);
	return { angle, contact };
}

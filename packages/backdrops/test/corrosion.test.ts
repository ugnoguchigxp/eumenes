import {
	BoxGeometry,
	Matrix4,
	Mesh,
	MeshStandardMaterial,
	ShaderLib,
	type WebGLProgramParametersWithUniforms,
	type WebGLRenderer,
} from "three";
import { describe, expect, test } from "bun:test";
import { colonyAt } from "../src/parts/corrosion/colony";
import { corrosionGlsl, corrosionUniform } from "../src/parts/corrosion/glsl";
import {
	corrosionDefaults,
	corrosionFeatures,
	corrosionPresets,
	corrosionWith,
	type CorrosionValue,
} from "../src/parts/corrosion/kinds";
import { corrosionField } from "../src/parts/corrosion/noise";
import { settle, shellShape, type Shell } from "../src/parts/corrosion/settle";
import { createBarnacles, createCorrosion } from "../src/parts/corrosion/three";
import { cross, dot, length, sub, unit, type V } from "../src/parts/vector";

/** Every way of turning the features on and off. */
const ways = Array.from({ length: 1 << corrosionFeatures.length }, (_, bits) =>
	corrosionWith(...corrosionFeatures.filter((_, i) => bits & (1 << i))),
);
/** The code without its comments. */
const bare = (code: string) =>
	code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*/g, "");

describe("the shader", () => {
	const only: Record<string, (typeof corrosionFeatures)[number]> = {
		corrosionPaint: "paintPeeling",
		corrosionStreaks: "streaks",
		corrosionGone: "corrosionHoles",
		corrosionColony: "barnacles",
		corrosionShells: "barnacles",
		corrosionMarine: "marineSurface",
		uVerdigrisAmount: "verdigris",
	};
	test("holds nothing of a feature that is off", () => {
		for (const features of ways) {
			const code = bare(corrosionGlsl(features)).replace(
				/uniform \w+ \w+;/g,
				"",
			);
			for (const [name, feature] of Object.entries(only))
				expect(
					code.includes(name),
					`${name} in ${JSON.stringify(features)}`,
				).toBe(features[feature]);
			expect(code.includes("uWaterlineHeight")).toBe(features.waterline);
		}
	});
	test("closes every bracket and leaves no gap where a feature is out", () => {
		for (const features of ways) {
			const code = bare(corrosionGlsl(features));
			expect(code).not.toContain("undefined");
			for (const [open, close] of ["{}", "()", "[]"])
				expect(code.split(open!).length).toBe(code.split(close!).length);
		}
	});
	test("takes its values as uniforms, or as constants worked into it", () => {
		const names = Object.keys(corrosionDefaults) as CorrosionValue[];
		const live = corrosionGlsl(corrosionWith());
		const fixed = corrosionGlsl(corrosionWith(), corrosionDefaults);
		for (const name of names) {
			expect(live).toMatch(
				new RegExp(`uniform (float|vec3) ${corrosionUniform(name)};`),
			);
			expect(fixed).toMatch(
				new RegExp(
					`const (float|vec3) ${corrosionUniform(name)} = .*\\d\\.\\d`,
				),
			);
		}
		expect(fixed).not.toContain("uniform ");
	});
	test("has a preset for each state it is shown in", () => {
		expect(Object.keys(corrosionPresets)).toEqual([
			"Clean",
			"Dry Rust",
			"Peeling Industrial",
			"Ship Hull (Waterline)",
			"Sunken Relic",
		]);
		expect(corrosionPresets["Dry Rust"].features.barnacles).toBe(false);
	});
});

test("the noise runs from 0 to 1 with no step in it", () => {
	let [low, high] = [1, 0];
	for (let i = 0; i < 4000; i++) {
		const at = [i * 0.37 - 700, i * 0.61 - 900, 300 - i * 0.23] as const;
		const value = corrosionField(...at, 21);
		low = Math.min(low, value);
		high = Math.max(high, value);
		expect(
			Math.abs(corrosionField(at[0] + 1e-4, at[1], at[2], 21) - value),
		).toBeLessThan(1e-3);
	}
	expect(low).toBeGreaterThanOrEqual(0);
	expect(high).toBeLessThanOrEqual(1);
	expect(high - low).toBeGreaterThan(0.8);
});

/** A box `wide` across, its middle at the origin, as triangles seen from outside. */
function box(wide: number) {
	const h = wide / 2;
	const corners: number[] = [];
	for (const axis of [0, 1, 2])
		for (const side of [-1, 1]) {
			const at = (a: number, b: number) => {
				const p = [0, 0, 0];
				p[axis] = side * h;
				p[(axis + 1) % 3] = a * h * side;
				p[(axis + 2) % 3] = b * h;
				return p;
			};
			const [a, b, c, d] = [at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)];
			corners.push(...a, ...b, ...c, ...a, ...c, ...d);
		}
	return corners;
}

describe("the large barnacles", () => {
	const values = {
		...corrosionDefaults,
		barnacleAmount: 0.8,
		weatheringAmount: 1,
	};
	const on = (over: Partial<Parameters<typeof settle>[0]> = {}) =>
		settle({
			corners: box(2),
			up: [0, 1, 0],
			heightAt: ([, y]) => y,
			features: corrosionWith("barnacles"),
			values,
			most: 5000,
			seed: 3,
			...over,
		});
	const shells = on();
	test("are the same for the same seed, others for another, none when off", () => {
		expect(shells.length).toBeGreaterThan(100);
		expect(on()).toEqual(shells);
		expect(on({ seed: 4 })).not.toEqual(shells);
		expect(on({ features: corrosionWith() })).toEqual([]);
		expect(on({ values: { ...values, weatheringAmount: 0 } })).toEqual([]);
		expect(on({ most: 20 })).toHaveLength(20);
	});
	test("sit on the faces, looking out, in colonies and not in one another", () => {
		for (const { at, normal } of shells) {
			expect(Math.max(...at.map(Math.abs))).toBeCloseTo(1, 6);
			expect(dot(at, normal)).toBeCloseTo(1, 6);
			expect(
				colonyAt(at, at[1], normal[1], corrosionWith("barnacles"), values),
			).toBeGreaterThan(0);
		}
		const tight = (a: Shell, b: Shell) =>
			length(sub(a.at, b.at)) / ((a.wide + b.wide) / 2);
		let least = Infinity;
		shells.forEach((a, i) => {
			for (let k = i + 1; k < shells.length; k++)
				least = Math.min(least, tight(a, shells[k]!));
		});
		expect(least).toBeGreaterThan(0.7);
	});
	test("keep under the water line, however the thing is turned", () => {
		const features = corrosionWith("barnacles", "waterline");
		for (const up of [
			[0, 1, 0],
			[1, 0, 0],
		] as V[]) {
			const heightAt = (at: V) => dot(at, up);
			const drowned = on({ features, up, heightAt });
			expect(drowned.length).toBeGreaterThan(10);
			for (const { at } of drowned) expect(heightAt(at)).toBeLessThan(0);
		}
	});
	test("are shells: closed above the foot, wound to be seen from outside", () => {
		const { points, triangles } = shellShape();
		expect(triangles).toHaveLength(360);
		expect(Math.min(...points.map(([, y]) => y))).toBeLessThan(0);
		const edges = new Map<string, number>();
		const place = (i: number) =>
			points[i]!.map((v) => Math.round(v * 1e6)).join();
		for (const [a, b, c] of triangles) {
			const [p, q, r] = [points[a]!, points[b]!, points[c]!];
			const middle: V = [
				(p[0] + q[0] + r[0]) / 3,
				(p[1] + q[1] + r[1]) / 3,
				(p[2] + q[2] + r[2]) / 3,
			];
			const normal = unit(cross(sub(q, p), sub(r, p)));
			const out = Math.hypot(middle[0], middle[2]);
			// Walls look out, the mouth in and up.
			if (out > 0.2)
				expect(normal[0] * middle[0] + normal[2] * middle[2]).toBeGreaterThan(
					0,
				);
			else expect(normal[1]).toBeGreaterThan(-0.2);
			for (const [from, to] of [
				[a, b],
				[b, c],
				[c, a],
			] as const) {
				const [one, two] = [place(from), place(to)];
				edges.set(`${one}>${two}`, (edges.get(`${one}>${two}`) ?? 0) + 1);
			}
		}
		// Each edge once each way, but for the ring at the foot.
		const open = [...edges.keys()].filter(
			(edge) => !edges.has(edge.split(">").reverse().join(">")),
		);
		expect(open).toHaveLength(24);
		expect([...edges.values()].every((many) => many === 1)).toBe(true);
	});
});

describe("on three.js's materials", () => {
	const all = corrosionWith(...corrosionFeatures);
	test("a material let go of is what it was before", () => {
		const material = new MeshStandardMaterial({ alphaTest: 0.2 });
		const state = () => [
			material.onBeforeCompile,
			material.customProgramCacheKey(),
			material.alphaTest,
			material.alphaToCoverage,
			material.blending,
		];
		const before = state();
		const corrosion = createCorrosion({ features: all });
		corrosion.apply(material);
		expect(state()).not.toEqual(before);
		corrosion.dispose();
		expect(state()).toEqual(before);
	});
	test("what a material cuts away by itself stays cut away in its shadow", () => {
		for (const features of [corrosionWith(), all]) {
			const { depth } = createCorrosion({ features });
			const { vertexShader, fragmentShader } = ShaderLib.depth;
			const shader = { uniforms: {}, vertexShader, fragmentShader };
			depth.onBeforeCompile(
				shader as WebGLProgramParametersWithUniforms,
				undefined as unknown as WebGLRenderer,
			);
			expect(shader.fragmentShader).toContain("#include <alphatest_fragment>");
			expect(shader.fragmentShader.includes("discard")).toBe(
				features.corrosionHoles,
			);
		}
	});
	test("barnacles of no height still face somewhere", () => {
		const corrosion = createCorrosion({
			features: corrosionWith("barnacles"),
			values: { weatheringAmount: 1, barnacleAmount: 1, barnacleHeight: 0 },
		});
		const { mesh } = createBarnacles(
			corrosion,
			new Mesh(new BoxGeometry(2, 2, 2)),
		);
		expect(mesh.count).toBeGreaterThan(50);
		const matrix = new Matrix4();
		mesh.getMatrixAt(0, matrix);
		expect(matrix.determinant()).toBeGreaterThan(0);
	});
});

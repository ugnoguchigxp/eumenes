import {
	BufferGeometry,
	Float32BufferAttribute,
	Group,
	Mesh,
	ShaderMaterial,
	type IUniform,
} from "three";
import { rockGlsl } from "./glsl";
import type { RockName } from "./kinds";
import { placed, type Rock } from "./surface";

const vertexShader = /* glsl */ `
attribute vec4 aRock;
attribute float aRound;
varying vec3 vAt;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec4 vRock;
varying float vRound;
void main() {
	vec4 world = modelMatrix * vec4(position, 1.0);
	vAt = position;
	vWorld = world.xyz;
	vNormal = normal;
	vRock = aRock;
	vRound = aRound;
	gl_Position = projectionMatrix * viewMatrix * world;
}
`;
/** How far a sharp rock's edges are softened by its corners' directions. */
const SOFT = 0.22;
const fragmentShader = (kind: RockName, light: string) => /* glsl */ `
varying vec3 vAt;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec4 vRock;
varying float vRound;
${rockGlsl(kind)}
${light}
void main() {
	vec3 across = dFdx(vWorld);
	vec3 along = dFdy(vWorld);
	// The face's own way, read off the picture, so that no corner is written twice for its edges.
	vec3 face = normalize(cross(across, along));
	vec3 n = normalize(mix(face, normalize(vNormal), mix(${SOFT.toFixed(2)}, 1.0, vRound)));
	float pixel = max(length(across), length(along));
	Rock rock = rockAt(vAt, n, vRock.x, floor(vRock.z + 0.5), vRock.w, pixel);
	rock.colour *= vRock.y;
	gl_FragColor = vec4(lit(rock, vWorld), 1.0);
}
`;

/**
 * Rocks for a three.js scene. `light` is the theme's own GLSL, with all it needs, that has
 * `vec3 lit(Rock rock, vec3 world)`: the rock gives its colour, normal and roughness, the theme
 * the light, the haze and whatever wets or covers it. `place` answers a group for the scene, which
 * may be moved but not turned; `clear` gives it back.
 */
export function createSceneRocks(options: {
	uniforms: Record<string, IUniform>;
	light: string;
}) {
	const materials = new Map<RockName, ShaderMaterial>();
	function materialOf(kind: RockName) {
		let own = materials.get(kind);
		if (!own)
			materials.set(
				kind,
				(own = new ShaderMaterial({
					uniforms: options.uniforms,
					vertexShader,
					fragmentShader: fragmentShader(kind, options.light),
				})),
			);
		return own;
	}
	const groups = new Set<Group>();
	function clear(group: Group) {
		for (const mesh of group.children) (mesh as Mesh).geometry.dispose();
		group.clear();
		group.removeFromParent();
		groups.delete(group);
	}
	return {
		place(rocks: readonly Rock[]) {
			const group = new Group();
			for (const kind of new Set(rocks.map((rock) => rock.kind)))
				group.add(
					new Mesh(
						geometryOf(rocks.filter((rock) => rock.kind === kind)),
						materialOf(kind),
					),
				);
			groups.add(group);
			return group;
		},
		clear,
		dispose() {
			for (const group of groups) clear(group);
			for (const material of materials.values()) material.dispose();
		},
	};
}

export type SceneRocks = ReturnType<typeof createSceneRocks>;

/** Rocks of one kind as one mesh: they have so few corners that a draw for each would cost more. */
export function geometryOf(rocks: readonly Rock[]) {
	const position: number[] = [];
	const normal: number[] = [];
	const rockly: number[] = [];
	const round: number[] = [];
	const index: number[] = [];
	for (const rock of rocks) {
		const { shape, points, normals } = placed(rock);
		const from = position.length / 3;
		points.forEach((p, i) => {
			position.push(...p);
			normal.push(...normals[i]!);
			const layer = shape.points[i]![1] * rock.width * rock.tall;
			rockly.push(layer, rock.shade, rock.seed, shape.open[i]!);
			round.push(shape.round ? 1 : 0);
		});
		for (const triangle of shape.triangles)
			index.push(...triangle.map((k) => k + from));
	}
	const geometry = new BufferGeometry();
	const set = (name: string, values: number[], size: number) =>
		geometry.setAttribute(name, new Float32BufferAttribute(values, size));
	set("position", position, 3);
	set("normal", normal, 3);
	set("aRock", rockly, 4);
	set("aRound", round, 1);
	geometry.setIndex(index);
	return geometry;
}

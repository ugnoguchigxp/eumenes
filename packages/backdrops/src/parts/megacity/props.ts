import {
	InstancedBufferGeometry,
	InstancedInterleavedBuffer,
	InterleavedBufferAttribute,
	Mesh,
	ShaderMaterial,
	Vector2,
	type IUniform,
} from "three";
import { casterFragment } from "./box-glsl";
import { LAP, PUT_EVERY, type Block, type PropPlace } from "./kinds";
import { distances, type Distance, type PropShapes } from "./load";
import { corners, targets } from "./morph";
import { BEHIND, propFragment, propVertex } from "./prop-glsl";

/** Numbers to one thing: its place and turn, its scale and `s`, its paint and `u`. */
const STRIDE = 12;
/** Metres along the road from the eye to where a thing has wholly become its plainer shape, and its plain one. */
export type Plainer = { near: number; middle: number };
/** What is as large as a person or a table. */
const small: Plainer = { near: 17, middle: 46 };
/** Which shape is drawn is chosen every so often: until then one that has become the next stays, and looks the same. */
const LATER = PUT_EVERY + 1;
/** So many of one kind at each distance at the most. */
const MOST = 480;

/**
 * The modelled things of the blocks round the eye, all of one kind in one drawing. Those that `follow`
 * run along the road and go up and down with it. What is larger than most needs its corners for longer: `plainer`.
 */
export function createSceneProps<N extends string>(
	shapes: PropShapes<N>,
	uniforms: Record<string, IUniform>,
	follow: readonly N[] = [],
	plainer = small,
) {
	const names = Object.keys(shapes) as N[];
	/** From where to where each shape turns into the next (./morph.ts); the plainest stays as it is. */
	const turns: Record<Distance, Vector2> = {
		near: new Vector2(plainer.near * 0.45, plainer.near),
		mid: new Vector2(
			plainer.near + (plainer.middle - plainer.near) * 0.25,
			plainer.middle,
		),
		far: new Vector2(1e6, 2e6),
	};
	const pair = (distance: Distance, defines: Record<string, number>) => {
		const own = { ...uniforms, uMorph: { value: turns[distance] } };
		return {
			look: new ShaderMaterial({
				uniforms: own,
				defines,
				vertexShader: propVertex,
				fragmentShader: propFragment,
			}),
			shadow: new ShaderMaterial({
				uniforms: own,
				defines,
				vertexShader: propVertex,
				fragmentShader: casterFragment,
			}),
		};
	};
	const pairs = (defines: Record<string, number>) => ({
		near: pair("near", defines),
		mid: pair("mid", defines),
		far: pair("far", defines),
	});
	const still = pairs({});
	const following = follow.length ? pairs({ FOLLOWS: 1 }) : undefined;
	/** One kind at one distance: its shape, and a row for each that stands there. */
	const drawing = (name: N, distance: Distance) => {
		const rows = new InstancedInterleavedBuffer(
			new Float32Array(MOST * STRIDE),
			STRIDE,
		);
		/** The shape of one `distance`, wherever a row says. */
		const standing = (distance: Distance, material: ShaderMaterial) => {
			const shape = shapes[name][distance];
			const geometry = new InstancedBufferGeometry();
			geometry.setIndex(shape.index);
			for (const attribute of [...corners, ...targets])
				geometry.setAttribute(attribute, shape.getAttribute(attribute));
			["aPlace", "aScale", "aTint"].forEach((attribute, i) =>
				geometry.setAttribute(
					attribute,
					new InterleavedBufferAttribute(rows, 4, i * 4),
				),
			);
			const mesh = new Mesh(geometry, material);
			mesh.frustumCulled = false;
			return mesh;
		};
		const { look, shadow } = (
			following && follow.includes(name) ? following : still
		)[distance];
		return {
			name,
			distance,
			rows,
			mesh: standing(distance, look),
			// Nobody counts the bolts in a shadow. (It too turns into the next by then.)
			caster: standing(distance === "near" ? "mid" : "far", shadow),
		};
	};
	const drawn = names.flatMap((name) =>
		distances.map((distance) => drawing(name, distance)),
	);
	const row = (
		{ at, turn, size, tint, s, u }: PropPlace,
		[x, z]: readonly [number, number],
	) => [at[0] + x, at[1], at[2] + z, turn, ...size, s, ...tint, u];

	const looks = [still, following].flatMap((all) =>
		all ? distances.map((distance) => all[distance]) : [],
	);
	return {
		meshes: drawn.map(({ mesh }) => mesh),
		/** What they are drawn with, for a town with a light of its own. */
		looks: looks.map(({ look }) => look),
		casters: drawn
			.filter(({ distance }) => distance !== "far")
			.map(({ caster }) => caster),
		/** Puts out what stands along `blocks`, seen from `here` metres on; places count from `base`. */
		put(
			blocks: Iterable<Block>,
			here: number,
			base: readonly [number, number],
		) {
			const values = new Map<string, number[]>();
			for (const { origin, props } of blocks) {
				const from = [origin[0] - base[0], origin[1] - base[1]] as const;
				for (const place of props) {
					// (Both without whole laps, and the shorter way round.)
					const off = ((place.s - (here % LAP) + LAP * 1.5) % LAP) - LAP / 2;
					const away = off < 0 ? -off * BEHIND : off;
					const distance: Distance =
						away < plainer.near + LATER
							? "near"
							: away < plainer.middle + LATER
								? "mid"
								: "far";
					const key = `${place.name}_${distance}`;
					const list = values.get(key) ?? [];
					list.push(...row(place, from));
					values.set(key, list);
				}
			}
			for (const { name, distance, rows, mesh, caster } of drawn) {
				const list = values.get(`${name}_${distance}`) ?? [];
				const count = Math.min(MOST, list.length / STRIDE);
				mesh.visible = caster.visible = count > 0;
				mesh.geometry.instanceCount = caster.geometry.instanceCount = count;
				if (!count) continue;
				rows.set(list.slice(0, count * STRIDE));
				rows.clearUpdateRanges();
				rows.addUpdateRange(0, count * STRIDE);
				rows.needsUpdate = true;
			}
		},
		dispose() {
			for (const { mesh, caster } of drawn) {
				mesh.geometry.dispose();
				caster.geometry.dispose();
			}
			for (const name of names)
				for (const distance of distances) shapes[name][distance].dispose();
			for (const { look, shadow } of looks) {
				look.dispose();
				shadow.dispose();
			}
		},
	};
}

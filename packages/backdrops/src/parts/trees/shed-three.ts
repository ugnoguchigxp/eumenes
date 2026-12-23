import {
	BufferAttribute,
	DataArrayTexture,
	DataTexture,
	DoubleSide,
	DynamicDrawUsage,
	FloatType,
	InstancedBufferAttribute,
	InstancedBufferGeometry,
	LinearFilter,
	LinearMipmapLinearFilter,
	Mesh,
	NearestFilter,
	RedFormat,
	RGBAFormat,
	type Scene,
	ShaderMaterial,
	Vector2,
	Vector3,
} from "three";
import { createPast, GUST_SPEED, heading, wavesAt } from "../climate/wind";
import {
	type Fallen,
	fallenOf,
	falls,
	most,
	PERIOD,
	PICTURE,
	PLACES,
	placesOf,
	seen,
	type Shedding,
	shapes,
	sheddingAt,
	shedPictures,
} from "./shed";
import { shedFragment, shedVertex } from "./shed-shaders";
import { species } from "./species";
import type { TreeModel } from "./mesh";

/** Below this a kind lets go of nothing that would be seen. */
const HARDLY = 0.004;
const ROOM = Math.max(most.petals, most.leaves);
const ATTRIBUTES = { aTree: 4, aLook: 4, aShed: 4, aWide: 1 } as const;

/** One tree's petals or leaves, each folded along its middle: across -1 to 1, along 0 to 1, and which it is. */
function createGeometry(many: number) {
	const corners = new Float32Array(many * 18);
	const index = new Uint16Array(many * 12);
	for (let k = 0; k < many; k++) {
		const first = k * 6;
		for (let c = 0; c < 6; c++)
			corners.set([(c % 3) - 1, Math.floor(c / 3), k], (first + c) * 3);
		index.set(
			[0, 1, 4, 0, 4, 3, 1, 2, 5, 1, 5, 4].map((c) => first + c),
			k * 12,
		);
	}
	const geometry = new InstancedBufferGeometry();
	geometry.setAttribute("position", new BufferAttribute(corners, 3));
	geometry.setIndex(new BufferAttribute(index, 1));
	const each = Object.entries(ATTRIBUTES).map(([name, size]) => {
		const attribute = new InstancedBufferAttribute(
			new Float32Array(ROOM * size),
			size,
		);
		attribute.setUsage(DynamicDrawUsage);
		geometry.setAttribute(name, attribute);
		return attribute;
	});
	return { geometry, each };
}

function createTextures() {
	const data = new Float32Array(PLACES * species.length * 4);
	const places = new DataTexture(
		data,
		PLACES,
		species.length,
		RGBAFormat,
		FloatType,
	);
	places.minFilter = places.magFilter = NearestFilter;
	places.needsUpdate = true;
	const pictures = new DataArrayTexture(
		shedPictures(),
		PICTURE,
		PICTURE,
		shapes.length,
	);
	pictures.format = RedFormat;
	pictures.minFilter = LinearMipmapLinearFilter;
	pictures.magFilter = LinearFilter;
	pictures.generateMipmaps = true;
	pictures.unpackAlignment = 1;
	pictures.needsUpdate = true;
	return { data, places, pictures };
}

/**
 * The petals and leaves in the air round the eye (./shed.ts), all in one draw; none at all when no tree near
 * by lets anything go. They are drawn after all that is solid, and hidden by it.
 */
export function createShed(
	scene: Scene,
	uniforms: Record<string, { value: unknown }>,
) {
	const { data, places, pictures } = createTextures();
	const past = createPast(PERIOD);
	const own = {
		uPlaces: { value: places },
		uShapes: { value: pictures },
		uShedding: { value: new Float32Array(16) },
		uShedAt: { value: 0 },
		uShedGone: { value: 0 },
		uGusts: { value: new Vector3() },
		uPast: { value: past.values },
		uPastRow: { value: 0 },
		uShedReach: { value: seen.none as number },
		uViewHeight: { value: 1080 },
	};
	const { geometry, each } = createGeometry(falls.petal.many);
	const material = new ShaderMaterial({
		uniforms: { ...uniforms, ...own },
		vertexShader: shedVertex,
		fragmentShader: shedFragment,
		side: DoubleSide,
		transparent: true,
		depthWrite: false,
	});
	const mesh = new Mesh(geometry, material);
	mesh.frustumCulled = false;
	const size = new Vector2();
	mesh.onBeforeRender = (renderer) => {
		const into = renderer.getRenderTarget();
		own.uViewHeight.value =
			into?.height ?? renderer.getDrawingBufferSize(size).height;
	};
	scene.add(mesh);

	const fallen = species.map((kind) => ({
		petals: fallenOf(kind, "petals"),
		leaves: fallenOf(kind, "leaves"),
	}));
	/** What each model lets go now, if anything. */
	let going: (keyof Shedding | undefined)[] = species.map(() => undefined);
	let shown = Number.NaN;
	/** The trees as last listed (./kit.ts), and from where. */
	let listed: {
		trees: readonly number[];
		x: number;
		z: number;
		margin: number;
		base: readonly [number, number];
	} = { trees: [], x: 0, z: 0, margin: 0, base: [0, 0] };
	let count = 0;
	/** The first picture has it even if there is nothing to see: its shader is ready before the first petal falls. */
	let ready = false;

	/** The nearest trees that let something go. */
	function choose() {
		const { trees, x, z, margin, base } = listed;
		const found: { from: number; far: number; what: Fallen }[] = [];
		for (let from = 0; from < trees.length; from += 8) {
			const model = trees[from]!;
			const what = going[model] && fallen[model]![going[model]];
			if (!what) continue;
			const far = Math.hypot(trees[from + 1]! - x, trees[from + 3]! - z);
			if (far < seen.none + margin) found.push({ from, far, what });
		}
		found.sort((a, b) => a.far - b.far);
		const flowering = found.some(({ what }) => what.shape === "petal");
		const room = flowering ? most.petals : most.leaves;
		// Where there are too many they are seen less far, and what the first one left out lets go is not missed.
		own.uShedReach.value = Math.min(
			seen.none,
			Math.max(1, (found[room]?.far ?? Number.POSITIVE_INFINITY) - margin),
		);
		count = Math.min(room, found.length);
		const [tree, look, shed, wide] = each as [
			InstancedBufferAttribute,
			InstancedBufferAttribute,
			InstancedBufferAttribute,
			InstancedBufferAttribute,
		];
		found.slice(0, count).forEach(({ from, what }, k) => {
			const [model, px, py, pz, scale, ...rest] = trees.slice(from, from + 8);
			tree.array.set([px!, py!, pz!, scale!], k * 4);
			look.array.set([...rest, model!], k * 4);
			const along = (px! + base[0]) * heading[0] + (pz! + base[1]) * heading[1];
			shed.array.set(
				[along / GUST_SPEED, shapes.indexOf(what.shape), ...what.long],
				k * 4,
			);
			wide.array[k] = what.wide;
		});
		for (const attribute of each) attribute.needsUpdate = count > 0;
		const many = Math.max(
			0,
			...found.slice(0, count).map(({ what }) => falls[what.shape].many),
		);
		geometry.setDrawRange(0, many * 12);
	}

	return {
		/** Has the trees of model `m` shed too. */
		add(m: number, model: TreeModel) {
			data.set(placesOf(model, species[m]!), m * PLACES * 4);
			places.needsUpdate = true;
		},
		/** Lists the trees that may shed until the next listing, `margin` metres on at the most. */
		plant(
			trees: readonly number[],
			x: number,
			z: number,
			margin: number,
			base: readonly [number, number],
		) {
			listed = { trees, x, z, margin, base };
			choose();
		},
		season(season: number) {
			if (season === shown) return;
			shown = season;
			const now = species.map(({ year }, m) => {
				const { petals, leaves } = sheddingAt(year, season);
				own.uShedding.value[m] = petals > HARDLY ? petals : leaves;
				return petals > HARDLY
					? ("petals" as const)
					: leaves > HARDLY
						? ("leaves" as const)
						: undefined;
			});
			if (now.every((what, m) => what === going[m])) return;
			going = now;
			choose();
		},
		/** Before each picture: the weather, and how late it is; whether there is anything to be seen of them at all. */
		blow(
			{ wind, rain }: { wind: number; rain: number },
			clock: number,
			visible: boolean,
		) {
			const at = clock / PERIOD;
			own.uShedAt.value = at - Math.floor(at);
			own.uShedGone.value = Math.floor(at) % 65536;
			own.uGusts.value.fromArray(wavesAt(clock));
			past.keep(clock, wind, rain);
			own.uPastRow.value = past.row;
			geometry.instanceCount = Math.max(count, ready ? 0 : 1);
			mesh.visible = !ready || (visible && count > 0);
			ready = true;
		},
		/** How many trees shed now, for tests. */
		get trees() {
			return count;
		},
		dispose() {
			scene.remove(mesh);
			geometry.dispose();
			material.dispose();
			places.dispose();
			pictures.dispose();
		},
	};
}

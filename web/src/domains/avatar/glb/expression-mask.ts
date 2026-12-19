import type { Mesh } from "three";

/**
 * A smile or a gasp on the rigged maid moves both the eyes and the mouth.
 * Crossfade just the mouth to speech. The skin and catchlights each span
 * both regions, so scaling the whole expression would also open closed eyes.
 */
export function createExpressionMask(
	mesh: Mesh,
	speech: Array<number | undefined>,
) {
	const { attributes, morphAttributes, morphTargetsRelative } = mesh.geometry;
	const position = attributes.position;
	const poses = morphAttributes.position;
	const weights = mesh.morphTargetInfluences;
	if (!morphTargetsRelative || !position || !poses || !weights) return;

	// In bind space the highest speech vertex is at 1.384 m and the
	// lowest eyelid vertex at 1.392 m. Include the whole lip rim and jaw.
	const jaw: number[] = [];
	for (let i = 0; i < position.count; i++) {
		if (position.getY(i) < 1.388) jaw.push(i);
	}
	if (!jaw.length) return;
	const rest = position.clone();
	const expressions = poses.flatMap((pose, index) =>
		speech.includes(index) ? [] : [{ pose, index }],
	);
	let applied = false;
	return (amount: number) => {
		if (!amount && !applied) return;
		// Three adds the relative morphs after the base position. Subtract
		// the overlapping displacement from the immutable rest pose each
		// frame so the mixer, vertex colours and outline layers stay in sync.
		const active = expressions.filter(({ index }) => amount && weights[index]);
		if (!active.length && !applied) return;
		for (const i of jaw) {
			let x = rest.getX(i);
			let y = rest.getY(i);
			let z = rest.getZ(i);
			for (const { pose, index } of active) {
				const weight = amount * weights[index]!;
				x -= weight * pose.getX(i);
				y -= weight * pose.getY(i);
				z -= weight * pose.getZ(i);
			}
			position.setXYZ(i, x, y, z);
		}
		position.needsUpdate = true;
		applied = active.length > 0;
	};
}

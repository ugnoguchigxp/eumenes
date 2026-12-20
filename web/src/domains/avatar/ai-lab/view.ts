import { PerspectiveCamera } from "three";

/** Both passes look out from the same fixed Blender seat. The farthest wall
 * and roof glass are 7.86 and 7.88 m deep along the view axis, respectively. */
export function createLabView(pitch: number) {
	const room = new PerspectiveCamera(60, 1, 0.1, 160);
	room.rotation.x = pitch;
	const exterior = room.clone();
	exterior.near = 8;
	exterior.updateProjectionMatrix();
	return {
		room,
		exterior,
		resize(aspect: number, tanHalf: number, shift: number) {
			for (const lens of [room, exterior]) {
				lens.aspect = aspect;
				lens.fov = (360 * Math.atan(tanHalf)) / Math.PI;
				lens.updateProjectionMatrix();
				lens.projectionMatrix.elements[8] = shift;
				lens.projectionMatrixInverse.copy(lens.projectionMatrix).invert();
			}
		},
	};
}

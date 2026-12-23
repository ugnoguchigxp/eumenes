import { PerspectiveCamera, Vector2 } from "three";
import layout from "./layout.json";

const { roomWidth, roomHeight } = layout;

export function createLabView(
	pitch: number,
	tanHalfWidth: number,
	imageAspect = roomWidth / roomHeight,
) {
	const crop = new Vector2(1, 1);
	const room = new PerspectiveCamera(45, 1, 0.1, 160);
	room.rotation.x = pitch;
	const exterior = room.clone();
	// The outermost glazing is just over 14.1 m along the camera axis.
	exterior.near = 14.2;
	return {
		crop,
		room,
		exterior,
		resize(aspect: number) {
			// Cover a viewport of size (aspect, 1) with one uniform room scale.
			const scale = Math.max(aspect / roomWidth, 1 / roomHeight);
			const height = 1 / (roomWidth * scale);
			// The bake rounds the height up to an even number of rows.
			// Crop the extra pixels without stretching the projection.
			crop.set(aspect * height, imageAspect * height);
			const tanHalf = tanHalfWidth * height;
			for (const lens of [room, exterior]) {
				lens.aspect = aspect;
				lens.fov = (360 * Math.atan(tanHalf)) / Math.PI;
				lens.updateProjectionMatrix();
			}
			return tanHalf;
		},
	};
}

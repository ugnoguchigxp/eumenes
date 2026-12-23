import layout from "./layout.json";

const { roomWidth, focus, cameraHeight, focalLength, sensorWidth } = layout;
const distance = (roomWidth * focalLength) / sensorWidth;

// The bake and the live character look straight down the same centre line.
export const labCamera = {
	x: focus.x,
	y: focus.y - Math.sqrt(distance ** 2 - (focus.height - cameraHeight) ** 2),
	height: cameraHeight,
};

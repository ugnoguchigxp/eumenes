import sharp from "sharp";
import { encodeBmp } from "../../../infrastructure/bmp";
export async function syntheticImages() {
	const data = {
		create: {
			width: 24,
			height: 18,
			channels: 3 as const,
			background: "#e02020",
		},
	};
	return [
		new File([await sharp(data).jpeg().toBuffer()], "red.jpg", {
			type: "image/jpeg",
		}),
		new File([await sharp(data).png().toBuffer()], "red.png", {
			type: "image/png",
		}),
		new File(
			[new Uint8Array(encodeBmp(await sharp(data).raw().toBuffer(), 24, 18))],
			"red.bmp",
			{ type: "image/bmp" },
		),
	];
}

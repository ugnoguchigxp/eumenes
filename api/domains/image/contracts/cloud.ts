export const cloudImageStorage = "cloud";
export const cloudImageIdPrefix = "cloud-";
export const cloudImageModelCalls = 2;
export const cloudImagePreviewAdapterRef = "adapter:cloud-image-preview@1";

export type CloudImageModel = {
	model: string;
	connectionId: string;
	epoch: number;
};

export type CloudImageOutput = {
	bytes: Uint8Array;
	mime: "image/png" | "image/webp";
	width: number;
	height: number;
};

export type CloudImagePort = {
	resolve(name?: string): CloudImageModel | null;
	current(choice: CloudImageModel): boolean;
	generate(input: {
		choice: CloudImageModel;
		prompt: string;
		format: "png" | "webp";
		deadline: number;
		signal: AbortSignal;
	}): Promise<CloudImageOutput>;
};

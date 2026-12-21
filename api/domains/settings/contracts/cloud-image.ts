import { z } from "zod";
import type { Settings } from "./index";

export const cloudImageSettings = z
	.strictObject({
		connectionId: z.uuid(),
		defaultModel: z.string().trim().min(1).max(200),
		models: z
			.array(
				z.strictObject({
					id: z.string().trim().min(1).max(200),
					label: z.string().trim().min(1).max(80),
				}),
			)
			.min(1)
			.max(16),
	})
	.superRefine(({ defaultModel, models }, context) => {
		const names = new Set<string>();
		for (const model of models) {
			for (const name of new Set(
				[model.id, model.label].map((s) => s.toLowerCase()),
			)) {
				if (names.has(name))
					context.addIssue({
						code: "custom",
						path: ["models"],
						message: "画像モデルの名前が重複しています",
					});
				names.add(name);
			}
		}
		if (!models.some(({ id }) => id === defaultModel))
			context.addIssue({
				code: "custom",
				path: ["defaultModel"],
				message: "登録済みの画像モデルを指定してください",
			});
	});

function isOpenAiImageEndpoint(value: string): boolean {
	const url = URL.parse(value);
	return (
		!!url &&
		url.origin === "https://api.openai.com" &&
		["/", "/v1", "/v1/"].includes(url.pathname) &&
		!url.username &&
		!url.password &&
		!url.search &&
		!url.hash
	);
}

export type CloudImageSettingsDocument = Pick<
	Settings,
	"cloudImage" | "connections"
>;

export function cloudImageConnection(settings: CloudImageSettingsDocument) {
	return settings.connections.find(
		(connection) =>
			connection.id === settings.cloudImage?.connectionId &&
			(connection.kind ?? "openai-compatible") === "openai-compatible" &&
			isOpenAiImageEndpoint(connection.baseUrl),
	);
}

export function validateCloudImageConnection(
	settings: CloudImageSettingsDocument,
	context: z.RefinementCtx,
) {
	if (settings.cloudImage && !cloudImageConnection(settings))
		context.addIssue({
			code: "custom",
			path: ["settings", "cloudImage", "connectionId"],
			message: "OpenAI API の接続を指定してください",
		});
}

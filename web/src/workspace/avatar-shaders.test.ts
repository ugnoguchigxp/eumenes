import { expect, test } from "bun:test";
import {
	avatarShaders,
	settingsSchema,
} from "../../../api/domains/settings/contracts";
import {
	avatarShaderOptions,
	avatarShaders as plugins,
} from "../components/domains/conversation/avatarShaderRegistry";
import { sceneShaders } from "../components/domains/conversation/sceneShaders";

test("the avatar's shaders to choose from are those the settings keep, each with its own drawing", () => {
	expect(avatarShaderOptions.map(({ id }) => id)).toEqual([...avatarShaders]);
	const drawn = plugins.map(({ id }) => id);
	for (const { id, vision } of avatarShaderOptions)
		expect(drawn).toContain(vision ? `vision-${vision}` : id);
});

test("the figure and what is behind it are offered the same looks by the same names in the same order", () => {
	const kept = settingsSchema.shape.general.shape.avatarVision.unwrap();
	expect(kept.options).toEqual(["none", ...sceneShaders.map(({ id }) => id)]);
	const shared = avatarShaderOptions.slice(1, 1 + sceneShaders.length);
	expect(shared.map(({ id, label }) => ({ id, label }))).toEqual([
		...sceneShaders,
	]);
	expect(avatarShaderOptions.slice(1 + sceneShaders.length)).toEqual([
		{ id: "plush", label: "ぬいぐるみ" },
		{ id: "clay", label: "クレイ" },
	]);
});

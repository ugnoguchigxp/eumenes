import * as T from "three";
import { expect, test } from "vitest";
import { createStudioLighting } from "./studioLighting";

function setup(avatar: boolean) {
	const renderer = {
		toneMapping: T.NoToneMapping,
		toneMappingExposure: 1,
		shadowMap: { enabled: false, type: T.PCFShadowMap, autoUpdate: true },
		capabilities: { maxTextureSize: 4096 },
	} as T.WebGLRenderer;
	const scene = new T.Scene();
	const rig = avatar
		? createStudioLighting(renderer, scene, "y", 768, "avatar")
		: createStudioLighting(renderer, scene);
	rig.enable(true);
	rig.fit(new T.Box3(new T.Vector3(-1, -1, -1), new T.Vector3(1, 1, 1)));
	const panels: T.RectAreaLight[] = [];
	scene.traverseVisible((node) => {
		if (node instanceof T.RectAreaLight) panels.push(node);
	});
	const key = scene.getObjectByProperty(
		"type",
		"DirectionalLight",
	) as T.DirectionalLight;
	const ambient = scene.getObjectByProperty(
		"type",
		"HemisphereLight",
	) as T.HemisphereLight;
	return { renderer, rig, key, ambient, panels };
}

test("avatar lighting keeps one 768px shadow and three area lights", () => {
	const { renderer, rig, key, panels } = setup(true);
	expect(panels).toHaveLength(3);
	expect(renderer.toneMappingExposure).toBe(0.91);
	expect(key.castShadow).toBe(true);
	expect(key.shadow.mapSize.toArray()).toEqual([768, 768]);
	expect(key.shadow.radius).toBe(2.7);
	expect(key.shadow.intensity).toBe(0.91);
	rig.dispose();
	expect(renderer.toneMappingExposure).toBe(1);
	expect(renderer.shadowMap.enabled).toBe(false);
});

test("reflected light follows just the current colour and resets exactly", () => {
	const { ambient, rig } = setup(true);
	const colors = () => [ambient.color.toArray(), ambient.groundColor.toArray()];
	const initial = colors();
	rig.setBackgroundColor("#0033ff");
	const blue = colors();
	expect(blue).not.toEqual(initial);
	rig.setBackgroundColor("#ff3300");
	expect(colors()).not.toEqual(blue);
	rig.setBackgroundColor("#0033ff");
	expect(colors()).toEqual(blue);
	rig.setBackgroundColor(null);
	expect(colors()).toEqual(initial);
	rig.dispose();
});

test("regular viewers retain the studio lights and shadow settings", () => {
	const { renderer, rig, key, panels } = setup(false);
	expect(panels.map((lamp) => lamp.intensity)).toEqual([17, 9, 24, 24, 6.1]);
	expect(renderer.toneMappingExposure).toBe(1.335);
	expect(key.shadow.mapSize.toArray()).toEqual([2048, 2048]);
	expect(key.shadow.radius).toBe(4.6);
	expect(key.shadow.intensity).toBe(1);
	rig.dispose();
});

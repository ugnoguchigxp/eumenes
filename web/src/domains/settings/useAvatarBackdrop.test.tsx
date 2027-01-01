import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, test, vi } from "bun:test";
import type { Settings } from "../../../../api/domains/settings/contracts";
import { useAvatarBackdrop, useAvatarTheme, useVoiceMute } from ".";
import { settingsFixture } from "./sections/fixture";

afterEach(cleanup);

function setup(saved: Settings, fail = false) {
	const client = {
		identity: "test",
		settings: vi.fn(async () => saved),
		applySettings: vi.fn(async (input: { settings: Settings }) => {
			if (fail) throw new Error("conflict");
			return { ...input.settings, revision: saved.revision + 1 };
		}),
	};
	const queries = new QueryClient();
	const wrapper = ({ children }: { children: ReactNode }) => (
		<QueryClientProvider client={queries}>{children}</QueryClientProvider>
	);
	const hook = renderHook(() => useAvatarBackdrop(client as never), {
		wrapper,
	});
	return { client, hook };
}

test("choosing and removing the image saves only that field, each on the latest revision", async () => {
	const saved = settingsFixture();
	const { client, hook } = setup(saved);
	await waitFor(() => expect(hook.result.current.ready).toBe(true));
	expect(hook.result.current.imageId).toBeNull();
	await act(() => hook.result.current.select(null));
	expect(client.applySettings).not.toHaveBeenCalled();

	await act(() => hook.result.current.select("image_1"));
	const first = client.applySettings.mock.calls[0]?.[0] as {
		expectedRevision: number;
		settings: Settings;
	};
	expect(first.expectedRevision).toBe(saved.revision);
	expect(first.settings).toEqual({
		...saved,
		general: { ...saved.general, avatarBackdropImageId: "image_1" },
	});
	await waitFor(() => expect(hook.result.current.imageId).toBe("image_1"));

	await act(() => hook.result.current.select(null));
	const second = client.applySettings.mock.calls[1]?.[0] as {
		expectedRevision: number;
		settings: Settings;
	};
	expect(second.expectedRevision).toBe(saved.revision + 1);
	expect(second.settings.general.avatarBackdropImageId).toBeNull();
	await waitFor(() => expect(hook.result.current.imageId).toBeNull());
});

test("a failed save reports an error and keeps the saved image", async () => {
	const saved = settingsFixture();
	saved.general.avatarBackdropImageId = "image_1";
	const { hook } = setup(saved, true);
	await waitFor(() => expect(hook.result.current.ready).toBe(true));
	await act(() => hook.result.current.select("image_2"));
	expect(hook.result.current.error).toBe("背景を保存できませんでした");
	expect(hook.result.current.imageId).toBe("image_1");
	expect(hook.result.current.busy).toBe(false);
});

test("the colour is saved, cleared by deleting its key, and reset removes the image and the colour together", async () => {
	const saved = settingsFixture();
	const { client, hook } = setup(saved);
	await waitFor(() => expect(hook.result.current.ready).toBe(true));
	expect(hook.result.current.color).toBeNull();
	await act(async () => {
		expect(await hook.result.current.selectColor(null)).toBe(true);
	});
	expect(client.applySettings).not.toHaveBeenCalled();

	await act(async () => {
		expect(await hook.result.current.selectColor("#ffeedd")).toBe(true);
	});
	const first = client.applySettings.mock.calls[0]?.[0] as {
		settings: Settings;
	};
	expect(first.settings).toEqual({
		...saved,
		general: { ...saved.general, avatarBackgroundColor: "#ffeedd" },
	});
	await waitFor(() => expect(hook.result.current.color).toBe("#ffeedd"));

	await act(() => hook.result.current.select("image_1"));
	await waitFor(() => expect(hook.result.current.imageId).toBe("image_1"));
	await act(() => hook.result.current.reset());
	const reset = client.applySettings.mock.calls[2]?.[0] as {
		settings: Settings;
	};
	expect(reset.settings.general.avatarBackdropImageId).toBeNull();
	expect("avatarBackgroundColor" in reset.settings.general).toBe(false);
	await waitFor(() => expect(hook.result.current.color).toBeNull());
	expect(hook.result.current.imageId).toBeNull();
});

test("a failed colour save reports false and keeps the saved colour", async () => {
	const saved = settingsFixture();
	saved.general.avatarBackgroundColor = "#123456";
	const { hook } = setup(saved, true);
	await waitFor(() => expect(hook.result.current.ready).toBe(true));
	await act(async () => {
		expect(await hook.result.current.selectColor("#654321")).toBe(false);
	});
	expect(hook.result.current.error).toBe("背景を保存できませんでした");
	expect(hook.result.current.color).toBe("#123456");
});

test("the theme and the ribbons' strength are saved as their own choice, and the background's reset leaves them", async () => {
	const saved = settingsFixture();
	saved.general.avatarBackgroundColor = "#123456";
	saved.general.avatarBackdropImageId = "image_1";
	const client = {
		identity: "test",
		settings: vi.fn(async () => saved),
		applySettings: vi.fn(async (input: { settings: Settings }) => ({
			...input.settings,
			revision: input.settings.revision + 1,
		})),
	};
	const queries = new QueryClient();
	const hook = renderHook(
		() => ({
			theme: useAvatarTheme(client as never),
			backdrop: useAvatarBackdrop(client as never),
		}),
		{
			wrapper: ({ children }: { children: ReactNode }) => (
				<QueryClientProvider client={queries}>{children}</QueryClientProvider>
			),
		},
	);
	await waitFor(() => expect(hook.result.current.theme.ready).toBe(true));
	expect(hook.result.current.theme.kind).toBe(saved.general.avatarTheme);
	expect(hook.result.current.theme.ribbons).toBe(saved.general.avatarRibbons);
	await act(() =>
		hook.result.current.theme.selectKind(saved.general.avatarTheme),
	);
	await act(() =>
		hook.result.current.theme.selectRibbons(saved.general.avatarRibbons),
	);
	expect(client.applySettings).not.toHaveBeenCalled();

	await act(() => hook.result.current.theme.selectRibbons("rich"));
	const first = client.applySettings.mock.calls[0]![0];
	expect(first.settings).toEqual({
		...saved,
		general: { ...saved.general, avatarRibbons: "rich" },
	});
	await waitFor(() => expect(hook.result.current.theme.ribbons).toBe("rich"));
	// Another theme keeps the ribbons' strength for the next time they are chosen.
	await act(() => hook.result.current.theme.selectKind("space"));
	const second = client.applySettings.mock.calls[1]![0];
	expect(second.settings.general).toEqual({
		...saved.general,
		avatarTheme: "space",
		avatarRibbons: "rich",
	});
	await waitFor(() => expect(hook.result.current.theme.kind).toBe("space"));
	await act(() => hook.result.current.backdrop.reset());
	const reset = client.applySettings.mock.calls[2]![0];
	expect(reset.settings.general.avatarBackdropImageId).toBeNull();
	expect("avatarBackgroundColor" in reset.settings.general).toBe(false);
	expect(reset.settings.general.avatarTheme).toBe("space");
	expect(reset.settings.general.avatarRibbons).toBe("rich");
	await act(() => hook.result.current.theme.selectKind("none"));
	await waitFor(() => expect(hook.result.current.theme.kind).toBe("none"));
});

test("the vision is saved on its own, and stays when the theme changes or the background is reset", async () => {
	const saved = settingsFixture();
	const client = {
		identity: "test",
		settings: vi.fn(async () => saved),
		applySettings: vi.fn(async (input: { settings: Settings }) => ({
			...input.settings,
			revision: input.settings.revision + 1,
		})),
	};
	const queries = new QueryClient();
	const hook = renderHook(
		() => ({
			theme: useAvatarTheme(client as never),
			backdrop: useAvatarBackdrop(client as never),
		}),
		{
			wrapper: ({ children }: { children: ReactNode }) => (
				<QueryClientProvider client={queries}>{children}</QueryClientProvider>
			),
		},
	);
	await waitFor(() => expect(hook.result.current.theme.ready).toBe(true));
	expect(hook.result.current.theme.vision).toBe("none");
	await act(() => hook.result.current.theme.selectVision("none"));
	expect(client.applySettings).not.toHaveBeenCalled();
	await act(() => hook.result.current.theme.selectVision("code"));
	expect(client.applySettings.mock.calls[0]![0].settings).toEqual({
		...saved,
		general: { ...saved.general, avatarVision: "code" },
	});
	await waitFor(() => expect(hook.result.current.theme.vision).toBe("code"));
	await act(() => hook.result.current.theme.selectKind("walk"));
	await waitFor(() => expect(hook.result.current.theme.kind).toBe("walk"));
	await act(() => hook.result.current.backdrop.reset());
	expect(
		client.applySettings.mock.calls.at(-1)![0].settings.general,
	).toMatchObject({ avatarTheme: "walk", avatarVision: "code" });
});

test("the train window's picks made one after another are all kept, saved on the latest revision", async () => {
	const saved = settingsFixture();
	let release: () => void = () => {};
	const client = {
		identity: "test",
		settings: vi.fn(async () => saved),
		applySettings: vi.fn(
			async (input: { settings: Settings; expectedRevision: number }) => {
				// The first save is slow: the second pick arrives while it is on its way.
				if (input.expectedRevision === saved.revision)
					await new Promise<void>((done) => {
						release = done;
					});
				return { ...input.settings, revision: input.expectedRevision + 1 };
			},
		),
	};
	const queries = new QueryClient();
	const hook = renderHook(() => useAvatarTheme(client as never), {
		wrapper: ({ children }: { children: ReactNode }) => (
			<QueryClientProvider client={queries}>{children}</QueryClientProvider>
		),
	});
	await waitFor(() => expect(hook.result.current.ready).toBe(true));
	await act(() => hook.result.current.selectTrain({ time: "night" }));
	await waitFor(() => expect(client.applySettings).toHaveBeenCalledTimes(1));
	await act(() =>
		hook.result.current.selectTrain({ weather: "rain", landscape: "sea" }),
	);
	// Both show at once.
	expect(hook.result.current.train).toMatchObject({
		time: "night",
		weather: "rain",
		landscape: "sea",
	});
	act(() => release());
	await waitFor(() => expect(client.applySettings).toHaveBeenCalledTimes(2));
	const second = client.applySettings.mock.calls[1]?.[0] as {
		expectedRevision: number;
		settings: Settings;
	};
	expect(second.expectedRevision).toBe(saved.revision + 1);
	expect(second.settings.general).toMatchObject({
		trainTime: "night",
		trainWeather: "rain",
		trainLandscape: "sea",
	});
	await waitFor(() =>
		expect(hook.result.current.train).toEqual({
			time: "night",
			season: "auto",
			weather: "rain",
			landscape: "sea",
		}),
	);
	expect(hook.result.current.busy).toBe(false);
});

test("a town reopens in its saved area and remembers the other walks", async () => {
	const saved = settingsFixture();
	saved.general.walkLand = "edo";
	saved.general.walkEdoArea = "wells";
	saved.general.walkSteampunkArea = "quai";
	const client = {
		identity: "test",
		settings: vi.fn(async () => saved),
		applySettings: vi.fn(
			async (input: { settings: Settings; expectedRevision: number }) => ({
				...input.settings,
				revision: input.expectedRevision + 1,
			}),
		),
	};
	const queries = new QueryClient();
	const hook = renderHook(() => useAvatarTheme(client as never), {
		wrapper: ({ children }: { children: ReactNode }) => (
			<QueryClientProvider client={queries}>{children}</QueryClientProvider>
		),
	});
	await waitFor(() => expect(hook.result.current.ready).toBe(true));
	expect(hook.result.current.walk).toMatchObject({
		land: "edo",
		edo: "wells",
		steampunk: "quai",
	});
	await act(() => hook.result.current.selectWalk({ edo: "omote" }));
	await waitFor(() => expect(client.applySettings).toHaveBeenCalledTimes(1));
	expect(client.applySettings.mock.calls[0]![0].settings.general).toMatchObject(
		{
			walkLand: "edo",
			walkEdoArea: "omote",
			walkSteampunkArea: "quai",
		},
	);
	expect(hook.result.current.walk.edo).toBe("omote");
	await waitFor(() => expect(hook.result.current.busy).toBe(false));
	await act(() =>
		hook.result.current.selectWalk({ land: "steampunk", steampunk: "ruelle" }),
	);
	await waitFor(() => expect(client.applySettings).toHaveBeenCalledTimes(2));
	expect(client.applySettings.mock.calls[1]![0].settings.general).toMatchObject(
		{
			walkLand: "steampunk",
			walkEdoArea: "omote",
			walkSteampunkArea: "ruelle",
		},
	);
});

test("a theme shows as soon as it is chosen, before it is saved, and a pick made meanwhile is saved after it", async () => {
	const saved = settingsFixture();
	const waiting: (() => void)[] = [];
	let revision = saved.revision;
	const client = {
		identity: "test",
		settings: vi.fn(async () => saved),
		applySettings: vi.fn(
			(input: { expectedRevision: number; settings: Settings }) =>
				new Promise<Settings>((resolve, reject) =>
					waiting.push(() =>
						input.expectedRevision === revision
							? resolve({ ...input.settings, revision: ++revision })
							: reject(new Error("conflict")),
					),
				),
		),
	};
	const queries = new QueryClient();
	const hook = renderHook(() => useAvatarTheme(client as never), {
		wrapper: ({ children }: { children: ReactNode }) => (
			<QueryClientProvider client={queries}>{children}</QueryClientProvider>
		),
	});
	await waitFor(() => expect(hook.result.current.ready).toBe(true));
	await act(() => hook.result.current.selectKind("space"));
	expect(hook.result.current.kind).toBe("space");
	expect(client.applySettings).toHaveBeenCalledTimes(1);
	// Four more while that is on its way: the last theme counts, and its place and area are chosen as well.
	await act(() => hook.result.current.selectKind("flight"));
	await act(() => hook.result.current.selectKind("walk"));
	await act(() => hook.result.current.selectWalk({ land: "steampunk" }));
	await act(() => hook.result.current.selectWalk({ steampunk: "quai" }));
	expect(hook.result.current.kind).toBe("walk");
	for (let k = 0; k < 4; k++)
		await act(async () => {
			waiting.shift()?.();
			await Promise.resolve();
		});
	await waitFor(() => expect(hook.result.current.busy).toBe(false));
	expect(hook.result.current).toMatchObject({ kind: "walk", error: null });
	expect(client.applySettings).toHaveBeenCalledTimes(3);
	expect(
		client.applySettings.mock.calls.at(-1)![0].settings.general,
	).toMatchObject({
		avatarTheme: "walk",
		walkLand: "steampunk",
		walkSteampunkArea: "quai",
		walkCyberpunkArea: "auto",
	});
});

test("a theme that could not be saved goes back to the saved one, and says so", async () => {
	const saved = settingsFixture();
	const client = {
		identity: "test",
		settings: vi.fn(async () => saved),
		applySettings: vi.fn(async () => {
			throw new Error("conflict");
		}),
	};
	const queries = new QueryClient();
	const hook = renderHook(() => useAvatarTheme(client as never), {
		wrapper: ({ children }: { children: ReactNode }) => (
			<QueryClientProvider client={queries}>{children}</QueryClientProvider>
		),
	});
	await waitFor(() => expect(hook.result.current.ready).toBe(true));
	await act(() => hook.result.current.selectKind("space"));
	await waitFor(() =>
		expect(hook.result.current.error).toBe("背景テーマを保存できませんでした"),
	);
	expect(hook.result.current.kind).toBe(saved.general.avatarTheme);
});

/** A server that keeps the settings and refuses a save made on an older revision; each answer waits for `next`. */
function server(saved: Settings) {
	let now = saved;
	const waiting: (() => void)[] = [];
	const client = {
		identity: "test",
		settings: vi.fn(async () => now),
		applySettings: vi.fn(
			(input: { expectedRevision: number; settings: Settings }) =>
				new Promise<Settings>((resolve, reject) =>
					waiting.push(() => {
						if (input.expectedRevision !== now.revision)
							return reject(new Error("conflict"));
						now = { ...input.settings, revision: now.revision + 1 };
						resolve(now);
					}),
				),
		),
	};
	return {
		client,
		get now() {
			return now;
		},
		/** Someone else's save, from another device. */
		elsewhere(change: (settings: Settings) => void) {
			now = structuredClone(now);
			change(now);
			now.revision++;
		},
		next: () =>
			act(async () => {
				waiting.shift()?.();
				await new Promise((resolve) => setTimeout(resolve, 5));
			}),
	};
}

test("a pick made while a save is refused is saved on what is there now", async () => {
	const there = server(settingsFixture());
	const queries = new QueryClient();
	const hook = renderHook(() => useAvatarTheme(there.client as never), {
		wrapper: ({ children }: { children: ReactNode }) => (
			<QueryClientProvider client={queries}>{children}</QueryClientProvider>
		),
	});
	await waitFor(() => expect(hook.result.current.ready).toBe(true));
	there.elsewhere(({ voice }) => {
		voice.autoSpeak = !voice.autoSpeak;
	});
	const { autoSpeak } = there.now.voice;
	await act(() => hook.result.current.selectKind("space"));
	await act(() => hook.result.current.selectKind("flight"));
	for (let k = 0; k < 3; k++) await there.next();
	await waitFor(() => expect(hook.result.current.busy).toBe(false));
	expect(hook.result.current).toMatchObject({ kind: "flight", error: null });
	expect(there.now.general.avatarTheme).toBe("flight");
	expect(there.now.voice.autoSpeak).toBe(autoSpeak);
});

test("parts of the screen that save at once are saved one after the other, and none is lost", async () => {
	const there = server(settingsFixture());
	const { autoSpeak } = there.now.voice;
	const queries = new QueryClient();
	const hook = renderHook(
		() => ({
			theme: useAvatarTheme(there.client as never),
			backdrop: useAvatarBackdrop(there.client as never),
			mute: useVoiceMute(there.client as never),
		}),
		{
			wrapper: ({ children }: { children: ReactNode }) => (
				<QueryClientProvider client={queries}>{children}</QueryClientProvider>
			),
		},
	);
	await waitFor(() => expect(hook.result.current.theme.ready).toBe(true));
	await act(async () => {
		hook.result.current.theme.selectKind("space");
		void hook.result.current.backdrop.select("image_1");
		void hook.result.current.mute.toggle();
	});
	expect(there.client.applySettings).toHaveBeenCalledTimes(1);
	for (let k = 0; k < 3; k++) await there.next();
	expect(there.client.applySettings).toHaveBeenCalledTimes(3);
	expect(there.now.general).toMatchObject({
		avatarTheme: "space",
		avatarBackdropImageId: "image_1",
	});
	expect(there.now.voice.autoSpeak).toBe(!autoSpeak);
	for (const { error } of Object.values(hook.result.current))
		expect(error).toBeNull();
});

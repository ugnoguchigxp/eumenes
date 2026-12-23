import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, test, vi } from "bun:test";
import type { Settings } from "../../../../api/domains/settings/contracts";
import { useAvatarOutfit } from ".";
import { settingsFixture } from "./sections/fixture";

afterEach(cleanup);

function setup(
	saved: Settings,
	fail = false,
	answer: Promise<void> = Promise.resolve(),
) {
	const client = {
		identity: "test",
		settings: vi.fn(async () => saved),
		applySettings: vi.fn(async (input: { settings: Settings }) => {
			await answer;
			if (fail) throw new Error("conflict");
			return { ...input.settings, revision: saved.revision + 1 };
		}),
	};
	const queries = new QueryClient();
	const hook = renderHook(() => useAvatarOutfit(client as never), {
		wrapper: ({ children }: { children: ReactNode }) => (
			<QueryClientProvider client={queries}>{children}</QueryClientProvider>
		),
	});
	return { client, hook };
}

test("the chosen clothes are saved alone, and what is worn already is not saved again", async () => {
	const saved = settingsFixture();
	saved.general.avatarOutfit = "duffle";
	const { client, hook } = setup(saved);
	await waitFor(() => expect(hook.result.current.worn).toBe("duffle"));
	await act(async () => hook.result.current.onWear("duffle"));
	expect(client.applySettings).not.toHaveBeenCalled();
	await act(async () => hook.result.current.onWear("knit"));
	expect(client.applySettings.mock.calls[0]?.[0]).toMatchObject({
		expectedRevision: saved.revision,
		settings: {
			...saved,
			general: { ...saved.general, avatarOutfit: "knit" },
		},
	});
	await waitFor(() => expect(hook.result.current.worn).toBe("knit"));
	expect(hook.result.current.error).toBeNull();
});

test("a failed save says so and leaves her in what she wore", async () => {
	const saved = settingsFixture();
	saved.general.avatarOutfit = "duffle";
	const { hook } = setup(saved, true);
	await waitFor(() => expect(hook.result.current.worn).toBe("duffle"));
	await act(async () => hook.result.current.onWear("knit"));
	await waitFor(() =>
		expect(hook.result.current.error).toBe("服装を保存できませんでした"),
	);
	expect(hook.result.current.worn).toBe("duffle");
});

test("she changes at once, however long the save takes, and the last choice made meanwhile is kept", async () => {
	const saved = settingsFixture();
	saved.general.avatarOutfit = "duffle";
	const answer = Promise.withResolvers<void>();
	const { client, hook } = setup(saved, false, answer.promise);
	await waitFor(() => expect(hook.result.current.worn).toBe("duffle"));
	act(() => hook.result.current.onWear("knit"));
	expect(hook.result.current.worn).toBe("knit");
	act(() => hook.result.current.onWear("maid"));
	expect(hook.result.current.worn).toBe("maid");
	await act(async () => answer.resolve());
	await waitFor(() => expect(client.applySettings).toHaveBeenCalledTimes(2));
	expect(
		client.applySettings.mock.calls.map(
			([{ settings }]) => settings.general.avatarOutfit,
		),
	).toEqual(["knit", "maid"]);
	expect(hook.result.current.worn).toBe("maid");
	expect(hook.result.current.error).toBeNull();
});

import { useEffect, type ReactNode } from "react";
import { AudioProvider, useUpdateAudio, type UpdateAudio } from "..";

/** The real provider for a component under test, with its update function handed out. */
export function audioWrapper() {
	let update: UpdateAudio | undefined;
	function Handle() {
		const current = useUpdateAudio();
		useEffect(() => {
			update = current;
		}, [current]);
		return null;
	}
	return {
		update: (change: Parameters<UpdateAudio>[0]) => {
			if (!update) throw new Error("audio_provider_not_rendered");
			update(change);
		},
		wrapper: ({ children }: { children: ReactNode }) => (
			<AudioProvider>
				<Handle />
				{children}
			</AudioProvider>
		),
	};
}

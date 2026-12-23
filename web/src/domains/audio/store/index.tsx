import {
	createContext,
	useCallback,
	useContext,
	useState,
	type ReactNode,
} from "react";
import type { AudioState } from "../controller";

type AudioStatus = Omit<AudioState, "level">;
/** Changes the named fields and keeps the others. The function stays the same between renders. */
export type UpdateAudio = (change: Partial<AudioState>) => void;

const StatusContext = createContext<AudioStatus | null>(null);
const LevelContext = createContext(0);
const UpdateContext = createContext<UpdateAudio | null>(null);

/**
 * What the microphone and the speaker are doing, for every screen below. The level changes many
 * times a second, so it is a context of its own: only the meter renders again with it.
 */
export function AudioProvider({ children }: { children: ReactNode }) {
	const [status, setStatus] = useState<AudioStatus>({ phase: "idle" });
	const [level, setLevel] = useState(0);
	const update = useCallback<UpdateAudio>(({ level, ...change }) => {
		if (level !== undefined) setLevel(level);
		setStatus((current) => {
			const next = { ...current, ...change };
			return next.phase === current.phase &&
				next.inputPhase === current.inputPhase &&
				next.error === current.error
				? current
				: next;
		});
	}, []);
	return (
		<UpdateContext value={update}>
			<StatusContext value={status}>
				<LevelContext value={level}>{children}</LevelContext>
			</StatusContext>
		</UpdateContext>
	);
}

function provided<T>(value: T | null): T {
	if (value === null) throw new Error("audio_provider_missing");
	return value;
}
export const useAudioStatus = () => provided(useContext(StatusContext));
export const useAudioLevel = () => useContext(LevelContext);
export const useUpdateAudio = () => provided(useContext(UpdateContext));

/**
 * The part selected on the shown parametric 3D model, published by the viewer so the
 * screen can report it as its focus. One screen of this adapter is mounted at a time.
 */
export type Parametric3dSelection = {
	targetKind: "works" | "projects";
	targetId: string;
	/** Set while a saved version (not the draft or the latest save) is shown. */
	version?: number;
	part: string;
};

let current: Parametric3dSelection | null = null;
const listeners = new Set<() => void>();

export function publishSelection(next: Parametric3dSelection | null) {
	if (
		current?.targetKind === next?.targetKind &&
		current?.targetId === next?.targetId &&
		current?.version === next?.version &&
		current?.part === next?.part
	)
		return;
	current = next;
	for (const listener of listeners) listener();
}
export const readSelection = () => current;
export function subscribeSelection(listener: () => void) {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

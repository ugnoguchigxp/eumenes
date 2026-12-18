import {
	lazy,
	Suspense,
	useCallback,
	useEffect,
	useRef,
	type ComponentProps,
} from "react";
import { preload } from "react-dom";
import type { BackgroundKind } from "../../../api/domains/settings/contracts";
import type { SpatialItem, SpatialOptions } from "../domains/background";
import {
	createHiyori,
	cubismCoreUrl,
	hiyoriModelUrl,
	prepareHiyori,
	type AvatarCue,
} from "../domains/avatar";
import type {
	AvatarBackdrop,
	AvatarRibbons,
} from "./domains/conversation/HiyoriAvatarBackground";
import { ErrorBoundary } from "./ErrorBoundary";

const HiyoriAvatarBackground = lazy(() => {
	// Start both prerequisites alongside the avatar module, while it is still loading.
	preload(cubismCoreUrl, { as: "script" });
	preload(hiyoriModelUrl, { as: "fetch", crossOrigin: "anonymous" });
	return import("./domains/conversation/HiyoriAvatarBackground").then(
		(module) => ({
			default: module.HiyoriAvatarBackground,
		}),
	);
});

const GlbAvatarBackground = lazy(
	() => import("./domains/conversation/GlbAvatarBackground"),
);

const SpatialBackground = lazy(() =>
	import("../domains/background").then((module) => ({
		default: module.SpatialBackground,
	})),
);

function SelectedHiyoriBackground(
	props: Omit<ComponentProps<typeof HiyoriAvatarBackground>, "createModel">,
) {
	const preparing = useRef<ReturnType<typeof prepareHiyori> | undefined>(
		undefined,
	);
	const { active } = props;
	useEffect(() => {
		if (!active) return;
		const abort = new AbortController();
		const request = prepareHiyori(abort.signal);
		// The lazy view can mount after an asset request has already failed.
		void request.catch(() => {});
		preparing.current = request;
		return () => {
			abort.abort();
			preparing.current = undefined;
		};
	}, [active]);
	const createModel = useCallback<typeof createHiyori>(async (host, signal) => {
		// A cached view can run its effect before the parent has started preparation.
		await Promise.resolve();
		signal.throwIfAborted();
		const request = preparing.current;
		if (!request) return createHiyori(host, signal);
		try {
			const create = await request;
			return create(host, signal);
		} finally {
			if (preparing.current === request) preparing.current = undefined;
		}
	}, []);
	return (
		<Suspense fallback={null}>
			<HiyoriAvatarBackground {...props} createModel={createModel} />
		</Suspense>
	);
}

/** Only the selected background is mounted; switching never owns conversation/audio. */
export function ConversationBackground({
	kind,
	spatial,
	items,
	interactive = false,
	backdrop,
	...avatar
}: {
	kind: BackgroundKind;
	spatial?: Partial<SpatialOptions>;
	/** Monitored states for Spatial; absent: its unconfirmed samples. */
	items?: readonly SpatialItem[];
	/** Background mode: the chat is hidden and the background takes pointer input. */
	interactive?: boolean;
	/** The saved image behind the selected avatar. */
	backdrop?: AvatarBackdrop;
	/** The ribbons of light behind the selected avatar; Spatial has none. */
	ribbons?: AvatarRibbons;
	active: boolean;
	cue?: AvatarCue | null;
	phase?: "neutral" | "listening" | "thinking";
}) {
	if (!avatar.active) return null;
	if (kind === "live2d-hiyori")
		return (
			<ErrorBoundary label="avatar">
				<SelectedHiyoriBackground
					{...avatar}
					interactive={interactive}
					backdrop={backdrop}
				/>
			</ErrorBoundary>
		);
	if (kind === "glb-midnight" || kind === "glb-maid")
		return (
			<ErrorBoundary label="avatar" key={kind}>
				<Suspense fallback={null}>
					<GlbAvatarBackground
						{...avatar}
						kind={kind}
						interactive={interactive}
						backdrop={backdrop}
					/>
				</Suspense>
			</ErrorBoundary>
		);
	return (
		<ErrorBoundary label="background">
			<Suspense fallback={null}>
				<SpatialBackground
					active={avatar.active}
					options={spatial}
					items={items}
					interactive={interactive}
				/>
			</Suspense>
		</ErrorBoundary>
	);
}

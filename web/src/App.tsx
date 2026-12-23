import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { lazy, Suspense, useEffect, useState } from "react";
import { createClient } from "../../client";
import { AudioProvider } from "./domains/audio";
import { RecognitionChatInbox } from "./domains/object-recognition/chat-inbox";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { Workspace } from "./workspace/Workspace";
import { ServerReady } from "./workspace/ServerReady";
import { drawingLocation } from "./domains/excalidraw/location";
import { worksId } from "./domains/prototype/resource-screen";

const DrawingEditor = lazy(() => import("./domains/excalidraw/DrawingEditor"));
const Works = lazy(() => import("./domains/prototype/Works"));
export function App() {
	const [hash, setHash] = useState(window.location.hash);
	useEffect(() => {
		const change = () => setHash(window.location.hash);
		window.addEventListener("hashchange", change);
		return () => window.removeEventListener("hashchange", change);
	}, []);
	const drawing = drawingLocation(hash);
	const worksTarget =
		hash.startsWith("#works/") && worksId.test(hash.slice(7))
			? hash.slice(7)
			: undefined;
	const [queryClient] = useState(
		() =>
			new QueryClient({
				defaultOptions: {
					queries: { refetchOnWindowFocus: true, staleTime: 2_000 },
				},
			}),
	);
	const [client] = useState(() => createClient(window.location.origin));
	return (
		<QueryClientProvider client={queryClient}>
			<AudioProvider>
				<RecognitionChatInbox>
					{drawing ? (
						<ErrorBoundary label="編集画面">
							<Suspense fallback={<output>編集画面を読み込み中です。</output>}>
								<DrawingEditor
									key={hash}
									client={client}
									location={drawing}
									embedded={
										window.location.pathname === "/excalidraw" &&
										new URLSearchParams(window.location.search).get(
											"embedded",
										) === "1"
									}
								/>
							</Suspense>
						</ErrorBoundary>
					) : (
						<ServerReady client={client}>
							{hash === "#works" || worksTarget ? (
								<ErrorBoundary label="Works">
									<Suspense fallback={<output>Worksを読み込み中です。</output>}>
										<Works client={client} target={worksTarget} />
									</Suspense>
								</ErrorBoundary>
							) : (
								<Workspace client={client} />
							)}
						</ServerReady>
					)}
				</RecognitionChatInbox>
			</AudioProvider>
		</QueryClientProvider>
	);
}

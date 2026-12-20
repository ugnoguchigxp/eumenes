import { useProjectRunRefresh } from "../../../web/src/domains/projects/run-refresh";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createClient } from "../../../client";
import {
	ProjectWorkspace,
	projectFocus,
} from "../../../web/src/domains/projects/workspace";
import { useConversationArtifactOpens } from "../../../web/src/workspace/useConversationArtifactOpens";
import { useSubmit } from "../../../web/src/domains/dialogue/hooks";
import type { ArtifactTab } from "../../../web/src/domains/artifact";
import {
	confirmedViewing,
	useScreenReporter,
} from "../../../web/src/workspace/useScreenReporter";
import {
	useScreenObservation,
	type PublicScreenState,
} from "../../../web/src/domains/toolchain-artifacts/screen-observation";
import type { Run } from "../../../api/domains/dialogue/contracts";
import "@eumenes/design-system/styles";
const client = createClient(location.origin, "fixture-access");
const tab = {
	id: "projects",
	title: "プロジェクト",
	kind: "toolchain",
	artifactRevisionId: "artifact:projects.workspace@3",
} satisfies ArtifactTab;
function Fixture() {
	const [text, edit] = useState("");
	const [history, show] = useState<string[]>([]);
	const [runs, update] = useState<Run[]>([]);
	useProjectRunRefresh(client.identity, runs);
	const [visible, setVisible] = useState(true);
	const [screen, reportView] = useState<PublicScreenState>({
		selection: "loading",
	});
	useScreenObservation(tab.id, visible, {
		...screen,
		artifactRevisionId: tab.artifactRevisionId,
		phase: "ready",
		adapterRef: "adapter:projects@1",
	});
	const readScreen = useScreenReporter(client, "main", visible ? tab : null);
	const submit = useSubmit(client, "main");
	useConversationArtifactOpens(
		runs,
		async () => false,
		() => {},
		(target) => {
			if (target.kind === "project") void projectFocus(target.ref);
		},
	);
	async function send() {
		const viewing = await confirmedViewing({ screen: readScreen() ?? null });
		const run = await submit.mutateAsync({ text, viewing, attachmentIds: [] });
		edit("");
		const value = await client.conversation("main");
		show(value.messages.map((m) => m.text));
		if (run.projectIntake) {
			const completed = await client.run(run.id);
			update((previous) => [
				...previous.filter(({ id }) => id !== run.id),
				completed,
			]);
		}
	}
	return (
		<main>
			<input
				aria-label="発言"
				value={text}
				onChange={(e) => edit(e.target.value)}
			/>
			<button
				disabled={submit.isPending || (visible && !screen.focus)}
				onClick={() => void send().catch(() => {})}
			>
				送信
			</button>
			<section aria-label="会話">
				{history.map((body, i) => (
					<p key={i}>{body}</p>
				))}
			</section>
			{visible && (
				<>
					<button onClick={() => setVisible(false)}>
						プロジェクトを閉じる
					</button>
					<div style={{ height: "560px" }}>
						<ProjectWorkspace
							client={client}
							conversationId="main"
							reportView={reportView}
						/>
					</div>
				</>
			)}
		</main>
	);
}
createRoot(document.getElementById("root")!).render(
	<QueryClientProvider
		client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
	>
		<Fixture />
	</QueryClientProvider>,
);

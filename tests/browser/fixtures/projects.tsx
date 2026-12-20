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
import type { Run } from "../../../api/domains/dialogue/contracts";
import "@eumenes/design-system/styles";
const client = createClient(location.origin, "fixture-access");
function Fixture() {
	const [text, edit] = useState("");
	const [history, show] = useState<string[]>([]);
	const [runs, update] = useState<Run[]>([]);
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
		await submit.mutateAsync(text);
		edit("");
		const value = await client.conversation("main");
		show(value.messages.map((m) => m.text));
		update(
			await Promise.all(
				[...new Set(value.messages.map((m) => m.runId))].flatMap((id) =>
					id ? [client.run(id)] : [],
				),
			),
		);
	}
	return (
		<main>
			<input
				aria-label="発言"
				value={text}
				onChange={(e) => edit(e.target.value)}
			/>
			<button
				disabled={submit.isPending}
				onClick={() => void send().catch(() => {})}
			>
				送信
			</button>
			<section aria-label="会話">
				{history.map((body, i) => (
					<p key={i}>{body}</p>
				))}
			</section>
			<div style={{ height: "560px" }}>
				<ProjectWorkspace client={client} conversationId="main" />
			</div>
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

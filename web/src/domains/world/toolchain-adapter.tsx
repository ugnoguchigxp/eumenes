import { useEffect, useId, useState } from "react";
import type { ConversationSourceContext } from "../../../../api/domains/conversation/contracts";
import type { EumenesClient } from "../../../../client";
import { Button } from "../../design-system";
import { genericWebAdapter } from "../toolchain-artifacts/generic-adapter";
import type { WebArtifactAdapter } from "../toolchain-artifacts/registry";

const SOURCE = "world-review-context";
type ContextResult = {
	available: boolean;
	sources: Array<{
		messageId: string;
		context: ConversationSourceContext | null;
	}>;
};
type ContextProps = {
	client: EumenesClient;
	revisionId: string;
	rowId: string;
	side: "left" | "right";
};

function SourceTranscript({ client, revisionId, rowId, side }: ContextProps) {
	const [result, setResult] = useState<ContextResult | "failed" | null>(null);
	useEffect(() => {
		const request = new AbortController();
		client
			.toolchainArtifactSource(revisionId, SOURCE, undefined, request.signal, {
				key: rowId,
				side,
			})
			.then(({ data }) => {
				if (!request.signal.aborted) setResult(data as ContextResult);
			})
			.catch(() => {
				if (!request.signal.aborted) setResult("failed");
			});
		return () => request.abort();
	}, [client, revisionId, rowId, side]);
	if (!result) return <output>元の会話を読み込んでいます。</output>;
	if (result === "failed")
		return (
			<p role="alert">
				会話を読み込めませんでした。閉じてからもう一度開いてください。
			</p>
		);
	if (!result.available)
		return (
			<output>
				この候補の出典は現在確認できません。点検一覧を読み直してください。
			</output>
		);
	if (!result.sources.length)
		return <p>この主張には会話の出典がありません。</p>;
	return result.sources.map(({ messageId, context }) => (
		<section
			key={messageId}
			aria-label={`元の会話 ${context?.conversationId ?? ""}`}
		>
			{context ? (
				<>
					<p>会話ID {context.conversationId}</p>
					<ol>
						{context.messages.map((message) => (
							<li key={message.messageId}>
								<p>
									{message.messageId === messageId && (
										<strong>出典の発言　</strong>
									)}
									{message.speaker === "user" ? "利用者" : "Eumenes"}
									{"　"}
									<time dateTime={message.createdAt}>
										{new Date(message.createdAt).toLocaleString("ja-JP")}
									</time>
								</p>
								<p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
									{message.text}
									{message.truncated && "…（続き省略）"}
								</p>
							</li>
						))}
					</ol>
				</>
			) : (
				<p>この出典の会話は現在確認できません。</p>
			)}
		</section>
	));
}

function SourceDisclosure(props: ContextProps) {
	const region = useId();
	const [open, setOpen] = useState(false);
	const side = props.side === "left" ? "左" : "右";
	return (
		<div>
			<Button
				type="button"
				variant="secondary"
				aria-expanded={open}
				aria-controls={region}
				onClick={() => setOpen(!open)}
			>
				{`${side}の出典の会話を${open ? "閉じる" : "開く"}`}
			</Button>
			<div id={region} hidden={!open}>
				{open && <SourceTranscript {...props} />}
			</div>
		</div>
	);
}

export const worldWebAdapter: WebArtifactAdapter = {
	adapterRef: "adapter:world@1",
	useArtifact(context) {
		const state = genericWebAdapter.useArtifact(context);
		const { artifact, artifactRevisionId, client } = context;
		if (!artifact.sourceBindings.some((binding) => binding.source === SOURCE))
			return state;
		return {
			...state,
			hostViews: {
				"collection-detail": ({ source, rowId }) =>
					source === "world-reviews" || source === "world-consolidations" ? (
						<>
							<SourceDisclosure
								client={client}
								revisionId={artifactRevisionId}
								rowId={rowId}
								side="left"
							/>
							<SourceDisclosure
								client={client}
								revisionId={artifactRevisionId}
								rowId={rowId}
								side="right"
							/>
						</>
					) : null,
			},
		};
	},
};

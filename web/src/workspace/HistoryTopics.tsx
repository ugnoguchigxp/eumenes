import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { EumenesClient } from "../../../client";
import { queryRoots } from "../queryKeys";

const labels = {
	decision: "決定",
	pending: "保留",
	correction: "訂正",
	discussion: "議論",
};

export function HistoryTopics({
	client,
	conversationId,
}: {
	client: EumenesClient;
	conversationId: string;
}) {
	const [open, setOpen] = useState(false);
	const topics = useQuery({
		queryKey: [
			queryRoots.conversation,
			client.identity,
			conversationId,
			"topics",
		],
		queryFn: ({ signal }) => client.historyTopics(conversationId, signal),
		enabled: open,
		gcTime: 0,
	});
	const groups = Map.groupBy(topics.data ?? [], (entry) => entry.topicId);
	return (
		<details onToggle={(event) => setOpen(event.currentTarget.open)}>
			<summary>話題から会話を探す</summary>
			{open &&
				(topics.isFetching ? (
					<p>読み込み中</p>
				) : topics.isError ? (
					<p>話題を読み込めませんでした。</p>
				) : groups.size === 0 ? (
					<p>整理済みの話題はありません。</p>
				) : (
					[...groups].map(([id, entries]) => (
						<details key={id}>
							<summary>{entries[0]?.title}</summary>
							<ul>
								{entries.toReversed().map((entry) => (
									<li key={entry.id}>
										<span>
											{labels[entry.kind]}　{entry.text}
										</span>
										{entry.sources.map((source) => (
											<details key={source.id}>
												<summary>
													<time dateTime={source.at}>
														{new Date(source.at).toLocaleString("ja-JP")}
													</time>
													の原文
												</summary>
												<blockquote>{source.text}</blockquote>
											</details>
										))}
									</li>
								))}
							</ul>
						</details>
					))
				))}
		</details>
	);
}

import { Button } from "@eumenes/design-system";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { EumenesClient } from "../../../../client";
import { queryRoots } from "../../queryKeys";
export function ConsultationHistory({
	client,
	conversationId,
}: {
	client: EumenesClient;
	conversationId: string;
}) {
	const cache = useQueryClient();
	const [selected, setSelected] = useState<string>();
	const query = useQuery({
		queryKey: ["projects-consultations", client.identity, conversationId],
		enabled: !!client.projects.consultations,
		queryFn: ({ signal }) =>
			client.projects.consultations(conversationId, signal),
	});
	const discard = useMutation({
		mutationFn: ({ id, revision }: { id: string; revision: number }) =>
			client.projects.discardConsultation(conversationId, id, revision),
		onSuccess: () => {
			setSelected(undefined);
			void query.refetch();
			for (const root of [queryRoots.conversation, queryRoots.dialogue])
				void cache.invalidateQueries({ queryKey: [root, client.identity] });
		},
	});
	if (!query.data?.length) return null;
	return (
		<details>
			<summary>案件にする前の相談</summary>
			{query.data.map((c) => (
				<div key={c.id}>
					<p>{c.summary}</p>
					{selected === c.id ? (
						<>
							<p>
								この相談の発言、返答、提案をすべて削除します。元に戻せません。
							</p>
							<Button
								variant="secondary"
								disabled={discard.isPending}
								onClick={() => discard.mutate(c)}
							>
								削除する
							</Button>
							<Button variant="ghost" onClick={() => setSelected(undefined)}>
								戻る
							</Button>
						</>
					) : (
						<Button variant="ghost" onClick={() => setSelected(c.id)}>
							相談を削除
						</Button>
					)}
				</div>
			))}
			{discard.isError && (
				<p role="alert">相談が更新されました。もう一度確認してください。</p>
			)}
		</details>
	);
}

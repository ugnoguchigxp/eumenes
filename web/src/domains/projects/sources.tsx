import { Button } from "@eumenes/design-system";
import { useQueryClient } from "@tanstack/react-query";
import { queryRoots } from "../../queryKeys";
import { useState } from "react";
import type { EumenesClient } from "../../../../client";

export function ProjectSources({
	client,
	detail,
	disabled,
	manage,
}: {
	client: EumenesClient;
	detail: Awaited<ReturnType<EumenesClient["projects"]["detail"]>>;
	disabled: boolean;
	manage(operation: () => Promise<void>): Promise<boolean>;
}) {
	const cache = useQueryClient();
	const [confirmation, setConfirmation] = useState<{
		label: string;
		run(): Promise<void>;
	} | null>(null);
	const latest = detail.requests.find(
		({ sourceState }) => !sourceState || sourceState === "current",
	);
	const projectId = detail.project.id;
	return (
		<>
			{latest && (
				<Button
					variant="ghost"
					disabled={disabled}
					onClick={() =>
						setConfirmation({
							label: "この依頼と、それを根拠にした依頼を撤回しますか？",
							run: () => client.projects.withdraw(projectId, latest.id),
						})
					}
				>
					依頼を撤回
				</Button>
			)}
			<Button
				variant="ghost"
				disabled={disabled}
				onClick={() =>
					setConfirmation({
						label: "プロジェクトの計画・判断・報告をすべて削除しますか？",
						run: () => client.projects.forget(projectId),
					})
				}
			>
				プロジェクトを忘れる
			</Button>
			<ul>
				{detail.messages.map((message) => (
					<li key={message.id} className="projects-text">
						{message.text}
						{message.role === "user" && (
							<Button
								variant="ghost"
								disabled={disabled}
								onClick={() =>
									setConfirmation({
										label:
											"この入力と、内容を分離できない計画・判断・報告を削除しますか？",
										run: () =>
											client.projects.forgetSource(projectId, message.id),
									})
								}
							>
								この入力を忘れる
							</Button>
						)}
					</li>
				))}
			</ul>
			{confirmation && (
				<fieldset>
					<legend>履歴の操作を確認</legend>
					<p>{confirmation.label}</p>
					<Button
						disabled={disabled}
						onClick={() =>
							void manage(async () => {
								await confirmation.run();
								await Promise.all(
									[
										queryRoots.projectDocuments,
										queryRoots.resources,
										queryRoots.conversation,
									].map((root) =>
										cache.invalidateQueries({
											queryKey: [root, client.identity],
										}),
									),
								);
							}).then((ok) => {
								if (ok) setConfirmation(null);
							})
						}
					>
						確定
					</Button>
					<Button
						variant="secondary"
						disabled={disabled}
						onClick={() => setConfirmation(null)}
					>
						キャンセル
					</Button>
				</fieldset>
			)}
		</>
	);
}

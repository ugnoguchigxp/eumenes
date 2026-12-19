import { type Ref, useEffect, useState } from "react";
import { Button } from "@eumenes/design-system";
import type { EumenesClient } from "../../../../client";
import { projectAssignee, type ProjectExecution } from "./tasks";

const limit = 512 * 1024;
export function ProjectExecutionScreen({
	client,
	execution,
	active,
	back,
	ref,
}: {
	client: EumenesClient;
	execution: ProjectExecution;
	active: boolean;
	back(): void;
	ref: Ref<HTMLButtonElement>;
}) {
	return (
		<section className="projects-execution" aria-label="CLI表示">
			<header className="projects-toolbar projects-execution-toolbar">
				<Button
					ref={ref}
					type="button"
					variant="ghost"
					size="sm"
					onClick={back}
				>
					<span aria-hidden>←</span> 一覧に戻る
				</Button>
				<h2 title={execution.label}>{execution.label}</h2>
				<span className="projects-execution-assignee">
					{projectAssignee[execution.assignee]}
				</span>
				<small>閲覧専用</small>
			</header>
			{active ? (
				<ProjectOutput
					client={client}
					projectId={execution.projectId}
					executionId={execution.executionId}
				/>
			) : (
				<div className="projects-cli-output">
					<p>
						出力の表示は終了しました。結果はプロジェクト履歴で確認できます。
					</p>
				</div>
			)}
		</section>
	);
}

function ProjectOutput({
	client,
	projectId,
	executionId,
}: {
	client: EumenesClient;
	projectId: string;
	executionId: string;
}) {
	const [text, setText] = useState("");
	const [status, setStatus] = useState<
		"live" | "reconnecting" | "ended" | "failed"
	>("reconnecting");
	const [gap, setGap] = useState(false);
	const [attempt, setAttempt] = useState(0);
	useEffect(() => {
		const abort = new AbortController();
		let cursor: { epoch: string; sequence: number } | null = null;
		let timer: ReturnType<typeof setTimeout> | undefined;
		let consecutive = 0;
		async function read() {
			try {
				const outcome = await client.projects.output(
					projectId,
					executionId,
					cursor,
					abort.signal,
					(frame) => {
						if (abort.signal.aborted) return;
						if (frame.type === "ended") {
							setText("");
							setGap(false);
							setStatus("ended");
							return;
						}
						if (frame.type === "open" && frame.gap) {
							setText("");
							setGap(true);
						}
						if (frame.type === "line") {
							if (
								cursor &&
								cursor.epoch === frame.epoch &&
								cursor.sequence >= frame.sequence
							)
								return;
							if (
								cursor &&
								cursor.epoch === frame.epoch &&
								cursor.sequence + 1 < frame.sequence
							)
								setGap(true);
							setText((prior) => (prior + frame.text + "\n").slice(-limit));
							consecutive = 0;
						}
						cursor = { epoch: frame.epoch, sequence: frame.sequence };
						setStatus("live");
					},
				);
				if (outcome !== "ended" || abort.signal.aborted) return;
				setStatus("reconnecting");
				if (++consecutive > 3) {
					setText("");
					setStatus("failed");
				} else timer = setTimeout(() => void read(), 400);
			} catch {
				if (!abort.signal.aborted) {
					setText("");
					setStatus("failed");
				}
			}
		}
		void read();
		return () => {
			abort.abort();
			clearTimeout(timer);
		};
	}, [client, projectId, executionId, attempt]);
	return (
		<section
			className="projects-cli-output"
			aria-label="ターミナル出力"
			// eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- The read-only output scrolls with the keyboard.
			tabIndex={0}
		>
			{gap && <p>この間の出力は取得できません。</p>}
			{status === "reconnecting" && <p>接続を確認しています。</p>}
			{status === "ended" && (
				<p>実行が終了しました。結果はプロジェクトの履歴で確認できます。</p>
			)}
			{status === "failed" && (
				<Button
					variant="secondary"
					onClick={() => {
						setText("");
						setGap(false);
						setStatus("reconnecting");
						setAttempt((prior) => prior + 1);
					}}
				>
					再接続
				</Button>
			)}
			{text && <pre>{text}</pre>}
		</section>
	);
}

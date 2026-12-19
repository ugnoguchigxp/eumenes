import { useEffect, useState } from "react";
import { Button } from "@eumenes/design-system";
import type { EumenesClient } from "../../../../client";

const limit = 512 * 1024;
type Props = {
	client: EumenesClient;
	projectId: string;
	executionId: string;
	label: string;
};

export function ProjectOutput({
	client,
	projectId,
	executionId,
	label,
}: Props) {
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
		<section aria-label={label}>
			<h3>{label}</h3>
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
			{text && <pre className="projects-cli-output">{text}</pre>}
		</section>
	);
}

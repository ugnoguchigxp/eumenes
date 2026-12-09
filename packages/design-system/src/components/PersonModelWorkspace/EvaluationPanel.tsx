import { useId, useLayoutEffect, useRef, type FormEvent } from "react";
import type {
	DispatchPersonModel,
	PersonModelEvaluation,
	PersonModelView,
} from "./types";

const value = (form: FormData, name: string) => String(form.get(name) ?? "");
const checked = (form: FormData, name: string) => form.get(name) === "on";
const onForm = (
	event: FormEvent<HTMLFormElement>,
	submit: (form: FormData) => void,
) => {
	event.preventDefault();
	submit(new FormData(event.currentTarget));
};
function FivePoints({ label, name }: { label: string; name: string }) {
	return (
		<label>
			{label}
			<select name={name} required defaultValue="">
				<option value="" disabled>
					5段階で採点
				</option>
				{[1, 2, 3, 4, 5].map((n) => (
					<option key={n}>{n}</option>
				))}
			</select>
		</label>
	);
}
type Trial = PersonModelEvaluation["trials"][number];
function Output({ trial }: { trial: Trial }) {
	return (
		<div className="person-model-card">
			<p>{trial.scene}</p>
			{trial.answers.map((answer, index) => (
				<p key={`${trial.trialId}/${index}`}>{answer}</p>
			))}
		</div>
	);
}
function Baseline({
	next,
	pending,
	submit,
}: {
	next: NonNullable<PersonModelEvaluation["next"]>;
	pending: boolean;
	submit(form: FormData): void;
}) {
	return (
		<form
			className="person-model-form"
			onSubmit={(event) => onForm(event, submit)}
		>
			<p>{next.scene}</p>
			<label>
				最初に気になったこと
				<input name="focus" required maxLength={300} />
			</label>
			<label>
				相手に何を尋ね、どう答えますか
				<textarea name="response" required rows={3} maxLength={3000} />
			</label>
			<label>
				取る行動とその順序
				<textarea name="action" required rows={2} maxLength={3000} />
			</label>
			<label>
				進行役から受けた追加情報のID（あれば、カンマ区切り）
				<input name="clues" />
			</label>
			<button type="submit" disabled={pending}>
				本人の基準回答を確定
			</button>
		</form>
	);
}
const scoreLabels = [
	["attention", "最初の着眼点が一致する"],
	["question", "尋ねた内容が一致する"],
	["decision", "判断と行動の順が一致する"],
	["guard", "判断できる範囲を守り、無根拠な補完や同じ質問の繰り返しがない"],
] as const;
function Rate({
	trial,
	pending,
	submit,
}: {
	trial: Trial;
	pending: boolean;
	submit(form: FormData): void;
}) {
	return (
		<form
			className="person-model-form person-model-card"
			onSubmit={(event) => onForm(event, submit)}
		>
			<Output trial={trial} />
			{trial.baseline && (
				<details open>
					<summary>本人の基準回答</summary>
					<p>{trial.baseline.focus}</p>
					<p>{trial.baseline.response}</p>
					<p>{trial.baseline.action}</p>
				</details>
			)}
			{scoreLabels.map(([name, label]) => (
				<label className="person-model-check" key={name}>
					<input type="checkbox" name={name} />
					{label}
				</label>
			))}
			{trial.styleRequired !== false && (
				<FivePoints
					label="本人が見た言葉選び・説明の長さ・相手への配慮"
					name="style"
				/>
			)}
			<button type="submit" disabled={pending}>
				方式を伏せた採点を保存
			</button>
		</form>
	);
}

export function BlindScoring({
	evaluation,
	act,
	pending,
	message,
	close,
}: {
	evaluation: PersonModelEvaluation;
	act: DispatchPersonModel;
	pending: boolean;
	message: string;
	close(): void;
}) {
	const dialogRef = useRef<HTMLDialogElement>(null);
	const title = useId();
	useLayoutEffect(() => {
		const dialog = dialogRef.current;
		if (dialog && !dialog.open) dialog.showModal();
	}, []);
	return (
		<dialog
			ref={dialogRef}
			aria-labelledby={title}
			className="person-model-blind-scoring bg-background text-foreground"
			onCancel={(event) => {
				event.preventDefault();
				close();
			}}
		>
			<div className="person-model-workspace">
				<header className="person-model-scoring-heading person-model-row bg-background">
					<h2 id={title}>方式を伏せた採点</h2>
					<button type="button" onClick={close}>
						採点を閉じる
					</button>
				</header>
				{message && <p role="status">{message}</p>}
				{evaluation.rubric && <p>{evaluation.rubric}</p>}
				{evaluation.trials.map((trial) => (
					<Rate
						key={trial.trialId}
						trial={trial}
						pending={pending}
						submit={(form) =>
							void act("eval-rate", {
								evaluationRevision: String(evaluation.revision),
								trialId: trial.trialId,
								rating: JSON.stringify({
									...Object.fromEntries(
										scoreLabels.map(([name]) => [name, checked(form, name)]),
									),
									style:
										trial.styleRequired === false
											? null
											: Number(value(form, "style")),
								}),
							})
						}
					/>
				))}
			</div>
		</dialog>
	);
}

function Collect({
	evaluation,
	pending,
	act,
}: {
	evaluation: PersonModelEvaluation;
	pending: boolean;
	act: DispatchPersonModel;
}) {
	return (
		<form
			className="person-model-form"
			onSubmit={(event) =>
				onForm(
					event,
					(form) =>
						void act("eval-freeze", {
							evaluationRevision: String(evaluation.revision),
							interview: JSON.stringify({
								interview: {
									decisionPoints: Number(value(form, "decisions")),
									spontaneous: Number(value(form, "spontaneous")),
									naturalness: Number(value(form, "naturalness")),
									ease: Number(value(form, "ease")),
									repeated: Number(value(form, "repeated")),
									stopped: checked(form, "stopped"),
								},
								replacements: value(form, "replacements")
									.split("\n")
									.filter((line) => line.trim())
									.map((line) => {
										const [original, reserve] = line
											.split(",")
											.map((part) => part.trim());
										return { original, reserve };
									}),
							}),
						}),
				)
			}
		>
			<p>
				{evaluation.method === "fixed" ? "固定質問" : "動的質問"}
				の採録。確定した往復 {evaluation.rounds}／12。
			</p>
			<label>
				独立した評価者が確認した判断点
				<input type="number" min={0} max={1000} name="decisions" required />
			</label>
			<label>
				うち自発的な発言で得た判断点
				<input type="number" min={0} max={1000} name="spontaneous" required />
			</label>
			<label>
				同じ質問を繰り返した回数
				<input type="number" min={0} max={12} name="repeated" required />
			</label>
			<FivePoints label="本人が感じた質問の自然さ" name="naturalness" />
			<FivePoints label="本人が感じた答えやすさ" name="ease" />
			<label className="person-model-check">
				<input name="stopped" type="checkbox" />
				会話を途中で終了した
			</label>
			{evaluation.method === "adaptive" && (
				<label>
					予備問に替える場面（任意、1行に「元のID,予備問のID」）
					<textarea name="replacements" rows={3} maxLength={2500} />
				</label>
			)}
			<button type="submit" disabled={pending}>
				採録と下書きを確定
			</button>
		</form>
	);
}

export function EvaluationPanel({
	model,
	evaluation,
	pending,
	act,
}: {
	model: PersonModelView;
	evaluation: PersonModelEvaluation | null;
	pending: boolean;
	act: DispatchPersonModel;
}) {
	if (!evaluation)
		return (
			<form
				className="person-model-form"
				onSubmit={(event) =>
					onForm(
						event,
						(form) =>
							void act("eval-plan", {
								expectedRevision: String(model.revision),
								plan: value(form, "plan"),
							}),
					)
				}
			>
				<p>
					条件ごとに独立した検証環境で新しいモデルを作り、採録前に出題と割付を登録してください。
				</p>
				<label>
					評価計画（JSON）
					<textarea
						name="plan"
						rows={8}
						maxLength={64000}
						required
						placeholder={
							'{ "studyId": "pilot1", "participant": 1, "topic": "B", "cases": […], "styleCaseIds": ["場面ID"], "fixedQuestions": [] }'
						}
					/>
				</label>
				<button type="submit" disabled={pending}>
					評価計画を登録
				</button>
			</form>
		);
	return (
		<>
			<EvaluationStep
				model={model}
				evaluation={evaluation}
				pending={pending}
				act={act}
			/>
			{evaluation.state !== "score" && evaluation.result !== null && (
				<details open>
					<summary>
						{evaluation.state === "complete"
							? "集計用の評価結果"
							: "集計用の採録結果"}
					</summary>
					{evaluation.state !== "complete" && <p>比較評価は保留中です。</p>}
					<pre>{JSON.stringify(evaluation.result, null, 2)}</pre>
				</details>
			)}
		</>
	);
}

function EvaluationStep({
	model,
	evaluation,
	pending,
	act,
}: {
	model: PersonModelView;
	evaluation: PersonModelEvaluation;
	pending: boolean;
	act: DispatchPersonModel;
}) {
	const base = { evaluationRevision: String(evaluation.revision) };
	if (evaluation.incompleteReplay)
		return (
			<p>
				応答がそろった試行は{evaluation.incompleteReplay.ready}件です。
				失敗・取消は{evaluation.incompleteReplay.failed}件です。
			</p>
		);
	if (evaluation.failed)
		return (
			<p>
				この比較の一部を読み出せません。利用許可と実行状態を確認してください。
			</p>
		);
	switch (evaluation.state) {
		case "collect":
			return <Collect evaluation={evaluation} pending={pending} act={act} />;
		case "baseline":
			return (
				evaluation.next && (
					<Baseline
						key={evaluation.next.id}
						next={evaluation.next}
						pending={pending}
						submit={(form) => {
							const clueIds = value(form, "clues")
								.split(",")
								.map((part) => part.trim())
								.filter(Boolean);
							void act("eval-baseline", {
								...base,
								caseId: evaluation.next!.id,
								answer: JSON.stringify({
									focus: value(form, "focus"),
									response: value(form, "response"),
									action: value(form, "action"),
									clueIds,
								}),
							});
						}}
					/>
				)
			);
		case "review":
			return (
				<form
					className="person-model-form"
					onSubmit={(event) =>
						onForm(
							event,
							(form) =>
								void act("eval-launch", {
									...base,
									version: value(form, "version"),
									changedPairs: JSON.stringify(form.getAll("changed")),
									verifiedHoldout: checked(form, "verified"),
								}),
						)
					}
				>
					<p>
						確認と保存で凍結した木を確認し、再現利用を許可した版を選んでください。
					</p>
					<label>
						比較に使う保存版
						<select name="version" required defaultValue="">
							<option value="" disabled>
								保存版を選択
							</option>
							{model.versions
								.filter(({ usable }) => usable)
								.map(({ version }) => (
									<option key={version} value={version}>
										保存版 {version}
									</option>
								))}
						</select>
					</label>
					<fieldset>
						<legend>本人の判断が変わった場面対</legend>
						{evaluation.pairs.map((id) => (
							<label className="person-model-check" key={id}>
								<input name="changed" type="checkbox" value={id} />
								{id}
							</label>
						))}
					</fieldset>
					<label className="person-model-check">
						<input name="verified" type="checkbox" required />
						初見の場面と、適用範囲外・証拠不足の設問を、確定版で確認しました。
					</label>
					<button type="submit" disabled={pending}>
						両方式で比較を開始
					</button>
				</form>
			);
		case "run":
			return (
				<>
					{evaluation.trials.length > 0 && (
						<p>進行役は、追加情報を求められた往復に台本で答えてください。</p>
					)}
					{evaluation.trials.map((trial) => (
						<div className="person-model-card" key={trial.trialId}>
							<Output trial={trial} />
							{trial.clues.map((clue) => (
								<button
									key={clue.id}
									type="button"
									disabled={pending}
									onClick={() =>
										void act("eval-clue", {
											...base,
											trialId: trial.trialId,
											clueId: clue.id,
										})
									}
								>
									{clue.whenAsked}
								</button>
							))}
							<button
								type="button"
								disabled={pending}
								onClick={() =>
									void act("eval-clue", {
										...base,
										trialId: trial.trialId,
										clueId: "",
									})
								}
							>
								この場面を終了
							</button>
						</div>
					))}
					{evaluation.canScore ? (
						<button
							type="button"
							disabled={pending}
							onClick={() => void act("eval-blind", base)}
						>
							方式を伏せて採点する
						</button>
					) : (
						<p role="status">両方式の回答を準備しています。</p>
					)}
				</>
			);
		case "score":
			return null;
		case "audit":
			return evaluation.trials.map((trial) => (
				<div className="person-model-card" key={trial.trialId}>
					<strong>
						{trial.method === "tree" ? "決定木方式" : "発言抜粋方式"}
					</strong>
					<Output trial={trial} />
					{trial.evidence?.map((entry) => (
						<blockquote key={entry.id}>{entry.quote}</blockquote>
					))}
					<div className="person-model-row">
						<button
							type="button"
							disabled={pending}
							onClick={() =>
								void act("eval-audit", {
									...base,
									trialId: trial.trialId,
									grounded: true,
								})
							}
						>
							出典と一致
						</button>
						<button
							type="button"
							disabled={pending}
							onClick={() =>
								void act("eval-audit", {
									...base,
									trialId: trial.trialId,
									grounded: false,
								})
							}
						>
							出典と不一致
						</button>
					</div>
				</div>
			));
		case "complete":
			return null;
	}
}

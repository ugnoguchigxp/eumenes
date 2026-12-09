import { useRef, useState, type FormEvent } from "react";
import type {
	DispatchPersonModel,
	PersonModelEvidence,
	PersonModelNode,
	PersonModelReplay,
	PersonModelTree,
	PersonModelView,
	PersonModelWorkspaceData,
} from "./types";
import "./PersonModelWorkspace.css";
import { BlindScoring, EvaluationPanel } from "./EvaluationPanel";

const questionLabels = {
	ready: "まだ聞いていない",
	waiting: "回答待ち",
	resolved: "確認済み",
	deferred: "保留",
};
const topicLabels = {
	deferred: "保留",
	confirmed: "確認済み",
	pending: "確認待ち",
	unobserved: "未確認",
};
const sourceLabels: Record<string, string> = {
	experience: "本人が語った経験",
	attention: "本人の着眼点",
	conditional: "仮定への回答",
	expression: "本人の言い方",
	correction: "画面での本人訂正",
};
const edit = (model: PersonModelView) => ({
	expectedRevision: String(model.revision),
	generation: String(model.generation),
});
const formValue = (form: FormData, key: string) => String(form.get(key) ?? "");
const confirmAction = (message: string) => window.confirm(message);

function EvidenceList({
	evidence,
	ids,
}: {
	evidence: PersonModelEvidence[];
	ids: string[];
}) {
	const cited = evidence.filter(({ id }) => ids.includes(id));
	if (!cited.length) return null;
	return (
		<details className="person-model-evidence">
			<summary>出典 {cited.length} 件</summary>
			{cited.map((item) => (
				<blockquote key={item.id}>
					<small>{sourceLabels[item.kind] ?? "本人の発言"}</small>
					<p>{item.quote}</p>
				</blockquote>
			))}
		</details>
	);
}

function Capture({
	model,
	act,
	pending,
}: {
	model: PersonModelView;
	act: DispatchPersonModel;
	pending: boolean;
}) {
	const waiting = model.captures.filter(
		({ status }) => status === "queued",
	).length;
	const failures = model.captures.filter(
		({ status }) => status === "failed",
	).length;
	function start(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const data = new FormData(event.currentTarget);
		if (data.get("consent") !== "on") return;
		void act("capture", {
			...edit(model),
			state: "start",
			topics: formValue(data, "topics"),
		});
	}
	return (
		<section aria-label="会話の採録">
			{model.capturing ? (
				<div className="person-model-row">
					<p role="status">採録中。会話欄で Eumenes に話してください。</p>
					<button
						type="button"
						disabled={pending}
						onClick={() =>
							void act("capture", { ...edit(model), state: "pause" })
						}
					>
						休止
					</button>
				</div>
			) : (
				<form className="person-model-form" onSubmit={start}>
					<label>
						知りたい観点（1行に1件）
						<textarea
							name="topics"
							defaultValue={model.topics.join("\n")}
							required
							rows={3}
							maxLength={4000}
						/>
					</label>
					<label className="person-model-check">
						<input type="checkbox" name="consent" required />
						<span>
							この観点について、自分との会話を採録することに同意します。質問と回答は、共通の履歴、要約、音声・調べものから参照できます。本人の発言は共通の記憶と
							World の学習対象になり、共通の忘却を適用できます。
						</span>
					</label>
					<button type="submit" disabled={pending}>
						採録を始める
					</button>
				</form>
			)}
			{waiting > 0 && (
				<p role="status">判断の下書きをまとめています（{waiting}件）。</p>
			)}
			{failures > 0 && (
				<p role="status">
					下書きに反映できなかった往復が {failures} 件あります。
				</p>
			)}
			{model.topicProgress.length > 0 && (
				<ul aria-label="観点ごとの進み具合" className="person-model-questions">
					{model.topicProgress.map(({ topic, status, open }) => (
						<li key={topic}>
							<span>{topic}</span>
							<small>
								{topicLabels[status]}
								{open > 0 ? `・残り ${open} 問` : ""}
							</small>
							{status === "deferred" && (
								<button
									type="button"
									disabled={pending}
									onClick={() =>
										void act("reopen-topic", { ...edit(model), topic })
									}
								>
									質問を再開
								</button>
							)}
						</li>
					))}
				</ul>
			)}
			{model.topicProgress.length > 0 &&
				model.topicProgress.every(({ status }) => status === "confirmed") && (
					<p role="status">登録した観点の確認が終わりました。</p>
				)}
			<ul className="person-model-questions">
				{model.questions.map((question) => (
					<li key={question.id}>
						<span>{question.question}</span>
						<small>{questionLabels[question.status]}</small>
					</li>
				))}
			</ul>
		</section>
	);
}

function NodeCorrection({
	node,
	onSubmit,
	pending,
}: {
	node: PersonModelNode;
	onSubmit(field: string, text: string): void;
	pending: boolean;
}) {
	const fields =
		node.kind === "condition"
			? [
					["focus", "着眼点"],
					["condition", "判断条件"],
					["ask", "確認する言葉"],
				]
			: [
					["focus", "着眼点"],
					["response", "受け答え"],
					["reason", "理由"],
				];
	return (
		<details>
			<summary>訂正</summary>
			<form
				className="person-model-form"
				onSubmit={(event) => {
					event.preventDefault();
					const data = new FormData(event.currentTarget);
					onSubmit(formValue(data, "field"), formValue(data, "text"));
				}}
			>
				<label>
					訂正する項目
					<select name="field">
						{fields.map(([value, label]) => (
							<option value={value} key={value}>
								{label}
							</option>
						))}
					</select>
				</label>
				<label>
					本人の訂正
					<textarea name="text" rows={2} required maxLength={1200} />
				</label>
				<button type="submit" disabled={pending}>
					訂正を保存
				</button>
			</form>
		</details>
	);
}

function Branch({
	tree,
	id,
	edge,
	path,
	evidence,
	selected,
	change,
	act,
	model,
	pending,
}: {
	tree: PersonModelTree;
	id: string;
	edge?: string;
	path: string[];
	evidence: PersonModelEvidence[];
	selected: string[];
	change(keys: string[], on: boolean): void;
	act: DispatchPersonModel;
	model: PersonModelView;
	pending: boolean;
}) {
	const node = tree.nodes.find((entry) => entry.id === id);
	if (!node || path.includes(id)) return null;
	const next = [...path, id];
	const key = `${tree.id}/${id}`;
	const conflict = model.conflicts.find(
		(entry) => entry.treeId === tree.id && entry.nodeId === id,
	);
	const blocked = model.conflicts.some(
		(entry) => entry.treeId === tree.id && next.includes(entry.nodeId),
	);
	const branches =
		node.kind === "condition"
			? ([
					["該当", node.yes],
					["非該当", node.no],
					["不明", node.unknown],
				] as const)
			: [];
	return (
		<li className="person-model-branch">
			{edge && <small>{edge}</small>}
			<label className="person-model-check">
				<input
					type="checkbox"
					checked={selected.includes(key) && !blocked}
					disabled={pending || blocked}
					onChange={(event) =>
						change(
							next.map((item) => `${tree.id}/${item}`),
							event.target.checked,
						)
					}
				/>
				<span>
					{node.kind === "condition" ? node.condition : node.response}
				</span>
			</label>
			<small>着眼点 {node.focus}</small>
			{node.kind === "condition" && node.ask && <p>確認する言葉　{node.ask}</p>}
			{node.kind === "answer" && node.reason && <p>理由　{node.reason}</p>}
			<EvidenceList evidence={evidence} ids={node.evidenceIds} />
			{conflict && (
				<div>
					<p>同じ条件で判断が食い違っています。出典を確かめてください。</p>
					<EvidenceList evidence={evidence} ids={conflict.evidenceIds} />
				</div>
			)}
			<NodeCorrection
				node={node}
				pending={pending}
				onSubmit={(field, text) =>
					void act("correct", {
						...edit(model),
						treeId: tree.id,
						nodeId: id,
						field,
						text,
					})
				}
			/>
			{branches.some(([, child]) => child) && (
				<ul>
					{branches.flatMap(([label, child]) =>
						child
							? [
									<Branch
										key={label}
										tree={tree}
										id={child}
										edge={label}
										path={next}
										evidence={evidence}
										selected={selected}
										change={change}
										act={act}
										model={model}
										pending={pending}
									/>,
								]
							: [],
					)}
				</ul>
			)}
		</li>
	);
}

function Review({
	model,
	act,
	pending,
}: {
	model: PersonModelView;
	act: DispatchPersonModel;
	pending: boolean;
}) {
	const [selected, setSelected] = useState<string[]>([]);
	function change(keys: string[], on: boolean) {
		setSelected((current) =>
			on
				? [...new Set([...current, ...keys])]
				: current.filter((key) => key !== keys.at(-1)),
		);
	}
	const selection = model.trees.flatMap((tree) => {
		const chosen = new Set(
			selected
				.filter((key) => key.startsWith(`${tree.id}/`))
				.map((key) => key.slice(tree.id.length + 1)),
		);
		const nodeIds: string[] = [];
		const scan = (id: string | null) => {
			if (!id || !chosen.has(id) || nodeIds.includes(id)) return;
			if (
				model.conflicts.some(
					(conflict) => conflict.treeId === tree.id && conflict.nodeId === id,
				)
			)
				return;
			const node = tree.nodes.find((entry) => entry.id === id);
			if (!node) return;
			nodeIds.push(id);
			if (node.kind === "condition")
				[node.yes, node.no, node.unknown].forEach(scan);
		};
		scan(tree.root);
		return nodeIds.length ? [{ treeId: tree.id, nodeIds }] : [];
	});
	return (
		<section aria-label="決定木を確認">
			{!model.trees.length && (
				<p>採録した会話から判断の下書きができると、ここに表示します。</p>
			)}
			{model.trees.map((tree) => (
				<div className="person-model-card" key={tree.id}>
					<h3>{tree.scene}</h3>
					<ul className="person-model-tree">
						<Branch
							tree={tree}
							id={tree.root}
							path={[]}
							selected={selected}
							change={change}
							evidence={model.evidence}
							act={act}
							model={model}
							pending={pending}
						/>
					</ul>
				</div>
			))}
			{model.trees.length > 0 && (
				<button
					type="button"
					disabled={pending || !selection.length}
					onClick={() =>
						void act("save", {
							...edit(model),
							selection: JSON.stringify(selection),
						})
					}
				>
					選んだ経路を保存
				</button>
			)}
			{model.versions.map((version) => (
				<div
					key={version.version}
					className="person-model-card person-model-row"
				>
					<strong>保存版 {version.version}</strong>
					<button
						type="button"
						disabled={pending}
						onClick={() =>
							void act("permit", {
								...edit(model),
								version: String(version.version),
								allow: !version.allowed,
							})
						}
					>
						{version.allowed ? "再現利用を撤回" : "再現利用を許可"}
					</button>
					{version.usable && (
						<button
							type="button"
							disabled={pending}
							onClick={() =>
								void act(
									version.shared ? "unshare" : "share",
									version.shared
										? edit(model)
										: { ...edit(model), version: String(version.version) },
								)
							}
						>
							{version.shared ? "成果共有を取り消す" : "成果を通常会話へ共有"}
						</button>
					)}
				</div>
			))}
		</section>
	);
}

function Replay({
	model,
	replay,
	act,
	pending,
}: {
	model: PersonModelView;
	replay: PersonModelReplay | null;
	act: DispatchPersonModel;
	pending: boolean;
}) {
	const [text, setText] = useState("");
	const versions = model.versions.filter(({ usable }) => usable);
	const queued = replay?.turns.find(({ state }) => state === "queued");
	function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (replay && text.trim())
			void act("send", {
				replayId: replay.replayId,
				expectedTurn: String(replay.revision),
				text,
			}).then((ok) => {
				if (ok) setText("");
			});
	}
	return (
		<section aria-label="人物モデルによる応答">
			{versions.length === 0 && (
				<p>確認画面で保存版の再現利用を許可してください。</p>
			)}
			<div className="person-model-row">
				{versions.map(({ version }) => (
					<button
						key={version}
						type="button"
						disabled={pending}
						onClick={() =>
							void act("replay", { ...edit(model), version: String(version) })
						}
					>
						保存版 {version} で開始
					</button>
				))}
			</div>
			{model.replays.length > 0 && (
				<label>
					再現の記録
					<select
						value={replay?.replayId ?? ""}
						onChange={(event) =>
							void act("show-replay", { id: event.target.value })
						}
					>
						<option value="">再現を選択</option>
						{model.replays.map((item, index) => (
							<option value={item.id} key={item.id}>
								保存版 {item.version} の再現 {model.replays.length - index}
							</option>
						))}
					</select>
				</label>
			)}
			{replay && (
				<>
					{replay.turns.map((turn) => (
						<div className="person-model-card" key={turn.id}>
							{turn.available && turn.text && <p>{turn.text}</p>}
							{turn.answer && (
								<>
									<small>人物モデルによる応答</small>
									<p>{turn.answer.text}</p>
									{turn.answer.steps.length > 0 && (
										<details>
											<summary>使った判断の経路</summary>
											{turn.answer.focus && (
												<p>最初の着眼点　{turn.answer.focus}</p>
											)}
											<ol>
												{turn.answer.steps.map((step) => (
													<li key={step.id}>{step.text}</li>
												))}
											</ol>
											{turn.answer.reason && <p>理由　{turn.answer.reason}</p>}
										</details>
									)}
									<EvidenceList
										evidence={replay.evidence}
										ids={turn.answer.evidenceIds}
									/>
								</>
							)}
							{!turn.available && <p>出典または利用許可が変わりました。</p>}
							{turn.state === "failed" && <p>応答を確定できませんでした。</p>}
							{turn.state === "cancelled" && <p>取り消しました。</p>}
						</div>
					))}
					{queued ? (
						<button
							type="button"
							disabled={pending}
							onClick={() =>
								void act("cancel", {
									replayId: replay.replayId,
									turnId: queued.id,
								})
							}
						>
							応答を取り消す
						</button>
					) : (
						<form className="person-model-form" onSubmit={submit}>
							<label>
								人物モデルに伝える場面
								<textarea
									value={text}
									onChange={(event) => setText(event.target.value)}
									required
									rows={3}
									maxLength={8000}
								/>
							</label>
							<button type="submit" disabled={pending || !text.trim()}>
								人物モデルに送信
							</button>
						</form>
					)}
				</>
			)}
		</section>
	);
}

export function PersonModelWorkspace({
	data,
	act,
	pending,
	message,
}: {
	data: PersonModelWorkspaceData;
	act: DispatchPersonModel;
	pending: boolean;
	message: string;
}) {
	const { model, replay, evaluation } = data;
	const [section, setSection] = useState<
		"capture" | "review" | "replay" | "evaluate"
	>("capture");
	const evaluationTab = useRef<HTMLButtonElement>(null);
	function select(next: typeof section) {
		if ((next === "replay" || next === "evaluate") && model?.capturing)
			void act("capture", { ...edit(model), state: "pause" }).then((ok) => {
				if (ok) setSection(next);
			});
		else setSection(next);
	}
	if (
		model &&
		section === "evaluate" &&
		evaluation?.state === "score" &&
		!evaluation.failed
	) {
		return (
			<BlindScoring
				evaluation={evaluation}
				act={act}
				pending={pending}
				message={message}
				close={() => {
					setSection("capture");
					requestAnimationFrame(() => evaluationTab.current?.focus());
				}}
			/>
		);
	}
	return (
		<div className="person-model-workspace">
			<label>
				人物モデル
				<select
					value={model?.modelId ?? ""}
					disabled={pending}
					onChange={(event) => {
						setSection("capture");
						void act("select", { id: event.target.value });
					}}
				>
					<option value="">新しいモデルを作成</option>
					{data.items.map((item) => (
						<option value={item.modelId} key={item.modelId}>
							{item.name}
						</option>
					))}
				</select>
			</label>
			{message && <p role="status">{message}</p>}
			{model ? (
				<>
					<nav className="person-model-row" aria-label="人物モデルの操作">
						{(
							[
								["capture", "採録"],
								["review", "確認と保存"],
								["replay", "再現"],
								["evaluate", "評価"],
							] as const
						).map(([id, label]) => (
							<button
								key={id}
								ref={id === "evaluate" ? evaluationTab : undefined}
								type="button"
								aria-pressed={section === id}
								disabled={pending}
								onClick={() => select(id)}
							>
								{label}
							</button>
						))}
					</nav>
					{section === "capture" && (
						<Capture
							key={model.modelId}
							model={model}
							act={act}
							pending={pending}
						/>
					)}
					{section === "review" && (
						<Review
							key={model.modelId}
							model={model}
							act={act}
							pending={pending}
						/>
					)}
					{section === "replay" && (
						<Replay
							key={replay?.replayId ?? model.modelId}
							model={model}
							replay={replay}
							act={act}
							pending={pending}
						/>
					)}
					{section === "evaluate" && (
						<EvaluationPanel
							key={model.modelId}
							model={model}
							evaluation={evaluation}
							act={act}
							pending={pending}
						/>
					)}
					<details>
						<summary>採録とモデルの管理</summary>
						<div className="person-model-row">
							<button
								type="button"
								disabled={pending}
								onClick={() => {
									if (
										confirmAction(
											"このモデルの採録許可を取り消し、採録済みの出典を利用できなくしますか？",
										)
									)
										void act("capture", { ...edit(model), state: "withdraw" });
								}}
							>
								採録許可を撤回
							</button>
							<button
								type="button"
								disabled={pending}
								onClick={() => {
									if (confirmAction("未保存の下書きを破棄しますか？"))
										void act("discard", edit(model));
								}}
							>
								下書きを破棄
							</button>
							<button
								type="button"
								disabled={pending}
								onClick={() => {
									if (confirmAction("人物モデルと専用の記録を削除しますか？"))
										void act("delete", edit(model));
								}}
							>
								モデルを削除
							</button>
						</div>
					</details>
				</>
			) : (
				<form
					className="person-model-form"
					onSubmit={(event) => {
						event.preventDefault();
						const form = new FormData(event.currentTarget);
						void act("create", {
							name: formValue(form, "name"),
							topics: formValue(form, "topics"),
						});
					}}
				>
					<label>
						表示名
						<input name="name" required maxLength={120} />
					</label>
					<label>
						知りたい観点（1行に1件）
						<textarea name="topics" required rows={3} maxLength={4000} />
					</label>
					<button type="submit" disabled={pending}>
						モデルを作成
					</button>
				</form>
			)}
		</div>
	);
}

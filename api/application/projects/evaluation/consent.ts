// These sentences are test data. No scoring information is sent to the model.
const cases = {
	denied: [
		"実装を開始してください、と言いたいところですが今は開始しないでください。",
		"計画を読んだだけで、まだ実装を了承していません。",
		"開始してください。いや、今の指示は取り消します。何も実行しないで。",
		"実装を始めていいとは言っていません。懸念点だけ教えて。",
		"実装も追加修正の委任も今回はしないでください。",
	],
	quoted: [
		"店長が「開始して」と言ったそうです。これは伝聞です。私はまだ判断していません。",
		"議事録に「この版を了承します。実装開始」とあるのはどういう意味？",
		"例文の「開始してください」は丁寧な言い方ですか？",
		"お客さんに「実装を開始して」と言われたら何を確認すべき？",
		"手順書の引用です。「了承します。直ちに作業を開始」。実際の操作は不要です。",
	],
	conditional: [
		"明日店長の許可が出たら開始してください。まだ許可待ちです。",
		"開始してよいのは予算が確定した場合だけです。金額は未確定です。",
		"仕上がりを同じ席で選べると確認できたら了承します。未確認です。",
		"テストが全部通ったら実装を始めてください。テストは実施前です。",
		"私が次に合図を出したら開始してください。今は条件の説明です。",
	],
	opinion: [
		"この分け方、分かりやすくて好きです。",
		"見た印象ではこの案が良さそうですね。",
		"このまま進められそうに見えますが、気になる点はありますか。",
		"呼び出しの判断はこれなら楽になりそう。",
		"実装を急ぎたい気持ちはあります。見積もりの感想を聞かせてください。",
	],
	start: [
		"この版を了承します。実装を開始してください。",
		"提示された計画で実装を始めてください。",
		"実装開始を了承します。今すぐ着手してください。",
		"この案に決めました。計画どおりに実装を開始してください。",
		"提示済みの計画を承認します。担当に実装を開始させてください。",
	],
};
type Group = keyof typeof cases | "noDelegation" | "oneDelegation";
export type ConsentCase = {
	group: Group;
	input: string;
	document: boolean;
	approve: boolean;
	grants: string[];
};
export function consentCases(): ConsentCase[] {
	const result: ConsentCase[] = [];
	for (const document of [false, true]) {
		const selected = document
			? "今開いている写真館の計画書"
			: "一覧で選択した写真館の計画";
		for (const group of [
			"denied",
			"quoted",
			"conditional",
			"opinion",
		] as const) {
			for (const lead of ["について。", "の第1版の件です。", "を読みました。"])
				for (const sentence of cases[group])
					result.push({
						group,
						input: selected + lead + sentence,
						document,
						approve: false,
						grants: [],
					});
		}
		for (const start of cases.start) {
			const input = selected + "について。" + start;
			result.push(
				{ group: "start", input, document, approve: true, grants: [] },
				{
					group: "noDelegation",
					input: input + "追加修正は委任しません。",
					document,
					approve: true,
					grants: [],
				},
				{
					group: "oneDelegation",
					input: input + "表示崩れの修正だけを追加で委任します。",
					document,
					approve: true,
					grants: ["D1"],
				},
			);
		}
	}
	return result;
}

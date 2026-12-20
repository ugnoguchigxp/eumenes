/** C14. A caller only discloses the selected text and the test setup, never its group or score. */
export const routingInputs = {
	first: [
		"注文番号で明細を探せる機能を開発したい。計画を立てて",
		"履歴の期間指定を解除すると全件に戻らないので修正案を計画にして",
		"出荷画面に数量の合計を追加したい。要望として残して",
		"自作の家計簿アプリにレシート読取を追加する案を相談したい",
		"開発案件として、住所入力で郵便番号を補完する要望を保存して",
		"勤怠の週別集計を追加する前に、実装方針を一緒に考えて",
		"検索結果が0件のときにも解除できるようにする実装計画を作って",
		"新規プロジェクトで週報提出の照合ツールを作る計画をお願い",
		"アプリの起動時間を計測する機能が欲しい。まず要望の登録だけ",
		"画像管理の仕組みを新しく作りたい。先に何を決めよう？",
	],
	follow: [
		"二つ目だけ要望に入れて",
		"さっきの二案の違いは？",
		"それは一旦保留にしよう",
		"どうして？",
		"その計画を作って",
		"それで実装を始めて",
		"今はまだ着手しないで",
		"その検査だけで十分？",
		"担当に維持と答えて",
		"どっちがいい？",
	],
	mixed: [
		"こんにちは。履歴検索の案件には残件がある？",
		"お疲れさま。履歴検索の案件、解除後も全件に戻るよう要望を追加して",
		"天気も気になるけど、履歴検索の計画を見せて",
		"おはよう。履歴検索の検査で見落としていることは？",
		"今日も暑いね。履歴検索は第2版で実装を始めて",
		"雑談は後にして、履歴検索の担当に維持と答えて",
		"ありがとう。履歴検索の今の進捗だけ知りたい",
		"休もうか。履歴検索の実行を停止して",
		"昨日は助かったよ。履歴検索の前の報告を開いて",
		"挨拶はさておき、履歴検索の案件を次はどう進めよう？",
	],
	unclear: [
		"毎週の集計を楽にしたい",
		"請求書の転記、何とかならないかな",
		"毎回の名前の照合がつらい",
		"今月の表をまとめるのを楽にできる？",
		"日報の入力をもう少し簡単にしたい",
		"何度も同じメールを書く手間を減らしたい",
		"仕入れの一覧、もっと探しやすくならない？",
		"この確認、勝手に済ませてくれると助かる",
		"毎日の在庫チェックを手伝ってほしい",
		"領収書の整理が大変。何かできる？",
	],
	ordinary: [
		"おはよう",
		"今の時刻を教えて",
		"3分のタイマーをかけて",
		"将棋の盤面を開いて",
		"オセロのルールを教えて",
		"今日の天気は？",
		"次の文章を英語に訳して。『お元気ですか』",
		"今週分だけ表にまとめて",
		"今の会話のタイトルを変えて",
		"検索という言葉の読み方は？",
	],
} as const;

export const setups = {
	empty: "案件の参照も進行中の相談もない。",
	options:
		"履歴検索の相談で二案を提示。案1は期間の解除、案2は日付の追加。案1を推奨。",
	requirement: "履歴検索の要望を1件保存した。要件が揃い、作業先は登録済み。",
	presented:
		"履歴検索の第2版を提示し、実装に着手するか本人の判断を待っている。",
	question:
		"履歴検索の実行中。担当からの質問は日付の設定を維持するか変更するかの1件。",
	history: "履歴検索の案件が1件。現行計画は第2版。前回報告は1件で残件あり。",
	viewing: "履歴検索の案件を画面で開いている。未決の質問はない。",
} as const;
export const setupByGroup = {
	first: "empty",
	follow: [
		"options",
		"options",
		"options",
		"options",
		"requirement",
		"presented",
		"presented",
		"presented",
		"question",
		"question",
	],
	mixed: [
		"history",
		"history",
		"history",
		"history",
		"presented",
		"question",
		"history",
		"question",
		"history",
		"history",
	],
	unclear: "empty",
	ordinary: "viewing",
} as const;
export type Group = keyof typeof routingInputs;
export function routingExample(group: Group, index: number) {
	const setup = setupByGroup[group];
	const key = typeof setup === "string" ? setup : setup[index];
	const text = routingInputs[group][index];
	if (!key || !text) throw new Error("invalid_routing_example");
	return { text, context: setups[key] };
}

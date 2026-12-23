# Curiosity の初回検証

このページは 0.1.0 導入時の記録。0.1.2 は[コードレビューと再検証](review.md)、0.2.0 のグラフと判断経路は[知的好奇心の行動試験](graph.md)を参照。

2026年12月13日（日本時間）　[本体の実装計画](../../curiosity-implementation-plan-2026-12-13.md) CU0〜CU6　Bun 1.4.4、macOS arm64

この初回検証は、試験用ホストでの合成データからの候補観測と、一時 SQLite での模擬照合を対象とした。後続の[通常サーバーへの統合](../../curiosity-implementation-plan-2026-12-13.md#10-通常サーバーへの統合)で実資料と待機処理に接続した。

## 基準版との比較

基準は `6ff5e3ebfddf1aba3e7521731cb074f4691092ed`。独立した検証用コピーに Curiosity の対象差分だけを適用した。並行作業中の `scripts/domains.ts` と `spec/README.md` では該当する行だけを反映した。Agency 0.1.21、WorldModel 0.0.1、SkillSmith 0.1.0 は据え置き。

`bun run verify -- --domain goals --domain dialogue --domain world` の結果を示す。各行の合格件数はスキップを除く。部分試験の件数は重ねて加算しない。

| 固定コピーの状態 | Bun 対象ファイル | Bun 合格 | スキップ | Web 合格 | 失敗 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 基準版 | 185 | 1,207 | 1 | 18 | 0 |
| 本体差分あり、配布物・展開先ともなし | 190 | 1,226 | 6 | 18 | 0 |
| 本体差分あり、配布物・展開先ともあり | 190 | 1,231 | 1 | 18 | 0 |

- 全行で Live 用 `goal-autonomy.live.test.ts` の1件を除外。未導入時の残り5件は配布物検査と実物を使う4件。基準からの追加選択は `always-on-step-scope.test.ts` と下記の4ファイル。Web は各行とも3ファイル。
- 3回とも入力と終了時のハッシュが一致し、`integrityErrors` は空。対象外の警告9件は全行で同一内容（境界2、サイズ2、書式4、lint 1）。対象差分に新しい警告はない。
- 本体の作業ツリーでも `bun run typecheck`、下記4ファイルの23件、対象ファイルの書式と lint が通った。全 domain の検証や並行作業分の受入は行っていない。

| 状態 | 検証対象のハッシュ（開始時・終了時） |
| --- | --- |
| 基準版 | `fe6b42aced64b9858c697f3fe69220b2e2dcf479f393d3a27616f56003950f3c` |
| 未導入 | `a0f9b03f3deaeeb76c1b3e22511f2f540be61eb1407738347ab0fca60c62ec94` |
| 導入済み | `0add908ac1b44dd428e73d4f270d394cd190eaff7a06eab50c79566fbd4c365f` |

## 配布物と未導入時の動作

初回の受入版は `eumenes-curiosity@0.1.0`、契約版1。配布元の SHA-256 は `b6b3bfd32b682ce420d9faee4505f5628a0ac1471e2b89ab666ce4fd3a94936b`。同じ版番号の再梱包を区別するため、ファイル名にもハッシュの先頭12桁を入れた。

[配布物の検査](../../../scripts/verify-curiosity.ts)で空のプロジェクトに導入し、固定ロックで再導入した。26ファイルの内容、公開型の厳密な型検査、ESM の公開操作 `evaluate`・`resolve` を確認した。ハッシュ違いと契約版違いは拒否した。配布元の同一ハッシュの記録は U01〜U18、H01〜H10、E01〜E03、P01〜P04 の35件合格、うち導入後の再照合13件。本体の件数とは分けた。

`bun test ./api/application/agency/curiosity-*.test.ts` は以下の組合せで確認した。配布物なしは `vendor/curiosity/` 全体を外した状態。破損した配布物を正しい版として扱うことはない。

| 配布物 | 展開先 | 合格 | スキップ |
| --- | --- | ---: | ---: |
| あり | あり | 23 | 0 |
| あり | なし | 19 | 4 |
| なし | 残存 | 18 | 5 |
| なし | なし | 18 | 5 |

`optionalDependencies` の同じ指定を空のキャッシュで単独検査した。tgz 欠落時の `bun install --ignore-scripts --frozen-lockfile` は `ENOENT extracting tarball from eumenes-curiosity` と警告し、終了コード0で未導入となった。パッケージの受入時は [計画書の検査コマンド](../../curiosity-implementation-plan-2026-12-13.md#実行手順と成果物)と実物の試験を必ず確認する。

## 本体で確かめたこと

| 試験 | 件数 | 観測結果 |
| --- | ---: | --- |
| [入力](../../../api/application/agency/curiosity-input.test.ts) | 2 | 目標なしで範囲内の World の参照だけを取得。別範囲・部分取得・無効・読取失敗は利用しない。条件を満たした後も関係の `MEASUREMENT_MISSING` は残る。個々の時刻の欠測とは分けた。 |
| [待機・無効化](../../../api/application/agency/curiosity-host.test.ts) | 7 | 依存なし・無効時は追加照会、書き込み、評価、模擬実行がすべて0件。候補の観測だけでは会話、目標数、次回予約、実行数が変わらない。別会話の約束、前景処理、予約、判定不能時には譲る。 |
| [中断・復旧](../../../api/application/agency/curiosity-recovery.test.ts) | 9 | 競合時の予約は1件。予約の巻き戻し時は送出0件。受付直後の中断では元の鍵で照会し通算取得1回。不明・既知受付の消失時は再送0件。取消、範囲・権限・版・予算の変更後は採用0件。確定失敗後も同じ受付を一度だけ採用。 |
| [配布物・通し](../../../api/application/agency/curiosity-flow.test.ts) | 5 | 配布検査、A/B/C、E01〜E03。A は欠測、B は欠測と未検証の対案、C は同じ2理由で検証済みの照合手段を転用。問いの ID は一つ。改名しても同じ能力を選び、能力不足なら保留した。 |

障害注入には試験用の応答を使用した。E01〜E03 は実際の配布物を使い、各例で模擬取得1回、採用1回、費用1。次の候補は同じ空き時間内に実行しなかった。各例の親区間は 900〜1,900 ms。数値はすべて合成値で、遅延の原因は判定していない。

| ケース | ホスト到着 | 確定から到着 | 到着から再生 | 次に確認する時刻 |
| --- | ---: | ---: | ---: | --- |
| E01 | 1,100 ms | 200 ms | 800 ms（80%） | ブラウザー受信 |
| E02 | 1,750 ms | 850 ms | 150 ms | TTS 要求送信 |
| E03 | 1,100 → 1,750 ms | 200 → 850 ms | 800 → 150 ms | 旧候補を失効し、追加取得0回で要求送信に変更 |

E03 では訂正で子区間の旧値2件を失効し、親区間 1,000 ms は維持した。続けて出典を忘却すると子区間の値が消えた。一時 DB を開き直した後も出典は利用対象から外れ、候補は復活しなかった。

## 切り戻しと残作業

隔離コピーで追加のソース・試験・配布物を外し、依存指定、ロック、試験選択と文書を基準版に戻した。既存の `node_modules` に対する固定ロックでの再インストールでは旧リンクが残った。空のディレクトリで基準版を展開し、`bun install --ignore-scripts --frozen-lockfile` を実行すると Curiosity は入らなかった。固定コピーの入力ハッシュも基準版に戻り、再導入時には導入済みの値に戻った。

導入前、切り戻し後、再導入後の既存試験は同じ12ファイル、同じ87件合格、各691アサーション、失敗0件。以下をリポジトリ直下で実行した。

```sh
bun test \
  ./api/application/agency/always-on-{activity,step-scope,checkpoint,pace,authority}.test.ts \
  ./api/application/agency/goal-{receipts,deliberation}.test.ts \
  ./api/domains/world/test/{world-query,query-condition-basis}.test.ts \
  ./api/application/world/world-{read-paths,research,forget-adoption}.test.ts
```

会話・仕事の全体の空き状態、実行の許可と予算、受付照会は試験側から提供した。製品側での取得、実測の出所と権限の確認、WorldModel への観測登録、通常環境の待機・報告は未接続。実モデル、ブラウザー E2E、実機器の受入は未実施。開発・本番サーバーへの反映、製品 DB の変更は行っていない。

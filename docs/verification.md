# 検証とログ

README の「検証」の詳細です。

運用ログは Pino の JSONL 形式で `data/logs/api.jsonl` に保存します。`bun run logs -- --level warn` で警告・エラー、`bun run logs -- --id <run-id> --json` で処理ごとの記録、`bun run logs -- --follow` で追加分を確認できます。通常音声は1往復につき `voice.turn_summary` を1件残し、成功したGETや音声の細かな経過は `EUMENES_LOG_LEVEL=debug` で出します。保存先・世代管理・相関IDの使い方は [ログの確認](logging.md) を参照してください。

`verify` は対象 domain と型依存閉包を表示し、静的検査と domain 試験を実行します。静的検査（境界、system-context、サイズ、SQL境界、domain表、format、lint、型）は domain を指定しても常にリポジトリ全体に対して実行します（2026-10-27）。選んだ domain の所有パス・domain に属する違反は失敗にします。それ以外（他の domain、`api/application`・`web/src/workspace`・`client`・`cli`・`scripts` などどの domain にも属さない共有ファイル、生成物）の違反は失敗にせず、段階ごとに件数と先頭10件を警告として表示し、全件を report の `steps[].warnings` に残します。並行作業の途中の違反で他の検証を止めないためです。`verify:all` ではすべての違反が失敗です。各ツールが出す件数（型の `Found N errors`、lint の `N problems`、format の件数）と読み取れた違反の数が合わない場合、差の分はリポジトリ全体の違反として失敗にし、読み取れない失敗を見落としません。変更したdomainと影響のある利用側domainを選んで確認します。横断変更を理由に `verify:all` を必須とはしません。`verify:all` は全体の境界・文書整合・型・単体／API結合試験、DesignSystem、Web buildを実行し、ブラウザE2Eを含みません。検証結果と入力 hash は `verification-reports/runs/<runId>/report.json` に保存し、`verification-reports/latest.json` から直近の結果を参照できます。

`verification-reports/` はローカルの作業記録で、リポジトリに入れません。残す証跡は `spec/verification/` に置きます。今後 `spec/` へ新規追加する画像は WebP や最適化 PNG（目安 250 KB 以下）とし、大容量動画や生キャプチャは git 外に保管して Markdown と構造化 JSON サマリだけを残します（確認は `bun run repo:hygiene`）。`verification-reports/` の容量内訳と個別調査ディレクトリの整理は `bun run verify:prune`（既定 dry-run、削除は `--apply`）を使います。環境診断は `bun run doctor`、テスト本体を除いた静的ガードレールの一括確認は `bun run check:guards`（並行作業時は `--domain <name>` 指定）を使います。

`scripts/size-budget.json` は既存ラチェットの引き下げ専用です。`bun scripts/size-budget.ts --write` は既存エントリの縮小・解消・削除済み除去だけを反映し、新規超過や増加は登録しません。新しい超過は責務分割で解消します。

会話backendをAIから再現するときは、[CLI対話モードのデバッグ手順](cli-chat.md#aiによる再現デバッグ)を使えます。検証用の会話IDへ複数行を順に送り、JSONLのrunIdから実行状態・エラーレポート・ログを追います。CLIの単体・API/SSE結合・エラー・実プロセス試験のうち、domain の公開入口を直接 import しているものは、その domain の verify と test:domain に含まれます。公開入口を import していないものは、domainの明示した結合試験に登録するか、同ページの対象ファイルを明示して実行します。画面の描画や操作、音声入力・再生の受入は別に行います。

複数domainは `bun run verify -- --domain ocr --domain google-accounts` のように繰り返し指定します。所有パスの試験に加え、`api/application/**/*.test.ts` のうち、選んだ domain の公開入口（`api/domains/<name>` またはその `index`）を直接 import しているファイルを実行します。判定は境界検査と同じ import の解析で、間接の import はたどりません。fixtureを経由する試験は、`scripts/domains.ts` の各domainの任意の `integrationTests` にapplication試験のパスを明示できます。直接importと明示登録の和を実行し、重複は除きます。登録先が存在しない、またはapplicationの試験でない場合は `integration_test_missing` で失敗し、対象を黙って減らしません。Pipelineは実行結合と配布照合の2本をこの方式で選びます。`api/infrastructure` の試験と、公開入口をimportせず明示登録もしていない結合試験は `--all` かファイル指定です。静的検査で範囲外を警告のままにする扱いは変えません。所有パスと試験ファイルは重複排除されます。試験だけなら `bun run test:domain -- --domain ocr --domain google-accounts` を使えます。従来の `bun run test:domain -- ocr` と `bun run test:domain -- <domain> <subdomain>` も維持しています。依存閉包の表示は利用側domainの自動選択ではありません。影響のある利用側は引き続き明示してください。

検証順序は境界・サイズ等の確認、format、lint、不要コード（`deadcode`）、DesignSystemの型検査、rootの型検査（`bun check --no-pretty --all`、全体）、試験です。全件では最後にWeb buildを行い、続けて `scripts/bundle-budget.ts` で初期JS（entryと、そこから静的にimportするもの全部）のgzipサイズを `scripts/bundle-budget.json` の記録値と比べます。2%を超えて増えると失敗し、5%を超えて減った場合は `--write` で記録を更新します。DesignSystemの型検査は、部品の試験と、rootより厳しい設定を受け持ちます。画面が使う部品のソースはrootの型検査でも調べます。`test:domain` 単独は試験の実行のみで、この整合確認を含みません。

### 並行作業中の固定コピー

2026-11-06、作業用の検証コピーで入力・workspace依存・生成物を分離し、関連7domainの検証と前後hash一致を確認しました。`verify`自身による自動コピーは未実装です。コピーを用意する場合は次を揃えます。

1. 基準commitと未コミットの対象ソースを固定します。製品のDB、鍵、`.env`、ログ、既存の検証生成物は複製しません。新branchや稼働中サーバーの操作は不要です。基準commitを解決できる独立した検証用metadataを持たせ、元checkoutのindexや生成物を更新しないようにします。
2. ルートだけでなく、各workspaceの依存も解決します。第三者依存への読み取り用リンクを使う場合も、`@eumenes/*` 等のworkspace依存はコピー側のpackageを指すようにします。画面の出力先はコピー内の実ディレクトリにし、元の `dist-web` へリンクしません。
3. コピー内で部分・結合・対象domainの順に確認します。Bunの試験ファイルは `./path/to/file.test.ts` と明示します。`./`を省いた検索指定では、Bun自身が無関係なartifacts内の旧コピーまで実行する場合があります。棚卸しの走査は、`packages/` 以外で `package.json` と `api` と `web` を持つディレクトリを製品ツリーに含めません。その外に置いた新しい試験ファイルは対象のままです。
4. reportの基準commit、入力hash/終了hash、integrityErrors、対象・利用側domainを保存します。原本へ結果を対応付けるときは対象ソースもhashで照合します。検証後に別作業の変更が増えた場合、その変更まで検証済みとはしません。

[実施結果と入力照合](../spec/verification/project-issues-first-batch-2026-11-06/README.md)を参照してください。fixtureの成功はliveや実機器の受入を代替しません。

各実行には対象、基準commit、前後の入力hash、Bun・OS・runner、工程ごとの時間と状態、停止理由、DS出力hashを保存します。コマンドを実行する工程は、その出力を run ディレクトリの `steps/` に残し、失敗した工程は `(fail)` の行（該当がなければ末尾40行）を最大50件、`steps[].failures` に残します。`pass`、`fail`、`interrupted`、`invalidated` を区別し、到達しなかった工程は `not_run` です。実行中は `running` を保存するため、強制終了やホスト停止で残った記録を合格として扱えません。SIGINT/SIGTERMでは実行中の子プロセス群を停止して記録を確定します。CI（GitHub Actions の `verify`）は手動で起動したときだけ動き、push と PR では動きません（2026-10-27）。起動した場合は成功・失敗の両方でレポートと準備時間をartifactへ保存します。verify の終了時に、`runs/` は新しい順に20件と `latest.json` が指す run だけを残し、`nl-acceptance/` は新しい順に5件だけを残します。CIの保持期間は7日です。

`bun run test:inventory` はrunner/projectごとの試験・生成元・別実行経路をJSONで出力します。`verify:all` には自然言語受入のjudge・frozen・tester-parser・runnerの4本を追加しています。runnerはfakeDriverを注入する試験です。Chromiumを起動するdriverは `bun test tests/acceptance/nl/driver.test.ts` の明示実行に残します。DSの `unit` は全件検証と所有domainの選択実行に含めます。独立したOAuth試験の `.test.mjs` も棚卸しに含め、従来のBun全件実行範囲を維持します。runner設定や生成元のpatternを変えるときは棚卸しも更新します。

固定試験はすべて `bun test` で実行し、試験の関数は `bun:test` から読み込みます。画面の試験（`web`・`client`・`apps/*/web`・`apps/*/components`・`packages/design-system`・`packages/backdrops`）には、jsdom と、ファイルごとに独立したグローバルを渡します（`--environment=jsdom --parallel`）。渡す指定は、前の4つは `scripts/verification-selection.ts` の `testCommand`、後の2つは各 `package.json` の `test` にあります。素の `bun test web/src/...` ではこの指定が付かず失敗するため、ファイルやフォルダを選んで動かすときは `bun run test:files web/src/domains/browser` を使います。backend の試験を混ぜて指定しても、それぞれに合う指定で動きます。

DesignSystem のカバレッジは `bun run --cwd packages/design-system test:coverage` で測ります（`bun test --coverage`）。ファイルごとの関数・行の割合と、通っていない行番号を表示します。`All files` はファイルごとの割合の平均です。分岐の割合は Bun では出ません。目標は、`All files` の関数・行ともに90%です。目安であり、下回っても失敗にはしません（2026-12-23 の実測は関数 89.24%、行 93.83%）。Bun の `coverageThreshold` は全体ではなくファイルごとに判定し、1つでも下回ると失敗するため、設定していません。

`bun run verify:metrics` は実行レポートから成功時間、失敗・割り込み・無効化の件数を集計し、直近60コミットの所有パスの参考値も出力します。全件合格の記録があれば、同じ必須検証をstatic・backend・Web/client・DS・Web buildに分けた場合の理想的な下限時間とrunner時間合計を計算します。install・待ち時間・artifact転送・集約の費用は含まないため、CIの実測値とは区別します。CIの準備時間は `preparation.json` に保存します。履歴の所有率は現在の対応表による参考値であり、速度改善率でも変更影響の選択率でもありません。初回は `--affected` を導入せず、手動で起動したCIは全件を実行します。pushとPRでは起動しません（`.github/workflows/verify.yml` は `workflow_dispatch` のみ。2026-11-17、基準 `204280c675cc67809ddf1cd1ab623e4243d06a5e`）。

ブラウザE2Eは、対象domainの試験ファイルを明示して個別に実行します。たとえばExcalidrawは `bunx playwright test tests/browser/excalidraw.spec.ts` です。複数domainに関係する変更は、影響のあるdomainのファイルを選びます。試験ファイルを指定しない全件実行は通常の検証手順に含めません。`CI=1` で実行する場合は `--fail-on-flaky-tests` も指定し、再試行でのみ成功した試験を合格にしません。

試験のブラウザーは消音し、Macでは背景の3DをGPUで描きます（`tests/browser/launch-args.ts`）。試験で起動時の引数を足すときは `launchArgs` に加えます。`args` を書くと共通の指定が丸ごと置き換わり、背景がCPUで描かれてクリックが間に合わなくなります。画面のビルドは1回の実行につき1度だけ行い、指定した試験ファイル全部で共有します。

`verify:live` は明示した LARM への ASR・LLM・TTS 個別疎通であり、ブラウザと実機器を使う循環受入ではありません。

Bun 1.5.0 内蔵の `bun lint`、`bun fmt`、`bun check` を使います。[bunfig.toml](../bunfig.toml) で整形と lint を設定し、[lint.jsonc](../lint.jsonc) で検査ルール、除外パス、ARIA ウィジェットの例外を指定します。`bun lint` は警告が1件でもあれば失敗します。`verify` と `check:guards` は `bun run lint --format unix` の出力から違反を domain に割り当てます。`import/no-cycle` は、値を互いに import し合うファイルを失敗にします（型だけの import は対象外）。循環は、共有する関数を依存のないファイルへ移して解きます。

不要コードは [knip](../knip.json) で検査します（`bun run deadcode`）。`verify` と `check:guards` では、選んだ domain の未使用のファイル・export・型が失敗になり、範囲外は警告です。所要は約3秒です。`--cache` は、ファイル名を変えたときに使用中の export を未使用と誤って報告するため付けません。指摘は次のように扱います。

| 指摘された export | 対応 |
| --- | --- |
| どこからも使われていない | 削除する。画面や機能の登録が外れていないかを先に確かめる |
| 同じ domain の試験だけが使う | 公開口から外し、試験は内部のファイルから import する |
| 他の domain や application の試験だけが使う、または接続前の機能 | `/** @public */` を付けて残す |
| 設定ファイルなど、knip がたどれない入口から使われている | `knip.json` の `entry` に足す |

`import("./x").Type` と書いた型の参照は knip が数えないため、`import type` を使います。

型検査は root と DesignSystem の各 tsconfig を使います。`bun run typecheck` はオプションの依存が未導入でも、同梱の型宣言を使って `bun check` を実行します。`bun check` は `typescript` パッケージを使いません。root の `typescript` 7.0.2 は、同梱した Curiosity の型を確かめる `scripts/verify-curiosity.ts` だけが使います。

TypeScript 7.0 は従来の JavaScript Compiler API を提供しません。境界・SQL・サイズ検査と試験棚卸しの4本は、公式の `@typescript/typescript6` 互換パッケージを使います。`@types/bun` などの型定義も引き続き必要です。`bunfig.toml` は、公開から7日たっていない版を入れません。

仕様と制約は [Bun 1.5 リリースノート](https://bun.com/blog/bun-v1.5)、[lint の公式ドキュメント](https://bun.com/docs/lint)、[型チェックの公式ドキュメント](https://bun.com/docs/runtime/check) を参照してください。Bun の型チェックは TypeScript 7 に対応するため、TypeScript 5 と診断が異なる場合があります。CSS の副作用 import は各 workspace の `styles` export に型宣言を付け、DesignSystem の path alias は `baseUrl` を使わず相対パスで指定しています。

コマンドの一覧は README の「検証」を参照してください。fixture、live、実機器受入の結果は分けて記録します。

## 現在の限界の詳細

実マイク・ヘッドホンでの3往復と再生中割込みの受入、機器ごとの権限・echo、CLI の中断のプロセス試験を残しています。接続不能と引数不正はfixtureのプロセス試験で確認済みです。発話ごとの音声は最大4 MB に制限し、backend は受信 stream を読みながら上限を検査します。sequence と発話 ID で順序・再送を検査します。通常音声の日本語 LARM ASR はプリロールと無音を含む最大60秒のPCMを逐次処理します。保存値を変更せずに、試験環境の無音時間を1400msとして[合成音声20件でのWAV比較](../spec/verification/streaming-asr-2026-12-15.md)を実施しました。受入項目は [docs/acceptance.md](acceptance.md)、SAAA 参照元と教訓は [docs/saaa-provenance.md](saaa-provenance.md) に記録しています。

RAG、経験再利用、Tauri、native AEC は後続構想です。[SAAA 全体コンセプト](https://chatgpt.com/space/page_9fc5877949748191b556705128f6a2f5) を継承先として扱い、この初版では先行実装していません。

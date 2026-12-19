# Codex SDK runner

`packages/coding-runner` は、Codex を `@openai/codex-sdk` で動かす独立したBun package。製品DBを開かない。Web 検索（`web.note`）とソース調査（`inspect.source`）が `src/codex-turn.ts` を使う。[タスクボードの廃止](kanban.md)に伴い、ボード専用の常駐プロセスの自動起動と実行登録は終了した。Codex CLIを直接起動する旧ランナー（`eumenes-coding/1`・`eumenes-coding/2`、MCP経由のworker、`coding` の実行記録、`coding-supervision`）は有効化されたことがなく、2026-10-31に削除した。計画02・03（`spec/delegated-coding-implementation-2026-10-09/`）はこの削除をもって中止とする。

## 旧ボード用の Codex 実行プロセス

| 部分 | ファイル | 役割 |
| --- | --- | --- |
| 常駐プロセス | `src/sdk-cli.ts serve`、`src/sdk-server.ts` | 0600のUnixソケット `sdk.sock` で `POST /sdk` だけを受ける。要求は512 KiBまで |
| 起動と接続 | `src/sdk-daemon.ts`、`src/sdk-client.ts` | 以前の backend は `sdkDaemonClient` で常駐プロセスを切り離して起動していた。既存のプロセスは backend の停止後も動作する |
| 実行 | `src/sdk-service.ts`、`src/sdk-engine.ts`、`src/sdk-store.ts` | 実行ごとにspec・receipt・イベントを非公開directory（0700・0600）へ保存する。起動時に `epoch` を払い出す |
| CLIの起動 | `src/sdk-transport.ts`、`src/sdk-process-tree.ts` | SDKが起動するCLIを `--ignore-user-config --ignore-rules` 付きで包み、process treeを観測して停止する |
| Git | `src/sdk-git-*.ts` | 登録済みremoteへのcommit・pushを、固定したsnapshotとgrantで行う |
| 共通 | `src/storage.ts`、`src/workspace.ts`、`src/sdk-sensitive-files.ts` | 非公開file・lock・原子的な書込み、hardening済みのhost git、workspaceのsnapshot、読み書き禁止のfile名 |

protocolは `eumenes-codex-sdk/1`。操作は `list` `start` `inspect` `events` `stop` `release` `recover` の7個で、path・shell文字列・executableを要求に含めない。workspaceは常駐プロセスの設定（`workspaces`）に登録したIDだけを指し、`protectedPaths` と `remotes` もhost側の設定で、モデルの要求からは得ない。

状態は `accepted` `starting` `running` `settling` `stopping` の後に `succeeded` `blocked` `failed` `cancelled` `unknown` のいずれかで終わる。`sdkTerminal` が終端を判定する。receiptの `managedExecutionStopped` は所有するSDK transportの停止の証拠で、任意の子孫processの停止の証拠ではない。`workspaceReleaseConfirmed` はworkspaceを引き渡せる別の証拠で、CLIの終了やpsの観測だけでは立たない。process treeの観測は封じ込めの証明にしない（receiptの `containment` は `unproven`）。

## Claude Code runner の寿命と復旧

Claude Code の常駐プロセス（`src/claude-cli.ts serve`、データは `data/claude-code-runner/`）も backend から切り離して起動し、backend の停止では止めません。

| 状況 | 動作 |
| --- | --- |
| backend が接続を確かめる（5秒ごと・依頼時） | health の `code`（起動時のこの package の `src/*.ts` の digest）を、いまのファイルの digest と比べる。違えば `retire_stale` で退役させ、プロセスの終了を待って新しいコードで起動し直す。実行中の作業があれば退役させず、そのまま使う |
| Claude CLI の実行ファイル | 実行ごとに `claude` の実体を解決し直す（CLI の自動更新で古い版は消えるため）。見つからなければ `claude_cli_missing` |
| CLI を一度も起動できずに終わった実行 | 停止確認済みの失敗（`failed`・`managedExecutionStopped: true`）。runner を隔離しない |
| 停止を確認できない実行（`unknown`） | runner は新しい依頼を受けない（`ready: false`）。起動時に、ホストの再起動・記録した CLI の pid とプロセスグループの消滅・旧形式で結果があり出来事が0件（CLI が起動しなかった）のいずれかを確かめた receipt は解決し（`recovery`）、隔離しない |
| backend 側で停止未確認のまま終わった会話の仕事（`stop: unconfirmed`） | 作業フォルダーの保持（`kanban_workspace_guards` の `unknown`）を残したまま見直しを続ける（`pending=1`）。5秒ごとに runner の記録を読み、停止済み（`stopped`・`failed`・`finished` かつ `managedExecutionStopped`）なら保持を外して `stop: confirmed` にする（`recoverStopped`、2026-12-05）。それまでは開発監督・Works の仕事だけが見直されていて、会話の仕事の保持は残り続け、「Claude Code」画面が「作業フォルダーが使用中」で開けなかった |

11/25 の runner は `retire_stale` を知らないため、自動では入れ替わりません。手で止める必要があります（2026-12-05）。

## 使う側

### 会話から使う単独 Codex CLI 担当

開発環境で `EUMENES_CODEX_WORK_RUNNER=1` を設定すると、ローカルにインストールした Codex CLI が使えるようになります。通常開発と読取りレビューには `EUMENES_CODEX_WORKSPACE` に専用の作業ディレクトリを絶対パスで登録します。Worksの編集先は登録済み作品から選びます。CLIは事前に `codex login` で認証します。別の実行ファイルを指定する場合は `EUMENES_CODEX_WORK_EXECUTABLE` を設定します。

| 会話で指定する担当 | 範囲 |
| --- | --- |
| Codex CLI | 登録先の読取り、編集、ローカル検査、取消 |
| Codex CLI レビュー | 登録先の読取りと報告、取消 |
| Works の Codex CLI | 選んだ作品の許可済みファイルの編集、取消、ホストによる型検査とビルド |

会話設定からCodex CLIを開発の既定に選べます。インストール初期値はClaude Codeです。実行中の追加指示は次の管理実行として受け付け、現在の実行が停止したことを確認してから渡します。バックエンド再起動時は同じ受付の記録を読み直します。続きの実行には同じ依頼と確認済みの結果を渡し、新しいCLIターンを開きます。

編集用CLIには `codex exec --json` と作業先に限定した権限を使用します。Worksの検査は最後の編集後にホストが実行し、終了コードと対象の版を記録します。CLIの設定やMCPの持ち込み、実行ツールによるネットワーク接続、Gitへの書込みは管理実行に含まれません。

Codexの常駐ランナー自体が異常終了し、子プロセスまでの停止が確認できない場合は、作業枠を保持します。ホストの再起動が記録と照合できるときに解放します。

旧ボード用の常駐プロセスには、既存実行の調査と復旧のために CLI から接続できる。

`bun cli/index.ts codex-runner list|inspect|events|stop|recover` は、常駐プロセスのソケット（既定は `data/codex-sdk-runner/sdk.sock`、`--socket` で変更）を直接呼ぶ復旧用の操作で、製品DBを開かない。

## DB

旧ランナーの表（`coding_workspaces` `coding_executions` `coding_supervisors` など）は行が0のまま残している。適用済みのマイグレーションは `api/application/retired-migrations.ts` にバイト単位で保存し、表を消すかどうかは別のマイグレーションで決める。

## 検証

`bun run verify -- --domain coding` にdomainとpackageの境界・整形・lint・型・試験を含める。`bun test packages/coding-runner/test` でpackageの試験（transport・Git・sensitive files・常駐プロセス）だけを実行できる。fixtureの結果は、実Codexでの確認と分けて記録する。

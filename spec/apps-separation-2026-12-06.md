# Eumenes 上で動くアプリを本体から分ける（オセロ・チェス・連鎖ドロップ対戦）

作成日: 2026-12-06。状態: 利用者の依頼（「eumenes本体とは一線を引きたいので、toolchainだったり、eumenes上で動くアプリ等はeumenes本体とは違う所にドメインを分けて保存したい」「chess, オセロも合わせてリファクタリングしてください。一旦ここまでの範囲でいいです」）。実装は本書の通り。

## 1 目的と範囲

| 項目 | 内容 |
| --- | --- |
| 目的 | Eumenes 上で動くアプリ（toolchain＋画面）を本体のディレクトリから外し、アプリ1つを1ディレクトリにまとめる。本体はアプリを名前で参照しない |
| 今回の対象 | オセロ（`othello`）、チェス（`chess`）、連鎖ドロップ対戦（`drop-duel`） |
| 対象外 | タイマー・音楽・画像生成・Excalidraw・ブラウザ・Claude Code などの toolchain（今後の判断） |
| 置き場所 | 同じリポジトリの `apps/`（別リポジトリにはしない） |
| 変えないもの | 動作・会話への通知の文面・DB のテーブルと migration ID・adapter ref・artifact ID・query ID・記憶の namespace と semanticKey・bundle のファイル名。変えるのは置き場所と、本体との継ぎ目だけ |

## 2 配置

| 今 | 移動先 |
| --- | --- |
| `api/domains/<app>/`（contracts・repository・service・test・index） | `apps/<app>/domain/` |
| `api/domains/<app>/contexts/*.context.toml` | `apps/<app>/contexts/` |
| `api/application/<app>/`（adapter・相手の仕事・結合試験） | `apps/<app>/application/` |
| `api/domains/capabilities/bundles/<app>.bundle.json` | `apps/<app>/<app>.bundle.json` |
| `api/domains/capabilities/contracts/{othello,chess}.ts`（会話が打つ手の入力） | `apps/<app>/domain/contracts/play.ts` |
| `api/domains/memory/service/{othello,chess}-result.ts` の文面 | `apps/<app>/application/result-memory.ts`（文面だけ。記録は記憶の汎用口） |
| `packages/design-system/src/components/<Component>/` | `apps/<app>/components/<Component>/` |
| `packages/artifact-ui/src/<app>-components.tsx`（OpenUI view） | `apps/<app>/web/view.tsx` |
| `web/src/domains/<app>/`（Web adapter） | `apps/<app>/web/` |
| `docs/<app>.md` | 変えない（機能の文書は `docs/` に置く規則のまま）。中のパスを更新する |

## 3 本体との継ぎ目

本体が `apps/` で参照するのは次の登録口だけ。各アプリの中身は登録口の中だけで名前が出る。

| 登録口 | 中身 | 本体の利用者 |
| --- | --- | --- |
| `apps/server.ts` | migration、adapter の説明と生成、backend 名、記憶に残す対局結果の出所と表示名 | `api/application/migrations.ts`、`toolchain.ts`、`toolchain-adapters.ts`、`toolchain-host.ts`、`server-*.ts`（記憶の生成） |
| `apps/schemas.ts` | 道具の入力 schema（zod だけ。アプリを読み込まない） | `api/domains/capabilities/contracts`（固定一覧 `validators`） |
| `apps/views.ts` | OpenUI view の schema・表示名・遅延読み込み、画面のデータ型、画面の操作名 | `packages/artifact-ui/src/{contracts,contracts-views,event-contracts,library}` |
| `apps/web.ts` | Web adapter の読み込み、会話の変更で読み直す query root | `web/src/workspace/toolchain-adapters.ts`、`web/src/queryKeys.ts` |
| `apps/system-context.ts` と `apps/s11tnext.config.toml` | アプリの SystemContext（相手の手を選ぶ指示）の別 catalog（`apps/.s11tnext/`）。key は今と同じ `othello.contexts.opponent` など | アプリの application だけ。`context:build`・`context:check` が本体とアプリの両方を作る |
| bundle の読み込み | `capabilities` の `bundleFiles()` が本体の `bundles/` に加えて `apps/*/*.bundle.json` を読む（ファイル名は今と同じ） | 種まき・`toolchain:bundle` |

## 4 継ぎ目のために本体を一般化するところ

| 本体 | 今 | 変更後 |
| --- | --- | --- |
| 記憶（`memory`） | `recordOthelloResultInTransaction`・`recordChessResultInTransaction` と、`othello`・`chess` の namespace を名指しで判定 | `recordObservedResultInTransaction(db, {source, id, ordinal, text})` の1つにする。表示名（「オセロの終局結果」など）と出所の一覧は生成時に `observedSources` で受け取る。namespace・semanticKey（`<source>.result.<版>`）・失敗コード（`<source>_result_memory_failed`）は今と同じ |
| 能力の入力 schema | `othelloPlay`・`chessPlay` の定義が本体の `capabilities/contracts` にある | 定義はアプリ（`apps/<app>/domain/contracts/play.ts`）に置き、`apps/schemas.ts` の `appValidators` を本体の固定一覧（`builtin:`）に足す。道具の入力は固定一覧にある schema に限る設計で、保存済みの道具の版は key（`builtin:othelloPlay` など）を持つため、key も bundle の版も変えない |
| 会話への通知口の型 | `OthelloDialogue`（オセロの adapter の型）を本体が import | `apps/server.ts` の `AppDialogue` |
| artifact-ui の公開口 | view が内部の `./action` を使う | `useAction` を `@eumenes/artifact-ui` から公開する |
| 画面部品 | DesignSystem の内部（`../../utils/cn`・`../Button`）を使う | `@eumenes/design-system` の公開口から使う |

## 5 依存の規則（`scripts/boundaries.ts` で検査）

| 規則 | 内容 |
| --- | --- |
| 本体 → アプリ | 本体（`api`・`web`・`client`・`cli`・`packages`・`scripts`）は登録口だけを、それぞれ決まった層から import できる。`apps/server` は `api/application`・`scripts`、`apps/schemas` は `api/domains/capabilities/contracts`、`apps/views` は `packages/artifact-ui/src`、`apps/web` は `web/src`。`apps/<app>/**` を直接 import しない |
| アプリ → 本体 | `apps/<app>/application` は本体の domain を公開口（`index`・`contracts`）からだけ使う（今の `api/application` と同じ規則）。`apps/<app>/web`・`components` は Web 層の規則（API は contracts だけ） |
| アプリ同士 | `apps/<a>` は `apps/<b>` を import しない |
| アプリの中 | `domain` は自分の `domain` だけ、`application` は `application`・`domain` と共有の `apps/contracts`・`apps/system-context`、`web` は `web`・`components`、`components` は `components` と `apps/component-test-env` だけ。`components` は本体を相対パスで読まず、`@eumenes/design-system` などの package の公開口から使う。登録口は自分の出す部分だけ（`server` は `application`・`domain`、`schemas` は `domain`、`views`・`web` は `web`） |
| domain 表 | `scripts/domains.ts` の `othello`・`chess`・`drop-duel` は `backend`・`web`・`components` を移動先に向け、`applicationPaths` に `apps/<app>/application` を足す。tier・依存は今のまま |
| 試験 | 部品の試験は root の vitest（`apps/*/web`・`apps/*/components` の試験を含める）、domain・結合の試験は `bun test` のまま。`verify` は `apps/<app>/application` の試験をそのアプリの domain の結合試験として選ぶ。ブラウザE2E（`tests/browser/othello*`）は import 先だけ直す |
| 開発・検査の対象 | Vite の `server.fs.allow`、`tsconfig` の `include`、knip・lint・規模予算・固定名の検査対象に `apps` を足す。`apps/.s11tnext` は生成物として整形しない |

## 6 検証

| 種類 | 内容 |
| --- | --- |
| domain | `bun run verify -- --domain othello`・`chess`・`drop-duel`、利用側の `capabilities`・`memory`・`artifact` |
| 結合 | `bun test apps/` と `api/application/toolchain/capability-seed.test.ts` |
| 境界 | `bun scripts/boundaries.ts` が本体 → アプリの直接 import と、アプリ同士の import を拒むこと |
| 種まき | bundle の定義が開発 DB に保存済みの版と一致すること（登録時の派生項目 `schemaHash` を除く）。種まきし直しても書き込みが起きないこと |

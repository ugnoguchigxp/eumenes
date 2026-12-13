# IF4　推論の残存利用と結合検査

2026年12月14日 JST。[IF3 と音声の比較](IF3-cb03db73.md) ／ [担当計画](../../../sdk-refactoring-2026-12-13/inference.md)

## 依存の確認

- 変更対象のうち提供側を除くファイルで、`InferencePort` と `InferenceService` の名前による参照は、基準の69ファイル153か所から0件になった。型の別名と推論された型も TypeScript で調べた。実体の組立て・接続管理はホストにあり、利用ドメインの引数に全機能型を要求する箇所は残っていない。
- `claude-code` と `development-supervision` は制御判断、`person-model` はセッション付き判断、ゲームは取消可能な計画に依存する。ホスト内の Web 調査、審査、外部利用量の記録、専門担当、設定、試験代役もそれぞれの操作だけを型で要求する。設定変更時の接続管理は引き続き推論サービスが担う。
- 旧型は [公開入口](../../../../api/domains/inference/index.ts) に互換用として残した。Steward と Pipeline の同名型は別契約。IF2 の画像・音楽・Excalidraw は、要求と採用の間に失効を注入する結合試験を保つため、3操作を型検査した同一実体の参照を引き続き渡す。全利用先で実行時にオブジェクトからメソッドを削除したわけではない。

## 対象と結果

基準 `cb03db73705339f1ea632200a81bbf10c2f75177` から作った固定コピーに、対象の TypeScript 107ファイルだけを反映。Bun 1.4.4、macOS arm64。パスで整列した `<SHA-256>  <パス>` の各行を改行付きで連結した SHA-256 は `a6fb2638c21b154b2fcdb7b15d61ba3df584e8126d7191581a666d9e4543ac07` で、作業ツリーと一致した。並行中の Agency 配布物・設定・生成物等は固定コピーに含めていない。

<details>
<summary>検証した107ファイル（既存102、新規5）</summary>

| ディレクトリ | ファイル |
| --- | --- |
| `api/application` | `app-modules.ts`、`app.test.ts`、`conversation-prewarm.ts`、`server-app-services.ts`、`server-core.ts`、`server-lifecycles.ts`、`server-services.ts`、`server-wiring.ts`、`server.test.ts` |
| `api/application/agency` | `goal-adoption.ts`、`goal-claude-execution.test.ts`、`llm-port.test.ts`、`llm-port.ts` |
| `api/application/browser` | `browser-task-runner.ts` |
| `api/application/markdown` | `compose-host.ts` |
| `api/application/media` | `capture-library.test.ts` |
| `api/application/person-model` | `assembly.ts` |
| `api/application/review` | `subagent.ts`、`workflow-review.ts` |
| `api/application/settings` | `workers-ai-settings.fixture.ts` |
| `api/application/toolchain` | `codex-web-search.test.ts`、`codex-web-search.ts`、`task-execution-port.ts`、`toolchain-host.ts`、`toolchain-inference.ts`（新規）、`toolchain.fixture.ts`、`toolchain.ts`、`web-content-review.test.ts`、`web-content-review.ts` |
| `api/application/web-note` | `codex-web-note.ts` |
| `api/application/work` | `claude-code-improvements.test.ts`、`claude-code-task-integration.test.ts`、`claude-code-task-recovery.test.ts`、`development-supervision-host.ts`、`supervision-design-inference.ts`、`works-stop.test.ts` |
| `api/application/world` | `steward-assembly.ts`、`world-acceptance-p3.test.ts`、`world-claims.fixture.ts`、`world-research.fixture.ts` |
| `api/domains/agent-runtime/service` | `execution-context.ts`、`index.ts`、`runtime-context.ts` |
| `api/domains/agent-runtime/test` | `reconcile-failure.test.ts`、`route-harness.ts`、`task-execution-harness.ts` |
| `api/domains/claude-code` | `decision.ts`、`index.ts`、`jobs.ts` |
| `api/domains/claude-code/test` | `progress.test.ts` |
| `api/domains/development-supervision` | `decisions.ts`、`index.ts`、`jobs.ts` |
| `api/domains/development-supervision/test` | `fixture.ts` |
| `api/domains/dialogue/eval/context` | `fixture-lane.ts`、`generation-runner.ts`、`session-context.ts`、`session-types.ts` |
| `api/domains/dialogue/service` | `answer-adoption.ts`、`context-system.ts`、`context.ts`、`generation-settle.ts`、`harness.ts`、`index.ts`、`operation-authority.ts`、`routed-turn.ts`、`run-screen.ts`、`specialist-turn.ts` |
| `api/domains/dialogue/test` | `answer-adoption.test.ts`、`generation.fixture.ts`、`harness-voice.test.ts`、`harness.fixture.ts`、`reconcile-agents.test.ts`、`specialist.fixture.ts`、`steer-settle.test.ts`、`text-answer.fixture.ts` |
| `api/domains/dialogue/test/context-eval` | `generation-runner.test.ts`、`store-wiring.ts` |
| `api/domains/inference` | `index.ts` |
| `api/domains/inference/controller` | `index.ts`、`screen-presence.ts` |
| `api/domains/inference/service` | `agent-session.ts`、`connection-models.ts`、`control-inference.ts`（新規）、`dialogue-inference.ts`（新規）、`management.ts`（新規） |
| `api/domains/inference/test` | `connection-models.test.ts`、`inference-views.test.ts`（新規） |
| `api/domains/ocr/service` | `correction-handler.ts`、`corrections.ts`、`index.ts` |
| `api/domains/ocr/test` | `correction.test.ts` |
| `api/domains/person-model` | `index.ts` |
| `api/domains/person-model/service` | `inference.ts` |
| `api/domains/person-model/test` | `person-model.fixture.ts` |
| `api/domains/service-tests/service` | `index.ts`、`works.ts` |
| `api/domains/voice-dialogue/test` | `migration.test.ts`、`settings-voice.fixture.ts`、`voice-fixture.ts`、`voice.test.ts` |
| `apps` | `server.ts` |
| `apps/chess/application` | `chess-adapter.ts`、`chess-opponent.ts` |
| `apps/othello/application` | `othello-adapter.ts`、`othello-opponent.ts` |
| `scripts/context-eval` | `live.ts` |

</details>

| 段階 | 結果 |
| --- | --- |
| 作業ツリーでの部分・結合 | 22ファイル183件合格。型検査3,900ファイル、変更した107ファイルの整形・lint、差分の空白検査に合格 |
| 21ドメインの `bun run verify` | Bun 1,653件合格、4件 skip、Web 273件、Design System 63件合格 |
| 追加9ドメインの起動不要な検査 | Bun 2,204件合格、1件 skip。Memory Host の通信だけをメモリ内で代替した別枠9件合格。Web 236件、Design System 58件合格。下記2ファイルは別に比較 |
| 通しと関連回帰 | 計画、画像、音楽、Excalidraw、OCR、推論、音声の8ファイル73件合格。消音 Chromium は3ファイル18件合格 |

各検査には重複がある。21ドメインの実行 ID は `2026-12-13T15-17-17-114Z-10059da9-b305-4476-aa91-1f7ab97691ea`。追加9ドメインは `2026-12-13T15-19-40-295Z-cab0bae2-a88b-4384-a98a-a4e8027ae990`。両方とも開始・終了時の入力 SHA-256 は `ef927a66853c1d5c5f1b420f31147427f92fdd1bfc0718a346c9b71af620f785` で一致し、`integrityErrors` は0件。対象外の既存警告は境界2、規模2、整形2、lint 1件。

```sh
bun run verify -- --domain inference --domain ocr --domain agent-runtime --domain live-voice --domain service-tests --domain development-supervision --domain person-model --domain chess --domain othello --domain web-research --domain web-note --domain image --domain music --domain tool-runtime --domain world --domain settings --domain markdown --domain audio --domain delivery --domain tts-dictionary --domain monitoring
```

追加の対象は `dialogue`、`voice-dialogue`、`claude-code`、`excalidraw`、`application`、`goals`、`browser`、`larm`、`conversation`。既存の `verificationPlan` と `executeVerification` を使用し、試験時だけ待受けを禁止した。サーバー起動を要する logging、terminal-host-recovery、adapters-mcp-cli-smoke の各ファイルと、server、dev、tasks-http、interact-integration、claude-runners、excalidraw の一部は実行対象外。Memory Host の通信を禁止しただけでは失敗した Agenda 7件は、同じハンドラーに直接 HTTP リクエストを渡す試験用の代替で2ファイル全9件が通った。実ソケットでの検査は未実施。

### 基準と同じ失敗

- [migrations.test.ts](../../../../api/application/migrations.test.ts) は両版で17件合格、1件失敗。既存の `dialogue/retire-parametric3d` が移行 ID の命名検査に一致しない。
- [browser-artifact.test.tsx](../../../../web/src/domains/browser/browser-artifact.test.tsx) は両版で1件合格、11件失敗。失敗した試験名が一致した。履歴などのタブやボタンを取得できない。

この2ファイルと判定条件は変更していない。追加検査は上記の制限付きで、全体の `verify:all` は実行していない。

## 反映と切り戻し

`bun run dev:apply` は当該チェックアウトの管理ランチャーが稼働しておらず、開発環境への反映を確認できなかった。サーバーの直接起動・再起動は行っていない。並行作業を含む作業ツリーでは、待受けを伴わないサーバーの読み込み・組立て・終了順などの4件が合格した。切り戻しは、IF3・IF4 の公開型、組立て、利用側と試験を基準へ一緒に戻す。既存の音声 SDK、保存設定、DB、並行中の Agency の差分はそのまま保持する。

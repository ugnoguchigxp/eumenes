# Kakudo MCP 連携の復旧と計算・推定ツールチェーン改善の実装計画

> 2026-12-23 廃止。[Kakudo 連携の廃止](../kakudo-retirement-2026-12-23.md)

2026年12月19日　**合意済み（DG-K1 / DG-K2 / DG-K3 = 各案 A）・Phase 1 / Phase 2 / Phase 3 実装・live/CLI 通し検証済み**

## 0. 対象と前提

利用者の方針（**「toolchain から使える前提でよい」**）に基づき、Eumenes 既存の **データドリブン toolchain 経路**（`capabilities` bundle＋登録 `DomainAdapter`＋`dialogue` の `find_toolchain` / `delegate` / `work-intake`）を対象に、Kakudo MCP 連携の接続復旧と計算・推定 UX の改善計画をまとめる。

- **対象外**: 専任エージェント（`specialistSessionId !== undefined`）からの `kakudo.test.plan` 利用、`packages/coding-runner` への個別 MCP 配線、MCP Resource（`kakudo://.../update-schema`）汎用リーダーの新設。
- **参照資料**: [Kakudo の使い方](../../docs/kakudo.md)・[ツールチェーンの登録と拡張](../../docs/toolchain-extension.md)・[ツールチェーン追加の検証手順](../../docs/toolchain-extension-verification.md)・[運用ログ](../../docs/logging.md)・[CLI 対話モード](../../docs/cli-chat.md#aiによる再現デバッグ)。

---

## 1. 背景と現状の課題（2026-12-19 観測済み事実）

### 1.1 致命的ブロッカー（現在まったく接続できていない）

1. **ツール数厳密一致による `kakudo_contract_mismatch`**
   - [mcp-client.ts](../../api/application/kakudo/mcp-client.ts#L73-L88) が `tools/list` に対して `nextCursor` 不在と `tools.length !== toolNames.length`（Eumenes 側が知る 3 ツールとの個数完全一致）を要求している。
   - 一方、ローカルの Kakudo MCP サーバー（`kakudo/src/kakudo/mcp/server.py`）は現在 **18 ツール**（基本 4 ＋ RFP 6 ＋ Problem 6 ＋ PoC 2）を返す。
   - 実運用ログ（`bun run logs -- --component kakudo`）では 2026-12-19 の全起動で `kakudo.connection_failed (reason: "kakudo_contract_mismatch")` が記録され、`kakudo.ready` は **0 件**。結果として `client.ready()` → `availableInTransaction()`（[adapter.ts](../../api/application/kakudo/adapter.ts#L133)）が常時 `false` になり、会話の `find_toolchain` にも `work-intake` 機能一覧にも Kakudo が一切出ない。
   - さらに 3 秒間隔の `setInterval`（[mcp-client.ts](../../api/application/kakudo/mcp-client.ts#L171)）と `stderr: "ignore"`・同一理由コードのログ抑止（L99-L100）により、裏で無音のまま `kakudo mcp` 子プロセスの起動→失敗→終了が反復されている。

2. **第 2 の契約不一致（`artifactId` による応答パース失敗）**
   - Kakudo 側の `TestPlanData`（`kakudo/src/kakudo/mcp/contracts.py` L160-L166）に任意フィールド `artifactId: str | None = None` が追加されている。
   - Eumenes 側の [contracts.ts](../../api/domains/kakudo/contracts.ts#L60-L92) は `testPlanData` を `z.strictObject` で定義しており `artifactId` を含まないため、`listTools` チェックを直しても `kakudo_test_plan` の結果パースで再び `kakudo_contract_mismatch` になる。

3. **自動テストが実 Kakudo との契約ドリフトを検知できていない**
   - `bun run verify -- --domain kakudo` の試験（10 pass / 1 skip）は、[mcp-client.test.ts](../../api/application/kakudo/mcp-client.test.ts#L9-L60) の偽 stdio MCP サーバーを用いた fixture 検証のみである。
   - 実 Kakudo MCP での live 疎通検証は、3 ツール時代だった 2026-12-07 時点（`kakudo/spec/eumenes-mcp-implementation-plan.md`）で止まっている。

### 1.2 toolchain 経由での計算・推定 UX の課題

1. **`needs_input` が「受付完了」扱いになる**
   - [adapter.ts](../../api/application/kakudo/adapter.ts#L76-L77) が `result.status === "needs_input"` 時も `{ ok: true, answer: missingAnswer(...) }` を返すため、[routed-work-intake.ts](../../api/domains/dialogue/service/routed-work-intake.ts#L249-L268) では質問待ち（`state: "waiting"`）ではなく `state: "accepted"` として完了してしまう。
2. **反復計算・複数条件比較のしにくさ**
   - `work-intake` 経路の `instant` 呼び出し（[routed-work-intake.ts](../../api/domains/dialogue/service/routed-work-intake.ts#L249-L268)）は、1 回の実行で定型文を返して即ターン終了する。
   - 通常会話ルート（[routed-talk-work.ts](../../api/domains/dialogue/service/routed-talk-work.ts#L264-L286)）では本文モデルが結果を受け取って再計算や比較ができる一方、`routed-work-intake.ts`（L219-L228）が渡している `previousInstantInputsInTransaction` は渡されていない。
3. **検証エラー・MCP エラーの詳細が落ちて自己修正しにくい**
   - [executor-search.ts](../../api/domains/dialogue/service/executor-search.ts#L176-L184) は `card.instant.parse` 失敗時に `invalid_instant_inputs` のみを返し、[adapter.ts](../../api/application/kakudo/adapter.ts#L149-L172) も `kakudo_invalid_input` 等の単一コードだけを返す。
   - Kakudo 側が JSON 形式で返すフィールド別エラー（例：case 系ツールの `invalid_case_input` や今後計算系で追加される詳細エラー）を安全な `path` / `reason` としてモデルへ返せていない。
4. **新ツールの段階追加に弱い構成と出力情報量の制約**
   - 現行 [mcp-client.ts](../../api/application/kakudo/mcp-client.ts#L37) は固定 `toolNames` 全件を必須としているため、新ツール（フェルミ推定・v2 見積など）を追加するときに旧版 Kakudo との並存や操作単位の公開制御がしにくい。
   - 応答は 2,000 字以内の固定日本語文のみ（[executor-search.ts](../../api/domains/dialogue/service/executor-search.ts#L59) の `INSTANT_MAX_CHARS = 2000`）で、さらに会話履歴へ保持するツール結果は [tool-exchange.ts](../../api/domains/dialogue/service/tool-exchange.ts#L53) の `searchDelegate: 1200` 文字上限で切り詰められるため、二次比較に必要な根拠・仮定が後半にあると欠落するリスクがある。
5. **ローカル設定の対象プロジェクト数**
   - `.env.local` が指すローカル設定 `/Users/y.noguchi/Code/kakudo/local/eumenes-mcp.json` には `kakudo` 1 プロジェクトのみが登録されており、`eumenes` などの作業ツリーは未登録である（計画書ではコード変更ではなく運用確認事項として扱う）。

---

## 2. 設計方針と要合意事項（DG-K1〜DG-K3）

### DG-K1: MCP 契約検証と出力スキーマの後方互換ポリシー

- **`listTools` 検証**: `nextCursor` ページングを辿り（無限ループ防止の最大ページ数上限を設ける）、Eumenes が利用する必須ツールがすべて存在し、かつ各ツールの `outputSchema.properties.schemaVersion.const` が一致していれば接続を許可する。**Kakudo 側が追加した未知ツール（余剰ツール）は許容する。**
- **出力スキーマ検証**: 以下の 2 案を比較する。

| 案 | 内容 | メリット | デメリット・注意点 |
| --- | --- | --- | --- |
| **案 A（推奨）** | [contracts.ts](../../api/domains/kakudo/contracts.ts) の `testPlanData` に既知フィールド `artifactId: z.string().nullable().optional()` を追加しつつ、出力側（`testPlanData` / `effortData` / `sloData` / envelope）を `z.strictObject` から `z.object`（未知フィールド strip）へ緩和する。入力側（[capabilities/contracts/kakudo.ts](../../api/domains/capabilities/contracts/kakudo.ts)）は `z.strictObject` を維持する。 | Kakudo 側が同一 `schemaVersion` 内で後方互換な任意フィールドを追加しても即座に全停止しない。未知フィールドを内部へ流さず型安全性も保てる。 | Kakudo 側で意図しないキー名変更が起きた場合は必須フィールドのみ検出対象になる（必須項目の欠落や型変更は従来どおり拒否）。 |
| **案 B** | 出力側も `z.strictObject` を維持し、フィールド追加のたびに Eumenes 側を手動同期する。 | 出力の完全一致を厳格に検出できる。 | Kakudo の改善のたびに再び `kakudo_contract_mismatch` で停止するリスクが残る。 |

### DG-K2: `instant` の `needs_input` と質問継続・自己修正の扱い

| 案 | 内容 | メリット | デメリット・注意点 |
| --- | --- | --- | --- |
| **案 A（推奨）** | [adapters.ts](../../api/domains/tool-runtime/contracts/adapters.ts#L309-L310) の `InstantResult` に任意の `needsInput?: boolean`（成功・不足返却側）と、`{ ok: false; code: string; issues?: ReadonlyArray<{ path: string; reason: string }> }`（失敗時の安全なフィールド詳細）を追加する。[routed-work-intake.ts](../../api/domains/dialogue/service/routed-work-intake.ts#L249-L268) では `needsInput: true` のときに `state: "waiting"` として記録する。 | 既存 `instant` アダプター（weather / stock 等）を変更せず後方互換を保ったまま、Kakudo の `needs_input` を正しく質問待ちへ遷移させ、入力検証失敗の自己修正率を上げられる。 | `tool-runtime`・`dialogue`・`toolchain-instant.ts` の契約を横断する小さな拡張が必要。 |
| **案 B** | `InstantResult` の型は変更せず、`kakudo.effort.estimate` の `skill` 本文の調整のみでモデルに不足入力を確認させる。 | 共通契約への変更がゼロ。 | サーバー側で `needs_input` が返った場合に `accepted` として終了する構造的不整合と、エラー詳細欠落は残る。 |

### DG-K3: 計算・推定の会話ルートと出力形式

| 案 | 内容 | レイテンシ | 複数案比較・連鎖計算 | 前回条件の引継ぎ | 影響範囲 |
| --- | --- | --- | --- | --- | --- |
| **案 A（推奨）** | 単発依頼の `work-intake` 即答は維持しつつ、[routed-talk-work.ts](../../api/domains/dialogue/service/routed-talk-work.ts#L264-L286) の `instant` 引数補完にも `previousInstantInputsInTransaction` を通してフォローアップ比較を安定化する。[adapter.ts](../../api/application/kakudo/adapter.ts#L76-L124) の出力は 1,200 字以内を目安とした簡潔な構造化要点ブロック（結論→主要数値→前提・仮置き→主要作業）に整理する。 | 単発依頼は高速なまま維持 | 通常会話ルートで反復比較しやすい | `work-intake` / 通常会話の双方で引継ぎ可能 | `routed-talk-work.ts` と `adapter.ts` の局所改修。bundle 改訂は任意 |
| **案 B** | `kakudo.effort.estimate` / `kakudo.slo.evaluate` から `work-intake` タグを外した `@4` を公開し、常に通常会話ルートで本文モデルが結果を解釈・再計算・整形する。 | 単発依頼にも本文モデル生成が加わり遅くなる | 常に本文モデルが介入するため、一括比較・構成案作成まで自然につながる | 別途 `previousInstantInputsInTransaction` 配線が必要 | `kakudo.bundle.json` 新 revision 公開、`work-intake` からの発見導線縮小、`toolchain-search-check.ts` 確認が必要 |

---

## 3. 段階的実装計画

### Phase 1: 接続復旧・契約耐性・観測性改善（Kakudo 側改修を待たずに着手可能）

最優先で現在停止している Kakudo 接続を復旧し、同種のドリフトを即座に検知できるようにする。

| 対象ファイル | 変更内容 |
| --- | --- |
| [api/application/kakudo/mcp-client.ts](../../api/application/kakudo/mcp-client.ts) | (1) `listTools` の `nextCursor` ページング対応（最大ページ数上限を設ける）。(2) ツール検証を「全ツール数一致」から「必須ツールがすべて存在し、`outputSchema.properties.schemaVersion.const` が一致すること（余剰ツール許容）」へ変更。(3) 再接続タイマーを固定 3s から指数バックオフ（例：3s → 10s → 30s 上限、接続成功時にリセット）へ変更。(4) `kakudo.connection_failed` のログに安全な診断項目（`toolCount`・`missingTools`・`mismatchedTools` のみ。本文・秘密・生応答は出さない）を追加。(5) `isError` 時のテキストが JSON 形式 `{"reason":"invalid_input","fields":[...]}` の場合でも安全に `kakudo_invalid_input` へ分類できるよう補助関数を追加。 |
| [api/domains/kakudo/contracts.ts](../../api/domains/kakudo/contracts.ts) | (1) `testPlanData` に `artifactId: z.string().nullable().optional()` を追加（UUID 形式に縛る場合は Kakudo 側正規表現と一致させ、後方互換重視なら `z.string().nullable().optional()` とする）。(2) DG-K1 の合意に従い、出力スキーマの `z.strictObject` を調整する。 |
| [api/application/kakudo/mcp-client.test.ts](../../api/application/kakudo/mcp-client.test.ts) | (1) 余剰ツール（18 ツール相当）が存在しても接続・ready になること。(2) `nextCursor` による複数ページ `tools/list` を辿れること。(3) 必須ツール欠落・`schemaVersion` 不一致は従来どおり拒否すること。(4) `artifactId` 付き `kakudo_test_plan` 応答および未知任意フィールド（DG-K1 案 A 時）をパースできること。 |

> **Phase 1 完了の目安**: 実 Kakudo MCP サーバーに対して `kakudo.ready` が出力され、既存 3 ツール（テスト計画・工数概算・SLO 試算）が会話の `find_toolchain` 候補に復帰すること。

### Phase 2: toolchain 経由の計算・推定 UX 改善（DG-K2 / DG-K3 合意後）

既存 3 ツールおよび今後の計算系ツールが、toolchain 経由で破綻なく質問継続・自己修正・反復比較できるようにする。

| 対象ファイル | 変更内容 |
| --- | --- |
| [api/domains/tool-runtime/contracts/adapters.ts](../../api/domains/tool-runtime/contracts/adapters.ts) | DG-K2 案 A に従い、`InstantResult` に任意の `needsInput?: boolean` および失敗時の安全な `issues?: ReadonlyArray<{ path: string; reason: string }>` を追加する（既存アダプターは変更不要）。 |
| [api/application/toolchain/toolchain-instant.ts](../../api/application/toolchain/toolchain-instant.ts) | `instant.run` の返り値（`needsInput` / `issues`）を欠落なく `dialogue` 側へ透過する。 |
| [api/domains/dialogue/service/executor-search.ts](../../api/domains/dialogue/service/executor-search.ts) | (1) `card.instant.parse` 失敗時に、安全な範囲（`path` / `reason`、値そのものは含めない）のエラー情報を返せるようにする。(2) `instant` の返り値に `needsInput: true` や `issues` が含まれる場合、結果オブジェクトへそのまま伝播させる。 |
| [api/domains/dialogue/service/routed-work-intake.ts](../../api/domains/dialogue/service/routed-work-intake.ts) | `instant` 応答で `needsInput === true` の場合、`state: "accepted"` ではなく `state: "waiting"` として終了し、次ターンの回答を継続できるようにする。 |
| [api/domains/dialogue/service/routed-talk-work.ts](../../api/domains/dialogue/service/routed-talk-work.ts) | DG-K3 案 A に従い、通常会話ルートからの `instant` 引数補完にも `previousInstantInputsInTransaction`（既存 `work-intent.ts` の公開ヘルパー）を渡し、前回条件を引き継いだ比較・再試算を安定化する（案 B を選んだ場合は `kakudo.bundle.json` 改訂も行う）。 |
| [api/application/kakudo/adapter.ts](../../api/application/kakudo/adapter.ts) | (1) `needs_input` 時に `needsInput: true` を設定して返す。(2) `kakudoEffortInput` / `kakudoSloInput` の Zod 検証失敗時および MCP の詳細 `invalid_input` 応答時に、安全な `path` / `reason` のみ抽出して `issues` へ格納する。(3) DG-K3 案 A に従い、結論・主要数値・仮置き・前提を `searchDelegate: 1200` 文字上限でも落ちない先頭重視の簡潔なフォーマットへ整える。 |
| [api/application/kakudo/kakudo-integration.test.ts](../../api/application/kakudo/kakudo-integration.test.ts) / `dialogue` 試験 | `needs_input` → `waiting` 遷移、入力検証失敗時の `issues` 伝播、既存 `instant`（weather / stock 等）の非回帰、通常会話ルートでの条件引継ぎを固定試験で検証する。 |

### Phase 3: Kakudo 側新ツール（フェルミ推定・v2 見積等）のデータドリブン接続（Kakudo 側設計合意後）

Kakudo 側で現在依頼中の設計提案（フェルミ推定、システム v2 見積、エラー構造化、互換性ポリシー等）が確定した後に着手する。

- **変更対象（[toolchain-extension.md](../../docs/toolchain-extension.md) 準拠）**:
  - [api/domains/capabilities/contracts/kakudo.ts](../../api/domains/capabilities/contracts/kakudo.ts): 新ツールの入力 Zod スキーマ追加（`z.strictObject`）。
  - [api/domains/kakudo/contracts.ts](../../api/domains/kakudo/contracts.ts): 新ツールのツール名・`schemaVersion`・出力スキーマ・`KakudoPort` メソッド追加。
  - [api/application/kakudo/mcp-client.ts](../../api/application/kakudo/mcp-client.ts): **必須ツール（既存 3 ツール）と任意ツール（新ツール）を分離**し、`tools/list` で公開された任意ツールのみを有効化する。`KakudoPort` に操作別の `hasTool(name)` 等を公開する。
  - [api/application/kakudo/adapter.ts](../../api/application/kakudo/adapter.ts): 新ツールの `instant`（または必要なら `task`）操作の登録と整形。未公開の任意ツールは操作単位で `availableInTransaction` / 実行時判定に反映し、**旧版 Kakudo 接続時でも既存 3 ツールが落ちないようにする。**
  - [api/domains/capabilities/bundles/kakudo.bundle.json](../../api/domains/capabilities/bundles/kakudo.bundle.json): 既存 revision（`@1`〜`@3`）は書き換えず、新規定義または新 revision を追加する。
  - [docs/kakudo.md](../../docs/kakudo.md): 利用例と対応操作の一覧を更新する。
- **注意**: `kakudo_estimate_system_v2` 等で `bundle` / `snapshot` の巨大入力や構造化パッチが必要な場合、Kakudo 側で型付き簡略入力または詳細エラーが整うまでは無理に公開しない。

---

## 4. 非対象・制約・リスク

- **ドメイン境界**: 下位 domain は上位 domain を参照しない（`kakudo` domain は `dialogue` 等を参照しない）。`tool-runtime` / `dialogue` の変更は共通契約の最小拡張に留める。
- **ログ秘匿**: [logging.md](../../docs/logging.md) に従い、ログに会話本文・入力パラメータ値・認証情報・Provider/MCP の生応答を残さない。記録するのは理由コード、ツール名、`toolCount`、スキーマ上の `path` のみとする。
- **モデル・profile 名の非固定**: [AGENTS.md](../../AGENTS.md) に従い、LLM/profile/モデル名をコードや設定・bundle に固定しない。
- **既存 revision の不変性**: `kakudo.bundle.json` の公開済み revision（`@1`〜`@3`）は書き換えない。
- **サイズ予算・既存変更との干渉**: Phase 1 の検証時に `verify -- --domain kakudo` で他ドメイン由来の既存 warning（2026-12-19 時点では `world` の format/typecheck 等 10 件）と本件の変更分を切り分けて確認する。
- **リスク**: Kakudo 側が `kakudo mcp` 起動時に重い初期化を行う場合、バックオフがないと CPU 消費が増えるため Phase 1 のバックオフは必須とする。また `tool-exchange.ts` の `searchDelegate: 1200` 文字上限は全ツール共通のため、上限自体の拡張はせず Kakudo アダプター側の出力整形で主要情報の欠落を防ぐ。

---

## 5. 検証計画（fixture / live / 会話通しを分離）

### 5.1 静的・bundle 検査
- `bun run toolchain:bundle -- check api/domains/capabilities/bundles/kakudo.bundle.json`
- `bun test api/application/toolchain/capability-seed.test.ts`（Phase 3 で bundle を変更した場合）

### 5.2 fixture 検証
- **Phase 1**: `bun run verify -- --domain kakudo`
- **Phase 2 / Phase 3**: `bun run verify -- --domain kakudo`、`tool-runtime`、`dialogue`、`capabilities`（変更の影響範囲に応じて選択）と、関連結合試験（`api/application/kakudo/kakudo-integration.test.ts` 等）を実行。
- bundle の `summary`・`useWhen`・`examples` を変更した場合は、再起動・索引再生成後に `bun scripts/toolchain-search-check.ts` で候補順位の回帰を確認する。

### 5.3 live 疎通・会話通し検証（Phase 1 完了後および Phase 2/3 完了後）
1. `EUMENES_KAKUDO_CONFIG` が設定された開発環境へ `bun run dev:apply` で反映する（サーバーの直接停止・起動・再起動は利用者の明示許可なしに行わない）。
2. `bun run logs -- --component kakudo` で `kakudo.ready` が出力され、`kakudo_contract_mismatch` が解消したことを確認する。
3. CLI 対話モード（`chat --json --conversation <検証用ID>`、[cli-chat.md](../../docs/cli-chat.md#aiによる再現デバッグ)）で以下を通し検証し、`runId` から実行照会・ログを突合する。
   - SLO 試算（例：「ピーク30 RPS、I/O込みの平均処理40 ms、ワーカー2台で p95 300 ms を守れる？」）＋条件変更フォローアップ（「3台なら？」）
   - 工数概算（不足入力時の質問継続確認、仮置き許可ありの試算、人数変更フォローアップ）
   - 差分テスト計画（登録ツリー `kakudo` に対する受付→完了報告→明細 JSON 添付）
4. 検証結果は `spec/verification/` に **fixture / live / 会話通しを分けて** 記録する（確認画像はリポジトリに置かず、必要な場合のみ `verification-reports/images/` へ出力する）。

---

## 6. 確認したい判断事項（合意結果）

1. **DG-K1**: **案 A** で合意・実装済み（`artifactId` 明示＋出力スキーマ `z.object` による未知任意フィールド strip）。
2. **DG-K2**: **案 A** で合意・実装済み（`InstantResult` に任意の `needsInput` / `issues` 追加）。
3. **DG-K3**: **案 A** で合意・実装済み（`work-intake` 即答維持＋`routed-talk-work` への前回条件引継ぎ＋1,150 字上限の簡潔な構造化要点出力）。
4. **着手順序**: Phase 1・Phase 2 を実装済み。Phase 3 は Kakudo 側設計合意後に着手する。

---

## 7. 実装・検証記録（2026-12-19）

### 7.1 fixture 検証
- **bundle 検査**: `bun run toolchain:bundle -- check api/domains/capabilities/bundles/kakudo.bundle.json` → 登録可能（既存 revision 不変）。
- **静的検査・フォーマット**: 変更 15 ファイルに対し `bun fmt --check` → All 15 files are formatted、`oxlint --deny-warnings` → 0 errors / 0 warnings。`bun run verify -- --domain kakudo --domain tool-runtime` の全静的ステージ（`inventory`・`boundaries`・`system-context`・`size-budget`・`fixed-names`・`sql-boundaries`・`domain-docs`・`format`・`lint`・`design-system typecheck/build`・`typecheck`）が `pass`。
- **単体・結合試験**:
  - `api/application/kakudo/mcp-client.test.ts`（余剰 15 ツール＝計 18 ツール・`nextCursor` ページング・`artifactId` と未知フィールド・JSON 形式 `invalid_input` の `KakudoToolError`・必須欠落拒否を含む）→ 3 pass / 1 skip（60秒超長尺試験）/ 0 fail。
  - `api/application/kakudo/kakudo-integration.test.ts`（`issues` 伝播・`needsInput: true`・1,200 字以内を含む）→ pass。
  - `api/domains/kakudo/plans.test.ts` → 全件 pass。
  - `api/domains/dialogue/test/work-intake.test.ts`・`talk-work.test.ts`（`needsInput` → `waiting` 遷移・同一ターン前回条件引継ぎ・`issues` 伝播を含む）→ pass。
  - `api/domains/capabilities/test/`・`api/domains/tool-runtime/test/`・`dialogue` 主要試験・`capability-seed.test.ts` → 216 pass / 3 fail（失敗 3 件は他作業由来: `resource-kinds.test.ts` の 15 vs 13、`collaboration/0006-retire-pipeline`、`capabilities/0018-retire-modeling-person-pipeline`）。`verify` の失敗 4 件も同じく他作業由来（上記 migration 2 件と `settings-adapter.test.ts` 2 件）であり、実行中に別ソース変更も発生したため `invalidated`。

### 7.2 live 疎通検証（実 Kakudo MCP サーバー）
- `openKakudoClient("/Users/y.noguchi/Code/kakudo/local/eumenes-mcp.json")` で実 Kakudo MCP サーバーへ接続し、`kakudo.ready`（**`count: 20`**）を確認。
- 3 ツールの実行・パース成功を確認:
  - `kakudo_evaluate_slo`（30 RPS / 2 workers / 40 ms / 300 ms）→ `conditional`, `p95Ms: 177.336...`, `sloLimitRps: 39.397...`, `status: "within"`。
  - `kakudo_estimate_effort`（仮置き許可あり・2 人）→ `conditional`, `acceptedPersonDays.p50: 48.957...`, `completionCalendarDays.p50: 68.340...`, `acceptanceRate: 1`。
  - `kakudo_test_plan`（`HEAD` / `quick` / `scanSeconds: 60`）→ `partial`, `projectId: "kakudo"`, `artifactId: "1feaa89d-897e-44be-968b-5d4a337f8d03"`, `ordered_tests: 534`。
- **開発環境反映**: `bun run dev:apply` → `Applied API and Web changes. Both are ready.`
  - `bun run logs -- --component kakudo --since 2026-12-19T18:05:00` → `2026-12-19T18:06:47.656+09:00 INFO kakudo kakudo.ready { count: 20 }`（`kakudo_contract_mismatch` 解消）。

### 7.3 CLI 対話モード通し検証（実モデル、2026-12-19）

稼働中の開発サーバー（`status`: `phase: "ready"`、`larm.catalogCheck.state: "reachable"`）へ、`main` 会話を使わない固有会話 ID で `bun run cli -- chat --conversation <ID> --json` を実行し、全 4 ケース・7 実行で警告・エラー 0 件を確認した。

| ケース | 会話 ID | 入力 | 確認結果（ツール所要時間） | `runId` |
| --- | --- | --- | --- | --- |
| 1-1 SLO 試算 | `debug-kakudo-slo-20261219-a` | ピーク30 RPS、平均処理40 ms、ワーカー2台で p95 300 ms を守れる？ | 目標内（p95 177.34 ms / 負荷上限 39.4 RPS / 平均占有上限 48.92 ms）。`kakudo.slo.evaluate`（58 ms） | `22d5196b-ea1c-40b3-9242-3e5b5973afdb` |
| 1-2 SLO フォローアップ | `debug-kakudo-slo-20261219-a` | 3台なら？ | 台数のみ変更して再試算。目標内（p95 125.84 ms / 負荷上限 64.13 RPS / 平均占有上限 70 ms）。`kakudo.slo.evaluate`（38 ms） | `39cf16a7-602a-42ea-9548-ebc863f0e0fa` |
| 2-1 工数概算（仮置きあり） | `debug-kakudo-effort-20261219-a` | 在庫CSVの出力を足したい。在庫一覧と明細が一致すれば受入。2人で何日？ 件数は仮置きで。 | 工数 P50 48.96 / P80 58.88 人日、期間 P50 68.34 / P80 86.91 暦日（到達率 100%）、1・3・8件の仮置きを明示。`kakudo.effort.estimate`（760 ms） | `0e79bcb6-0cfd-40a3-a5ea-75c2f7089eb3` |
| 2-2 工数フォローアップ | `debug-kakudo-effort-20261219-a` | 同じ条件で3人なら？ | 対象・受入条件・起算日を維持し人数のみ 3 人へ変更。工数 P50 47.49 / P80 57 人日、期間 P50 62.83 / P80 80.18 暦日（到達率 100%）。`kakudo.effort.estimate`（639 ms） | `34393f8b-ecc5-4067-8d1a-029369c283ce` |
| 3-1 工数（不足入力・仮置きなし） | `debug-kakudo-effort-missing-20261219-a` | 在庫CSVの出力を足したい。在庫一覧と明細が一致すれば受入。2人で何日？ 仮置きはせず正確な件数だけで。 | `needsInput: true` で質問待ち遷移。`在庫CSV出力の件数を教えてください。概算なら 1・3・8 件を仮置きできます。` を返却。`kakudo.effort.estimate`（10 ms） | `c434403e-b839-411f-bc44-650b7233858f` |
| 3-2 工数（回答後再開） | `debug-kakudo-effort-missing-20261219-a` | 件数は3件です | 条件を引き継いで 3 件で再計算。2人で工数 P50 44.46 / P80 49.5 人日、期間 P50 59.83 / P80 68.05 暦日を返却。`kakudo.effort.estimate`（634 ms） | `f3a215ab-2a8b-4486-9f12-5c2587541f9d` |
| 4 差分テスト計画（非同期） | `debug-kakudo-plan-20261219-a` | 今の差分で何をテストする？ 10分で終わりそう？ | 受付発言の約 1.5 秒後に自動完了報告が届く（`HEAD / 5380080bf8f3`、`standard`、候補 538 件、直列実行時間未判定、走査 `incomplete`、未解析 2 件、未確認 30 件、`kakudo-test-plan.json` 添付）。 | `579c2737-3738-492c-b2da-f5793e63d01d` |

- `bun run logs -- --component kakudo --since 2026-12-19T18:06:00` は `kakudo.ready { count: 20 }` のみで失敗・再接続なし。

### 7.4 Phase 3（Kakudo コミット `4933cfc` の新 6 計算ツール統合、2026-12-19）

Kakudo 側コミット `4933cfc`（24 ツール・`spec/mcp-contract-policy.md`）に合わせ、以下を実装・検証した。

- **追加 6 ツール（`execution: "instant"`, `tags: ["work-intake"]`, 全件 `strictInputs()` 互換）**:
  - `kakudo.fermi.estimate`（`kakudo_fermi_estimate`）
  - `kakudo.information.value`（`kakudo_evaluate_information_value`）
  - `kakudo.constraints.check`（`kakudo_check_constraints`）
  - `kakudo.slo.scenarios`（`kakudo_evaluate_slo_scenarios`）
  - `kakudo.workload.estimate`（`kakudo_estimate_workload`）
  - `kakudo.system.estimate`（`kakudo_estimate_system_v2`、型付き `draft` 経路）
- **契約・接続改善**:
  - `mcp-client.ts`: 必須 3 ツールと任意 6 ツールを分離（任意ツールの欠落・版不一致でも必須 3 ツールを維持）、接続・一覧タイムアウトを 15s へ拡張、構造化 JSON エラー（`code ?? type` および `execution_failed` / `result_too_large`）対応、通常 `close()` 時の `kakudo.disconnected` 抑止。
  - `calc-formatters.ts` / `kakudo-calc.ts`: `dropEmpty`（`undefined` / `null` 除去）により Pydantic 排他制約（`bound` vs `relation` 等）の誤衝突を防止し、`classification` / `bound` / `relax` / `remove_cost` に `.describe()` 制約説明を追加。
  - `routed-work-intake.ts`: `instant` 失敗時に安全な `issues` 要約を返答へ添付。
- **検証結果（fixture / live / CLI）**:
  - `bun run toolchain:bundle -- check api/domains/capabilities/bundles/kakudo.bundle.json`: 登録可能。
  - `bun fmt`・`oxlint --deny-warnings`: 0 errors / 0 warnings、全ファイル 800 行未満（最大 456 行）。
  - 単体・結合試験（`mcp-client.test.ts`・`kakudo-integration.test.ts`・`plans.test.ts`・`instant-binding.test.ts`・`work-intake.test.ts`・`talk-work.test.ts`）: 65 pass / 1 skip / 0 fail。
  - 実 Kakudo MCP（`count: 24`）live 検証: **全 9 ツール** 正常応答・パース・1,150 字以内フォーマット成功。`fermi` 単位不一致入力で `issues: [{ path: "methods.0.steps.0.unit", reason: "unit_mismatch" }]` を確認。
  - 開発環境反映: `bun run dev:apply` 完了、`bun run cli -- capabilities list` で `kakudo.*` 9 ツールすべての登録を確認。
  - 実モデル CLI 対話モード通し検証（新ツール代表 3 ケース）:
    - フェルミ推定（`08e641b7-f9a4-47df-8ce2-b2479c3f0c16`、55 ms）: `P50 1.206e+6 円/月`（P10/P90・感度上位あり）
    - SLO シナリオ比較（`a4dd6ff3-bf1f-47da-a5c7-f4c4eb945440`、47 ms）: 2/3/4 台比較＋`最小必要ワーカー 2台`
    - 制約矛盾診断（初回 `64378b56-0014-4a97-a907-9602dc71bed3` は `kakudo_invalid_input`、`dropEmpty` + `.describe()` 改善後の再試行 `ad115359-49e9-4d80-99da-80a4ccf3f637` で成功）: `UNSAT`・最小矛盾集合 `[budget_cap]`・`最小コスト 50,000 budget_cap:relax`
- **未実施**: ブラウザー画面での `kakudo-test-plan.json` チップ表示確認。

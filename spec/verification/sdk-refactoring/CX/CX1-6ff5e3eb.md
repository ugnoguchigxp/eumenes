# CX1　ContextWindow の現行結果

2026年12月13日、担当 CX、提供側、**CX1 提供済み**。受け手は H。Eumenes の `main`、基準コミット `6ff5e3ebfddf1aba3e7521731cb074f4691092ed`。 [CX 計画](../../../sdk-refactoring-2026-12-13/context.md)・[H0 の基準](../H/H0-6ff5e3eb.md)

## 変更

現行の純粋関数を直接呼ぶ合成試験を追加した。期待値は数値、本文、順序、参照をリテラルで固定した。専用試験とこの記録が CX1 の差分。計算本体の SHA-256 は H0 および基準版と一致した。 [専用試験](../../../../api/infrastructure/context-budget.cx1.test.ts)・[現行実装](../../../../api/infrastructure/context-budget.ts)

| 対象 | SHA-256 |
| --- | --- |
| 追加した試験ファイル | `76061d55e16bcc4b3deb8e5619b05e8c9a80503deeb9af933e43ff23948fa59e` |
| `git diff --no-index -- /dev/null api/infrastructure/context-budget.cx1.test.ts` の出力 | `b0161315846e6a310b6dc058cce084a60042ccb1eebe859725e7a7dd14122876` |

## 固定した入出力

`planned = floor(window × 0.8)`、`workMin = floor(planned × 0.25)`、`room = max(0, planned − output − fixed − workMin)`。以下の区画列は `profile, episode, log, state, now` 順。ログ列は `cap, high, low, keep` 順。会話の入力順と組み立ては現行の会話入力仕様および記憶共有の設計に従う。 [会話入力仕様](../../../conversation-input-spec-2026-10-26.md)・[専門担当の発言と記憶の共有](../../../../docs/dialogue.md#専門担当の発言と記憶の共有)

| `window, fixed, output` | `planned` | `workMin` | `room` | 区画 | ログ | `usable` |
| --- | ---: | ---: | ---: | --- | --- | --- |
| 32,768 / 2,048 / 8,192 | 26,214 | 6,553 | 9,421 | 2,355 / 753 / 4,522 / 753 / 1,036 | 4,522 / 4,522 / 2,261 / 2,261 | `true` |
| 32,768 / 3,469 / 8,192 | 26,214 | 6,553 | 8,000 | 2,000 / 640 / 3,840 / 640 / 880 | 3,840 / 3,840 / 1,920 / 1,920 | `true` |
| 32,768 / 3,470 / 8,192 | 26,214 | 6,553 | 7,999 | 1,999 / 639 / 3,839 / 639 / 879 | 3,839 / 3,839 / 1,919 / 1,919 | `false` |
| 262,144 / 3,000 / 省略または `null` → 8,192 | 209,715 | 52,428 | 146,095 | 12,000 / 2,000 / 20,000 / 2,000 / 3,000 | 20,000 / 10,000 / 5,000 / 4,000 | `true` |
| 32,768 / 2,048 / 0 | 26,214 | 6,553 | 17,613 | 4,403 / 1,409 / 8,454 / 1,409 / 1,937 | 8,454 / 8,454 / 4,227 / 4,000 | `true` |
| 100 / 0 / 省略 → 8,192 | 80 | 20 | 0 | 0 / 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 | `false` |

- 見積りは `"" → 0`、`"漢字かなカナ、Ａ" → 8`、`"abcd" → 1`、`"abcde" → 2`、`"😀" → 1`、`"a語😀" → 3`。JSON は `undefined → 0`、`["", {}] → 4`、`{text: "文😀"} → 7`、引用符と改行を含む `{text: 'a"b\n'} → 7`。空のメッセージ列は 3、空本文1件は 7、短い ASCII 2件は 13、画像2件を持つ空本文は 3,207、合成の `lookup` 呼出しは JSON 34、メッセージ全体で 41。見積値の用途は容量判定。
- `logTargets` は `cap=7,999` で `high/low/keep = 7,999/3,999/3,999`、`8,000` で `8,000/4,000/4,000`、`8,002` で `8,002/4,001/4,000`。上側は `9,999` で `9,999/4,999/4,000`、`10,000` と `10,001` でともに `10,000/5,000/4,000`。
- `headWithin("あいうえ", n)` は `n=2` で `"あ…"`、`3` で `"あい…"`、`4` と `5` で原文を返す。`headWithin("a😀bcde", 2)` は `"a😀…"`。上限1で記号を空文字にすると `"a"` で止まり、サロゲートペアを分割しない。空文かつ上限0では `{text: "", cut: false}`。省略記号自体が収まらない現行の境界では記号だけを返す。`headWithin("字", 0)` は `{text: "…", cut: true}`、`headWithin("日本", 1, "省略")` は `{text: "省略", cut: true}`。
- `exchangeEnd` は、`assistant, user, user, assistant, tool, assistant, user` の role 列に対して、`(start,end)=(0,7), (1,7), (2,7), (2,5), (6,7)` の順に排他的な終端 `1, 2, 6, 5, 7` を返す。

会話の合成試験は、冒頭の assistant と応答のない user を別々の単位として区切る。次の単位の `user, assistant, tool, assistant` に、画像1件付きの最後の user を続ける。保持した参照は順に `u2, a2-call, r2, a2, u3`。ツール応答の `tool_call_id` は `call-1`。`fixed=3,469` のログ予算から1件上限は384となり、`"資料".repeat(192) + "😀"` の先頭383文字と省略記号を残す。本文の期待値は `"資料".repeat(191) + "資…"`、`cut=true`。元の7件は 2,063、切り詰め後の5件は 2,049。 [合成試験](../../../../api/infrastructure/context-budget.cx1.test.ts)

## 独立版の公開型案

独立版の ESM ルートに置く型と関数の案。任意の設定引数は CX2 で既存の係数と配分値を明示的に渡すための候補。引数省略時は現行定数を一箇所に定義して使う。 `REFERENCE_WINDOW_TOKENS` と `EVENT_SHARE_OF_LOG` は利用側が使う値で、Eumenes の互換入口で現行の名前・値・型を維持する。区画と係数も、既存の公開定数として CX3 の互換入口で扱う。 [共通の公開契約](../../../sdk-refactoring-2026-12-13/contracts.md)

```ts
export type EstimatedMessage = {
  content: string;
  images?: readonly unknown[] | undefined;
  tool_calls?: unknown;
};

export type TokenEstimatePolicy = Readonly<{
  cjkTokensPerChar: number;
  otherBytesPerToken: number;
  jsonStructureCharsPerToken: number;
  messageOverheadTokens: number;
  requestOverheadTokens: number;
  imageTokens: number;
}>;

export type SectionName = "profile" | "episode" | "log" | "state" | "now";
export type WindowPlanInput = { window: number; fixed: number; output?: number | null };
export type LogTargets = { cap: number; high: number; low: number; keep: number };
export type LogTargetLimits = Readonly<{ highMaxTokens: number; keepMaxTokens: number }>;
export type WindowPlanPolicy = Readonly<{
  planningWindowShare: number;
  outputReserveDefaultTokens: number;
  workAreaMinShare: number;
  minSectionRoomTokens: number;
  sectionLimits: Readonly<Record<SectionName, Readonly<{ share: number; max: number }>>>;
  logLimits: LogTargetLimits;
}>;
export type WindowPlan = {
  window: number;
  planned: number;
  output: number;
  fixed: number;
  workMin: number;
  room: number;
  sections: Record<SectionName, number>;
  log: LogTargets;
  usable: boolean;
};
export type CutText = { text: string; cut: boolean };

export declare function estimateTextTokens(text: string, policy?: TokenEstimatePolicy): number;
export declare function estimateJsonTokens(value: unknown, policy?: TokenEstimatePolicy): number;
export declare function estimateMessageTokens(
  messages: readonly EstimatedMessage[],
  policy?: TokenEstimatePolicy,
): number;
export declare function planWindow(input: WindowPlanInput, policy?: WindowPlanPolicy): WindowPlan;
export declare function logTargets(cap: number, limits?: LogTargetLimits): LogTargets;
export declare function headWithin(
  text: string,
  maxTokens: number,
  marker?: string,
  policy?: TokenEstimatePolicy,
): CutText;
export declare function exchangeEnd(roles: readonly string[], start: number, end: number): number;
```

`estimateJsonTokens` の入力処理は現行の `JSON.stringify` に従う。`headWithin` は本文と切断有無を返し、`exchangeEnd` は有効な開始位置から排他的な終端を返す。実容量と接続版は IF、公開できる記憶と版は ME、会話の役割・順序・参照と保存する履歴境界は DL が所有する。 [IF 計画](../../../sdk-refactoring-2026-12-13/inference.md)・[ME 計画](../../../sdk-refactoring-2026-12-13/memory.md)・[DL 計画](../../../sdk-refactoring-2026-12-13/dialogue.md)

## 再現コマンド

[固定コピーの手順](../../../../docs/verification.md#並行作業中の固定コピー)に従い、専用の一時ディレクトリに基準版を展開した。ローカルの `main` を `git clone --shared --single-branch --branch main --no-tags --no-checkout` で参照し、`git archive` で基準版のソースを取り出した。固定コピーに追加した作業差分は CX1 試験1本。静的型検査が使う既存補助ソース `spec/verification/goal-autonomy-2026-11-23/check-readme.ts` は基準コミットから個別に取り出した。ルートと各 workspace のインストール済み依存をコピーし、`@eumenes/*` のリンク先、DesignSystem の出力、検証レポートはコピー内に置いた。会話の試験は合成データ、推論の代替実装、一時 DB、プロセス内 HTTP を使用した。Web Blender、Curiosity、IF、H の並行差分は固定コピーの対象外。

```sh
# 固定コピーのルートで実行
bun fmt --check api/infrastructure/context-budget.cx1.test.ts
bun x --no-install --bun oxlint --deny-warnings api/infrastructure/context-budget.cx1.test.ts
bun check --no-pretty --all

bun test ./api/infrastructure/context-budget.cx1.test.ts
bun test ./api/domains/inference/test/context-budget.test.ts \
  ./api/domains/inference/test/context-fit.test.ts \
  ./api/domains/larm/test/context-exact.test.ts \
  ./api/domains/dialogue/test/conversation-input.test.ts \
  ./api/domains/memory/test/context-window.test.ts \
  ./api/domains/agent-runtime/test/resource-adapter.test.ts
bun test ./api/domains/dialogue/test/cache-compaction-history.test.ts
bun test ./api/domains/dialogue/test/compaction-lifecycle.test.ts
bun test ./api/application/cli-chat-integration.test.ts
bun run verify -- --domain agent-runtime

bun -e 'import { verificationRevision } from "./scripts/verification-inputs"; console.log(verificationRevision(process.cwd()));'
shasum -a 256 api/infrastructure/context-budget.ts api/infrastructure/context-budget.cx1.test.ts
```

## 検証結果

| 工程 | 結果 |
| --- | --- |
| 部分 | CX1 専用試験 37件成功、失敗0件 |
| 結合 | inference の再公開と送信時の整形、LARM exact、dialogue の入力、memory の窓、agent-runtime の資料切り詰めの既存試験6本。62件成功、失敗0件 |
| 通し | 会話履歴の保持と要約・忘却4件、容量変更後の会話と採用14件、CLI と Web が読む入力をプロセス内 HTTP で照合する試験等3件。計21件成功、失敗0件 |
| 領域検証 | `agent-runtime` は `pass`。Bun 179件、Vitest 12件成功。静的検査の対象外警告は境界2件、サイズ2件、整形4件、lint 1件。基準版の `api/domains/memory/service/context-window.ts` の整形指摘を含む |
| 型・新規ファイル | ルート型検査3,823ファイルで型エラー0件。新規試験の整形と lint は合格 |

最終 run は 2026年12月13日 07:18 JST に終了。Bun 1.4.4、Node 26.3.0、macOS 27.2.1 arm64。固定コピー `eumenes-cx1.NrTk9CsN/main` の `verification-reports/runs/2026-12-12T22-17-11-256Z-ec6392b0-4af6-4247-ac0b-48481354fe08/report.json` が実行記録。初回に出た試験配列の型指摘と固定コピーの型検査用補助ソースの不足を直し、同じ期待値で再実行した。

| 照合項目 | 結果 |
| --- | --- |
| 入力と終了時の SHA-256 | 両方 `3ae7bba02e7042913fae771161100fef8b038d946204bbec8c67b6b7a7f8c6ab` |
| DesignSystem の build 後と利用側試験後の SHA-256 | 両方 `42a87cbd21b7f0d374d850cd34bfc3ebf7570ea34803492d8a5e1b4bee2b0afb` |
| `integrityErrors` | `[]` |
| `report.json` の SHA-256 | `9f45819226deceed421759439dc0ba4070152ac1bdb03484a75065890a0d25bf` |

## 参照した版と SHA-256

実装・既存試験・追跡済み文書は基準コミット `6ff5e3eb` の内容。SDK 計画ファイルと H0 は 2026年12月13日の作業ツリーの版。最終照合時の作業ツリーでは IF が `api/domains/inference/index.ts` に `PlanningInference` の型再公開を追加している。下表は固定コピーに入れた基準側の版を示す。

<details>
<summary>実装・既存試験・検証入力</summary>

| パス | SHA-256 |
| --- | --- |
| `api/infrastructure/context-budget.ts` | `c0b1381c6760f71a93302969255f48d356d37a68b71eb597aec7cfd1689b9988` |
| `api/domains/inference/index.ts` | `68c6c3cb86635586207b40bedd7f1379d74f6c22ad0807b3b8baa3af08b96d2a` |
| `api/domains/inference/contracts/context-budget.ts` | `d74e752736bfc74e956a9d515b262bd1115def1a64e2655ff31627577c1de6fa` |
| `api/domains/inference/service/cloud.ts` | `d3344df3af8ec2e47613bd3d8f7f0b8ac8519bb5c4081f49161fffa7c224e9f3` |
| `api/domains/inference/test/context-budget.test.ts` | `9d5c1576c781a8aa64107dffe008f6436299cd4fc1bbe3df2f40ea3ab5a473c6` |
| `api/domains/inference/test/context-fit.test.ts` | `99c732ffca70c6459e71a9ba5de23c54a04fe6f257cff61f0e4b83503fa3a0e2` |
| `api/domains/inference/test/inference.fixture.ts` | `f0115654234c4cd078cdf2c45a8e9d60592a96f178441a2045fc55db51fa8dee` |
| `api/domains/larm/service/context.ts` | `a28beca2d517bf70c0f1f895b927c9e9628a95e7635719592e83fe07a40a97d4` |
| `api/domains/larm/test/context-exact.test.ts` | `db7f87ad67056e3945d4d4b4601339858752366e74147046ec38e397f0b132e6` |
| `api/domains/dialogue/service/answer-budget.ts` | `b2f9dc21339b26d7c613feea005a4368193cfdbfa901a2db17248375265cfbd9` |
| `api/domains/dialogue/service/answer-input.ts` | `bfc6dee06dcdd20c5099667eb5a6198110cfedd2bbb672c68d4412d8f020feca` |
| `api/domains/dialogue/service/conversation-input.ts` | `65e32761032ed2a9a140f44a66f225aafe8eb79df08e396fc9a85a1ebaa6dd75` |
| `api/domains/dialogue/service/event-text.ts` | `4b1a5e0253379aaa613f5694eac13101fa893b1ee6f414806eda44778f34e5a4` |
| `api/domains/dialogue/service/summary-format.ts` | `75f1021d43c23db51502601f9cfe9202f136da482dc47c10377d0fcf84edb305` |
| `api/domains/dialogue/test/conversation-input.test.ts` | `561317a705e4359882444d44f1ba2ddcad9f3a296ccc0e46457e50b80f49359f` |
| `api/domains/dialogue/test/cache-compaction-history.test.ts` | `d58523540ffdb17519f2d0e73774779db26cb9f07bf5da30a1a5f6a771c5f458` |
| `api/domains/dialogue/test/compaction-lifecycle.test.ts` | `47ea66e2b1105e00a6450748ef0dadfa08e523832fb0405333ec8d6025bfcaf8` |
| `api/domains/dialogue/test/generation.fixture.ts` | `e2c36874833742ea72ede8acc918581f83c1a60b6cd2e5062d1d70cebd90c68f` |
| `api/domains/memory/service/context-window.ts` | `0a3148f314464c0a812a59fbf5ac47af4a5e3dc6b83ea600566dd06cbce6a80e` |
| `api/domains/memory/test/context-window.test.ts` | `5203204defd359ff1a8619bc01c9bba3cd39068da1feb41ec01db603963b00a9` |
| `api/domains/agent-runtime/service/resource-adapter.ts` | `07c8396819b9637b959723150066c44f19860a57fe1bc0c6d32bdd514faba667` |
| `api/domains/agent-runtime/test/resource-adapter.test.ts` | `e5df905c95b5b143ed2728fddf0c0ac7445d7b7cd4dff34361af17857e454e9e` |
| `api/application/cli-chat-integration.test.ts` | `db78e608ecceadffa6a492671c9ed40cad1161b2e3be25bf281cb24d93978a48` |
| `spec/verification/goal-autonomy-2026-11-23/check-readme.ts` | `347316cbfb90ba10c70b66d9be3bc7f47d37559ee490f30093fbbc7722555e8a` |
| `package.json`（固定コピー） | `a11dcba1e7c0c8a5f8d978d017c42f2144ad4e8c0f935e76f80cc3f2d620b6e3` |
| `bun.lock`（固定コピー） | `fc4609d73c8ef5a5a3a6c3d4b7118712406cf22cad61ed0394965ddea79b8850` |
| `scripts/verify.ts` | `c6ae1fb1a5ee307677ef158446b70c70143e62c1f35056bfdf3c98730ae66a0a` |
| `scripts/verification-inputs.ts` | `37bb7662e570a6b822b0d749889cd84c04321572100c5c6d630677242f146d7b` |

</details>

<details>
<summary>作業規則・計画・関連仕様</summary>

| パス | SHA-256 |
| --- | --- |
| `AGENTS.md` | `987f0db22429cf84f018dc4f696f99734c281ac38f82c42905cfe8d24e24d624` |
| `docs/verification.md` | `0b7aeeea593da17292016c0d94dcd091a01e38036acd4b876ae0d5ae1a439107` |
| `docs/dialogue.md` | `08886a0b1b4e91c431b270a2e0b1923964c0fa70d270a885205c0ccac522a3f7` |
| `spec/context-window-spec-2026-10-24.md` | `32234a7da3fb99412078cbdc6fa84d45f6ba16086b36be0495017759b29caec3` |
| `spec/context-window-layout-spec-2026-10-25.md` | `7071618d6567f0983d14e2cbcfc56c53359f567ec845767b632e2b417880bd30` |
| `spec/conversation-input-spec-2026-10-26.md` | `3718ccc1fdf5589f7944b157abec39dadaf3087fbf74c29071d52eddee2ba8d4` |
| `spec/sdk-refactoring-2026-12-13/README.md` | `bf238b229b497e396edac037c9f2ed9e009a85d2060c61048c17319f85857665` |
| `spec/sdk-refactoring-2026-12-13/sessions.md` | `f431f64908b54f2c67485d73e2a01c9d1b4d4a4642c96b1bf372a9d983c557de` |
| `spec/sdk-refactoring-2026-12-13/contracts.md` | `6037de164ab2aabe4e307b5235761835015221ba0ba234fbd8d71813f593e293` |
| `spec/sdk-refactoring-2026-12-13/context.md` | `fd47c57428abe006f8c8608d0fbd26d61c4a1c989e85ae60c8f24aa50bb8b678` |
| `spec/sdk-refactoring-2026-12-13/dialogue.md` | `3f92b72e68725d875766a2cef604638495cab123be7bf7bd02c08935145b5211` |
| `spec/sdk-refactoring-2026-12-13/inference.md` | `4ea38ba92352fb07d727a574e89638cd63213d1841c4a81a379f4c37bb22dc58` |
| `spec/sdk-refactoring-2026-12-13/memory.md` | `48832da31b39b00865966633ad16544500c983e0a05f090379fc31e5d58d2bba` |
| `spec/sdk-refactoring-2026-12-13/eumenes.md` | `919a38b83842182b6a66fbbe5c3cd807df5ca7765d76dfb745e949ce2d9612dd` |
| `spec/sdk-refactoring-2026-12-13/release.md` | `08e5bbb39a44f1aa9a633dffcc659b71206670f0658048add5c92f030efa9ef8` |
| `spec/verification/sdk-refactoring/H/H0-6ff5e3eb.md` | `4bcacaec9a0f45459a4d1add62fd3f96689e46177c42494a251ff5b736242d96` |

</details>

## 未実施と引き渡し

- 5領域一括の `verify` は未実施。LARM と dialogue の自動選択には待受を起動する `tasks-http.test.ts`、memory には `memory-host-integration.test.ts` が含まれる。inference の自動選択には検証用 Git リポジトリを初期化する `goal-claude-execution.test.ts` が含まれる。これら4領域の結果は上記のファイル指定の範囲。
- live、ブラウザー E2E、実機器、通常環境への反映は未実施。CX2 の独立版、配布物、consumer での照合と、CX3 の置換・撤去は後続票。
- H が受領時に照合する対象は、基準 `6ff5e3eb`、計算本体と専用試験の SHA-256、固定結果と公開型案。CX1 の共有ファイル変更は不要。CX1 の差分の切り戻し単位は追加した試験とこの記録。

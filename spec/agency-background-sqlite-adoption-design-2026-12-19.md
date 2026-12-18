# Agenda・Curiosity 背景推論の SQLite 採用設計

2026年12月19日　**第1稿（合意待ち）**。[推論結果の採用と取消を SQLite で確定する設計](.archived/inference-adoption-sqlite-design-2026-12-04.md)および[今すぐやる](now.md)の未完 1 件（背景制御の SQLite 採用移行）を対象とする。

## 1. 現状の実装マッピング（2026-12-19 確認済み）

`createAgencyLlmPort`（[llm-port.ts](../api/application/agency/llm-port.ts)）は既に `pending?: PendingAgencyCalls` インターフェースを持つ。呼び出し元 3 箇所の移行状況は以下のとおり。

| 呼び出し元 | `pending` 渡し | 現状 |
| --- | :---: | --- |
| [registered-goals.ts](../api/application/agency/registered-goals.ts#L205-L233) | あり | [goal-adoption.ts](../api/application/agency/goal-adoption.ts) の `beginGoalAdoption` により、`decide` / `design` / `verify` の採用・取消を SQLite トランザクション内で確定済み |
| [assembly.ts](../api/application/agency/assembly.ts#L136-L165)（Agenda 本体） | **なし** | 応答返却時点で `inference` 側が採用し、その後で判断・発話・依頼の保存へ進む |
| [curiosity-server.ts](../api/application/agency/curiosity-server.ts#L70-L80)（Curiosity 探索） | **なし** | 同上。応答返却時点で採用が確定し、忘却・設定変更・停止との厳密な原子性がない |

## 2. 移行方針

既存の `PendingAgencyCalls`（`bind` / `receive` / `discard`）と `inference` 公開操作（`bindAnswerAuthorityInTransaction` / `prepareAnswerAdoptionInTransaction` / `validateReceiptInTransaction` / `noteAnswerEndInTransaction`）を再利用する。新規テーブルは追加せず、既存の単一 writer トランザクション内で確定する。

### 2-1. Agenda 本体（`assembly.ts`）

| 経路 | 採用を確定する SQLite トランザクション | 照合する世代・取消条件 |
| --- | --- | --- |
| 自発発話の採用 | `recordSpokeInTransaction` の保存トランザクション | 会話 ID、`c.generation`、`c.forgetSeq`、参照発言・メモの有効性、静音状態 |
| 調査チケット・依頼発行 | チケット／`delegate` 依頼保存のトランザクション | `c.generation`、`c.forgetSeq`、元発言の非忘却、設定の有効性 |
| 記録・質問台帳の更新 | `always-on-checkpoint` の保存トランザクション | `c.generation`、`c.forgetSeq`、出典の版 |
| 見送り・拒否・予算終了 | 判断確定時または破棄時（`discard`） | 採用せず `noteAnswerEndInTransaction` のみ呼ぶ |

### 2-2. Curiosity 探索（`curiosity-server.ts`）

- 候補生成・調査判断の 1 回ごとに `PendingAgencyCalls` を作成し、`cloudInference` 設定・`idle.generation()`・対象資料の非忘却を同一 writer トランザクションで再照合してから結果を保存する。
- 応答待ち中に利用者が発言（`idle.generation()` 更新）・忘却・設定変更を行った場合、遅延応答は `discard` し、古い発見を保存しない。

## 3. 取消・再試行・SAVEPOINT 時の扱い

1. 応答受領直後に `receive(receipt, signal, result)` でプロセス内に一時保持し、外部効果はまだ出さない。
2. 採用トランザクション内で `validateReceiptInTransaction` と対象スコープの版・非忘却を検査する。
3. `SAVEPOINT` または外側トランザクションがロールバックした場合、消費済み化はコミット成功後に行うため、有効な結果は再試行に利用できる。
4. 取消・忘却・再起動時には未採用のプロセス内結果を破棄し、採用済みレコードには影響させない。

## 4. 検証計画と採否基準

- **固定試験（fixture）**:
  - 応答受領直後の忘却・`forgetSeq` 増加・静音化・設定変更で遅延応答が不採用になること。
  - 採用トランザクションのロールバック時に二重採用や孤立採用が起きないこと。
  - `registered-goals` 既存の `goal-adoption` 試験がすべて引き続き合格すること。
- **WAL 書き込み負荷計測**:
  - 既存[採用設計](.archived/inference-adoption-sqlite-design-2026-12-04.md#書き込み負荷の測定)に合わせ、追加の Writer 投入・追加コミットが 0 件であること（既存保存トランザクションへの相乗り）を確認する。
- **対象 domain**: `bun run verify -- --domain inference --domain dialogue` および `api/application/agency/` の関連試験。

## 5. 合意待ち事項

- `assembly.ts` の各呼び出し種別のうち、保存先を持たない思考行（画面表示のみ・非保存）は採用確定ではなく `discard` 扱いで閉じる方針でよいか。
- `curiosity-server.ts` 側の並行改修（2026-12-19 時点）が完了した後に着手する順序。

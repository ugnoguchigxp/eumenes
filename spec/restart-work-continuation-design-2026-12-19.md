# 再起動をまたぐ仕事継続の設計（EUM014）

2026年12月19日　**第1稿（合意待ち）**。[全体課題一覧（2026-12-19）](project-issues-2026-12-19.md)の EUM014 を対象とする。

## 1. 現状（2026-12-19 確認済み）

- キュー（[api/domains/queue/index.ts](../api/domains/queue/index.ts)）の未着手ジョブ、タイマー満了、会話予約は再起動後に再開する。
- Agenda スコープの復旧（[always-on-recovery.ts](../api/application/agency/always-on-recovery.ts)）は、保存済みチケットと台帳を照合し、進行中・未取込のチケットを保持する（未保存の送信待ち発話は二重発話防止のため破棄）。
- 登録目標の復旧（[goal-recovery.ts](../api/application/agency/goal-recovery.ts)）は、`needsRecovery` でジョブ状態・設計/検証レシート・`currentWorkId` を検査する。
- 一方、実行中だった通常会話生成・音声ターン・外部担当の作業は `backend_restarted` / `backend_stopped` の中断記録に留まり、一般的には自動再開しない。

## 2. 仕事種別ごとの継続分類（コア設計原則）

**「結果不明の外部操作を自動で再送しない」**ことを不変条件とし、すべての仕事を次の 4 区分へ分類する。

| 区分 | 対象の例 | 再起動後の振る舞い |
| --- | --- | --- |
| **(a) 安全に自動再開可能** | 未着手キュー job、タイマー、会話予約、読み取り専用かつべき等な調査（`web.note` の未送信段階等） | 既存の `generation` / `deadline` / 非忘却・権限を再検査してから再開 |
| **(b) 外部状態再照合後に継続** | 外部 runner を持つ作業（Claude Code、開発監督、計算 CPU ジョブ、3D 生成等）で実行 ID が保存済みのもの | runner / provider へ `inspect(executionId)` で照会し、稼働中なら監視継続、停止確定なら結果取込、確認不能なら `(c)` へ降格 |
| **(c) 結果不明のため利用者確認必須** | 外部送信・ファイル編集・Git commit/push・ブラウザ確定操作など、送出済みかつ完了証跡がない操作 | 自動再送を禁止。ワークスペース排他や警告表示を維持し、中断地点・未確認範囲・再開/取消選択肢を会話または画面で提示 |
| **(d) 取消・中断確定** | 実行中の通常会話生成、音声ターン（ASR/TTS）、取消済み・忘却済み・期限切れ・権限失効済みの仕事 | 再開しない。未再生音声・未採用推論結果は破棄。会話には中断事実のみ残す |

## 3. 中断点ごとの不変条件

| 中断点 | 守るべき不変条件 |
| --- | --- |
| 保存直前 | 台帳に記録がないため未着手扱い。外部送出前に中断したことを確認できれば再実行可 |
| 外部送出前（intent 記録済み） | 送出前か送出後か証明不能なら `(c)` として扱う（二重送信防止） |
| 外部送出後・結果採用前 | 既存 receipt / `executionId` で再照合。有効なら 1 回だけ採用、失効・忘却済みなら破棄 |
| 結果採用後・通知前 | 保存済みの完了結果と伝達状態（`reportMessageInTransaction` 等）を照合し、未伝達なら 1 回だけ届ける（二重報告防止） |
| 取消・忘却・再起動の競合 | 取消済み・忘却済み・権限失効済みの仕事はいかなる経路でも復活させない |

## 4. 段階的実装ロードマップ

1. **段階 1（状態棚卸し・統一表示）**: 中断された仕事を上記 `(a)`〜`(d)` のラベルと理由（再照合中／確認待ち／中断確定）で既存の実行照会 API に出す。新規自動再送はまだ入れない。
2. **段階 2（`(b)` 読み取り照合の拡充）**: 既存の Claude Code 停止確認復旧（`recover()`）と同じ契約を、外部 runner を持つ他の長時間担当（計算・3D 等）へ適用する。
3. **段階 3（`dev:apply` 連携・通し試験）**: `bun run dev:apply` をまたぐ継続・結果 1 回報告を隔離環境で検証する（既存の `spec/.archived/development-apply-recovery-design-2026-12-06.md` と統合）。

## 5. 検証マトリクス（fixture）

- 保存直前／intent 記録直後／外部応答直後・採用前／採用直後・通知前の各点で強制終了 → 再起動。
- べき等キー・`executionId` が重複実行を 0 件に抑えること。
- 取消・忘却後に再起動しても古い仕事が復活しないこと。
- `(c)` で自動再送が 0 件で、排他ガードが誤解放されないこと。

## 6. 段階 1 実装記録（2026-12-19）

- [restart-classification.ts](../api/application/agency/restart-classification.ts): 4 区分分類器 `classifyInterruptedWork` を実装（取消・忘却・期限切れ・権限失効は常に `interrupted_terminal`、外部変更・未確認 runner は `allowAutoResend: false` かつ `requiresWorkspaceGuard: true`）。
- [always-on-recovery.ts](../api/application/agency/always-on-recovery.ts): `recoverAgendaScope` で保存済み調査チケットの再照合判定に接続。
- [restart-classification.test.ts](../api/application/agency/restart-classification.test.ts): 全 4 区分・優先規則・`allowAutoResend: false` 不変条件を固定試験で確認。

## 7. 後続の合意待ち事項

- 段階 2（計算・3D 等の外部 runner への `recover()` 横展開）の対象範囲。
- `(b)` で外部照会がタイムアウトし続ける場合の保留上限時間と利用者通知タイミング。

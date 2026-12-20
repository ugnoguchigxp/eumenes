# 会話前の Ruri 意図判定の廃止記録（旧設計 2026-10-29）

2026-11-05 に、会話かツール利用かを会話前に振り分けていた Ruri 意図判定の呼び出しと設定を撤去した（`5460385a`）。後続の担当振り分け用の独立 Router も [2026-11-21 の会話主導の担当選択](conversation-first-toolchain-2026-11-21.md) に置き換わった（`280cbd3d`）。[現在の担当選択](../../docs/toolchain.md#会話から担当への経路)

## 6 記録

旧実装は `dialogue_intent_judgments` に発言ごとの判定を保存し、`dialogue.intent_judged` を記録していた。

| 列 | 中身 |
| --- | --- |
| `message_id`・`run_id`・`conversation_id` | どの発言のどの手か |
| `mode` | その手の利用モード |
| `model`・`head_revision` | 判定した model と routing の head revision |
| `choice`・`probabilities_json` | Ruri の生の分類と全ラベルのスコア |
| `truncated`・`history_tokens_dropped`・`state_tokens_dropped` | 入力の切り詰め |
| `legacy_route` | 当時の従来経路でのルート（常に `free`） |
| `final_route` | Eumenes が選んだもの（`free`・`search`・`answer`）。`dialogue/0028-intent-answer-route` で `answer` を追加した |
| `duration_ms` | 判定にかかった時間 |
| `fallback_reason` | 判定を使えなかった理由（`timeout`・`cancelled`・`larm_*` など） |
| `observed_search`・`observed_delegate` | その手で LLM が実際に `find_toolchain`・`delegate` を呼んだか（`shadow` の比較用） |

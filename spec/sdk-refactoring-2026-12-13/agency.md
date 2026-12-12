# AG　Agency の判断と本体での採用

[分担](sessions.md) ／ [既存の採用設計案](../agency-background-adoption-2026-12-09.md) ／ [R1](../verification/agent-reliability/R1.md) ／ [配布](release.md)

**担当**　`eumenes_agency` の `src/agenda/` と `runtime/agenda/`。Eumenes 側は `api/application/agency/` の AG 所有分。TP・ST・CU は分担表に従い、`dialogue` は DL に依頼する。

## AG1　同じ版番号の差を解く

導入済み [0.1.21](../../vendor/agency/manifest.json) は基準 `0d56621` と [採用差分](../../vendor/agency/goal-question-adoption-source.patch) の組。調査時、配布物内184ファイルは展開先と全件一致した。一方、manifest が列挙するソース97件のうち次の6件が開発元 `624aa38` と異なる。6件とも基準と差分から復元した値は manifest と一致した。

| 対象 | 旧版との比較 |
| --- | --- |
| `runtime/agenda/goal-host.ts` | 会話ごとの状態と古い保存形式の読取り |
| `runtime/agenda/research.ts`、`web-research.ts` | 取消通知、進行中の調査、終了後の結果 |
| `src/agenda/agent.ts`、`contracts.ts` | 離席から戻った際のまとめ、失敗の扱い、保存状態の互換 |
| `src/agenda/host.ts` | 停止後の再実行、遅延完了 |

これらは移管で変更する仕様ではない。開発元のまま更新した場合の差を合成試験で示し、候補の土台と採用範囲を確定する。Memory と Memory Host の optional peer の宣言範囲と実際の導入版も比較する。番号だけで互換・非互換を決めない。

## AG2　判断の責任を一か所に置く

[手番の進行](../../api/application/agency/always-on-cycle.ts)、[仕事と発話の受付](../../api/application/agency/always-on-flow.ts)、[再開](../../api/application/agency/always-on-recovery.ts)で、入力から次の状態を求める部分と、外部の状態を確かめる部分を列挙する。

- Agency は既存の発案、話す・待つ・調べる判断、候補の状態遷移を所有する。発話可能性、画面・利用者の状態、担当からの結果などをホストから値で受け取る。判断をホストで二度行っていることが確認できた箇所に限り公開操作へ集約する。
- Eumenes は本人の在席と権限の取得、呼出しの実行、回答の受付、ジョブ、実際の発話と伝達、参照元の失効、単一 writer での保存を所有する。目標の進捗を保存する [goal-adoption.ts](../../api/application/agency/goal-adoption.ts) と [goal-advance-handler.ts](../../api/application/agency/goal-advance-handler.ts) の検査を保持する。

## AG3　Agenda の採用根拠に関する別票

既存の R1 で未判定の契約。**この票は採用設計の個別合意後に実施する。** 利用した候補と実際に寄与した呼出しの参照を一緒に渡し、候補の確定・破棄をホストから通知できる公開操作を設計する。ほかの並行呼出しや採用しなかった下書きを誤って確定しない。

チェックポイント、調査の着手前保存、発話保存を別々に試す。commit 前に取消、保存の巻戻し、追加発言、忘却、権限変更、commit 後の応答喪失を挟む。待機中に届いた発言が残り、同じ受付を再発行しないことを確認する。使用した呼出しが不明なまま単に直近の結果を採用しない。採用方式の変更を AG2 の合格に含めない。

### 受入・撤去

開発元は `bun run verify` と梱包後の公開入口・保存互換試験。H の受入後に `bun test ./api/application/agency/always-on-checkpoint.test.ts ./api/application/agency/always-on-authority.test.ts ./api/application/agency/goal-adoption.test.ts ./api/application/agency/goal-receipts.test.ts`、続いて `bun run verify -- --domain goals --domain dialogue --domain inference --domain queue`。TP・ST と [H の中断経路](release.md)を通す。

誤送信・重複報告・失効後採用が0件で、復旧結果が一致する場合に限り、移管済みの判定を本体から除く。旧版で保存状態を開き直せない差は別票に戻す。実目標と Live の実伝達は別途記録する。

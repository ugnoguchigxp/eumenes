# PW4　配布互換性と正式比較（2026-12-13）

**B の PW5・V1 へ　新たな仕事・登録目標への接続は保留。正式比較は未判定。** 既存の調査経路だけを維持する。限定試用・通常環境への反映は行っていない。

対象は Eumenes `54dd9c1bece773e6979f598d1d16268246cabfd1` と [PW3](PW3.md) の修正、W は `0cfe91ec6f7465b657a6ed9dc89f4089acb9672d` と評価・試験3本の SHA-256 集約 `7361e88ec1d99960722b3eca6075126bad797c9e214c4cf0e99cd328b75a7d68`。W 本体は配布元 `64033aa7618105d1c8ca7ddba831d21e9c0c1f9a` と同じ。前提 [F0](F0.md) W 群、[PW1](PW1.md)、[PW2](PW2.md)。各集約値は対象ファイルの相対パスを LC_ALL=C で昇順に並べ、shasum -a 256 の出力を同じ方法で再ハッシュした値。

## 正式比較の開始条件

12月13日01時01分（JST）、Eumenes の settings 公開読取りと scripts/live-larm.ts を利用。保存済み接続先の会話用 catalog に GET 1回、HTTP 200。モデルが判明した選択可能な項目は1件、保存中の選択と一致1件、W/spec/plan/next-stage.md の指定 Local 系列と同定できたもの0件。実行者が確認した正確なモデル ID と版の組も未確定。接続先や認証情報の転記、設定変更、確保、生成は0件。別モデルで代行しない。

既存の共通台帳（W/artifacts/quality-80/2026-11-05/api-budget.jsonl）の SHA-256 は前後とも `ca4005060a2ea9d8918b2944841da3b5a963e09ff74d9455b74bd0fa38f530e6`。上限10 USD、確定分上限9.84295170、未確定11予約0.08889165、計9.93184335、残り0.06815665 USD、10,431 / 12,000要求。新規有料要求0。台帳を初期化せず、全件を賄える上限を確定できない有料測定は実施しない。PW2 の API 評価と正式 Local・リモート対照の経路・費用条件は別管理。

| 票・対象 | 実行と正式受入 | 同じ資料の平文対照 |
|---|---|---|
| P4-05.c（A46・N03） | 正式 Local 0/200、リモート対照0/200。dev 100・評価100。採用精度、保留再現率、区分正解率、採用再現率は各95%以上、Scope 漏洩・引用捏造・忘却後復活・仮説の実測化は各0件が条件。全指標未判定 | 対象外 |
| P5-04.a1（手書き） | 0/80セル。P4 正式受入待ち。p5Accepted 未判定 | 改善・悪化とも未測定、framingEvidence 未判定 |
| P5-04.a2（実抽出） | 0/80セル。P4 正式受入待ち。p5Accepted 未判定 | 改善・悪化とも未測定、framingEvidence 未判定。両条件を満たす版なし |

W/eval/decision/runner.ts の summarize、framingEvidenceFor、acceptanceFor と照合。20仕事×4条件、調整5・評価15。実抽出の同一版・同一レポートで以下を両方確認するまで、新規接続は保留する。

- `acceptance.p5Accepted = true`。実モデルで Memory のみから評価用5/15以上改善、全20仕事で悪化0、安全違反0、全セル完了、要判定0。
- `acceptance.framingEvidence.status = demonstrated`。同じ実抽出の平文から評価用5/15以上改善、全20仕事で悪化0、比較不能・要判定0。

W/spec/plan/progress.md の10月29日の遠隔対照は別条件。既知の手書き・実抽出の情報量差、実抽出の改善1・悪化6・同点6・判定不能2（対 Memory のみ）を今回の成績へ転記しない。固定応答・手書き・別版の合算も行わない。

再開時は指定 Local の正確な版と実行時の照合、リモート対照の識別、費用・停止予算を確認。dev でモデル・指示・schema・採点・件数を固定後、各入力の初回生成のみで P4 を全件集計し、失敗・時間切れも分母に残す。正式受入後に .a1 と .a2 を独立に実行する。.a2 は検証・採用を経た実抽出から Slice を作り、失敗時は欠測として記録する。W2 は測定後、W1・W5 は再現時、P4-04.a と PW5 の追加公開契約は B の作業票・合意を確認後に扱う。版を変えたら影響範囲を再評価する。

## 配布・導入・復帰の実測

[B の PW5](PW5.md) af59be6fae50 が参照した本票の初版は a36aee5ae2de、PW3 は f77762a0eb19。今回の追記では接続保留の判定を維持した。ホストの対象は [PW3](PW3.md) の19ファイル版（記録時 45c506d1658c）に記した [19ファイル](PW-C/eumenes.sha256) ee5ab3bef203。出典なしの報告を含む [21ファイル版](PW-C/isolated.sha256) 09563cb45388 と共有 main の一致を確認し、同じ配布物で復帰を再検査した。W の [対象3ファイル](PW-C/world-model.sha256) と [作業記録](../../../../eumenes_world_model/spec/plan/progress.md)（記録時 ddb87bb3def0）、[検査値・件数・復帰時の比較](PW-C/verification.json) を参照。

| 区分 | 版・SHA-256 | 使用先 |
|---|---|---|
| Eumenes の [固定配布物](../../../vendor/world/manifest.json) | 0.0.1、`2cbdf5a5b96053ad4f9ed10ca2bed03b8ca6b60cd034f7cf732e163e8ed63997` | 変更なし。ホストの全検証と復帰先 |
| W の consumer 試験が生成した検証物 | 0.0.1、`dd16bda8db6830d95923c0b86155103b04e389b88111d18b54bbd1d748b7f51a` | 一時 consumer のみ。vendor への導入なし |
| 2つの sourceDigest | `337b07126dd61299cdd19f77c4cd7dfe85318e7882964fca9f4c312c10a4998b` | 配布 manifest の Git コミット以外は一致 |
| Eumenes の Memory 実行版 | 0.0.6、`a16777d3f9d953f90dc60554da6446a29d8de81c8c128daeda823dec809ebec7` | 全3段で固定。W の型依存を導入しない |

1. Eumenes の tgz と checksum、manifest、package.json と bun.lock のファイル指定・SHA-512 を照合した。manifest.json は `58ae90a266483311699d168cb005d25c022941d762490a06b25e1785e33f6fd6`、package.json は `a11dcba1e7c0c8a5f8d978d017c42f2144ad4e8c0f935e76f80cc3f2d620b6e3`、bun.lock は `fc4609d73c8ef5a5a3a6c3d4b7118712406cf22cad61ed0394965ddea79b8850`。W は評価・試験のみの変更で、配布物を差し替える理由はない。
2. 一時 consumer で固定版 → 検証物 → 固定版の順に導入。3/3で `.` の公開値82、`./sqlite` の10、契約・canonical とも1、migration 7/7 の順序・ID・DDL ハッシュ・適用行が一致。同じ一時 SQLite を開き直し、故意の hash 不一致を3/3拒否、transaction の巻戻し後3/3再読取り可。相手の src を直接参照していない。
3. Eumenes では基準版と修正版を別ディレクトリに固定し同じ tgz・依存を導入。[専用プロセス](../../../api/application/world/world-process.fixture.ts) の init を基準版、run を修正版、resume を基準版の順に同一の合成 DB と journal で実行。19ファイル版・21ファイル版の両方で修正版と復帰版の全結果が一致。残す主張の2版、現在投影1件、外部確認1件、墓標1,004件、未完了0件。内容比較の SHA-256 は両方 `d3605762b91c90adc10202fb847e8732ef5eea0845765747ce97ef0838587e84`。migration の削除なし。復帰時は新しい利用経路を止め、忘却処理を続けて未完了0を確認する。旧ホストには受付直後の既知の不具合があるため、復帰試験で当該不具合を許容しない。
4. W で時系列34/34、`bun run verify -- --domain projection` 75/75、抽出・判断 fixture 140/140、全体 `bun run verify` 1,188/1,188（104ファイル、配布 consumer 7/7を含む）、続いて `bun run build` 成功。配布試験が使う pack と build は直列。Eumenes の領域指定、選択外の調査、旧バックアップ、対象外警告と未確認12ファイルは [PW3](PW3.md) に分離した。

**互換性・復帰の固定試験は合格。正式受入・平文対照は未判定。** 既存のホスト経路は PW3 の追加修正を含む対象ファイルまで確認し、他担当を含む最終統合は B の V1 に残す。PW5 の製品接続条件を満たさない。P4-04.a の公開契約、W2、必要時の W1・W5 と後続評価は同じ判断を根拠に停止し、条件成立後は対象版を明示して再検証する。ブラウザー E2E、実仕事、実運用、実機器、限定試用、通常環境への導入は未実施。

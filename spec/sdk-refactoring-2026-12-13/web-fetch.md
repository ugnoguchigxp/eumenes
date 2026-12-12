# WF　Web 取得の既存パッケージを維持する

[分担](sessions.md) ／ [Web 調査](../../docs/web-research.md) ／ [配布](release.md)

**初回は互換確認のみ。** `llm-fetch` はすでに独立した取得機能を提供する。LLM 推論の SDK と名称が似ているが、ここで扱うのは Web 情報の取得。バージョンの追随や公開作業は含めない。

## WF1　境界を確認する

[採用版](../../vendor/llm-fetch/manifest.json)と [Web 取得アダプター](../../api/domains/web-research/adapters/llm-fetch.ts) の `AcquisitionPort`、取得結果と出典、`freshnessDeadline`、失敗理由・再試行可否の対応を固定する。`api/application/toolchain/codex-web-search.ts` は H に影響を伝え、共有部分を同時編集しない。

取得・抽出の共通機能は既存ライブラリで使う。資料の採否、本文の送信範囲、期限、引用と出典、利用者の依頼に基づく公開可否は本体側に保持する。取得した本文を命令に昇格させない。製品での検索先や接続設定を変更しない。

## WF2　互換を判定する

`bun test ./api/domains/web-research/test/acquisition.test.ts ./api/domains/web-research/test/content-review.test.ts ./api/application/toolchain/codex-web-search.test.ts` → `bun run verify -- --domain web-research --domain agent-runtime --domain dialogue`。取得元の代役を使い、本文上限、出典、期限、取消後の遅延応答、確認不能な資料の扱いを旧版と比較する。

出典と失敗理由が一致していれば配布更新0・本体撤去0で完了。汎用処理の重複が見つかった場合は、該当公開 API、再現例、他の利用先を示し、開発元での別票を提案する。

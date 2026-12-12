# SK　SkillSmith の選択・組立て・配付

[分担](sessions.md) ／ [導入契約](../../../eumenes_skill_smith/integration-contract.md) ／ [配布](release.md)

配布元 `eumenes_skill_smith` が Skill の選択・構成・形式検査を所有する。Eumenes は会話、専門担当、開発監督のどの依頼にどの版を渡せるかを確認する。今回の範囲で試作 Skill の本採用や自動昇格を行わない。

## SK1　3経路を分けて記録する

- [knowledge/service.ts](../../api/application/knowledge/service.ts) の `guidanceRequest`、`createGuidanceIntent`、`createEumenesInference` が何を渡すかを比較する。
- [専門担当](../../api/application/knowledge/specialist-guidance.ts)では親 session、要求元の版、生成ジョブ、通知の対応を追う。[開発監督](../../api/application/work/supervision-research-skill.ts)では `prepareSkillSelection` → `selectSkill` → `bindSkillSelection` と読取り直前の権限確認を追う。
- 正式な Skill と探索用の候補、該当なし、資料欠落、期限切れ、出典失効を別々に試す。選択を行う LLM と出力形式は現在のままにする。

## SK2　公開操作を再利用する

開発元の `src/service/approved-composition.ts`、`skill-delivery.ts`、`authority.ts`、`src/integration/queue.ts`、`eumenes-inference.ts` にある組立て、入力検証、生成と保存の操作を先に使う。要求を作る複数の入口で同じ構造検査が重複している場合は、`GuidanceRequest` を検証する既存の schema を単独で使えるようにする。

利用経路別の audience、期限、候補数、予算、scope、公開可能な資料、本人の承認は本体から入力する。候補取得先、専門担当への通知、保存時の writer、忘却処理、既存の送信制限を引き続き本体で検査する。配布元から Eumenes の推論設定を直接読まない。

## SK3　撤去の判定

生成前と配付直前で出典を変更し、失効した版を返さないことを確認する。候補なしのときに探索版が自動的に正式扱いにならず、重複ジョブ・通知が各0件であることを比較する。公開 schema と同じ検査、同じ入力整形だけを本体から除く。差がすべて製品固有なら版を据え置く。

開発元は `bun run verify` と梱包後の consumer 試験。本体は `bun test ./api/application/knowledge/specialist-guidance.test.ts ./api/application/work/supervision-research-skill.test.ts` → `bun run verify -- --domain dialogue --domain development-supervision --domain queue --domain inference`。専門担当と監督の両方で、元依頼の忘却後に旧配付物を使用できないことを通す。復帰時は生成済みの版と出典を保持し、既存の採用状態を変更しない。

# Agency 配布物の再現

`manifest.json` の `adoptionSource.baseCommit` を一時ディレクトリに取り出し、`adoptionSource.patchFile` を `git apply --binary --whitespace=error-all` で適用する。`sourceFiles` は適用後のファイルの SHA-256。`sourceHash` は `sourceFiles` の順序で、空白を加えずに JSON 化した文字列の SHA-256。

Agency と同じ依存関係を用意し、同じ TypeScript 版で `bun scripts/pack.ts --out <out>` を実行する。生成された tgz に `python3 normalize-pack.py <built.tgz> <normalized.tgz>` を実行し、正規化後の SHA-256 を `manifest.json` と `.sha256` に照合する。

0.1.33 は、自発発言の下書きで直近に伝えた内容と候補の意味を照合する。おおむね9割以上が既出なら発言を見送り、判断や次の行動に役立つ未共有の点があればその点だけを話す。直接の採用元は 0.1.32。`proactive-speech-overlap-adoption-source.patch` は 0.1.32 の変更を含む累積差分。直接参照から外れた 0.1.30 の配布物と照合ファイルを外した。[調査と初回の改修](../../spec/conversation-repetition-2026-12-22.md#初回の改修)

0.1.32 は、会話中の自発発言を利用者の最新の話題から選び、会話が落ち着いた時間に登録目標を自主計画へ渡す。通常の返事は今回の発言の題材から始め、自発発言はまだ伝えていない点を扱う。着手済みの目標作業の照合と約束した報告は従来の時機で扱う。直接の採用元は 0.1.30。`topic-following-adoption-source.patch` は 0.1.30 の変更を含む累積差分。[会話中の話題と登録目標](../../spec/agency-proactive-action-2026-12-19.md#会話中の話題と登録目標2026年12月20日)

0.1.30 は `StepHost.allowDig` が指定されたとき、許可がある回だけ掘り下げる。計画を保存する前に次の掘り下げを予約しない。指定のない利用元は従来どおり。直接の採用元は 0.1.29。再現用の `progress-dig-adoption-source.patch` は 0.1.29 のコミットからの差分。直接参照しなくなった 0.1.28 の配布物と照合ファイルを外した。[掘り下げの条件](../../spec/agency-thinking-progress-2026-12-20.md)

0.1.29 はホストが定期計画の時刻を指定できる。発話を控えている間も計画を続け、停止時に発話の下書きを破棄する。全体停止と発話停止を区別する指示を更新した。直接の採用元は 0.1.28。再現用の `continuous-thinking-adoption-source.patch` は採用元を含む累積差分。[自発思考の設計](../../spec/agency-continuous-thinking-2026-12-19.md)

0.1.28 は、ホストが任意で渡す一度の見直し時刻を `nextPlanAt`、`nextAt` と `step` で共通に扱う。ホスト側では必要に応じて時刻と担当照会のいずれかを選べる。直接の採用元 0.1.27 を保持し、参照がなくなった 0.1.25、0.1.26 の配布物と照合ファイルを外した。再現用の `proactive-action-adoption-source.patch` は 0.1.27 の指示改訂を含む累積差分。[検証結果](../../spec/verification/agency-proactive-action-2026-12-19.md)

0.1.27 は通常の計画と掘り下げで、手元の資料からまだ伝えていない結論や試せる案を作る。発話時に下書きや手順を残し、メモを表示するかを毎回尋ねる指示を外した。会話の共通指示とホスト規則の版、保存形式は同じ。

0.1.26 は開発の成果と検証状況を同じ報告に含め、作業の進捗と利用者による検証依頼を扱う。再現用の差分は `collaborative-development-adoption-source.patch`。

0.1.25 は依頼と報告の照合、忘却時の参照取消、目標の根拠と予約、手段のない未知を含む発案を追加した。再現用の差分は `goal-curiosity-adoption-source.patch`。運用上の復帰先は今回の必須修正を保つ機能無効状態。[設定と切り戻し](../../docs/agency.md#目標の進行関心と本人の停止)

0.1.24 は、返答のために履歴を組み直さずに状態と質問候補を取得する `agendaReplyState`、質問の仮選出と採用、`runRespond` での初回判定と保留を加えた。0.1.23 と開発元の差がある6ファイルは、採用済みの挙動を維持した。再現用の差分は `conversation-log-adoption-source.patch` に含めた。直接の採用元の 0.1.23 を保持し、参照元でなくなった 0.1.21 と 0.1.22 の配布物と照合ファイルを外した。[会話入力と圧縮の計画](../../spec/llm-response-latency-implementation-plan-2026-12-17.md)

0.1.23 は 0.1.22 に登録枠の自動再利用を加えた。枠指定を省略した登録では空き枠を優先し、満枠のときに最も早く完了した枠を使う。元の目標と旧枠の対応は `agency-goals/0007-slot-history` に残す。採用元からの全差分は `goal-slot-history-adoption-source.patch` に収録した。 [登録枠の再利用と完了履歴](../../docs/agency.md#登録枠の再利用と完了履歴)

0.1.22 は Eumenes が採用済みの 0.1.21 の上に、最後の自発調査を調査済みとして取り下げた後の再検討と、待機状態の読取りを加えた。再検討は一度で、既存メモと質問を検討できる。採用元からの全差分は `initiative-adoption-source.patch` に収録した。 [自発行動の改善計画](../../spec/agency-initiative-improvement-plan-2026-12-13.md)

0.1.10 は 0.1.9 の上に、記憶系の作り直し（`spec/memory-architecture-redesign-2026-11-22.md` §5.3・§5.4・§9.1）のパッケージ側だけを加えた。「予定と関心」の Markdown（`profile.ts`、`updateProfile`・`emptyProfile`・`profileLines`・`PROFILE_TITLE`）を廃止し、構造化出力の書き出し（`extract.ts`、`extractRecords`）、ホストの記録（`AgendaDeps.records`・`known(call)`）と印（`AgendaDeps.marks`、`marks.ts`）、質問の台帳、返事の規則行の変更（`reply.ts`）を入れた。差分は `memory-redesign-adoption-source.patch`（`baseCommit` からの全差分）。0.1.11 の `derivedFrom` の照合用に 0.1.10 の tgz とこのパッチを保持し、元でなくなった 0.1.9 の tgz と `prompt-cache-adoption-source.patch` は削除した。

0.1.11 は 0.1.10 の上に、背景の書き出しの指示文（`extractSystem`）へ「記憶の操作（覚えて・忘れて・訂正して・話題にしないで・取り消して）を頼んだ発言そのものは記録しない」の 1 行を足しただけである。差分は `memory-review-adoption-source.patch`（`baseCommit` からの全差分）で、`derivedFrom` は 0.1.10 の tgz。

0.1.12 の土台は `2262088`（記録係の出力を予定と質問の台帳だけにした。事実・候補・食い違いの出力と、入力の記憶・候補の一覧を廃止）。その上に、登録目標の判断契約、進行台帳と許可・観測の書き込み、会話からの登録・許可ツールを追加した。`registered-goal-autonomy-adoption-source.patch` から再現できる。直接の採用元は 0.1.11 の tgz。この tgz を照合用に保持し、直接の採用元でなくなった 0.1.10 の tgz と SHA-256 ファイルは削除した。

同じ採用差分に、質問待ちの受付を保ったまま独立した条件を進める遷移、複数の読取ポリシー、構成変更の観測と質問の解消を含めた。既存台帳への追加は `agency-goals/0006-read-policies` が担う。

0.1.13 は 0.1.12 の上に、担当への依頼を調べもの項目（`delegatedTo`）として持つ変更（`spec/toolchain-assignment-as-research-2026-11-25.md` §7）を加えた。担当項目は調べもの担当の一枠を使わず並行に発行し、担当の質問と進捗（`assignmentObserved`）、取消（`assignmentEnded`）、返事の状態の `assignments` 欄を持つ。`assignments-adoption-source.patch` は `baseCommit` からの全差分で、0.1.12 の採用差分を含む。直接の採用元は 0.1.12 の tgz。直接の採用元でなくなった 0.1.11 の tgz と SHA-256 ファイルは削除した。

0.1.14 の土台は `3873882`（0.1.13 をコミットしたもの）。その上に、画面に出ていない会話の段取りで、計画せず約束した報告（頼まれた仕事の完成報告・担当の質問）だけを話す `StepHost.promisedOnly` と、計画が進行中の依頼（`inProgress`）を終わったものとして話題にしない規則を加えた。`promised-only-adoption-source.patch` は `baseCommit` からの全差分。直接の採用元は 0.1.13 の tgz。直接の採用元でなくなった 0.1.12 の tgz と SHA-256 ファイルは削除した。

0.1.15 は 0.1.14 の上に、通常の Claude Code 作業先を目標に結び付ける scope 版2を加える。従来のファイル指定は版1として読み、本人による取消と明示的な限定を継承する。差分は `workspace-goal-adoption-source.patch` に含まれる。

0.1.16 は 0.1.15 の上に、利用者が頼んだ調べものを待つ上限を 20 分にする変更（`REQUESTED_RESEARCH_TTL_MS`・`researchTtlMs`。自発の調べものは `RESEARCH_TTL_MS` の 10 分のまま）と、`start_preparation` の `request` の説明と返事の規則（`agendaReplySystem`）から詳しさを外す変更（`spec/.archived/web-note-auto-depth-2026-11-28.md` §6・§7）を加えた。調べものの深さは調べもの担当が決め、会話エージェントは持たない。`research-depth-adoption-source.patch` は `baseCommit` からの全差分。直接の採用元は 0.1.15 の tgz。

0.1.17 は 0.1.16（`eumenes_agency` の `944f29a` にコミット済み）の上に、返事の規則（`agendaReplySystem`）の調べものの一文を「調べ方や時点・範囲は担当が決めるので、聞き返さずに頼みます。」にする変更を加えた。live 確認で、会話エージェントが基準日を聞き返して調べものを頼まなかったため（`spec/.archived/web-note-auto-depth-2026-11-28.md` §12）。`research-conditions-adoption-source.patch` は `baseCommit`（`944f29a`）からの差分。

0.1.18 は 0.1.17（`eumenes_agency` の `e43d10b` にコミット済み）の上に、依頼の根拠の発言の範囲 `wordsSinceAsked`（`src/agenda/asked.ts`）と、頼まれた依頼が走っている自発の調べものと重なるとき（同じ本人の発言と、題材の重なり `RUNNING_THEME_OVERLAP` 0.3 以上）に新しく始めず走っている方を頼まれたものに上げる `requestResearch` の変更、そのときのツール結果 `running:` を加えた（`spec/.archived/requested-research-first-2026-11-29.md`）。`research-overlap-adoption-source.patch` は `baseCommit`（`e43d10b`）からの差分（新規の `asked.ts` を含む）。

0.1.19 は 0.1.18（`eumenes_agency` の `52c27f4` にコミット済み）の上に、`nextAt` が次の段取りと同じホストの見え方（`StepHost`）を受け取る変更を加えた。`promisedOnly`（画面に出ていない会話、作業報告待ち）では段取りが計画も掘り下げもせず約束した発話だけを話すので、`nextAt` も計画・掘り下げ・約束していない発話の時刻を数えない。数えていたため、画面外で計画が待ちになった会話の段取りが 0ms 間隔で回り続け、backend の CPU を使い切っていた（2026-12-04）。`promised-only-timing-adoption-source.patch` は `baseCommit`（`52c27f4`）からの差分。直接の採用元は 0.1.18 の tgz。直接の採用元でなくなった 0.1.17 の SHA-256 ファイルは削除した。

0.1.20 は 0.1.19（`eumenes_agency` の `0d56621` にコミット済み）の上に、本人が戻ったときのまとめを加えた。`AgendaAgent.returned` は、ホストが渡した「離れていた間に会話へ書いた、本人がまだ答えていない発言」（新しい順、最大 `RETURN_LINES` の 3 件）を 1 つの約束した発話（`talk`・`promised`）にまとめ、`AgendaItem.away`（離れていた分数と発言の文）に持つ。話す間合い・静かな時間・画面外の扱いは約束した発話と同じで、材料の参照の忘却で消える。まだ話していない前の戻りは、新しい戻りに置き換わる。下書きの指示文（`composeSystem`）に `item.away` の規則を 1 行足し、`INSTRUCTION_VERSION` を `p0e-instructions-30` に上げた。返事の `whileAway.finishedMeanwhile` は、まとめで話したメモを繰り返さない。`welcome-back-adoption-source.patch` は `baseCommit`（`0d56621`）からの差分（新規の `test/agenda/returned.test.ts` を含む）。直接の採用元は 0.1.19 の tgz。直接の採用元でなくなった 0.1.18 の tgz と SHA-256 ファイルは削除した。

0.1.21 は 0.1.20 の上で、登録目標の追加質問を不足の種類と対象付けで識別し、回答や再起動後も既存の質問 ID を使う。採用差分は `goal-question-adoption-source.patch`。保存済みの文面による質問 ID と着手承認も引き継ぐ。

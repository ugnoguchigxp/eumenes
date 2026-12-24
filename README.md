# Eumenes

Eumenesは、**ユーザーを継続的に理解し、任された仕事を進め、状況に合うタイミングと方法で関わる専属の常駐アシスタント**を目指すプロジェクトです。SAAAの製品目的と設計方針を継承し、**限りなくAGIに近い専属アシスタントを、実際に使えるシステムとして実装すること**を到達点にしています。

価値の中心は、背景を説明し直すこと、細かな手順を指示すること、進捗を追い続けることの負担を減らすことです。継続的な理解、長期記憶、状況と世界の理解、目的に沿った判断と行動、継続仕事、能力の拡張、自己改善を一つのシステムにつなげます。これは目指す到達点であり、現在の実装がAGIやその体験全体を達成したという主張ではありません。

## 目指す体験と全体像

数日後の「この前の続き」から、関連する目標、判断理由、未解決事項を取り出し、話と仕事を引き継ぐ。好みや制約を覚えながら、「今回は違う」「方針を変えた」という訂正を受け入れる。候補が複数あれば確認し、推測を過去の事実として語らない。この体験を、会話と長期記憶、必要なときの深い想起、本人の状況や目標を扱うPersonal Worldで支えます。Personal Worldには因果・影響、条件、相関、依存、根拠と不確かさを含めます。

任された仕事は、離席や接続断、再起動をまたいで、実施済み操作と未完了部分を区別して進める。外部の担当への委任も含め、完了報告と妨げになっている条件への対応まで追跡する。そのための中核手段がツールチェーンです。能力の生成・検証・登録・発見・実行・UI/MCP連携・更新を実際の仕事へつなぎ、成果物と操作画面を会話と一緒に扱います。何を理解し、覚え、進めているかは俯瞰でき、利用者が訂正・停止・解除できる設計にします。

会議中、集中中、離席中では、仕事の進め方と通知の時刻・方法・まとめ方を変え、利用者の注意を尊重する。先回りは明示された目標や約束に結び付け、何もしない、今は着手しない判断も扱う。自律性は任された範囲を進めるために使い、観測や操作の許可範囲を保ちます。自己改善は、信頼できるテストと評価を経て、期限付き試験運用、本採用・棄却、切り戻しまでを扱う仕組みとして実現します。

**長期記憶、Personal World、ツールチェーン、ハーネスの自己改善は、必ず実現する中核機能です。** 実装は段階化し、成立条件と検証を積み上げます。初期段階の未実証や個別方式の失敗は方式を見直す材料とし、目指す機能そのものを廃止・大幅縮小する理由にはしません。

## 会話と自発行動の設計原則

**検索や操作が要らない通常会話は、最初の推論で返答を始めます。** 文字、確定した音声、添付画像を会話エージェントが受け取り、必要な検索も選びます。全発言に案件分類・着手判定・検索要否の判定を追加しません。操作や案件の依頼では、対象と権限を既存の手順で確かめます。

優先順位は **利用者との会話 → 明示された依頼 → 登録目標の達成に必要な調査・検証 → Curiosity の自主探索** です。目標の未達条件は待機中に調べます。記憶の取得・照合、案件の隔離、画像認識、音声の自動送信と読み上げを維持します。

2026年12月24日に[実装と検証の結果](spec/verification/conversation-search-and-goal-initiative-2026-12-24.md)を記録しました。今後の改修時も[再発防止の仕様と検証条件](spec/conversation-search-and-goal-initiative-2026-12-24.md)に従い、通常返答の**事前判定0回・本文生成1回**と動作の正しさを確認します。速度の最適化は次の課題です。ただし、短い会話で最初の本文まで4秒前後かそれ以上の待ちが生じる場合は、今回の改修で原因を調べて対処します。

## 現在の実装と利用条件

2026-11-07にAgency 0.1.5の統合実装を追加しました。会話後・沈黙中の自動発話と読み取り調査の発案を、既存のMemory 0.0.4、バンドル、サブエージェントへ接続しています。独自指示・話題・担当への依頼・会話prefixの出典を追跡し、忘却後も無関係な仕事を続けます。コードと固定試験で確認後、同日に稼働反映し、API・Web・Memoryの正常応答を確認しました。実会話・実機器3往復は未受入で、利用者が確認します。[実装と検証・移行手順](spec/.archived/agency-integration-2026-11-07.md)。

以下はコード、spec、検証記録で確認した実装と利用条件です。Web調査・Pipeline・完了通知は2026-11-06に照合しました。表には各機能のfixture（固定試験）、live（実接続）、実機器の受入状況を記載しています。専属アシスタントとしての全体受入と音声 MVP の実機器3往復は未完了です。未解決事項は[全体課題一覧（2026年12月版）](spec/project-issues-2026-12-19.md)を参照してください。

現在はTypeScript、Bun、Hono、React、SQLiteで構成し、ブラウザとCLIは共通のAPI・実行台帳を使います。推論は保存済みのLARM接続を基本とし、会話や担当などの用途ごとにクラウド接続も割り当てられます。接続先と利用経路の正本は保存設定です。

| 機能 | 現在の実装と利用条件 |
| --- | --- |
| 会話・音声 | 会話エージェントは agency（`eumenes-agency`）だけで、返事・自分からの話しかけを行う。agenda の返事が担当を探して頼め、頼んだ仕事の結果は会話エージェントが自分から報告する（[agency.md](docs/agency.md)、[assignments.md](docs/assignments.md)）。agenda の会話では、その思考（計画・見送り・調べもの・結果）を会話欄に薄い行で表示する（保存・読み上げなし、[agency.md](docs/agency.md)）。本人が30分以上離れて戻ると、離れていた間に伝えた報告・担当の質問を、会話を担当しているエージェントが1回まとめて話す（fixture 検証済み、実機器は未確認、[agency.md](docs/agency.md#本人が戻ったときのまとめ)）。文字入力、発話単位のASR、回答の表示・読み上げ、ミュート、再生中の割込み、直前の発言の「止めて編集」。会話・実行状態をSQLiteに保存し、SSEで画面へ通知する。回答は生成の途中から句ごとにTTSへ流し、取消時は未再生分を捨てる。英語や日英混在の回答も、設定した同じTTSで句ごとに読み上げる。発話検出はブラウザ内で動く学習済みモデルで行い、読み込めないときは音声入力を始めない。録音はAudioWorkletだけで、マイク・出力機器の喪失を表示する。いずれも実装・fixture検証済み。実LARMのTTS→ASR疎通はlive確認済み（2026-10-26）、実機器の3往復と発話検出の実録音は未受入。チャットへJPG・PNG・BMPを添付できる。音声には対応するASR・TTS接続とブラウザのマイク許可が必要。 |
| 会話の入力 | 先頭にSystemContext、中盤に長期記憶の常時の区画（本人の言葉の記録。枠は記憶の設定で既定 2,000 token）と最近の会話の文、末尾に会話の状態（State）と今の入力を置く。ツールの行と調べた結果は次の回へ持ち越さず、SQLiteに残して担当で読む。最近の会話は、上限・話題の変わり目・30分の間の固定規則で区切って短くし直す。背景の文脈係（Stateの手入れ、記憶・Worldの候補の注入）は2026-11に外した（2026-10-27の入力設計。fixture検証済み。liveの測定・評価の再実行と実機器の受入は未実施）。 |
| ツールチェーン | ツール、担当、SystemContext、SKILL、Artifactをbundleと登録adapterで登録する。会話エージェントが依頼かどうかを判断し、`find_toolchain` の候補から担当を選ぶ。担当の質問への回答と既存作業の参照は `assignments` に出た担当に限定し、依頼の記録・起動・結果の返却はhostが担う（起動前の確認なし）。会話前の Ruri 意図判定は2026-11-05に廃止し、担当振り分け用の独立 Router は2026-11-21に撤去した。[意図判定の廃止記録](spec/.archived/intent-gate-design-2026-10-29.md)、[現在の担当選択](docs/toolchain.md#会話から担当への経路) |
| プロジェクト会話 | 受付では、テキストや通常音声を案件相談と一般会話のどちらで扱うかを、一般履歴への保存前に判定する。案件相談の本文は専用領域に保存する。[プロジェクト会話の設計](spec/project-conversation-2026-12-20.md) |
| 担当への依頼（assignments・作業報告メモ） | 担当（ツールチェーン）へ頼んだ仕事は、会話エージェント自身の担当になる。`delegate` が項目を作り、ホストが利用者の依頼として確認なしで始める（画像・音楽・Excalidraw・command・pipeline・画面のフォーム送信を含む。即時回答型とsession型は従来どおり）。進捗と担当の質問は状態の `assignments` に出て、`assignment` ツールで回答・変更・取消する。結果は「作業報告: …」のメモ（依頼・結果・達成したこと・残ったこと・作ったもの）になり、会話エージェントが自分から知らせ、作った物は資源チップで付く。TODO・確認 `c<n>`・TODO通知・TODO画面は2026-11-25に廃止した（起動時に開いた行を一度だけ閉じる）。fixture検証済み。実モデル・実Claude Code・実機器での確認は未実施。[担当への依頼と結果の報告](docs/assignments.md)、[設計](spec/.archived/toolchain-assignment-as-research-2026-11-25.md) |
| Web・会話履歴の調査 | 会話で答える天気・株価などは、会話エージェントがライブ検索で確認し、出典と対象日時を添える。調査メモを残す依頼は `web.note`、会話履歴の調査は `history.research` を使う。 |
| 記憶と再利用 | 頼まれた記憶操作（覚える・訂正・忘れる・話題にしない・取り下げ）は会話の run の中で即時に反映する。それ以外は記憶担当（steward）の curate-memory が会話の出来事を読み、本人の発言で裏付けのある好み・事実・制約・習慣を引用付きで長期の記憶へ直接書く。会話には本人の事実を常時の区画（枠は記憶の設定で既定 2,000 token、`## Memory` に短い参照 `m1`…）で入れ、枠外は `read_memory`（関係の強い順）で読む。件数の上限は無い。機微・ほかの人の記録は印を付けて常時の区画から外す。忘却は即時に除外し、後始末で根拠ごと消す。2026-11-22 に入れた睡眠の層（候補を深い整理で上げる形）は本番でほぼ成功しなかったため 2026-11-23 に外した（[設計](spec/.archived/memory-direct-curation-2026-11-23.md)、fixture検証済み。詳細は[記憶](docs/memory.md)）。Seed候補のpreview/import、整理の実行中・失敗の表示（会話画面の「メモリー整理」）、ツールチェーンの選択履歴の参照もある。記憶の有効設定と接続状態に従う。 |
| Personal World | 基盤・部分実装。会話・Memoryの変更取り込み、条件付きの抽出、根拠付き主張の照会・訂正・忘却、依存・影響の判断照会を実装。有効化は設定の `world.enabled`（既定は無効）で、環境変数 `EUMENES_WORLD` は読まない。主張はWorld照会の担当（`world.query`）が根拠付きで報告する。収集資料は会話と分けた台帳に置ける。内容が残ったままオフにすると、次回起動は忘却の反映だけの保護モードになる。実モデルの抽出品質や継続仕事への接続など、目指す全体像には残件がある。[実装と制約](api/domains/world/README.md)を参照。 |
| アバターの背景テーマ | AIメイドさん・Midnight の後ろに出すテーマを「なし」「光のリボン」「宇宙旅行」「車窓」「海中探索」「散歩」「飛行」から1つ選ぶ（設定 `general.avatarTheme`）。チャットを隠すと画面左下に出る「背景テーマ」メニューで、テーマごとの設定、背景色と画像もまとめて選ぶ（モデルの構図は隣の「モデルの表示調整」）。見え方は人物と背景で別々に選ぶ。背景は同じメニューの「シェーダー」（設定 `general.avatarVision`）、人物は「モデルの表示調整」の「シェーダー」（設定 `general.avatarShader`）で、どちらも同じ並びの「アニメ」「漫画」「ホログラム」「ワイヤーフレーム」「Code」「Flame」「ドット絵」「ボクセル」「錆」に替えられる。人物にはさらに「ぬいぐるみ」「クレイ」がある（[決まり](spec/avatar-shader-split-2026-12-24.md)、[描き方の設計と記録](spec/avatar-vision-2026-12-23.md)）。AIメイドさんは「モデルの表示調整」の「服装」（設定 `general.avatarOutfit`）で「メイド服」「ニット」「ダッフルコート」に着替えられる（消音 Chromium で確認済み、実機器は未確認。[設計と記録](spec/avatar-maid-outfits-2026-12-23.md)）。光のリボンは感情と声の調子に連動する。ほかの5つは景色で、時間だけで進み、音は出さない。[絵で見る](https://github.com/ugnoguchigxp/eumenes_background_theme#5つのテーマ)、[何がどう見えるか](https://github.com/ugnoguchigxp/eumenes_background_theme/blob/main/docs/themes.md)。宇宙旅行は設定なし、車窓は時刻・季節・天候・景色、海中探索は時刻・行き先・水の澄み具合、散歩は時刻・季節・天候・ロケーション（自然・サイバーパンク・スチームパンク・宇宙ステーション・整備ドック）・地形・移動（徒歩・ジョギング・ロードバイク）、飛行は時刻・飛ぶ所を選べる。宇宙旅行のAIメイドさんは自分の船の操舵席に座る。海中探索と宇宙旅行（AIメイドさん）の人物は台座の上のホログラムから始まり、「モデルの表示調整」でほかのシェーダーに替えられる（[ホログラムと台座](docs/avatar.md#ホログラムと台座)、消音 Chromium で確認済み、実機器は未確認）。散歩で「モデルと歩く」をオンにすると、3Dアバターが道に沿って体を向け、左右の肩越しに振り返る。AIメイドさんは「徒歩」と「ジョギング」でGLBに収録した歩きと走りを再生する。景色は別のリポジトリ [eumenes_background_theme](https://github.com/ugnoguchigxp/eumenes_background_theme) で作り、`bun run vendor:backdrops` で取り込む（[景色を直すとき](docs/avatar.md#景色を直すとき)）。固定試験と消音 Chromium の試験で確認済み。リポジトリを分けた後の開発環境での表示と、実機器の見え方・負荷は未確認。[アバター](docs/avatar.md#背景テーマ) |
| タイマー・予約 | タイマーは会話または画面から開始・一時停止・再開・取消ができ、満了時に通知する。一回・固定間隔の会話予約は会話またはAPI（`/api/schedules`）から登録し、Eumenes起動中に実行する。ランチャーの「実行予約」で会話とワークフローの予約を確認できる。 |
| 画像・音楽・3D | 画像の生成・一覧・取得・削除、楽曲・効果音の生成、保存曲の検索・お気に入り・プレイリスト・再生を接続。LARM側の対応サービスが必要。画像の参照画像編集は未対応。3Dモデルの生成・一覧・表示・名前とタグの変更・削除は実装・固定試験済みで、端末画像のLARM取込は本番LARMで確認済み。会話の添付画像からの生成（一時ファイル経由、2026-11-07）は固定試験のみ。3D生成のliveと会話からの受入は未実施。 |
| 計算 | 数値・記号計算、統計・回帰・作図のPythonを、LARMのCPU計算サービスへジョブで送り、状態・取消・成果物を「計算」画面で扱う。実装・固定試験、実CPUでの計算・PNG/CSVの取得・画面表示を確認済み。会話の最終文までの通し受入は未完了。 |
| オセロ | 「アーティファクトを開く」→「オセロ」で、利用者とAIが交互に打つ。置けるマスだけ押せ、挟んだ石を8方向とも返す。打てない側は自動でパスし、両者とも打てなければ石の数で勝敗（同数は引き分け）を出す。AIは角や盤面の位置の重みと着手可能数で評価する深さ4の探索。進行中の1局をSQLiteに保存する。探索AIはLLMを使わない。画面での着手は会話に通知され、会話は「d3に置いて」「選んで打って」で利用者の石を置け、「今何対何？」で盤面を読める（版・手番・合法手はbackendが確認）。新しい対局の相手に会話を選ぶと、会話のモデルが置ける場所から手を選んで打ち、その手を会話で伝える。固定試験・ブラウザE2E（実際のルールとAIで最後まで対局）済み。会話との連携と会話との対局は固定試験済み（実モデルでの通し確認は未実施）。[オセロ](docs/othello.md) |
| チェス | 「アーティファクトを開く」→「チェス」か会話の「チェスを開いて」で、利用者と探索AI、または会話（エージェント）が交互に指す。動かせる駒を押すと行き先を示し、キャスリング・アンパッサン・成り（駒を選ぶ）を扱う。チェックメイト・ステイルメイト・駒不足・50手ルール・同一局面3回で終局する。探索AIは駒の価値と位置の重みで評価する深さ3の探索（LLMを使わない）。進行中の1局をSQLiteに保存する。画面の手は会話に通知され、会話は「e4と指して」で利用者の手を指し、「今どうなってる？」で盤面を読める。固定試験済み（ブラウザE2E・実モデルでの通し確認は未実施）。[チェス](docs/chess.md) |
| ぷにぷにドロップ | 「アーティファクトを開く」→「ぷにぷにドロップ」か会話の「ぷにぷにドロップを開いて」「落ちものパズルで対戦しよう」で、利用者とエージェントがリアルタイムに同時に操作する落ちものパズルの対戦を開く。同じ色を4つ以上つなげて消し、連鎖で灰色の石を送り合い、届く前の石は自分の連鎖で相殺できる。2本先取。エージェントの側は会話（LLM）ではなく画面の決定モデル（置き場所を全部試して連鎖と盤を評価する探索、強さ3段階）が操作し、会話は開始・大きな連鎖・ピンチ・終了などの局面ごとに通知を受けて一言話す。固定試験済み（ブラウザでの操作感・実モデルの返事は未実施）。[ぷにぷにドロップ](docs/drop-duel.md) |
| 図・物体認識・文字認識 | Excalidraw編集画面の準備・保存図の再表示、静止画・短い動画の物体検出と会話への追加、画像・短い動画のOCRと補正案、範囲選択。両画面の「詳細分析」（説明・検索・マスク）は実LARMと稼働画面で確認済み（2026-10-25）。OCRの正式gatewayは画像・動画・取消の実接続を確認済み（2026-10-17）。補正品質の受入は未達で、実カメラの受入は未実施。各gatewayと専用の接続・認証設定が必要。 |
| 文章ナレッジベース | 「文章ナレッジベース管理」を開くとDocling Deskの起動を要求し、準備できたら別タブで開いてログインする。文書の取り込み・Word/PDFの閲覧・OCRはDocling側の画面で行う。別タブの入口とWord/PDFの操作は以前に実接続で確認済み。表示時の起動要求（2026-10-27）は実装・fixture検証済みで、実接続の再受入と配備は未実施。 |
| CLI（シェル） | 画面「CLI」でbackendのログインシェルを操作する。会話の `cli_command` は登録プロジェクトのルートでコマンドを一件ずつ実行し、終わると終了コードと出力の要点を会話へ返す。会話からの実行は、画面「CLI」で確定したコマンドの「実行」か「取消」を10分以内に選ぶ（toolchain `cli.run@4`、2026-10-31）。PTYの子プロセス（Claude Code画面・CLI画面・会話からの実行）にはログインセッションの環境変数だけを渡し、LARMトークン・クラウドのキー・`EUMENES_*` はbackendに留める（2026-10-27）。実装・固定試験済み。ブラウザと実LLMの受入は未実施。 |
| ブラウザ操作 | 利用者のBraveのタブにPlaywright MCP Bridgeで接続し、タブ一覧・撮影・ページ操作（確定操作は承認）を画面「ブラウザ」と会話から行う。Braveの実行ファイルのパスは設定に保存する。実装・固定試験済み。実機のBraveでの受入と実LLMの操作判断は未実施。LARMへの保存は未実装。 |
| パイプライン | `eumenes-pipeline` 0.1.0を採用。今回の原依頼から、公開部品による1〜8件の短い定義を作り、既存の親子実行で直列に結果を渡す。旧list/publish APIは廃止済み。固定結合は成功。旧方式では通常会話で依存・独立・同担当の二操作、質問後の同じ仕事への回答と取消をlive確認した。構造出力のばらつき、子の内容品質、保存設定での反復受入は残る。追加の完了報告・通知文の品質は受入条件に含めない。[当時の検証と課題](spec/project-issues-2026-11-06.md)、[現在の課題](spec/project-issues-2026-12-19.md#全課題の棚卸し表eum001eum033) |
| リソースURI | 生成物や会話の出来事を `eumenes://<種類>/<ID>` で指し、解決・種類をまたぐ検索のAPIと、会話の吹き出しのチップから開く。実装・固定試験済み。live・実機器は未実施。会話からの `resources` 担当と画面への指示は削除済み。 |
| 一時ファイル（共有） | サーバーの起動中だけ残るファイル置き場（`eumenes://scratch/<uuid>`、合計2 GiB、古い順に自動で掃除、再起動で消える）。添付画像・画像以外の添付（Markdown・テキスト・CSV・JSON・PDF・GLB）・2,000字を超える貼り付けに番号 `a<n>` を付け、Stateの「提示中」「共有中」に出す。担当へは `refs` で渡し、担当は共通の `resource.read`（`offset` で続き）で読み、`scratch.write` で書き出して `finish.links` で返す。添付画像から3Dモデルを作れる。実装・固定試験済み（2026-11-07）。実LARMでの添付→3D、担当間の往復、実画面・実機器は未確認。[一時ファイル](docs/scratch.md) |
| 開発 | 会話で Claude Code に直接依頼すると「Claude Code」画面が開き、作業結果が元の会話に届く。開発監督への依頼、状況確認、条件変更、取り消しも会話から行う。 |
| 画面の自由制作 | 登録済みの部品（見出し・本文・カード・フォームのほか、画像・紙芝居・状態と式・数式・電卓・図解）の範囲で、会話または「UI自由制作」から協働型の担当とOpenUI画面を作り、同じ作品を手直しできる。任意のHTML・外部API実行は対象外。固定試験・ブラウザE2E済み。実モデル（live）は未実施。 |
| 再起動時の扱い | キュー上の未着手ジョブ、タイマー満了、会話予約は再起動後に再開する。実行中だった会話生成・音声ターン・担当の仕事は中断（`backend_restarted`／`backend_stopped`）として記録し、自動では再開しない。LARMの接続は終了時に解放せず、次の起動で同じ接続に戻る（別プロセスのliveで入力キャッシュの再利用を確認。backend再起動後の実会話では未確認）。再起動をまたぐ仕事の継続は到達点であり、現状は未実装。 |
| 作業委任 | dotsへの依頼、許可範囲、質問・進捗・報告、停止確認を保存する。dotsとは追加の受付サーバーを置かずに、メッセージの送受信（「dots メッセージ」）と作業委任（「dotsの仕事」）を行う。メッセージは実dotsとの3往復を試験用の認証で確認済み（2026-10-25）。 |
| OpenUIアーティファクト | 会話と並べるタブに、設定・タイマー・画像・音楽・図などの登録済みviewを表示・合成する。JSONには表示定義を持ち、状態・認証・操作の検査はホスト側が担当する。 |
| 俯瞰 | 記録・実行状態の照会、Spatial背景の監視銀河（Eumenes 10体・LARM 4体）がある。Spatialは既存APIの実測とLARMの読み取り専用監視APIへ接続済み（fixture）で、外部連携は未計測、LARM監視APIの本番公開と実画面確認は残る。状況と仕事を統合する俯瞰モニターの完成ではない。[現在の表示基盤](docs/backgrounds.md)を参照。 |
| ハーネスの自己改善 | 採用必須の構想。既存の試験・評価・実行記録を、改善候補の期限付き試験運用、本採用・棄却、切り戻しへつなぐ全体機構は、実装・受入済みとしていない。 |

ツールチェーン・履歴・Web調査は既定で有効です。`EUMENES_TOOLCHAIN_ENABLED`、`EUMENES_HISTORY_TOOLS_ENABLED`、`EUMENES_WEB_RESEARCH_TOOLS_ENABLED`で切り替えられます。Worldのオン／オフは環境変数ではなく設定の `world.enabled` です。embeddingが利用できない間は利用可能な全候補を提示します。候補の検索は担当の選択を代行せず、モデルの報告や判断の正しさを保証するものでもありません。詳細は[ツールチェーン](docs/toolchain.md)を参照してください。

## セットアップと起動

前提は`package.json`の指定に合わせた **Bun 1.5.0** です。`bun run dev`はAPIと画面のサーバーを起動します。Node.jsは、ブラウザ試験（Playwright）を動かすときだけ要ります。

1. リポジトリのルートで`bun install`を実行します。
2. 必要に応じて`.env.example`を`.env`へコピーし、backendで使う`LARM_API_TOKEN`を設定します。すでにexportしている場合はその値を使えます。`EUMENES_API_TOKEN`は省略可能で、初回に`data/keys/api.token`へ自動生成し、API・画面のサーバー・CLIで共有します。明示指定する場合は24文字以上にします。
3. `bun run dev`を実行し、`http://127.0.0.1:5173`を開きます。APIの既定待受は`127.0.0.1:8787`です。API起動後に画面をビルドし（数秒）、終わると`[web] http://127.0.0.1:5173`と表示します。Ctrl+Cで両方を終了します。すでに起動中のAPIがあれば終了してから実行してください。
4. 「アーティファクトを開く」→「設定」→「AIと接続」から、LARM接続を保存します。接続先の正本はSQLiteの保存設定で、未登録の間はLARMへ接続しません。保存済みの接続・Profileは維持します。Profileの既定値はなく、設定画面で選んで保存するまでLARMへ接続しません。
5. 会話欄から文字を送信するか、「音声を開始」でマイクを許可します。「マイクを停止」で入力を止め、読み上げのON/OFFはミュートで切り替えます。

個別起動は別々のターミナルで`bun run start`と`bun run dev:web`を使います。API・画面のサーバー・CLIには同じAPI認証とデータ保存先の環境設定を使ってください。画面のサーバーがAPIへの中継時に認証を付け、LARM認証やクラウドキーはbackend内に保持します。既定DBは`data/eumenes.sqlite3`、変更には`EUMENES_DB`を使います。Web取得のキャッシュはDBと同じ場所の`cache/web-research-v2.sqlite3`です。DBと`data/keys/`内の鍵は一緒に保全してください。`bun run db:backup`はAPI停止中にDBのバックアップを作ります（起動中は拒否します）。

復元時はDBと鍵に加え、Memory/Worldの忘却journalも保全してください。古いDBだけへ戻すと、その後の忘却を再構成できません。[復元手順と検証済みの範囲](docs/operations.md)を参照してください。

ツールチェーンのSeedはリポジトリで管理し、API起動時に自動投入します。新しいDBでも担当・SKILL・ツール・画面定義が入り、別のインポート操作は不要です。会話本文、実行履歴、生成物、接続先・認証情報は含みません。同じSeedの再投入では無効化や公開版の手動切替を保持します。保存場所と更新方法は[Seedと初期化](docs/toolchain-extension.md#11-seedと初期化)を参照してください。

クラウドを使う場合は設定の「AIと接続」で登録し、用途に割り当てます。OpenAI互換APIに加え、会話用途はCodex SDK・Claude Agent SDK（サブスクリプション／APIキーを接続ごとに選択）のadapterがあります。自動切替は保存した許可・用途・代替先に従い、未登録の代替先へは送信しません。詳しくは[セットアップ](docs/setup.md)、[設定](docs/settings.md)、[LARMの接続とサービス](docs/larm.md)を参照してください。

## 画面の入口

- 会話で調査・履歴確認・タイマー・制作・計算・CLI実行・ブラウザ操作・作業委任を依頼します。利用可能な担当と接続設定に応じて、担当の質問が会話に出て、結果は作業報告として会話エージェントから届きます。
- 右上の「アーティファクトを開く」から、画像生成、音楽・効果音生成、音楽プレイリスト、3Dモデル、図を描く・編集する、映っている物を調べる、文字を読み取る、文章ナレッジベース管理、計算、UI自由制作、ブラウザ、Claude Code、CLI、dotsの仕事・メッセージ、タイマー、オセロ、設定などを開けます。adapterが使えない入口（例: `claude`がPATHにない）は表示されません。会話とアーティファクトの表示幅を調整できます。
- 設定アーティファクトでは、会話、AIと接続、音声と入力、外部作業、表示を編集し、「設定の変更をすべて保存」で共通下書きを保存します。記録、記憶、Worldの閲覧、Google連携、動作確認、読み方辞書、変更一覧、dotsの設定、ブラウザの設定はそれぞれの画面から開きます。Google連携の実アカウント受入と配布用クライアントの同梱は未実施です。
- 「動作確認」は個別の接続テスト・生成を行い、「自己診断」は接続状態を確認します。試用ではサービス利用が発生します。

## CLI

backendを先に起動します。CLIはAPIを利用し、DB writerを起動しません。画面「CLI」（ログインシェル）とは別のものです。`EUMENES_URL`を省略すると`http://127.0.0.1:8787`へ接続します。

```sh
bun run cli -- chat
bun run cli -- status --json
bun run cli -- send 'こんにちは' --wait --json
bun run cli -- history main --json
bun run cli -- run <run-id> --json
bun run cli -- cancel <run-id> --json
bun run cli -- web search 'Bun SQLite' --read-pages --wait --json
bun run cli -- web read https://example.com/ --wait --json
bun run cli -- capabilities --json
bun run cli -- toolchain-history list --json
bun run cli -- toolchain-history recipes --json
bun run cli -- memory status --json
bun run cli -- memory list --json
bun run cli -- memory seed preview /absolute/path/to/seed.jsonl --json
bun run cli -- memory seed import /absolute/path/to/seed.jsonl --json
bun run cli -- timer list --json
```

`chat`は入力を続けられる対話モードです。Webと同じ`main`の会話を共有し、発言・返信・制作完了の知らせを相互に反映します。制作依頼も通常の会話として送れます。アーティファクトの表示・操作はWebで行います。`/exit`で終了し、`--conversation ID`で別の会話、`--json`で発言ごとのJSON出力にできます。詳しくは[CLIの対話モード](docs/cli-chat.md)を参照してください。

**AIによる会話backendの再現・デバッグにも使えます。** `chat --json --conversation <検証用ID>`へ発言を行単位で渡すと、Webと同じ会話処理を通して、発言・返信・制作の受付文をJSONLで取得できます。通常の会話と分けて複数往復を再現し、出力の`runId`から実行状態・エラーレポート・ログを追えます。[AI向けの再現・デバッグ手順](docs/cli-chat.md#aiによる再現デバッグ)に、入出力・終了コード・固定試験・画面検証との範囲の違いをまとめています。

`send`は標準入力も読めます。送信結果が不明な場合は、表示されたrequest IDを`--request-id <UUID>`で指定して同じ要求を照会・再試行できます。`--json`の結果はstdout、診断はstderrです。終了コードは成功`0`、引数・認証`2`、処理失敗`3`、取消・待機結果不明`4`、接続不能`5`です。調査担当の`task`／`task-report`／`task-cancel`と、委任作業の`tasks`は別のコマンドです。詳細は[CLIのコマンド実装](cli/commands/index.ts)、[Web取得](docs/web-research.md)、[委任タスク](docs/delegated-tasks.md)を参照してください。

## 検証とログ

以下は実行用のコマンドです。2026-11-06の今回の固定検証では、関連7domainのAPI1,198件・Web32件と静的検査が成功しました。全domainや実機器の再受入ではありません。[入力と検証結果](spec/verification/project-issues-first-batch-2026-11-06/second-batch-summary.json)を参照してください。

| コマンド | 対象 |
| --- | --- |
| `bun lint` / `bun lint --fix` | 警告も失敗とするlint / 自動修正 |
| `bun fmt --check` / `bun fmt` | 書式の確認 / 整形 |
| `bun run typecheck` | `bun check`による型チェック |
| `bun run verify -- --domain dialogue` | 静的検査（境界・SystemContext・サイズ・SQL境界・domain表・整形・lint・型）は domain を指定してもリポジトリ全体に実行し、対象domainの違反だけを失敗、範囲外は警告として表示・記録する。試験は対象domainの分 |
| `bun run test:domain -- conversation` | 指定domainが所有するAPI・Webの試験 |
| `bun run test:files web/src/domains/browser` | 指定したファイル・フォルダの固定試験。画面の試験に要るDOMの指定も付く |
| `bun run test:search` | 検索担当・文脈・API結合の固定試験 |
| `bun run verify:all` | 全体の境界・文書整合・不要コード・型・単体／API結合試験、DesignSystem、Web build と初期JSのgzipサイズ上限（`bun run bundle:check`。ブラウザE2Eは別実行） |
| `bunx playwright test tests/browser/excalidraw.spec.ts` | 指定domainのブラウザE2E（例: Excalidraw） |
| `bun run build:web` | Webをビルドし、画面の成果物を`dist-web/`へ出力 |

GitHub Actionsの`verify`は手動起動（workflow_dispatch）だけで、pushやPRでは動きません。

実LARMへのASR・LLM・TTS疎通は、保存済み接続と音声ファイルを用意して実行します。

```sh
EUMENES_LIVE_ASR_WAV=/absolute/path/speech.wav EUMENES_LIVE_EXPECT_TEXT=こんにちは bun run verify:live -- --domain larm
```

これは個別操作の疎通で、ブラウザ再生や実マイクでの循環受入には数えません。fixture、実接続（live）、実機器の結果を分け、過去の成功記録を現在の全体合格とは扱いません。手順は[検証](docs/verification.md)、記録の入口は[spec索引](spec/README.md)です。

障害調査は`bun run logs -- --level warn`から始めます。既定のJSONLログは`data/logs/api.jsonl`で、runId・jobId・HTTPの`X-Request-Id`を使って追跡します。詳細は[ログの確認](docs/logging.md)を参照してください。

## 制限と未完了の受入

- 実マイク・ヘッドホンによる3往復と再生中割込み、機器ごとの権限・echo、学習済み発話検出の実録音の受入は未完了です。通常音声の日本語 LARM ASR は録音中に認識します。[同一音声での比較](spec/verification/streaming-asr-2026-12-15.md)を記録しました。[音声受入記録](docs/acceptance.md)を参照してください。
- 主会話と補助は、どちらも保存済みのProfileで独立したSessionを持ちます。待機・履歴分離の実接続記録が過去にありますが、この更新では実接続を再検証していません。[LARMの説明と検証記録](docs/larm.md)を参照してください。
- dots連携は製品側の処理と一部の実接続記録がありますが、委任の新規Sessionから成果返却までの受入は未完了です。[dotsの受入状況](docs/dots.md)を参照してください。
- 個別のサービスや画面の成功を、専属アシスタント全体の完成認定には使いません。[Excalidraw](docs/excalidraw.md)、[物体認識](docs/object-recognition.md)、[設定](docs/settings.md)の受入範囲は各文書と検証記録を参照してください。計画書には未実装・部分実装の内容を含みます。

## 構成とドキュメント

| 場所 | 役割 |
| --- | --- |
| `api/application/` | `server.ts`でサービスを組み立て、API・実行キュー・ライフサイクルを接続する |
| `api/domains/` | 会話、推論、調査、記憶、委任、制作などの業務処理・保存・公開操作・試験 |
| `web/src/`、`client/`、`cli/` | Reactの画面、共通API client、CLI入口`cli/index.ts` |
| `packages/` | DesignSystem、OpenUI用artifact-ui、Codex SDK runner、dots MCP。アバターの背景テーマは別のリポジトリ [eumenes_background_theme](https://github.com/ugnoguchigxp/eumenes_background_theme) で作り、`vendor/backdrops/` に取り込む |
| `models/` | 人物と小道具の3Dモデルの[作り元](models/avatars/README.md)（背景の生き物などの作り元は [eumenes_background_theme](https://github.com/ugnoguchigxp/eumenes_background_theme/blob/main/scripts/README.md)） |
| `vendor/` | 取り込んだ会話エージェント（`eumenes-agency`）、記憶（`eumenes-memory`）、World（`eumenes-world-model`） |
| `scripts/`、`tests/browser/` | 起動・検証・ログ・実接続確認のスクリプト、ブラウザfixture |
| `docs/`、`spec/` | 利用・運用・実装の説明、計画・設計・検証記録 |

[docs索引](docs/README.md)と[domain一覧・所有境界](docs/domains.md)が文書の入口です。用途別には以下を参照してください。

- 調査・拡張：[ツールチェーン](docs/toolchain.md)、[Web取得](docs/web-research.md)、[登録と拡張](docs/toolchain-extension.md)、[拡張の検証](docs/toolchain-extension-verification.md)、[リソースURI](docs/resources.md)、[一時ファイル（共有）](docs/scratch.md)
- 制作・観測：[画像](docs/images.md)、[チャットの画像入力](docs/chat-images.md)、[音楽を含むLARMサービス](docs/larm.md)、[3Dモデル](docs/model3d.md)、[アバターと背景テーマ](docs/avatar.md)、[背景テーマの部品](https://github.com/ugnoguchigxp/eumenes_background_theme/blob/main/docs/avatar-parts.md)、[計算履歴](docs/compute.md)、[Excalidraw](docs/excalidraw.md)、[物体認識](docs/object-recognition.md)、[OCR](docs/ocr.md)、[文章ナレッジベース](docs/docling.md)、[OpenUI](docs/openui-artifact.md)
- 作業：[タスクボードの廃止と履歴](docs/kanban.md)、[Claude Code画面](docs/terminals.md)、[CLI画面](docs/shell.md)、[ブラウザ](docs/browser.md)、[dots](docs/dots.md)、[委任タスクの基盤](docs/delegated-tasks.md)、[Codex SDK runner](docs/coding-runner.md)
- 運用・設計：[設定](docs/settings.md)、[記憶](docs/memory.md)、[Google連携](docs/google-accounts.md)、[SSE通知](docs/realtime.md)、[spec索引](spec/README.md)

# ツールチェーンの登録と拡張

更新日: 2026年10月21日。ツールチェーンはデータドリブン形式（bundle＋登録adapter）で追加する。設計は[タイマー設計書](../spec/.archived/timer-data-driven-ui-acceptance-design-2026-10-13.md)、実装契約は[実装契約](../spec/.archived/timer-data-driven-implementation-contracts-2026-10-13.md)。

移行状況: `timers.manage`（「タイマー」）が移行済み。楽曲生成**画面**は `music-screen.bundle.json` の単独公開artifactと登録adapterへ移し、ジャンル・雰囲気・楽器・テンポ・長さ・歌声の選択肢と初期値も画面定義へ登録した。生成・取消は既存の認証済み会話APIを使い、会話の `music.create` / `music.library` と音楽プレイリスト画面は旧形式のまま。物体認識**画面**も `object-recognition-screen.bundle.json` の単独公開artifactと登録adapterへ移し、会話の `object-recognition.manage` は旧形式のまま。Web検索・会話履歴・画像・Excalidrawも未移行。dots（`dots.delegate`、`dots-delegation.bundle.json`）は移行済み。Claude Code（`claude-code.request`、画面 `terminals.workspace@2`）は新規にデータドリブン形式で追加した（[Claude Code 画面](terminals.md)）。旧形式の保守は[付録](#付録-旧形式固定runtime-mapの保守)、ツールチェーン全体の移行は[§6](#6-旧形式のツールチェーンを移行する)。

[作業規則](../AGENTS.md)を守る。依頼の解釈・担当選択・不足情報の判断はLLMに任せ、発話の語句・企業名・地域による振り分けを追加しない。コードで書くのは、登録済みの操作をdomainへ接続する型付きadapterだけにする。

「計算履歴」は `compute.bundle.json` の `artifact:compute.workspace@2` と `adapter:compute@1` で単独公開する。保存済みの結果・ファイルを既存の認証付き API で読む。[計算履歴](compute.md)

CLI（`cli.run@1`、画面 `cli.workspace@1`）も登録adapterとbundleで追加した。PTYと端末接続はClaude Code画面と共通。[CLI](shell.md)を参照。

Docling Deskの入口は`docling-desk.bundle.json`と`adapter:docling@1`で追加した。profile・Skill・公開toolを既存command経路へ接続し、OpenUIには別タブを開く入口だけを置く。ticket発行は専用認証APIで扱い、会話・操作outbox・DBへ保存しない。[接続と検証](docling.md)を参照。

## 1. 全体像

同じ担当IDに複数の実行方式がある場合、改訂版の toolchain 定義には `publishFromRevision` で更新元の版番号を一つ、または配列で指定できる。登録時に指定した版が選択中なら新しい版を公開する。別の版が選択中なら新しい定義だけを保存する。

会話で依頼文と引数が確定する `command` binding は `directRequest: true` を指定できる。`conversationRequestField` を持つ単一の tool を登録する。実行時は `delegate.request` をその欄に入れ、候補が示した残りの欄を同じ呼び出しの `inputs` から受け取る。共通の権限確認、スキーマ検証、実行記録を経て操作を実行する。

会話で合意した依頼本文をそのまま渡す command は、binding の tool に `conversationRequestField` で文字列引数を指定する。ホストがその引数に引き渡し時の本文を入れ、追加の確認があった場合だけ質問と回答を添える。残りの引数は通常どおりコマンド担当が設定する。

| 単位 | 置き場所 | 持つもの |
| --- | --- | --- |
| bundle | `api/domains/capabilities/bundles/<名前>.bundle.json`（`CapabilityBundleV1`） | 依存revisionのpin、definitions、bindings、artifacts、schemas。コード・URLは実行しない |
| definition | bundle の `definitions[]`（既存の `Definition`） | profile・skill（本文はJSON内のUTF-8）・tool・package・toolchain。toolchainは会話に出す関数名・説明・例・依存package一つ |
| binding | bundle の `bindings[]`（`BindingV1` = `execution:"command"`・`"session"`・`"instant"`・`"task"`・`"pipeline"`） | packageの各toolを登録adapterの操作名と入力schema参照へ結ぶ。sessionは専門担当との継続対話で、adapterに `session`（作業の開始・状態・ターン・終了）の実装が要る。instantは即時回答型で、adapterに `instant`（値の列挙 `choices` と実行 `run`）の実装が要る（[§3.2](#32-即時回答型instantを追加する)） |
| artifact | bundle の `artifacts[]`（`ArtifactDefinitionV1`） | OpenUI定義のvariant、source（adapterの登録query）、action（既存event→操作・回答・ローカル） |
| schema | `builtin:<キー>`（`capabilities/contracts` のvalidators）、`domain:<owner>.<名前>@n`（hostの結果schema）、`schema:<id>@n`（bundle内JSON Schemaの有限subset） | 入力・出力・質問の検査。同じ参照をhost・UI・モデル提示で共有する |
| DomainAdapter | `api/application/<domain>-adapter.ts` | 操作・query・入力変換・projectionの実装。domainの既存公開transaction操作を呼ぶ |
| Web adapter | `web/src/domains/<domain>/toolchain-adapter.tsx` | sourceの表示snapshot、時計などのローカル操作、確定receiptの画面反映 |

実行の流れは次のとおり。

- **会話**: 候補は「有効catalog ∩ host対応adapter ∩ 現在の可用性」。会話担当がtoolchainの関数を選ぶ → command担当がbindingのtoolsだけを見て一操作（invoke）か確認質問（clarify）を返す → agent-runtimeの`action`経路 → tool-runtime → registry → adapter → domain。即時回答型・session型を除き、会話担当の `delegate` は依頼項目（assignment）を作り、ホストが利用者の依頼として確認なしで起動する（[担当への依頼と結果の報告](assignments.md)）。
- **UI**: ランチャーは `GET /api/toolchain-artifacts` の一件ずつ。共通host（`web/src/domains/toolchain-artifacts`）が登録artifactを開き、書込みは `POST /api/toolchain-actions` が受付・domain実行・receipt参照を一つのtransactionで保存する。
- **質問**: clarifyは担当の質問として会話エージェントの状態 `assignments[].question` に出て、利用者の答えを返事の `assignment(answer)` で渡すと、同じ凍結revisionで再開する。質問の保存表 `command_interactions` と、画面から答える口（`/api/toolchain-interactions`）は2026-11-25に廃止した（表は2026-11-26に行ごと消した）。登録済みrevisionに残る `answer`・`questionDefinition` の欄は、今は読まれない。

### 日常の複数操作を接続するtask型

休止中（2026-10-21）。`task-execution.bundle.dormant.json` は登録されない。以下は休止中の実装の契約。

`task-execution.bundle.dormant.json`（休止中）の `task.execute` は画面・通常toolを持たない担当で、登録adapterの `task` lifecycleに結ぶ。会話エージェントの依頼（`delegate`）で目的を受け、agent-runtimeが会話runとは独立した親実行を所有する。commandの翻訳を親の開始に追加しない。

親は `find_toolchain` の候補（種類ごとの枠）からLLMが一つを選び、子の確定結果から次の能力を選ぶ。instantは登録済みの実引数schema、その他は `stepRequest` と `contextRefs` を使う。commandは既存の翻訳・snapshot・adapterを通す。非同期adapterは `execution.currentInTransaction` / `cancelInTransaction` と必要なwriter外の `stop` を実装し、受付を実行完了と扱わない。共通契約に接続できない能力は公開候補から除く。

会話エージェントの固定ツール名 `memory`・`find_toolchain`・`delegate`・`respond`、会話の回の読む道具 `read_memory`・`read_history`・`read_runs`・`read_world`（[設計](../spec/.archived/conversation-read-tools-design-2026-10-31.md)）と、制御名 `task_control`、`read_reference`、`ask_user`、`complete_task`、`report_partial` は通常のツールチェーン名として登録しない。`execute_task` はtask binding専用で、重複登録は拒否する。session型は公開状態と未保存確認を検査して会話へ引き継ぐ。親から隠れたsessionを開かない。

開始・回答・訂正・取消・期限・再起動・忘却は [日常の複数操作担当](task-execution.md) を参照。数値上限と適合性の意味判断をadapter独自の処理で変更しない。

### 依頼ごとに計画するpipeline型

`pipeline-execution.bundle.json` の `pipeline.execute` は、`execution:"pipeline"`・`contractVersion:"p0-3"`・`adapter:pipelines@2` で登録する。定義と検査の正本は `vendor/pipeline/` の配布ライブラリ。元依頼を保持した `request / steps / output` をLLMが作り、1〜8手順を既存agent-runtimeで実行する。[取込み仕様](../spec/.archived/pipeline-p0-3-integration-2026-11-05.md)を参照する。

- 部品の公開ID・revision・引数契約を渡し、参照と最終配送を明示する。session・read・task・pipelineの再帰は部品に含めない。
- `ready` の検査済み定義だけを実行する。`needs_input` は既存の質問、`unsupported` は未達の結果にする。構造修復は一回まで。
- 会話エージェントがこの担当を選んだ場合は、委任する作業全体を `delegate` の依頼文として渡す。旧テンプレートの入力展開・値抽出・制作画面・公開APIは撤去済み。既存の保存revisionは書き換えず、旧実行経路は提供しない。

### Agencyの自律行動へ公開する（2026-11-07）

Agencyは既存の能力検索と実行契約を使う。話題や利用者の語句による分岐は追加しない。`find_toolchain`の返却にはrevision、実行可否と理由、instantの実引数schemaが含まれ、`delegate`の選択後に共通実行へ接続する。[設計と検証](../spec/.archived/agency-general-action-design-2026-11-07.md)を参照する。

- command / instantでは、登録adapterの`describe().operations`にある`effect: "read"`を自動実行できる。書込みのうち独立した新規成果物を作る操作だけに`autonomy: "create"`を明示する。既存物の変更・送信・公開・削除へ付けない。command担当へ渡す操作を絞り、実行直前にも同じ条件を検査する。
- task / pipelineのownerは`describe().autonomy`へ`"read"`または`"create"`を宣言する。taskには実在する`start / view / control / cancel / forget`の公開操作が必要で、取消・忘却を欠く担当は自動実行しない。子の実行にも共通portの出所・操作権限・期限を適用する。pipelineは既存の共通実行を使い、非許可の部品を選択・実行できない。
- host-nativeの既存能力は`ToolchainRuntimeMeta.autonomy`で同じ副作用を宣言する。未宣言の能力を、名前や`minImpact`の推測だけで自動実行可能にしない。会話を専有するsessionは既存handoffの確認へ進む。
- 成果物は既存の`producedBy`、ResourceAdapterの`fromResultInTransaction`とURI解決に接続する。受付を完成として扱わない。確定した結果だけを作業報告メモ・会話の成果物一覧へ登録する。
- 自律実行の`ExecutionSource`は`origin: "autonomous"`、`messageId: null`。保存済みのAgency ticketと権限記録が発行元であり、利用者発言やmanual/voice runを作って代用しない。古い読み取り専用の自律調査記録も一般の操作権限に昇格させない。

初期設定は`agency.actions = { enabled: true, maxConcurrent: 1, dailyLimit: 3 }`。設定APIから確認・変更し、日次枠は会話scopeごとに日本時間の午前0時で区切る。同じticketの再照会は新しい枠を消費せず、結果回収は枠を使い切っても続く。設定・能力の変更、取消、忘却、期限切れで失効した結果は採用しない。音楽の生成と再生は別の操作であり、可聴出力は利用者のWeb画面だけで行う。

### 1.1 Seedと初期化

ツールチェーン関係のSeedは次のファイルを正本とする。製品DBのダンプをSeedとして保存しない。

| データ | リポジトリ内の正本 |
| --- | --- |
| 旧形式のツールチェーン一覧（関数名・用途・依存package・表示先） | `api/domains/capabilities/seeds/toolchains.json` |
| 旧形式のprofile・skill・tool・package | `api/domains/capabilities/builtin/*.ts` と同ディレクトリ配下の `SKILL*.md` |
| データドリブン形式の担当・ツールチェーン・binding・artifact・schema | `api/domains/capabilities/bundles/*.bundle.json` |

`bun run dev` または `bun run start` のAPI初期化でmigrationを適用した後、`createToolchain` が `capabilities.seed()` を呼ぶ。対応backendの基礎定義、旧形式のツールチェーン、ファイル名順のbundleを同じwriter transaction内で登録する。新規DBへの別途のSQL投入やインポートは不要。ツールチェーン自体を無効にした構成では登録しない。

Seedに含めるのは再利用する定義だけで、会話、実行・操作履歴、学習済みrecipe、生成物、個人の記憶、接続先、認証情報、モデルの選択は含めない。`examples` は担当選択のための例文であり、保存済み会話のコピーではない。接続先とモデルは利用先で設定し、起動時に製品DBからSeedへ書き戻さない。

同一revisionの再投入は何も変更せず、無効化・公開版の手動切替・generationを保持する。新revisionの追加は既存の登録規則に従って公開版を進めるので、既存revisionの本文を書き換えず新revisionで更新する。実行できないbundleは丸ごとスキップされるため、起動成功だけを全件投入の根拠にしない。`capability.bundle_skipped` は[ログ](logging.md)で確認する。

新規追加は引き続き§3のbundleを使う。`seeds/toolchains.json` は旧形式の互換データで、ここに新しい担当を追加しない。旧形式を移行するときは該当定義をJSONから削除する。読み込み窓口の `builtin/toolchains.ts` は維持する。

全Seedの初期化確認は `bun test api/application/toolchain/capability-seed.test.ts`。隔離DBで全bundleの登録漏れ、会話等の非投入、再投入の冪等性、DB再オープン後の無効化・公開版保持、通常のサーバー初期化からの自動投入を確認する。部分試験は `bun run verify -- --domain capabilities`、会話側の回帰は `bun run verify -- --domain dialogue` を使う。

### 専用ランタイムへ委ねる担当

既存のEumenesエージェントの操作だけでは対象領域の実行契約を満たせず、専用ランタイムを再利用できる場合は、登録済みadapterからそのランタイムへ実行を委ねられる。会話担当は既存の能力検索で担当を選び、利用者の依頼とホストが確認した参照を渡す。

bundleには公開する役割、操作、受領結果とArtifactを記述する。実行先と権限はホストの登録adapterで制限し、bundleやモデルの出力で接続先・実行コマンド・権限を指定できないようにする。依頼の受付と成果物の完成を区別し、失効した結果を採用しない。生成物を別の実行環境で表示・操作する場合は、その環境の認証と隔離の契約を設計書に記録する。

## 2. 追加の種類を選ぶ

| 追加したいもの | 手順 | 製品コードの変更 |
| --- | --- | --- |
| 既存adapterのまま担当（profile・SKILL）・tool構成・表示variantを追加・改訂 | [§3](#3-bundleだけで追加改訂する) | なし。bundleだけ |
| 既存adapterに新しい操作を足す | [§4](#4-既存adapterに操作を足す) | adapterの操作、入力schema、bundle |
| 新しいdomainを接続する | [§5](#5-新しいdomainをadapterで接続する) | DomainAdapter、Web adapter、登録各1行、bundle |
| 旧形式のツールチェーンを移す | [§6](#6-旧形式のツールチェーンを移行する) | §5に加え旧経路の削除 |
| 新しい画面部品が要る | [§10 E](#10-e-designsystemopenuiartifactを追加する) | DesignSystem部品とOpenUI登録 |
| 履歴調査の要件profile・dotsの担当 | [§9 A](#9-a-登録apiで追加する) | なし。登録API |
| 外部の読取りAPIの結果を決まった文で返す（予告・依頼項目なし） | [§3.2](#32-即時回答型instantを追加する) | adapterの `instant`、bundle |
| 既存の担当を決まった順に使う手順（3つ以上の担当） | [pipeline型](#決まった手順を実行するpipeline型) | なし。定義を公開APIか制作画面で登録 |
| 単純なHTTP JSON API（結果を担当が整理して返す） | 未対応 | bundleの `bindings` はcommand・session bindingだけを受け付ける。HTTP APIはadapterで実装する |

まず「何を入力して何が返れば完了か」「どのadapterを再利用するか」「今回どこまで確認するか」を短く記録する。既存adapterで同じ操作ができるならadapterを増やさず§3を使う。

## 3. bundleだけで追加・改訂する

1. **bundleを作る**: `api/domains/capabilities/bundles/<名前>.bundle.json`。`formatVersion:1`、`bundleId`、`pins`、`definitions`、`bindings`、`artifacts`、`schemas`。起動時に名前順で全bundleを検査・登録する。
2. **依存を固定する**: bundle外の既存revision（再利用するpackage・tool等）は `pins` に revision ID と digest で書く。digestは次で得る。

   ```sh
   bun run toolchain:bundle -- pins package:timers.manage@1 tool:timer.start@1
   ```
3. **definitionsを書く**: 新しいprofile・skill・package・toolchainを書く。本文はJSON文字列で持ち、既存revisionの本文は変えない。toolchainの必須項目は `functionName`（`^[a-z][a-z0-9_]{2,40}$`、全体で一意）、`summary`、`useWhen`（1件以上）、`examples`（3件以上・各200字以内。候補検索の索引と評価に使う）、`redirects`、`dependencies` と `packageRevisionId`（同じpackage一つ）、`bindingRevisionId`、`artifactRevisionId`。任意の `minImpact`（`none`・`create`・`modify_existing`・`irreversible`）は、その担当の仕事が既存のものに与える影響の下限で、会話エージェントの申告より大きければこちらを使う。`modify_existing`・`irreversible`の仕事は、会話エージェントが実行前の確認（依頼の`confirm`）を出してからでないと実行されない（[ContextWindow仕様](../spec/context-window-spec-2026-10-24.md) §6.7）。未宣言なら申告を使う。表示はartifact登録が担うので、旧形式の `artifact` 項目は不要（書いても使われない。新しく書かない）。
   任意の `general`（値は `true` だけ）は、話題を問わず一般的な手段（Web・ブラウザ・シェル・汎用のエージェント）で依頼をこなす汎用の担当に付ける。担当の検索は、専用の担当の上位3件とは別の枠で、1位の候補との差が 0.05 以内の汎用の担当を2件まで候補に足し、会話エージェントは合う専用の担当がないときだけ使う（[担当の検索と選び方の設計](../spec/.archived/toolchain-search-choice-design-2026-10-30.md) §2〜§4）。パイプライン（bindingの `execution:"pipeline"`）も同じ形で2件までの枠を持つ。

   任意の `selectable`（値は `false` だけ、toolchainのみ）は、その revision を選択から外す。検索（`find_toolchain`・Agencyの能力検索）の候補、パイプラインの部品、ベクトル更新に出なくなる。revision は登録されたまま、名前（revision）を指した実行は従来どおり動く。選択を停止するときは新しい revision に設定する。
   `summary`・`useWhen`・`examples` は担当の検索の索引になる。種類ごとに書くものを分ける。専用の担当は何を扱うか（対象・物・結果）を書き、ほかの担当の持ち分の依頼を書かない。パイプラインは依頼の全体の流れを書き、各ステップ単独の依頼に似た文を書かない。汎用の担当はどうやるか（手段・場所）を書き、専用の担当がある話題（天気・株価など）の例を書かない。例文は、効果の確かめに使う過去の発言の写しにしない。
4. **bindingを書く**:

   | 項目 | 内容 |
   | --- | --- |
   | `id`・`revision` | revision ID は `binding:<id>@<revision>` |
   | `adapterRef`・`availabilityRef` | hostに登録済みのadapterと可用性（例 `adapter:timers@1`・`availability:timers@1`） |
   | `tools[]` | `toolRevisionId`（packageのtoolの部分集合）、`operationId`（adapterの登録操作名）、`inputSchemaRef`（toolの`schemaKey`なら`builtin:<schemaKey>`と一致。adapter側の操作schemaとも一致） |
   | `outputSchemaRef`・`resultProjectionRef` | domainの結果schemaと会話回答用projection |
   | `artifactRevisionId` | 表示に使うartifact。toolchainの値と一致させる |
   | `timeLimits`（任意・sessionだけ） | 長い思考や長い生成に時間のかかる担当の時間。`runMs`（専門担当に渡ってからrunが終わるまで）・`turnMs`（専門担当の1ターン）・`inferenceMs`（推論1回）。各10秒〜60分で `inferenceMs ≤ turnMs ≤ runMs`。書かなければ既定（run 180秒・1ターン120秒・推論はLARM 120秒／クラウドは出力が60秒途絶えるまで・全体は依頼の期限まで。`inferenceMs` を書くと開始からの上限になる）。値はbundleにだけ書く（[設計](../spec/.archived/toolchain-time-limits-design-2026-10-18.md)） |
   | `session`（sessionだけ） | `targetSchemaRef`（任意・開始できる保存項目の候補）と `screenBound`（任意・`true`）。`screenBound` の担当は、その画面から送った発言を会話エージェントを経ずに受け、画面から離れた発言では中断する。会話に戻るボタンは出さない（利用者は画面を閉じて戻る）。`conversationHandoff` は付けない（[設計](../spec/.archived/dedicated-agents-shared-memory-and-3d-agent-2026-12-09.md) §4.4） |
   | `questions`（任意） | command担当が確認質問に使える回答schema。`builtin:answerText`（自由文）は常に使えるので書かない。対象選択の質問は `choiceField` に候補で埋めるfieldを書き、候補はadapterの `choicesInTransaction` がhostのデータから出す（モデルは候補を作らない） |

5. **artifactを書く**:

   | 項目 | 内容 |
   | --- | --- |
   | `title` | ランチャーとタブの名前。保存項目ごとに入口を増やさない |
   | `variants[]` | `definition`（登録viewのOpenUI JSON。layout可、16 KiB以内）と、質問が開いているときの `questionDefinition`（`question` leafを含む）。`defaultVariant` で既定を選ぶ。`?artifactVariant=<id>` で比較用に切替えられる |
   | `sourceBindings[]` | OpenUIの `source` 名 → `adapterRef` と登録 `query`。`target` は `none`・`required`（hostが発行したID、例: timer id）・`optional`。読み取りに条件（ページ・並べ替え・検索）が要るなら `paramsSchemaRef` を書き、クライアントは `GET …/sources/:source?params=<JSON>` で渡す（受付台帳を通さない） |
   | `actionBindings[]` | 既存の `eventAction` と `source` → `operationId`（adapter操作）か `answer:true`（開いた質問への回答）、生入力の `inputSchemaRef`、必要なら `inputAdapterRef`（例 `input:timer-hms@1`）。`effect` は `write`（受付台帳を通る）、`local`（Web adapterが処理）、`navigate`（`navigateTo` の登録artifactを開く。固定 `artifactId` か、eventの値で選ぶ `{byValue, artifacts}`）、`draft`（共通下書きの `edit`・`discard`）。同じ `source`＋`eventAction` は一件だけ |
   | `launcher`（任意） | ツールチェーン無しで画面を公開する。`group` 無しは上部メニュー、`group` 有りは画面内移動（Hub等）の行き先としてだけ公開。`label`・`description`・`order` |
   | `fields[]`（任意） | adapterが所有する文書の登録項目（§3.1） |

   **3.1 文書の項目と共通下書き**（設定で使用。[設計](../spec/.archived/settings-data-driven-design-2026-10-14.md)）

   | 項目 | 内容 |
   | --- | --- |
   | `fieldId` | 全登録で一意の安定ID（例 `appearance.theme`） |
   | `document`・`path` | adapterの文書（例 `document:settings@1`）と、審査済みの固定path（`$.general.theme`、配列要素は安定IDで `$.resources[id=$target].voice` と `target` に対象source）。adapterの `checkPath` が文書schemaで検査する。クライアントはpathを送らない |
   | `control`・`options`・`optionsSource`・`min`・`max`・`step`・`maxLength`・`defaultValue` | 表示と入力。正本は文書schema。`defaultValue` は表示だけで変更として書かない |
   | `unset` | 空入力の意味（`delete-key`・`null`・`empty-string`） |
   | `visibleWhen` | adapterが宣言しWeb adapterが実装する登録条件（例 `condition:settings.larm-style@1`） |
   | `confidential` | 秘密。下書きのメモリだけに置き、snapshot・変更一覧・outbox・受付台帳・ログに平文を残さない。送る操作は `confidentialFields` に入力keyを書き、台帳はHMACだけを保存する |

   編集は `draft` actionで共通下書き（文書ごと・利用者ごとに一つ、複数画面で共有）へ入り、`draftDocument` を持つwrite actionが `{expectedRevision, changes, keys?}` を一つの操作として送る。adapterが保存済み文書へ変更を当てて全体を検証し、所有domainの既存公開操作で保存する。適用中の追加入力は残り、`revision_conflict` では下書きを保持して自動再送しない。

   collectionの構造追加は、登録直後から一覧に「未保存」の行として表示する。入力field IDと一覧の列keyが異なる場合は、`collections[].create.preview` に `{ "一覧の列key": "入力fieldId" }` を登録する（例: `{ "label": "name" }`）。秘密fieldは参照できない。保存後はsourceの再取得を待って保存済み行へ切り替え、同じIDの行を重複表示しない。公開済みartifactは書き換えず、新revisionでこの対応を追加する。

6. **schemaを書く（必要な場合だけ）**: 既存の `builtin:` で足りなければ bundle の `schemas[]` に有限subsetのJSON Schemaを置く。使えるのは object/properties/required/additionalProperties:false、string（minLength・maxLength・enum）、number/integer（minimum・maximum・enum）、boolean、array（items・minItems・maxItems）。`$ref`・`pattern`・`format`・`oneOf`等は拒否される（黙って捨てない）。モデルへ渡すtool入力は平坦objectにする。
7. **検査する**: 書き終えたら dry-run で全issueを一覧する。何も保存しない。

   ```sh
   bun run toolchain:bundle -- check api/domains/capabilities/bundles/<名前>.bundle.json
   ```

   | issue | 直す場所 |
   | --- | --- |
   | `invalid_format`・`invalid_toolchain` | bundle・definitionの必須項目と型 |
   | `unknown_reference`・`dependency_cycle` | revision ID の綴り、bundle内の依存順、pinの漏れ |
   | `digest_mismatch`・`revision_conflict` | pinのdigest（`pins`で取り直す）。同じrevisionで内容を変えていないか（変えるなら新revision） |
   | `unregistered_adapter`・`unregistered_operation`・`unregistered_query`・`unregistered_input_adapter`・`unregistered_projection`・`unavailable` | hostに無いadapter・操作。§4・§5で登録するか、既存の名前を使う |
   | `schema_mismatch`・`unsupported_schema` | toolの`schemaKey`とbindingの`inputSchemaRef`、`questions` のschemaと `choiceField`、subsetの範囲 |
   | `duplicate_function` | 他のtoolchainと同じ`functionName` |

8. **登録を確認する**: backendを通常の起動経路で起動すると登録される。登録できないbundleは丸ごと飛ばされ `capability.bundle_skipped` が出る（`bun run logs -- --level warn`）。会話の候補は `dialogue.candidates_selected`、UIの入口は `GET /api/toolchain-artifacts` で確認する。

最小例として、既存のtimer adapterとtoolを使い、担当の指示だけを変えた別の会話入口を足すbundleの骨格を示す（例示用ID）。

```json
{
  "formatVersion": 1,
  "bundleId": "timers.kitchen",
  "pins": [
    { "revisionId": "tool:timer.start@1", "digest": "<pinsの出力>" },
    { "revisionId": "tool:timer.list@1", "digest": "<pinsの出力>" },
    { "revisionId": "tool:timer.cancel@1", "digest": "<pinsの出力>" }
  ],
  "definitions": [
    { "kind": "profile", "id": "timers.kitchen", "revision": 1, "title": "台所タイマー担当", "summary": "調理の時間を扱う", "aliases": [], "tags": [], "useWhen": [], "avoidWhen": [], "dependencies": [], "body": "…" },
    { "kind": "skill", "id": "timers.kitchen", "revision": 1, "title": "台所タイマー操作", "summary": "…", "aliases": [], "tags": [], "useWhen": [], "avoidWhen": [], "dependencies": [], "body": "…" },
    { "kind": "package", "id": "timers.kitchen", "revision": 1, "title": "台所タイマー", "summary": "…", "aliases": [], "tags": [], "useWhen": ["…"], "avoidWhen": [], "backend": "timer", "schemaKey": "timerCommand",
      "dependencies": ["profile:timers.kitchen@1", "skill:timers.kitchen@1", "tool:timer.start@1", "tool:timer.list@1", "tool:timer.cancel@1"],
      "profileRevisionId": "profile:timers.kitchen@1", "requiredSkillRevisionIds": ["skill:timers.kitchen@1"],
      "toolRevisionIds": ["tool:timer.start@1", "tool:timer.list@1", "tool:timer.cancel@1"] },
    { "kind": "toolchain", "id": "timers.kitchen", "revision": 1, "title": "台所タイマー", "functionName": "kitchen_timer", "…": "§3の必須項目",
      "dependencies": ["package:timers.kitchen@1"], "packageRevisionId": "package:timers.kitchen@1",
      "redirects": [],
      "bindingRevisionId": "binding:timers.kitchen@1", "artifactRevisionId": "artifact:timers.workspace@1" }
  ],
  "bindings": [ { "kind": "binding", "id": "timers.kitchen", "revision": 1, "…": "timers.bundle.json の binding と同じ形" } ],
  "artifacts": [],
  "schemas": []
}
```

実在の完全な例は [timers.bundle.json](../api/domains/capabilities/bundles/timers.bundle.json)。既存artifactを参照する場合は bundle に artifact を重複して書かない。

### 3.2 即時回答型（instant）を追加する

会話エージェントの依頼一回で答えが決まる担当（例: 天気予報 `weather_forecast`）に使う。予告・依頼項目・サブエージェントを使わず、adapterが返した文をツールの結果として会話エージェントへ返し、会話エージェントがそれを根拠に話す。実在の例は [weather-forecast.bundle.json](../api/domains/capabilities/bundles/weather-forecast.bundle.json) と [weather-adapter.ts](../api/application/weather/weather-adapter.ts)。

1. bundleに `execution:"instant"` のbindingを書く。`tools` は一件、`fallbackToolchainId` はadapterが答えられないときにツールの結果で示す代わりの担当のid（自動では回さず、会話エージェントが改めて依頼するかを判断する）。`artifactRevisionId` は持たず、toolchainにも書かない（画面を持たない）。
2. toolの `schemaKey` は `capabilities/contracts` に追加したvalidator（例 `weatherPlace`）。担当の検索の結果にこのschemaが入力として載り、会話エージェントは依頼の`inputs`に書く。予告は付けない。
3. 引数は利用者の言った言葉（地名・会社名）で受け、値の解決（地名→区域、名前→銘柄）はadapterが自分のデータで行う。`availableInTransaction` が候補に出すかを決める。`instant.run(operation, input, signal)` が `{ok:true, answer}` か `{ok:false, code}` を返す。ネットワークを使ってよい（transaction外）。外部取得はタイムアウト・サイズ上限・リダイレクト拒否を付ける。取消はsignalで受け、失敗として扱わない。
4. 使う場面・使わない場面・回答文の形は、toolchainの `summary`・`useWhen`・`redirects`・profile・SKILLとadapterに書く。会話の共通SystemContextとdialogueには足さない。
5. 試験は、adapter単体（成功・欠けた値・各障害）、候補の入力の説明、結合（ツールの結果で答える、障害で代わりの担当を示す、音声）。fixtureで外部APIを呼ばない。

## 4. 既存adapterに操作を足す

1. **入力schema**: 既存キーで足りなければ `api/domains/capabilities/contracts/` に新しいvalidatorキーを追加する。既存キーのschemaは変えない（hashが変わり旧revisionが壊れる）。bundle内schemaで済むならコード変更は不要。
2. **adapterの操作**: `describe().operations` に操作名・`inputSchemaRef`・`effect`（read/write）を加え、`invokeInTransaction` でdomainの既存公開transaction操作を呼ぶ。domainに公開操作が無ければdomain側へ足す（他domainのSQLを直接触らない）。UIの対象付き操作なら `sourceInTransaction`・`targetInput` も確認する。
3. **定義**: 新toolの定義（新revision）、それを含むpackageの新revision、bindingの新revision、toolchainの新revisionをbundleに書く。旧revisionは書き換えない。
4. **Web**: UI操作を足すなら artifact の新revisionで `actionBindings` を足し、Web adapterの `settled` がそのreceiptを画面へ反映するか確認する。
5. **試験**: adapterの操作単体（正常・拒否・replay・revision競合）と、bundleの `check`。

## 5. 新しいdomainをadapterで接続する

本体の機能ではなく Eumenes 上で動くアプリ（ゲームなど）は、本体の `api/domains`・`api/application`・`web/src/domains`・`packages/*` ではなく `apps/<app>/` に1ディレクトリで置き、本体へは `apps/server.ts`・`apps/schemas.ts`・`apps/views.ts`・`apps/web.ts` の登録口から足す。置き方は [apps/README.md](../apps/README.md)。

### 5.1 backendのadapter

`DomainAdapter`（`api/domains/tool-runtime/contracts/adapters.ts`）を `api/application/<domain>-adapter.ts` に実装する。例は [timer-adapter.ts](../api/application/timers/timer-adapter.ts)。

| メソッド | 役割 |
| --- | --- |
| `ref`・`describe()` | `adapter:<owner>@1`、操作（入力schema・effect）、query、入力変換、projection、可用性 |
| `availableInTransaction` | このhostで今実行できるか。falseなら会話の候補に出ない。画面の利用可否も指定がなければこれを使う |
| `artifactAvailableInTransaction`（任意） | 未接続でもローカル履歴・空状態を開ける画面の利用可否。省略時は従来の `availableInTransaction`。登録・所有者・source・actionの検査は維持する |
| `snapshotInTransaction` | command担当に見せる対象一覧（hostのデータ。モデル生成IDを含めない） |
| `invokeInTransaction` | 検証済み入力で一操作。domainの既存公開transaction操作を呼び、receipt・receiptRef・resultRefs・replay・会話回答用 `answerContext` を返す。拒否は `/^[a-z_]+$/` のcodeで投げる |
| `readInTransaction` | 保存済みreceiptの再読込み（回答直前のrefresh・照合） |
| `sourceInTransaction`・`targetInput` | UI source の現在値とrevision、source対象から操作入力（例: timerId と expectedRevision）への変換 |
| `choicesInTransaction`（任意） | bindingの `questions` で `choiceField` を持つ質問に、hostのデータから出す候補 |
| `afterCommit`（任意） | commit後の通知（scheduler起床、変更publish） |

登録は3か所。

- `api/application/toolchain/toolchain.ts` の `createAdapterRegistry([...])` に1件。
- `api/application/toolchain/toolchain-adapters.ts` の `hostAdapterDescriptions` に1件（bundle検査・評価用。domainサービス無しで`describe`を返す）、結果schemaがあれば `domainSchemas` に1件。
- domain側に公開transaction操作と、必要ならcommit後通知を用意する。

### 5.2 Webのadapter

`WebArtifactAdapter`（`web/src/domains/toolchain-artifacts/registry.ts`）を `web/src/domains/<domain>/toolchain-adapter.tsx` に実装し、`web/src/workspace/toolchain-adapters.ts` に1行足す。共通hostが登録の解決・variant・action配送・outbox・照合を受け持つので、WorkspaceArtifactsへ分岐を足さない。

| `AdapterState` | 役割 |
| --- | --- |
| `phase`・`snapshot` | sourceごとの表示resource（質問sourceはhostが作る） |
| `targetOf(source)` | eventに付ける対象ref |
| `local(binding, event)` | ローカル操作（backendへ送らない） |
| `settled(binding, result, timing)` | 確定したdomain receiptを画面へ反映、関連queryの無効化 |
| `refresh()` | revision競合時の読み直し（旧操作を自動再送しない） |
| `describeRejection`・`answerInput`（任意） | domainの言葉での拒否理由、質問への回答文→回答schemaの入力 |

### 5.3 生成物をリソースとして登録する

担当が作るもの（画像・曲・報告など）は、種類の登録（`resource-kind`）と持ち主の domain の `ResourceAdapter`、画面の Web adapter の `focus`・`viewing` で、会話から `a<n>` として開く・再生する・読めるようにする。手順は [リソースURI](resources.md)。

持ち主の domain が無い中間の成果（表・下書き・抜き書き）は、新しい kind を作らずに[一時ファイル](scratch.md)を使う。ホストが全担当（誘導型の Web 調査を除く）に `resource.read`（`offset` で続き）と `scratch.write` を付けるので、package に同名の道具を登録しない。書き出した URI を `finish.links` に書けば会話の `a<n>` になる。添付画像など一時ファイルの画像を受ける担当は、snapshot に `eumenes://scratch/<uuid>` を出し、取り込みは application の port で行う（例: `api/application/media/model3d-adapter.ts`・`api/application/scratch/shared-image-import.ts`）。

### 5.4 現在の制約

- 新しい見た目が必要なら[§10 E](#10-e-designsystemopenuiartifactを追加する)でDesignSystem部品とOpenUI viewを追加する。
- scopeは単一（`DEFAULT_TIMER_SCOPE`）。複数利用者のscope境界は未設計。

## 6. 旧形式のツールチェーンを移行する

タイマーで行った手順を一般化したもの。

1. 現行の公開操作・受付・receipt・UIを固定試験で押さえる（比較基準）。
2. §5でadapterとWeb adapterを作る。domainの業務処理・時計・保存はdomainに残す。
3. bundleを書く。既存packageを再利用するならpinで固定し、toolchainは**新revision**（例 `@2`）にして `bindingRevisionId`・`artifactRevisionId` を足し、旧形式の `artifact` 項目は外す。domain固有の確認質問があればbindingの `questions` に宣言する。表示名・入口は一つにする。
4. 旧経路を削除する: `seeds/toolchains.json` の旧toolchain定義、`runtime-meta.ts` の固定runtime（toolchainと`localAction`等）、dialogueの専用分岐、Webの専用hostとWorkspaceArtifactsの分岐。DB上の旧revisionはデータとして残る。
5. 固定試験（domain・application結合・ブラウザ）を新経路へ合わせ、`check`・domain verify・ブラウザを通す。
6. 自然言語受入の凍結ケースを用意し、必要なら旧UIをbaselineにpilotする（[自然言語UI受入](nl-acceptance.md)）。

## 7. 版更新・公開・切戻し

- 同じ `kind:id@revision`（binding・artifactも同様）で内容を変えると `capability_revision_conflict`。変更は新revisionで追加する。
- 公開ポインタは同じidの新しいtoolchain revisionを登録した時点で切り替わる。実行中のrunは開始時に凍結したrevisionとbinding digestで続く。
- 切戻しは認証済みの `POST /api/capabilities/toolchains/:id/publish`（単独公開の画面は `/api/capabilities/artifacts/:id/publish`）に `{revisionId, expectedActiveRevisionId}` を送り、binding を持つ以前のrevisionへ戻す。現在の公開revisionが期待と違えば409で何も変えない。binding の無い旧revisionは固定runtimeを削除済みなので、戻すとその能力は提供されなくなる（停止スイッチとして働く）。保存済みdomain状態・receiptは巻き戻さない。
- 新規DBへの登録だけでなく、旧版をseed済みの隔離DBへ新版を追加するケースも試す。二度目のseedは冪等であること。

## 8. 確認・止まりやすい場所・完了報告

検証の段階と範囲は[検証手順](toolchain-extension-verification.md)。データドリブン形式で最低限見るのは次のとおり。

| 確認 | 成功条件 | 入口 |
| --- | --- | --- |
| bundle | `check` がissue無し。fresh・upgrade両方で登録でき、旧revisionのhashが変わらない | `bun run toolchain:bundle -- check …`、`api/domains/capabilities/test/bundles.test.ts` |
| adapter | 各操作の正常・拒否・replay・revision競合、conversation originの対象検査 | adapterの単体試験（例 `api/application/timers/timer-question.test.ts`） |
| 会話 | 候補提示 → `delegate` → 依頼項目 → command → 保存receipt → 作業報告。clarifyの質問は `assignments` に出て、`assignment(answer)` で再開する | `api/application/timers/timer-toolchain.test.ts`、`api/application/agency/assignment-kinds.test.ts` |
| UI操作 | 受付と実行の原子性、同ID再送、時刻窓、source/action偽装の拒否 | `api/domains/tool-runtime/test/action-requests.test.ts` |
| 画面 | 入口一件、操作、競合、通信断からの照合 | Web adapterの試験、`tests/browser/<domain>.spec.ts` |
| 自然言語受入 | 凍結した目的・基準で、host状態から判定 | [自然言語UI受入](nl-acceptance.md) |

| 症状・code | 最初に確認する場所 | 対応 |
| --- | --- | --- |
| 会話にもランチャーにも出ない | `capability.bundle_skipped` ログ、`check` の結果、adapterの `availableInTransaction` | issueを直す。hostにadapterを登録する |
| 会話には出るがUIの入口が無い | `GET /api/toolchain-artifacts`、Web adapterの登録行 | `artifactRevisionId` とWeb adapterの `adapterRef` を揃える |
| `adapter_unavailable` | bindingの `adapterRef`、registry | adapterを登録する。未知backendへのfallbackは無い |
| `toolchain_command_invalid_arguments` | bindingの `inputSchemaRef` とモデルへの提示schema | 入力契約を揃える。制約を弱めて通さない |
| UI操作が `rejected`（HTTP 200） | `errorCode`（例 `revision_conflict`、domainの拒否） | 最新を読み直す。自動再送しない |
| 422 `invalid_input` | actionの `inputSchemaRef`・`inputAdapterRef` | field errorを画面の言葉で示す |
| 503 `artifact_unavailable`・`effect_mismatch` 等 | artifactの `adapterRef`・actionの `effect` と adapter操作の `effect` | 定義を揃える |
| 質問に答えても進まない | ログ（`bun run logs -- --level warn`、対象の runId で絞る）の回答の拒否コード（期限切れ・取消済み・古いrevision） | 期限切れ・取消済み・古いrevisionは新しい依頼として扱う |

ログは `bun run logs -- --level warn` から始め、runId・jobId・HTTPの `X-Request-Id` で絞る。通常ログへ会話本文・秘密・Provider生応答を保存しない。

完了報告には、bundleのrevision ID一覧、公開操作 → package → binding → adapter → domain → artifact の接続、変更ファイル、固定試験の結果、未実施のlive・実機器・自然言語受入を記し、「登録済み」「固定試験済み」「実LLM・自然言語受入済み」を区別する。

## 9. A 登録APIで追加する

既存の認証・Origin検査を使う。以下のJSONはAPIの本文またはCLIの入力ファイルであり、認証なしで呼べるという意味ではない。CLIはAPIを使う。製品DBへ直接書き込まない。

### A1 要件profileを登録する

変更する製品ファイルはない。次を `history-criteria.json` として用意する。これは例であり、本書の編集ではファイル作成・登録を実行しない。

```json
{
  "version": 1,
  "title": "履歴の決定事項",
  "scope": "保存済みの会話から決定事項を確認する依頼",
  "requirements": [{
    "id": "decision",
    "statement": "会話で決まった内容を示す",
    "required": true,
    "applicability": "決定事項を尋ねている場合",
    "allowNotApplicable": false,
    "valueSchema": { "type": "string" }
  }],
  "provenance": { "kind": "user" }
}
```

```sh
bun run cli -- requirements import history-criteria ./history-criteria.json new --json
bun run cli -- requirements show history-criteria --json
```

改訂はshowで取得した`stateToken`を`new`の代わりに渡す。APIでは `PUT /api/capabilities/requirements/history-criteria` に `{"expectedStateToken":null,"data":上記JSON}` を送る。更新時はnullを現行tokenへ置き換える。競合時は最新内容を読んで判断し、無条件に再送しない。

登録後は有効状態とrevisionを確認する。会話には短いrefが提示され、LLMがhistoryに適用するものを選ぶ。登録しただけで常時適用されるわけではなく、webへ渡してはいけない。上限・無効化・再有効化は[要件の登録と改訂](toolchain.md#要件の登録と改訂)を参照する。

### A2 dotsの担当packageを登録する

Web の dots 設定画面は削除したため、APIで保存する。dotsが有効で標準依存`tool:dots.coordinate@1`がseed済みの環境で `PUT /api/capabilities/dots-packages` へ次を送る。

```json
{
  "id": "dots.user.0123456789abcdef0123456789abcdef",
  "expectedToken": null,
  "title": "文書レビュー担当",
  "summary": "指定された文書の矛盾と不足を報告する",
  "profile": "依頼された文書をレビューし、指摘と根拠を報告します。",
  "skills": [{
    "title": "文書レビュー",
    "body": "対象文書と指定された参照資料を読み、問題箇所、影響、修正案を整理します。編集を依頼されていなければ変更しません。"
  }],
  "enabled": true
}
```

1. 新規IDは`dots.user.`＋小文字16進数32桁で生成する。例の固定IDを繰り返し使わない。
2. 応答の`revisionId`と`stateToken`を保存する。改訂時は同じIDと現行`stateToken`を`expectedToken`へ渡す。
3. `/api/dots/projects` で対象プロジェクトに返された担当版を指定して保存する。`capabilityRevisionId`の更新が必要で、packageの保存だけではプロジェクトの担当は切り替わらない。
4. `GET /api/capabilities/dots-packages`とプロジェクト設定で、版・有効状態・担当の接続を確認する。

profile・skill・packageの生成とrevision更新はAPIが行う。skillsは1〜4件、profileとSkill本文の合計には14,000 bytesの枠がある。新規Sessionや成果返却の実受入は別段階であり、登録成功を実行成功と扱わない。接続とプロジェクト設定は[dotsの設定手順](dots.md#設定して使う)を使う。

## 10. E DesignSystem・OpenUI・Artifactを追加する

UIが必要なツールチェーンの画面部品をこの手順で用意する。データドリブン形式では、部品をOpenUIへ登録した後の接続はbundleのartifact（variants・sourceBindings・actionBindings）とWeb adapterで行い、E4のホスト直書きは旧形式の画面だけに使う。表示を追加するだけなら新しい担当やbackendを作らない。

### E1 既存の部品で組めるか決める

| 状況 | 必要な変更 | 次の手順 |
| --- | --- | --- |
| 必要なviewがOpenUIへ登録済み | 表示JSONと、必要ならホストのsource接続 | E4・E5 |
| DesignSystemに部品はあるがOpenUIにはない | viewのschema、描画adapter、必要なsource・操作契約 | E3〜E5 |
| 既存部品の組合せでは必要な操作を満たせない | 再利用できるDesignSystem部品、Storybook、操作試験を追加 | E2〜E5 |

登録済みviewの正本は [viewRegistry](../packages/artifact-ui/src/contracts.ts)、DesignSystemの公開部品は [index.ts](../packages/design-system/src/index.ts)。既存viewの組合せには`layout`を使う。独自部品を作る場合は、既存部品で不足する操作を作業記録に一文で残す。例えば音楽プレイヤーは、音声の再生位置・シーク・前後10秒・曲送りを一体で扱うため、MusicPlayerとして追加した。

Canvas 描画を使う登録部品は、領域の変更時に CSS ピクセルで表示寸法と入力座標を扱い、描画面の画素数をデバイスピクセル比に合わせる。キー操作は部品にフォーカスがある間だけ受け付け、タッチやポインター操作も同じ座標系で扱う。画面を閉じたら描画ループ、イベント購読、確保した描画資源を解放する。ホストとの状態・操作の受け渡しには登録済みの source と action を使う。[Artifact の契約](openui-artifact.md#ホストとの契約)

### E2 必要なDesignSystemコンポーネントを作る

リポジトリルートからの変更先は次のとおり。`<Name>`だけを新しい部品名へ置き換える。

| 変更先 | 内容 |
| --- | --- |
| `packages/design-system/src/components/<Name>/<Name>.tsx` | props・イベントと描画。業務APIや認証を持たせない |
| 同ディレクトリの`<Name>.css` | 既存のデザイントークンで配色・余白・状態を表現 |
| 同ディレクトリの`index.ts` | コンポーネントとprops型を公開 |
| 同ディレクトリの`<Name>.stories.tsx` | 通常・処理中・失敗・無効状態など、その部品に必要な状態 |
| 同ディレクトリの`<Name>.test.tsx` | 利用者の操作とイベント、キーボード操作、必要な状態遷移 |
| `packages/design-system/src/index.ts` | パッケージの公開exportを追加 |

最小の登録形は、実装済みのGenerationStatusなら次になる。

```ts
// components/GenerationStatus/index.ts
export { GenerationStatus, type GenerationStatusProps } from "./GenerationStatus";
// src/index.ts に追加
export * from "./components/GenerationStatus";
```

```tsx
import { GenerationStatus } from "@eumenes/design-system";

<GenerationStatus status="running" title="生成しています" />
```

[GenerationStatusの実装](../packages/design-system/src/components/GenerationStatus/GenerationStatus.tsx)と[Storybook](../packages/design-system/src/components/GenerationStatus/GenerationStatus.stories.tsx)を最小の参照先とする。生成状況はpropsで渡し、取得できない進捗率を時間から作らない。取消・再試行などの業務操作はcallbackでホストへ返す。MusicPlayerの再生・シークのようなブラウザ内の部品動作は部品が扱う。

### E3 OpenUIへ登録する

DesignSystemからexportしただけでは、OpenUIのJSONから呼べない。次を接続する。

| 変更先 | 必要な内容 |
| --- | --- |
| `packages/artifact-ui/src/contracts.ts` | `viewRegistry`へ名前・label・strict schemaを追加。新しいデータや操作が必要なら`Resource`・`ArtifactEvent`も拡張 |
| `packages/artifact-ui/src/media-contracts.ts` | 音楽・生成状態のsource型。別用途は適切な契約ファイルに定義し`Resource`へ接続 |
| `packages/artifact-ui/src/media-components.tsx`または`components.tsx` | runtimeのsourceをDesignSystemのpropsへ変換する描画adapter。必要な操作だけdispatchする |
| `packages/artifact-ui/src/library.tsx` | `renderers`へviewと描画adapterを追加。SDKのleaf登録は`viewRegistry`から生成される |
| `packages/artifact-ui/src/compiler.ts` | view名とsourceのkindが違う場合、`checkSource`の対応を追加。存在しないsource・種類違いは拒否する |

最小のview登録例は、既存の`source`・`title`バリデータを使うGenerationStatusのエントリー。

```ts
// contracts.ts の viewRegistry 内
"generation-status": {
  name: "GenerationStatus",
  label: "生成の状態",
  schema: z.strictObject({ view: z.literal("generation-status"), source, title }),
},
// library.tsx の renderers 内（GenerationViewをimportする）
"generation-status": GenerationView,
```

このviewが読むsourceのkindは`generation`なので、`checkSource`にもその対応が必要。音楽プレイヤーとPlaylistはいずれも`music`を読む。描画adapterの完成例は[media-components.tsx](../packages/artifact-ui/src/media-components.tsx)。操作を増やす場合は、イベントを受けるホストの権限・revision・重複処理とreceiptまで実装する。ボタン表示だけで接続完了にしない。

### E4 JSONで組み合わせ、ホストへ接続する

登録済み部品を組み合わせる最小例。任意の楽曲IDをJSONへ埋め込むのではなく、ホストが公開したsource名を参照する。

```json
{
  "view": "layout",
  "direction": "grid",
  "title": "楽曲とプレイリスト",
  "children": [
    { "view": "generation-status", "source": "generation-example" },
    { "view": "music-player", "source": "music-example" },
    { "view": "playlist", "source": "music-example" }
  ]
}
```

`direction`は`stack`または`grid`。現在はleafを1〜12件配置でき、layoutの入れ子は非対応。定義全体は16 KiB以内。source名は小文字英字で始まる英小文字・数字・ハイフンの1〜64文字。任意のReact props、JavaScript、取得先URLを追加しても受理されない。

ホスト接続の最小例は、操作のない生成中表示なら次のとおり。

```tsx
import { ArtifactRenderer, type ArtifactRuntime } from "@eumenes/artifact-ui";
import "@eumenes/artifact-ui/styles";

const definition = JSON.stringify({ view: "generation-status", source: "job1" });
const runtime: ArtifactRuntime = {
  snapshot: {
    job1: { kind: "generation", revision: 1, status: "running", title: "生成しています" },
  },
  dispatch: async () => ({ status: "rejected", message: "この表示には操作がありません" }),
};
// ホストコンポーネント内で返す
<ArtifactRenderer definition={definition} runtime={runtime} />
```

これは固定状態の表示例。実際の生成経過は、認証済みAPIの状態からsnapshotを更新する。上の音楽合成例では、同じruntimeに`generation-example`（kind=`generation`）と`music-example`（kind=`music`）を用意する。音楽sourceの最小形は`{kind:"music", revision:1, currentId:"track1", tracks:[{id:"track1", title:"曲名", url:audioUrl}]}`。`audioUrl`はホストが許可済みの音声を取得して用意するHTTPSまたはBlob URLであり、表示JSONには保存しない。

| ホスト側の変更先・参照例 | 役割 |
| --- | --- |
| `web/src/domains/music/artifact-definition.ts` | 結果IDから表示JSONを作る既存例 |
| `web/src/domains/music/use-music-runtime.ts` | 認証済み一覧・音声取得、選曲、revision、取消と遅延応答の破棄、Blob解放の既存例 |
| `web/src/components/domains/music/MusicArtifact.tsx` | runtimeを共通ArtifactRendererへ渡すホスト。部品の見た目はここへ再実装しない |
| `web/src/domains/artifact/store/index.ts`と`web/src/App.tsx` | `{id, kind:"openui", title, definition}`のタブを開き、ホストへ接続する |

新しい用途のsourceは所有domainの公開APIから作り、他用途のmusic hookへ混ぜない。ホストに許可されたsourceだけを公開し、操作時にも権限・版を確認する。音声の取得取消と生成そのものの取消は別であり、後者はAPI接続がある場合だけ有効にする。

Artifactが保持する表示定義はJSONとし、専用の`kind`やReactコードを増やさない。ただし、現行のArtifactタブはインメモリーで、再読込み後のタブ復元は未実装。DBへのJSON保存・復元が要件なら別途範囲に含め、実装前に対応済みと書かない。

ホスト側で行うWebGL描画は `ArtifactRuntime.hostViews` から渡す。たとえば `model3d-viewer` は3DモデルのIDを受け取り、`ToolchainArtifactHost` が描画する。設定項目と字幕の見本は、`form-preview` で一つの設定欄にまとめられる。

LLMに表示の選択・構成を任せる場合は、公開済みview・source・入力schemaをSystemContextとツール契約へ提示する。UI登録だけで会話に新しいツールが公開されるわけではない。既存操作の結果を既定の画面で開く用途では、その返却経路を再利用する。

### E5 完了条件と記録

[UI検証手順](toolchain-extension-verification.md#uiを追加変更した場合)に従い、部品→JSONとホストの結合→画面の順で確認する。他の登録済みUIと組み合わせ、表示だけでなく今回必要な操作まで確認する。保存済み成果物で確認できる変更なら生成APIを再実行しない。

作業記録には、再利用した部品、新設が必要だった理由、登録view、sourceと操作の接続、JSON例、確認した状態・操作、失敗と未確認を残す。音楽UIの実績とfixtureの制約は[OpenUI移行の検証記録](../spec/verification/music-openui-2026-10-11/README.md)を参照する。

物体認識の登録例は `builtin/object-recognition.ts` と `builtin/object-recognition/SKILL-v2.md`。既存command経路で入力画面・保存結果・取消を扱い、`object-recognition-workspace`をアーティファクト領域内に表示する。APIと検証入口は[物体認識](object-recognition.md)を参照。

Excalidrawの登録例は `builtin/excalidraw.ts` と `builtin/excalidraw/SKILL.md`。queueのplan/open二段階で結果を採用し、OpenUIの`drawing-workspace`とEumenesの認証済みWeb入口へ返す。sceneの正本は上流、Eumenesは図IDと版の参照を保持する。接続・API・配備前提は[Excalidraw連携](excalidraw.md)を参照する。

## 付録 旧形式（固定runtime map）の保守

未移行のツールチェーン（Web検索・会話履歴・音楽・画像・Excalidraw・物体認識）は、`seeds/toolchains.json` の定義と `runtime-meta.ts` の固定runtimeで動く。新規追加は本文の§3〜§5を使い、ここは既存の旧形式を移行までの間に直す場合だけに使う。移行は[§6](#6-旧形式のツールチェーンを移行する)。

### 付録B 既存ツールを使うpackageを追加・改訂する

#### 変更箇所

以下のパスはリポジトリルートからの相対パス。

| 順序 | 変更先 | 追加・確認する内容 |
| --- | --- | --- |
| 1 | `api/domains/capabilities/builtin/<対象>.ts`とSkill本文 | profile・skill・packageのDefinition。公開済みの版は残す |
| 2 | `api/domains/capabilities/service/builtin-seed.ts` | 新しい定義配列ならimportし、対応backendが有効なとき登録する。既存配列へ追加する場合は追加配線不要 |
| 3 | `api/domains/capabilities/contracts/runtime-meta.ts` | 新package IDの予算・報告方式。既存IDの新revisionは同じ設定を引き継ぐ |
| 4 | `api/domains/agent-runtime/service/start-task.ts` | 新しい実行で起動する正確な`package:<id>@<revision>` |
| 5 | `api/domains/capabilities/seeds/toolchains.json` | 会話へ出す新経路なら[0章](#1-全体像)のツールチェーンを追加し、`packageRevisionId`で版を指す。会話の関数・方針は手で書かない |
| 6 | `api/domains/dialogue/service/delegate-conversation.ts` | 新しいruntime条件が必要な場合だけ`prepareRouting`の利用可否へ追加する。既存経路の版更新なら変更不要 |
| 7 | 所有domainのtest、`api/application/`の該当結合試験 | 登録、選択、起動したpackageの版、報告方式、会話への返却 |

登録順は依存が先、packageが最後。`dependencies`は依存閉包を作る一覧、`profileRevisionId`・`requiredSkillRevisionIds`・`toolRevisionIds`はその中で実際に使う役割指定なので、両方を揃える。profileとskillには空でないbody、toolにはschemaKeyが必要。packageにも入力に合うschemaKeyを指定する。

### 付録C 既存backendにツールを追加する

#### 変更箇所と順序

| 順序 | 変更先 | 内容 |
| --- | --- | --- |
| 1 | `api/domains/capabilities/contracts/index.ts` | 新しい引数ならZod schemaとvalidatorsのキーを追加。既存と同じなら再利用 |
| 2 | `api/domains/capabilities/builtin/<対象>.ts` | toolのDefinitionを追加し、利用packageの新revisionに依存とtoolRevisionIdsを追加 |
| 3 | `api/domains/capabilities/contracts/runtime-meta.ts` | toolsへ操作分類・URL範囲・保存本文の要否を登録 |
| 4 | 所有domainのadapter/service | tool IDを実際の公開操作へ変換し、入出力を共通契約へ合わせる |
| 5 | `api/application/toolchain/toolchain.ts`、必要なら`research-history-ports.ts` | 外部・保存本文・履歴の適切な実行先へ接続する |
| 6 | Bの起動先と試験 | 改訂packageを起動し、モデルへ提示されたツールを実行して結果を返す |

会話が既存の担当を選び、workerが新ツールを使うだけなら、会話のツールを増やす必要はない。Provider側のschemaも含め、提示する引数とホストが受理する引数を一致させる。Zodの独自refineがJSON Schemaで表現されない場合は、既存の契約変換とホスト検査の両方を確認する。

#### 最小例 URL本文を読むツールの登録接続

登録箇所を示すための例として`web.document`を使う。実際に既存`web.read`と同じ機能でよければ、別名を増やさず既存ツールを使う。

```ts
// builtin/web-research.ts: 利用packageより前に追加
builtins.push({
  kind: "tool", id: "web.document", revision: 1,
  title: "公開文書を読む", summary: "許可された公開URLの本文を取得する",
  aliases: [], tags: [], useWhen: [], avoidWhen: [], dependencies: [],
  backend: "web", schemaKey: "read",
});
```

```ts
// contracts/runtime-meta.ts の tools へ追加
"web.document": { operation: "read", urlScope: "request_or_observed" },
```

`web-research/adapters/toolchain.ts`の`webToolArguments`は現状`web.lookup`と`web.read`だけを許可する。この例を実装する場合は、許可するIDに`web.document`を加え、既存の`operation:"read", retention:"none"`へ接続する。取得、取消、保存本文、根拠検査は既存Web経路を使う。tool定義だけ追加してもこのadapterは呼べない。

利用packageは新revisionとして、`dependencies`と`toolRevisionIds`の両方へ`tool:web.document@1`を含める。既存`web.read`を置き換えるなら両方の参照を置き換え、Bの起動先も更新する。別の引数・別の外部操作を追加する場合は、その操作のschemaと所有domainの公開操作も先に実装する。

#### 実行分類を省略しない

| metadata | 現行の意味 | 省略・誤設定の影響 |
| --- | --- | --- |
| toolの`operation:"search"` | 検索予算として計上 | 未登録は検索として計上されず、期待した上限にならない |
| `operation:"read"`と`urlScope` | 外部読取と、依頼・観測URLへの制限 | URL制限を設定しないとこの制限が働かず、ツール別上限も変わる |
| `operation:"saved_read"`、`requiresSavedBody:true` | 保存本文をlocal経路で読む | 未設定では外部adapterへ進み得る |
| `operation:"history"`、必要なら`cursorPaging:true` | 履歴のlocal処理とcursor制御 | 新しいローカル機能を便宜上history扱いにしない |
| packageの`report:"search"` | V2報告を直接返し、要件抽出・意味検証をしない | 未登録は要件付き報告の経路になる |
| packageの`budget:"quick"` | 検索1・本文1・モデル5回の枠 | 名前にquickを含めても自動では適用されない |

metadataはrevision本文に保存されず、ID単位で全revisionへ適用される。既存IDのmetadata変更は、そのIDの旧版にも影響する。報告や権限の意味を変える場合は、revision更新だけでは隔離できない点を計画に記す。

### 付録D backend・実行担当・更新操作を追加する

これは定義だけの登録ではなく、共通機構に新しい実行先を接続する作業。次の三つを区別する。

| 種類 | 主な変更先 | 最小の接続単位 |
| --- | --- | --- |
| 別サービスから資料を取得 | 所有domain、`api/application/toolchain/toolchain.ts`、capabilitiesのseed/backend有効集合 | 受付・キュー実行・取得結果・取消・根拠の所有者/版検査 |
| 同じツール群を別モデルで実行 | `api/domains/inference/contracts/index.ts`、同service/adapter、agent-runtimeのstart-task/step-handler、会話の公開条件 | engineの保存・capture・execute・receipt採用・stream/非stream・取消 |
| データを書き換える操作 | 所有domainの公開操作、tool-runtimeのActionAdapter/ActionEnvelope、agent-runtime、会話と結果返却 | 現在の人間の依頼による権限・冪等性・transaction・操作receipt・失効 |

`backend:"archive"`を書くだけで外部adapterは追加されない。`engine`も現状は任意のモデル名を登録する欄ではなく、追加の契約が必要。`local_action`とActionEnvelopeも現在はtimer専用なので、更新操作をreadやhistoryに見せかけない。

#### 最小例 新しい資料取得backendの定義と接続

`archive.read`が公開URLの文書を別サービスから読む想定。引数は既存の`read`、package入力は`research`を再利用できる場合の例である。実装する外部サービスの仕様・接続設定・結果形式は別途必要で、以下だけでは稼働しない。

```ts
// builtin/archive.ts の定義例。Definitionは ../contracts からimport。
const base = { revision: 1, aliases: [], tags: [], useWhen: [], avoidWhen: [], dependencies: [] };
export const archiveBuiltins: Definition[] = [
  { ...base, kind: "profile", id: "archive.reader", title: "文書担当",
    summary: "文書の情報を返す", body: "依頼された文書から要点と出典を返します。" },
  { ...base, kind: "skill", id: "archive.read", title: "文書参照",
    summary: "許可URLを読む", body: "指定URLを読み、回答に必要な情報と不足を報告します。" },
  { ...base, kind: "tool", id: "archive.read", title: "文書取得",
    summary: "許可された公開URLの文書を取得", backend: "archive", schemaKey: "read" },
  { ...base, kind: "package", id: "archive.read", title: "文書の確認",
    summary: "指定文書から答える", backend: "archive", schemaKey: "research",
    dependencies: ["profile:archive.reader@1", "skill:archive.read@1", "tool:archive.read@1"],
    profileRevisionId: "profile:archive.reader@1",
    requiredSkillRevisionIds: ["skill:archive.read@1"],
    toolRevisionIds: ["tool:archive.read@1"] },
];
```

1. `builtin-seed.ts`で配列をimportし、`backends.has("archive")`のとき依存順に登録する。`api/application/toolchain/toolchain.ts`の有効backend集合へ、サービスが利用可能な場合だけarchiveを追加する。
2. `runtime-meta.ts`のtoolsへ `"archive.read": {operation:"read",urlScope:"request_or_observed"}`、packagesへ `"archive.read": {budget:"quick",report:"search"}` を追加する。この予算とV2報告が用途に合う場合に限る。
3. 所有domainで以下のToolAdapter契約を実装し、application層で既存adapterと接続する。ネットワーク実行はtransaction内に置かず、キューの実行段階へ渡す。
4. `get`と`cancelInTransaction`はtool IDを受け取らないため、受付時のoperationIdから同じbackendへ戻せるようにする。開始だけを新サービスへ向け、完了照会や取消をWebへ流さない。再起動後の照合も所有domainの保存情報を使う。
5. Bの併存例と同じように、会話の明示操作から`package:archive.read@1`へ接続する。外部URLは依頼で許可された範囲を渡す。資料の意味による担当選択はLLMに任せる。

| ToolAdapterの入口 | 実装する戻り値・役割 |
| --- | --- |
| `startInTransaction(db, request)` | `{operationId, jobId}`。requestId、owner、deadline、parentJobIdを引き継ぐ |
| `get(operationId)` | pending、succeeded、partial、failed、cancelled等の状態と共通ToolResult |
| `cancelInTransaction(db, operationId)` | 所有domainの取消公開操作を呼び、取消対象job IDの配列を返す |
| `prepareSourcesInTransaction` | 取得資料をモデルへ提示できるSourceへ変換。viewId・正確な本文・版・取得時点を保持 |
| `validateEvidenceInTransaction` | 採用時に所有者、版、期限、失効を検査 |
| `releaseTask` / `releaseRoot` | 担当の一時参照・保存本文を解放 |

契約の正本は[ToolAdapterとToolResult](../api/domains/tool-runtime/contracts/index.ts)。現在の`research-history-ports.ts`はWeb保存本文と履歴を扱うため、新backendの資料を無条件に渡さない。受け取る資料に応じた変換と検査をapplication層で接続する。新backend固有のデータを、架空の履歴参照や既存Webの所有者参照に置き換えない。

更新操作の参照実装は[timer-adapter](../api/application/timers/timer-adapter.ts)と`api/application/toolchain/toolchain.ts`の`createTimerAdapter`。サービス仕様の違う新担当に、そのまま流用して完成と扱わない。接続設定・認証・取消・receiptを満たす最小範囲を実装する。

### 付録R revision更新と起動時登録

登録の正本は[registerRevision](../api/domains/capabilities/service/registry.ts)。同じ`kind:id@revision`で内容が変わると`capability_revision_conflict`になる。

1. 変更した定義を新revisionとして追加する。置き換えた版はコードから外す。既存DBの行は履歴として registry が保持するが、外した版へは rollback しない（その版の入力検証・実行の対応がコードにない）。残す版の定義・Skill本文は1文字も変えない。
2. Skillをファイルから読む場合は版別ファイルを使い、残す版が別の本文を読むように変更しない。
3. 依存先が変わったpackageも新revisionにし、`dependencies`と各役割のrevision参照を揃える。
4. schema変更はschemaHashにも影響する。同じschemaKeyが旧tool/packageにも使われている場合、そのvalidatorsを上書きすると旧定義まで変わる。旧schemaを残し、新schemaKey・新tool/package版を使う必要があるか確認する。
5. 定義は依存順、同じIDの版は旧→新の順でseedする。旧版を保全する処理はseedにない。
6. 新しい実行が選ぶ版を更新する。会話起動はstart-task、dotsはプロジェクト設定。実行中の固定参照を手動で書き換えない。
7. backendを通常の起動経路で起動しseedする。API/CLIの一覧で登録を確認する。任意のpackageを追加する汎用PUT APIや、一覧だけで会話の起動先を更新する機能はない。

新規DBへの登録だけでなく、旧版をseed済みの隔離DBへ新版を追加するケースも用意する。既存DBを削除して競合を隠さない。有効な現行版・旧版の読取り・二度目のseedの冪等性を確認する。

### 会話の外部情報検索

公開情報の調査メモは `web.note` が Codex のライブ検索で作り、保存します。 [会話からの外部情報検索](web-research.md)

## 専門担当（session 型）の共通の振る舞い

[設計](../spec/.archived/dedicated-agents-shared-memory-and-3d-agent-2026-12-09.md)。bundle の profile・SKILL に書かずに host が全担当へ与えるもの:

| 項目 | 内容 |
| --- | --- |
| 人格 | 会話エージェントと同じ設定の `## Role`・`## Speaking` を system に入れる。profile は「あなたは〇〇の専門担当です」ではなく、「今は〇〇の作業をしている」という作業の説明として書く |
| 読む道具 | `read_memory`・`read_history`（会話エージェントと同じ検索と除外）。読んだ出所は採用時に検査する |
| 1発言だけ渡す | 出力の `pass`。記憶への記録・訂正・忘却を求める発言と、`screenBound` の担当では作業に関係ない発言を会話エージェントへ渡す |
| 提案の規則 | 依頼された箇所だけを変え、改善は一回の返答で一つまで提案し、同意の後に変える |

adapter の `session` に任意で足せるもの:

| 項目 | 内容 |
| --- | --- |
| `reportInTransaction(tx, workRef)` | `## State` の担当の作業の行の末尾に付ける1行（200字まで・推論しない）。作業中・保留中は毎回、終了は work を終える前に読む |
| 結果の記憶 | 利用者が保存した成果を、toolchain host の `apps.recordObservedResult` で記憶に1項目として残す（記録元を `server-services.ts` の observed sources に登録する） |
| `screenFactsInTransaction(tx, screen)` | `ScreenReport` の `focus`（画面で選択中の要素の識別子）・`conversationId`・`workRef` を自分の状態と照合できたときだけ事実の行を返す。送信時の画面の事実は担当の入力にも入る |

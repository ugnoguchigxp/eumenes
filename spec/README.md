# spec 索引

着手する実装は [今すぐやる](now.md) で管理します。旧計画と受入の参照先は [旧残件目録](.archived/README.md)、2026年12月9日時点の判定は [実装 Todo の再評価](../reports/spec-implementation-todo-review-2026-12-09.md) にあります。

計画書・設計書・検証記録の一覧です。実装済み・終了した調査と、今後実施しない旧案は [`.archived/`](.archived/) に保管します。

確認用・設計用の画像（スクリーンショット、画像生成した画面案など）はリポジトリに置かず、git 管理外の `verification-reports/images/<記録名>/` に出します。`verification/`・`design/`・`assets/`・`.archived/design/` にあった画像は2026-12-18に履歴ごと削除しました。文書中の画像名はそのとき確認した場面や画面案の名前として残っています。画面案の生成に使った指示文（`*.prompt.txt`）は残しています。試験が入力として読む2枚（`verification/object-recognition-live-2026-10-13/bus.jpg`、`verification/docling-desk-2026-10-25/inputs/acceptance-scan.png`）は残しています。

2026-12-23　**計画・未実装**　[会話背景「飛行」に火山地帯を足す：検討と設計](avatar-flight-volcano-2026-12-23.md)　既存の火山の形に、溶岩の川・噴煙・噴泉・火山の地表を足し、ビジョン Flame の流体の計算を火口の炎にだけ使う。Flame を使える範囲の比較、火口の不具合、進路、変える所、5段の順と合格の線、試作の描画時間、残る粗を記載。

2026-12-23　**実装済み**　[Vite をやめ、画面のビルドと開発サーバーを Bun だけにする](remove-vite-2026-12-23.md)　本番ビルド・部品パッケージ・開発サーバー・ブラウザ試験の4か所を `Bun.build` と `Bun.serve` に替える。Bun だけでは出力されない素材と Worker の扱い、変えない動作と変わる動作、試作で測った値、5段の順と合格の線、判断1点を記載。

2026-12-23　**実装済み・消音 Chromium で検証済み**（実機器は未確認）　[背景テーマの切り替えを速くする](avatar-theme-switching-2026-12-23.md)　選んだ瞬間に切り替えて保存は後ろで行い、計算した山と砂丘をブラウザに取っておき、木の用意を Web Worker に移す。遅くなった原因2つ、取り置きの決まりと容量、テーマごとの表示までの時間の前後比較、残ることを記載。

2026-12-23　**実装済み・消音 Chromium で検証済み**（実機器は未確認）　[全樹種の実寸の葉と、近くで立体になる小枝](avatar-tree-leaves-2026-12-23.md)　桜以外の葉も実物の大きさにし、12 m より近い枝を葉1枚ずつ立体へ入れ替える。樹種ごとの葉の大きさと枚数、葉の輪郭の表、針葉の束、遠目と影の濃さの保ち方、枝が画面で近くへ来る割合、メモリーと時間、コマ数・GPU時間の前後比較、残ることを記載。

2026-12-23　**実装済み・消音 Chromium で検証済み**（実機器は未確認）　[散歩の桜並木と、近くで立体になる小枝](avatar-walk-cherry-avenue-2026-12-23.md)　道の両側に桜を植えた区間の決まり（場所・間隔・植えない所）、下枝を払った桜の型、8 m より近い枝を札から立体の花と葉へ1輪ずつ入れ替える3段の形と上限、花びらを透ける光、フルHDのコマ数とGPU時間の実測、設計から変えた点を記載。

2026-12-23　**実装済み**　[木へ近づいたときの描き方](avatar-tree-closeup-2026-12-23.md)　枝葉が伸びて埋まる動きをやめ、葉の2枚目の面を溶かし、細い枝を太らせて出す。桜の花の絵を実寸の花の小枝から描き、24 mより遠くは前の濃さを保つ。原因3つ、文献の比較、距離ごとの構成、絵の変化・フルHDのコマ数・GPU時間の実測、設計から変えた点を記載。

2026-12-23　**実装済み・消音 Chromium で検証済み**（実機器は未確認）　[AIメイドさんの私服](avatar-maid-outfits-2026-12-23.md)・[使い方](../docs/avatar.md#アバターの表示調整)　ニットとダッフルコートの2着。`maid.glb` は変えず、服だけの GLB を骨の名前で重ねる。服の GLB の決まり、裾の動きの作り方、確認した範囲を記載。

2026-12-23　**実装済み・消音 Chromium で検証済み**（実機器は未確認）　[会話背景の「ビジョン」：人物と背景をまとめて描き替える](avatar-vision-2026-12-23.md)　通常・ワイヤーフレーム・Code・Flame・ドット絵・ボクセルの6択。奥行きから面の位置と向きを求め、最終段で一度に描き替える。テーマごとにできる範囲、文献の比較、試作の描画時間と残る粗、設定の形、合格条件と実装後の測定を記載。

2026-12-23　**実装済み**（固定試験・消音 Chromium・本番ビルドで確認。リポジトリは分けていない）　[背景テーマを、分離できる1つのパッケージにする](avatar-backdrops-package-2026-12-23.md)・[パッケージの説明](../packages/backdrops/README.md)　部品17種・テーマ7つ・その試験と見本を `packages/backdrops` に移し、Eumenes からは公開した入口だけを読む形にした。前後の場所の対応、切ったつながり、守る仕組み、リポジトリを分ける前に残ることを記載。

2026-12-23　**計画・未実装**　[背景テーマの部品を、1つずつ選んで使える形に直す実装計画](avatar-parts-reuse-2026-12-22.md)　光・空・影の用意を1つの関数にし、陸の光と空の描画を分け、庭木と遠い木の札を木の部品で受け持ち、後始末をそろえて試験する。見た目は変えない。6段の順番、合格の線、メモリー上の試作で測った結果を記載。

2026-12-23　**実装・検証記録あり**　[会話で受けた開発目標を調査・設計の担当につなぐ実装計画](project-development-goal-delegation-2026-12-23.md)　通常の会話から、案件の事前調査・差分評価・設計を役割別に委任し、選択した担当の計画作成と元の会話での進捗照会につなぐ。[実装と検証](verification/project-development-goal-delegation-2026-12-23.md)

2026-12-23　**第一段階を実装・隔離受入**　[開発依頼の事前調査・設計と完遂管理　第一段階の実装計画](project-development-preparation-2026-12-22.md)　Eumenes が原典と評価差分を揃え、選択した担当が同じセッションで計画、了承後の実装、検証、修正を進める。[実装と受入の記録](verification/project-development-preparation-2026-12-22/implementation.md)に稼働条件と未確認範囲を記載。

2026-12-22　実装済み（固定試験・開発環境反映まで）　[登録目標を達成まで継続して思考・リサーチし続ける設計と、音声再生張り付き対策](goal-autonomy-continuous-progress-2026-12-22.md)　登録目標の90秒期限切れ・見積り欠落による恒久停止を解消し、進展がある限り思考と調査を継続する方針（停滞4回で歯止め、読取り調査別枠10件/日、`claude-code:edit` 費用制限なし）と、音声再生の90秒無通信タイムアウトによる Agenda 張り付き防止を実装。

2026-12-22　実装済み（固定試験・消音 Chromium の撮影と計測まで。開発環境の画面は未確認）　[錆・腐食・フジツボのシェーダー](avatar-corrosion-2026-12-22.md)・[使い方](../docs/avatar-parts.md#錆と付着)　沈没船などの鉄に、錆・塗装の剥がれ・錆ダレ・貫通穴・フジツボ・藻・喫水線・緑青を1つずつ入切して重ねる部品。画像も UV も使わない。海中探索の沈没船の鋼に使用。方式の選択、確認した場面、機能別の負荷、制限を記載。

2026-12-22　**段1〜3（時刻・天候・雨雪、岩、建物）と、草と花・砂丘・魚群・宇宙船・道の部品を実装**（固定試験・消音 Chromium の撮影まで。海中の岩の置き換え、テーマの形の統一、別プロジェクト化は未着手で、上の実装計画にも入れない）　[会話背景の部品化と、その後の別プロジェクト化](avatar-scenery-parts-2026-12-22.md)・[使い方](../docs/avatar-parts.md)　背景テーマを別リポジトリの1つのパッケージにする前に、Eumenes の中で部品化を終える。時刻・天候・雨雪を `train/` から出し、岩の部品を新しく作り、車窓の建物の生成を線路から切り離して向きを持たせる。草と花・砂丘・魚群・宇宙船は、利用者の指示で見た目を変えずにテーマから出した（ヤシの木は飛行に残す）。道は、散歩の車道と歩道に石畳と土の細道を加えた。部品の決まり、着手時の違反の表、岩の種類の数値と作り方、5段の順番と合格条件、別プロジェクト化を始める条件を記載。

2026-12-22　**光と水・視点・灯り・人物・行程・海底の山・魚群・泡・海面を実装**（固定試験・消音 Chromium の撮影まで。サンゴ・海藻・海底は「海底の生き物と岩」、生き物13種類の体と動きは「Blender の素材で描く」で実装。出会いで艇の速さを落とすことは未実装）　[会話背景「海中探索」の作り直し](avatar-undersea-rebuild-2026-12-22.md)　テーマは消さず、行程・出会いの予定・見どころ・設定を残し、描く側（水の光、光の網と筋、影、魚群、13種類の生き物の体と泳ぎ、サンゴ・海藻・海底）を書き直す。視点は飛行と同じ前向きの一人称で、画面いっぱいの海の中を進む。艇の灯り5つで近くの物の形と色を明るく見せ、人物はこのテーマの間だけホログラムにする。フルHDで毎秒24回が条件。文献と ABZÛ の講演の比較、試作の測定、5段階の順番と合格条件、実装した段の結果を記載。

2026-12-22　実装済み（固定試験・消音 Chromium の撮影と計測まで。フレーム時間の p90 の合否と実機器は未確認）　[会話背景「海中探索」の海底の生き物と岩](avatar-undersea-life-2026-12-22.md)　サンゴ・海藻・フジツボ・海綿の群れを深さごとに置き、岩と石は平面で切った多面体と、崩れた岩の山を1つの形として、頂点を最小にして作る。部品の表、置き方、三角形の予算、合格の線、岩の測定結果を収録。

2026-12-23　**実装済み（ネオン街・夜市・大通り・裏通り・岸壁と暗い通路。散歩の地形「サイバーパンク」で選べる）**。運河の分岐・交通結節・目印は計画、人と車は作らない　[散歩の地形「サイバーパンク」](avatar-walk-cyberpunk-2026-12-23.md)　参考画像6枚の街を、道なりに番号から作り続ける。道と地区の連なり、壁の割り付け、読めない記号の看板、道沿いの光の帯による灯りと映り込み、時刻・季節・天候ごとの見え方、今ある部品の使い方、Blender の部品21点、Full HD・24 fps の予算と実測、210 km の生成の検査、実装の4段と合格条件、レビューで直したことを記載。

2026-12-23　**実装済み（散歩の地形「スチームパンク」で選べる。固定試験・消音 Chromium の試験と撮影まで）**。実機器とアバター込みの時間は未確認　[散歩の地形「スチームパンク」](avatar-walk-steampunk-2026-12-23.md)・[使い方](../docs/avatar-parts.md#石造りの古い町)　少しだけ時代の分からないヨーロッパの町を、道なりに番号から作り続ける。1900年の形の中に、説明のつかない所を目に見える形で1つだけ残す規則、パリの規則による道幅と高さ、箱と筒を輪郭の表で丸屋根や街灯に変える方法、青緑の空気、点の灯りと石の凹凸と接する所の影（墨の線はやめた）、巨大都市と共通に使う所、5つの通り、試作の測定、実装の記録（設計から変えたこと、測った値、レビューで直したこと、まだの物）、出典を記載。

2026-12-23　**最初の組は実装済み（固定試験・消音 Chromium の試験と撮影まで）、2組目・3組目は計画**。空いた機械での描画時間と実機器は未確認　[散歩の地形「スチームパンク」：見どころと仕掛け](avatar-walk-steampunk-sights-2026-12-23.md)　「若干退屈気味」への設計。大きな物の数は足りていて、足りないのは形の種類・出る順番・出来事だという数え上げ、通りの1回ごとに形を替える「装い」、珍しい物の頻度、案の一覧と実在した元の物、試作の結果、最初に作る組（門と橋の形違い・ガスタンク・吊り軌道と荷船・いっせいの動き・大きな輪）、合格の条件、実装の記録を記載。

2026-12-23　**段1〜段3は実装済み・段4は未着手**　[散歩の地形「宇宙ステーション」](avatar-walk-space-station-2026-12-23.md)　1周 5 km の回る輪の内側を歩き、床が前方でせり上がる3つ目の町。96 m ごとに入れ替わる 52エリア、商店街・工場・養殖の水槽・空気の森などの12区画、回転の中心に置く港とエレベーター、頂点だけを曲げる方法、隔壁で見える距離を 234 m に止める決まり、試作の結果と測定の限界、作る順番、出典を記載。

2026-12-23　実装済み（固定試験・消音 Chromium の撮影まで。実機器の見え方は未確認）　[会話背景の空を通る鳥](avatar-birds-2026-12-23.md)・[使い方](../docs/avatar-parts.md#鳥)　車窓・散歩・飛行に、Blender で作った5種の鳥をときどき遠くへ通す。近づかない通り道の決め方、速い飛行での見せ方、土地ごとの種類、確認した場面と測定を記載。

2026-12-23　**実装済み**（固定試験と消音 Chromium で確認。実機器は未確認）　[会話背景「海中探索」の生き物を Blender の素材で描く](avatar-undersea-animals-2026-12-23.md)　海の生き物を、形・色・骨・動きを持つ GLB に替える。骨の動きを小さな絵へ書き写し、1種類を1回で描く方法、読み込みと検査、クジラを大きく見せる通り道、素材の条件、過去の設計の改めた所、実装の記録（替えた物、変えた所、画面での大きさ、フレーム時間）を収録。

2026-12-22　実装済み（固定試験・消音 Chromium の撮影と計測まで）　[散歩の道草：見た目の改修](avatar-walk-grass-quality-2026-12-22.md)・[使い方](../docs/avatar.md#散歩)　株の根元の直線と「うろこ」をなくし、株のあいだに寝た葉の絵を敷き、穂と花を描き直した。1コマの描画時間は改修前より 0.4〜0.8 ms 短い。目標の90点には届かず、伏せた採点は見た目90点満点で平均67点（改修前44〜52点）。設計からの違い、測定、残る粗を記載。
2026-12-22　実装済み（固定試験・消音 Chromium の撮影と計測まで）　[散歩の道草：描く範囲と季節の描き分け](avatar-walk-grass-range-seasons-2026-12-22.md)・[使い方](../docs/avatar.md#散歩)　近くの草は同じ絵のまま、株を描く距離を背丈に応じて最長45 mにし、その先は地面だけで単純に描く。刈り株へは1株ずつ替わり、雪のある所には草を描かない。株の数は季節で変えない。文献の比較、前後の測定、利用者の決定を記載。

2026-12-22　実装済み（固定試験・消音 Chromium まで）　[会話背景「宇宙旅行」の全面改修](avatar-space-overhaul-2026-12-22.md)・[使い方](../docs/avatar.md#宇宙旅行)　惑星を画面上の円で並べる作りをやめ、1つのカメラと3Dの配置、恒星の実際の位置からの光で描き直す。星とガス、ガスの星、トンネル、構図、施設の材質を作り直し、操縦席と投影台をつなぐ自分の船を足す。フルHDで毎秒24回が条件。評価の数値、試作の結果、7段階の順番と合格条件、利用者の決定3点を記載。

2026-12-22　実装済み（固定試験・消音 Chromium の撮影まで）　[会話背景の空の共通部品](avatar-shared-sky-2026-12-22.md)・[使い方](../docs/avatar.md#車窓)　空の青・夕焼け・薄明・月・星を1つの計算（レイリー散乱、ちり、オゾン、多重散乱）にまとめ、車窓・散歩・飛行・海中探索の水面・AI研究室の窓で使う。場所の違いは空気の数値だけで出し、砂漠の巻雲をなくした。月は暦どおりに満ち欠けし、満月の夜でも星空が見える。星の作り方は宇宙旅行とも共通。文献の比較、試作と実装の結果、設計から変えた点を記載。開発環境の画面と実機器は未確認。

2026-12-22　実装済み（固定試験・消音 Chromium の撮影とGPU時間まで）　[会話背景の木を「育てて作る」共通部品](avatar-tree-growth-2026-12-22.md)・[使い方](../docs/avatar.md#散歩)　芽が空間を奪い合う成長で骨格を作り、樹種は数値だけで分ける。葉は1枚ずつ色づいて落ち、小枝が残る。落葉する針葉樹のカラマツを追加。散歩と車窓で使う。文献の比較、樹種の数値、前後の描画時間を記載。同じ日の[樹形と描き方の刷新](avatar-tree-refinement-2026-12-22.md)で枝分かれ・葉・樹皮・遠い木の札を替え、竹は外した。それより前の木の設計は[保管済み](.archived/avatar-trees-2026-12-20.md)。

2026-12-22　実装済み（固定試験・消音 Chromium の撮影とGPU時間まで）　[会話背景の水の共通部品（海・池・フィヨルド）](avatar-waters-2026-12-22.md)・[使い方](../docs/avatar.md#飛行)　飛行の海の波・泡・水面の光を `waters/` に移し、数値の表だけでどの水にもなるようにした。砂漠のオアシスの池と、雲海の下に見える湖を、波が小さく泡のない同じ水で描く。海の見え方は変えていない。氷河のフィヨルドと、車窓の海（波・白波・寄せ波）と川（空と雲が映る）も同じ水にした。散歩の海は従来のまま。開発環境の画面と実機器は未確認。

2026-12-22　実装済み（固定試験・消音 Chromium の撮影とGPU時間まで）　[会話背景の雲の共通部品](avatar-shared-clouds-2026-12-22.md)・[使い方](../docs/avatar.md#車窓)　飛行の体積の雲を `clouds/` に移し、車窓と散歩の空も同じ雲で描く。天候ごとに雲の量・厚み・高さが滑らかに変わる。AI研究室の窓は従来の雲のまま。開発環境の画面と実機器は未確認。

2026-12-22　実装済み（固定試験・消音 Chromium の撮影とGPU時間まで）　[会話背景「飛行」の砂漠を作り直す](avatar-desert-2026-12-22.md)・[使い方](../docs/avatar.md#飛行)　砂丘を波の式から、風を横切る砂のうねりを計算で作った砂の海へ替えた。風と太陽の向きを固定して風下側だけを濃い陰にし、風紋の一帯、まばらな岩肌、極稀なオアシスがある。文献の比較、試作、利用者の写真に合わせた作り直し、確認の結果を記載。

2026-12-22　実装済み（固定試験・消音 Chromium の撮影とGPU時間まで）　[会話背景の山を共通部品にし、各テーマに適用した計画と記録](avatar-mountains-shared-plan-2026-12-22.md)・[使い方](../docs/avatar.md#車窓)　隆起と流水侵食で作った山を、置き方だけを変えて飛行の雲海・氷河、砂漠の岩、散歩の遠い山、車窓の山と島、車窓・散歩・AI研究室の空の山並みに使う。前後の測定、途中で外れた案、残っていることを記載。開発環境の画面は未確認。

2026-12-22　実装済み・飛行は合格　[会話背景の山の作り方](avatar-mountains-2026-12-22.md)　ノイズの足し算をやめ、隆起と流水侵食で作った山塊を並べる方式の設計。文献の比較、試作の結果、氷河の氷を記載。共通の部品と各テーマへの適用は上の記録。

2026-12-22　実装済み（固定試験・消音 Chromium の撮影とGPU時間まで）　[会話背景のテーマ「飛行」](avatar-flight-theme-2026-12-22.md)・[使い方](../docs/avatar.md#飛行)　一人称で雲海・海・砂漠・氷河の上を奥へ飛び続けるテーマ。進む向きが左右にゆるく変わり、高い所の手前で上る。雲は体積として光を計算し、雲海では雲へ潜る。砂漠は途切れない砂の海、氷河に峰の映るフィヨルド。右脇のパネルで時刻と飛ぶ所（おまかせあり）を選ぶ。天候と季節はない。three.js なしの WebGL2 で、描く画素はフルHDまで。開発環境の画面と実機器は未確認。

2026-12-21　実装済み　[宇宙旅行の操縦席と、話し相手のホログラム](avatar-space-cockpit-2026-12-20.md)・[使い方](../docs/avatar.md#宇宙旅行)　AIメイドさんで宇宙旅行を選ぶと、会話は投影台の上のホログラムが担当し、操舵席のメイドさんは会話に反応せず計器・舵・ジャンプのレバーを操作する。初案の切替は、利用者の決定で採用していない。視点と置き方、甲板は「宇宙旅行」の全面改修で置き換えた。

2026-12-20　実装済み（固定試験・消音 Chromium の撮影まで）　[会話背景のGPU負荷とフレームレート](avatar-backdrop-frame-rate-2026-12-20.md)　人物・背景テーマ・光のリボンを同じフレームで毎秒24回描く。AI研究室は部屋で隠れる画素の空・街・雨雪を省き、散歩・車窓・海中は画面のMSAAをやめた。

2026-12-20　実装済み　[AI研究室でのメイドさんの作業と移動](avatar-ai-lab-maid-2026-12-20.md)　ロボットアームとの測定、ホログラムの点検、会話に合わせた歩み寄りと作業再開。

2026-12-20　第4稿に合意・実装済み　[結論に近づける間は、次の検討にすぐ進む](agency-thinking-progress-2026-12-20.md)　進展が続く限り回数を区切らず、反復で止める。[検証結果](verification/agency-thinking-progress-2026-12-20.md)と[11例の比較計画](agency-thinking-progress-evaluation-2026-12-20.md)。実モデルの全例比較は未完了。

2026-12-20　実装・検証中（導入保留）　[案件の相談を取り違えず、提示された計画を一度だけ実行に移す](project-conversation-reliability-2026-12-20.md)　カンバンの31発言で起きた12件のエラーと応答後の誤りに対応。[実装範囲、固定試験と実モデルの予備試験](verification/project-conversation-2026-12-20/reliability.md)を記録。

2026-12-20　[プロジェクト専用の SQLite とシングルライター](project-storage-2026-12-20.md)　全案件の記録、担当の実行、作業先の排他を一つの専用DBに分離する。移行、取引の復旧、バックアップの手順を記載。

2026-12-20　第7稿・第3版を登録・[検証記録](verification/project-conversation-2026-12-20/README.md)　[会話エージェントとプロジェクトを一手ずつ進める実装計画](project-conversation-2026-12-20.md)　目的と計画のずれを見つけ、優先順位を相談し、選んだ一手を実行して結果から方針を見直す。7工程と20項目の合格条件、[相談12組・操作4組の会話例と評価手順](project-conversation-evaluation-2026-12-20.md)を収録。

2026-12-20　実装済み（開発環境・配布用ビルドで確認）　[AI研究室の背景素材を軽量化する](avatar-ai-lab-assets-2026-12-20.md)　昼夜の室内画像と街・投影・可動アームのGLBを合わせて約575 KBに削減した。

2026-12-20　実装済み（固定試験・消音Chromiumで確認）　[アーティファクトを開いた後、最初の送信直前に画面を撮る](artifact-capture-for-dialogue-2026-12-20.md)　Webのすべてのアーティファクトを対象に、最初の文字送信・通常音声確定の直前に表示中の本文を静止WebPで撮り、会話LLMに添付する。

2026-12-23　[会話の休止中に長期記憶を整理する](memory-background-review-proposal-2026-12-20.md)　第1段階は通常のサーバーの Steward、会話入力と記憶検索に接続。[稼働環境の検証](verification/memory-review-production-2026-12-23/README.md)、[隔離DBの検証](verification/memory-review-2026-12-20/README.md)、[実機の境界条件](verification/memory-review-boundaries-2026-12-20/README.md)、[回答比較](verification/memory-answer-comparison-2026-12-20/README.md)。重要度と可逆的な自然忘却は計画。

2026-12-20　実装済み（固定試験・消音 Chromium の撮影まで）　[散歩でアバターと一緒に歩く](avatar-walk-companion-2026-12-20.md)・[使い方](../docs/avatar.md#アバターと一緒に歩く)　「モデルと歩く」で3Dアバターが歩道に沿って体を向け、道に合わせて振り返る肩を選ぶ。AIメイドさんの歩き・走りと衣装や髪の揺れはGLBに収録。

2026-12-20　実装済み（固定試験・消音 Chromium の撮影まで）　[会話背景のテーマ「散歩」](avatar-walk-theme-2026-12-20.md)・[使い方](../docs/avatar.md#散歩)　人のいない舗装道路を一人称で前へ歩き続けるテーマ。海岸・丘・森・平地・山岳・高原の地域が手続き生成で続き、カーブが多く直線はまれ、登りはヘアピンのつづら折り。歩道・側溝（蓋あり・なし）・3種の中央線・アスファルトのシェーダー・W形ビームのガードレール・季節で背丈と色の変わる草・季節ごとに入れ替わる7種の花の群れ。右脇のパネルで時刻・季節・天候（自動あり）と移動（徒歩・ジョギング・ロードバイク）を選ぶ。天候の自動は車窓にも加えた。素材ファイルなしの three.js。開発環境の画面と実機器は未確認。

2026-12-19　実装済み（固定試験・消音 Chromium まで）　[会話背景のテーマ「海中探索」](avatar-submarine-theme-2026-12-19.md)　**最初の版の設計と、利用者の決定の記録。視点・行程・光・生き物・海底は2026-12-22からの作り直し（上の3件）で置き換えた。今も使うのは、見どころ8種類の中身と設定。**　最初の版は、潜水艇の横の窓から海を見るテーマ。景色は車窓と逆向きに横へ流れ、チャット欄を隠すと右脇のパネルで時刻・行き先・水の澄み具合を選べる。2〜3分かけて表層・中層・深海と潜り、海底の見どころ（海底都市・海底古代都市・深海の崖・沈没船（大航海時代・第二次世界大戦・宇宙人の宇宙船）・海底火山・サンゴ礁）の横を通り過ぎて浮上し、水面で約1分休んでまた潜る。1回の潜航は約4〜7分。下りと上りの間に、イルカ・クジラ・ウミガメ・マンタ・ジンベエザメ・シュモクザメ・マンボウ・イカ・クラゲ・リュウグウノツカイ・クダクラゲ・ダイオウイカ・深海魚の13種類が次々に通る。素材ファイルなしの手続き生成。

2026-12-19　合意済み・Phase 1〜3 実装・CLI通し検証済み　[Kakudo MCP 連携の復旧と計算・推定ツールチェーン改善の実装計画](kakudo-mcp-integration-implementation-plan-2026-12-19.md)　契約不一致の復旧、後方互換ポリシー、UX 改善、Kakudo `4933cfc` の新 6 計算ツール統合（計 9 ツール）を実装し、全 9 ツール live 疎通と実モデル CLI 対話検証を通過。

2026-12-19　合意済み・実装済み　[Web Blender・人物モデル・手順の共同編集の削除計画](retire-web-blender-person-model-pipeline-collaboration-2026-12-19.md)　旧パラメトリック3D、人物モデル専用の汎用の口、Evaluator も含めて除去。適用済み migration は凍結して移し、テーブル削除と公開項目の除去を後続の migration で行う。

2026-12-19　第3稿・実装中　[会話から始める開発プロジェクトの進捗管理](project-development-supervision-2026-12-19.md)　専用テーブルへの受付・履歴と、アクティブタスクの表示を実装。計画と実行の接続、通常会話での判定、報告と引継ぎの状況は第13節に記録。

2026-12-19　第6稿・LARM未接続時の蓄積と再開を追記　[常駐ローカルLLMによるWorldの知識抽出・グラフ整理・会話履歴の話題別整理計画](larm-background-curation-proposal-2026-12-19.md)　主会話と整理の独立したモデル設定に加え、未接続時の未処理分の保持、他モデルへの振替の禁止、再接続後の処理順と検証を定めた。

2026-12-19　実装・開発環境に反映済み　[会話に添えた画像の受け取りと担当への依頼](dialogue-attached-image-intake-2026-12-19.md)　今回の添付と過去の共有資料を区別し、画像担当への受付前に1件の有効な参照を確認。[検証記録と画像認識の残課題](verification/dialogue-attached-image-intake-2026-12-19.md)

2026-12-19　開発環境に反映済み　[発話しない時間の自発思考](agency-continuous-thinking-2026-12-19.md)　Agency 0.1.29 で5分ごとの検討と一度限りの見直しを分離。前回の検討結果と次回予定を表示する。

2026-12-19　実装済み　[Eumenes が自分から仕事を進めるための実装計画](agency-proactive-action-implementation-plan-2026-12-19.md)　Agency 0.1.28 で具体案の共有、一度の見直し、発注前の担当照会を実装。[設計方針](agency-proactive-action-2026-12-19.md)・[障害修正](verification/agency-speech-2026-12-19.md)・[実モデル比較と検証](verification/agency-proactive-action-2026-12-19.md)・[見直しと担当照会の契約](agency-proactive-followup-2026-12-19.md)

2026-12-19　一部実施・検証済み　[Eumenes プロジェクト全体改善計画](project-improvement-plan-2026-12-19.md)　作業ツリー分離・静的ガードとデッドコード解消・verify:all 緑化・課題棚卸し・コア受入・vendor とリポジトリ容量改善の6段階計画。Phase 0-2・1-1・1-2・1-3・2・5-1 と各設計/監査文書を完了。

2026-12-19　現行正式台帳　[Eumenes 全体課題一覧（2026年12月版）](project-issues-2026-12-19.md)　EUM001〜EUM033 を当時の構成（担当振り分け用の独立 Router 廃止・記憶直接書込み・単一TTS・Kanban/Live2D廃止・Agency 0.1.26）へ棚卸し。DG-2 周辺機能凍結ルールと EUM011 音声実機器3往復チェックリストを収録。

2026-12-19　第1稿・合意待ち　[Agenda・Curiosity 背景推論の SQLite 採用設計](agency-background-sqlite-adoption-design-2026-12-19.md)　`registered-goals.ts` 移行済みを踏まえ、残る `assembly.ts` と `curiosity-server.ts` の採用・取消トランザクション設計を定義。

2026-12-19　第1稿・合意待ち　[再起動をまたぐ仕事継続の設計（EUM014）](restart-work-continuation-design-2026-12-19.md)　仕事種別を自動再開／再照合継続／結果不明・人確認／中断確定の4区分に分類し、不変条件と段階移行を定義。

2026-12-19　第1稿・合意待ち　[`vendor/*.tgz` 統合方式の見直し設計](vendor-integration-design-2026-12-19.md)　12 パッケージの棚卸しと案 A/B/C 比較・ハイブリッド推奨。

2026-12-19　監査完了・更新計画待ち　[依存パッケージ監査と更新ポリシー（EUM026）](dependency-audit-and-policy-2026-12-19.md)　`bun audit` 実測 73 件（critical 4 / high 21 / moderate 40 / low 8）と `@typescript/typescript6` 依存 6 箇所の棚卸し。

2026-12-19　実装済み（DG-W1=案B）　[llm-fetch の削除と旧 web-research 取得経路の廃止設計](llm-fetch-and-web-research-retirement-design-2026-12-19.md)　`web.note` を残して `web.service-search`・`web.lookup`・`web.read` 等を廃止（履歴・DB 保全）、`dots-mcp` の SSRF URL 検証を自前置換、`vendor/llm-fetch` と `css-what` を完全除去（`bun audit` 7 → 4 件）。

2026-12-18　実装済み　[通常の音声入力と添付画像の同時送信](voice-chat-images-2026-12-18.md)・[画像の添付方法](../docs/chat-images.md)

2026-12-18　実装済み　[配布済みの移行IDと命名規則の両立](migration-id-compatibility-2026-12-18.md)　旧3Dモデリングの廃止に伴う2件の履歴を保持し、新規適用から正規のIDを使用。

2026-12-18　実装済み　[会話背景の桃瀬ひよりとLive2D専用機能の廃止](avatar-live2d-retirement-2026-12-18.md)　既定はAIメイドさん。MidnightとSpatialの選択も維持。

2026-12-18　比較完了・現行維持　[着手判定と本文の初出力の比較計画](llm-first-output-2026-12-18.md)・[受信イベントと読取率の検証結果](verification/llm-first-output-2026-12-18/README.md)　通常の利用枠で80発言を比較。画面一覧をまとめた版は2回目の読取率と応答速度が悪化し、採用を見送り。

2026-12-18　準備入力の削減を実装　[先行準備の比較計画](llm-codex-prewarm-2026-12-18.md)・[準備入力と初出力の実測](verification/llm-prewarm-2026-12-18/README.md)　判定と本文を合わせた準備の入力報告量を7,764から4へ削減。実生成の速度とキャッシュは別に評価。

2026-12-18　CLI 更新と互換設定を反映　[着手判定のセッション取得後の待ち](verification/llm-intake-wait-2026-12-18/README.md)・[生成要求後の待ちと着手判定の履歴配置](verification/llm-generation-and-prefix-2026-12-18/README.md)　思考段階を保ち、2回目と3〜5回目の本文開始・入力キャッシュを実接続で比較。

2026-12-18　第2稿・レビュー反映　[会話と自発行動を分担する実装計画](dialogue-and-agency-implementation-plan-2026-12-18.md)・[判定時間の再集計と入力整理の固定試験](verification/dialogue-and-agency-2026-12-18/README.md)・[構成案と試算](dialogue-and-agency-proposal-2026-12-18.md)　直列での分業は版照合を先に検証。並行生成の試作・実接続は見送り。

2026-12-18　実装済み　[長文の独立メッセージと次の判定・本文の先行準備](llm-message-frames-2026-12-18.md)・[比較試験と採否](verification/llm-message-frames-2026-12-18/README.md)　思考段階を維持し、2回目以降の本文開始と入力キャッシュを測定。

2026-12-18　[2026-12-23 廃止]　[会話背景のテーマ「スノードーム」](avatar-snow-globe-2026-12-18.md)　2D Canvas の絵で奥行きがなく、ビジョンなどほかの効果が背景に効かないため削除した。保存済みの選択は既定の「光のリボン」になる。

2026-12-18　実装済み　[タスクボードの廃止](kanban-retirement-2026-12-18.md)

2026-12-18　実装済み　[3Dアバターの感情表現を絵文字に揃え、他の動きより優先する](avatar-emotion-priority-2026-12-18.md)・[使い方](../docs/avatar.md#3dモデルとモーション)　音声会話でも返答の感情（絵文字）をアバターへ渡し、感情のしぐさを聞き取り・発話より優先して最後まで再生し、「申し訳ない」などに前かがみの姿勢を足す。固定試験と消音 Chromium（AIメイドさん・Midnight の実モデル）で確認、実機器の見え方は未受入。

2026-12-18　試作・実装済み　[会話背景のテーマ「車窓」](avatar-train-theme-2026-12-18.md)・[使い方](../docs/avatar.md#車窓)　高架を走る列車の窓から、その場で作る街・田園・山並みを見るテーマ。街は地区・街区・敷地の順に作り、画面の下を切り落とす。駅・トンネル・鉄橋を通り、空は現地時刻に合う。素材ファイルなしの three.js。背景テーマの4つ目の選択肢。固定試験と消音 Chromium で確認、開発環境の画面と実機器は未確認。
2026-12-18　実装済み　[車窓の環境設定と景観の拡張](avatar-train-landscape-2026-12-18.md)・[使い方](../docs/avatar.md#時刻季節天候景色)　車窓の時刻・季節・天候を右脇のボタンから選んで保存し、滑らかに切り替える。路線に沿った都市化・起伏・海までの距離・森林・農地の値から、海・山・田園・森林を手続き生成で導く。コードは three.js を含めて約630 KB。固定試験と消音 Chromium で確認、開発環境の画面と実機器は未確認。

2026-12-18　実装済み　[会話背景のテーマ「宇宙旅行」と、背景テーマの選択](avatar-space-theme-2026-12-18.md)・[使い方](../docs/avatar.md#背景テーマ)　人物の後ろを宇宙にするテーマ。星・ガス雲・惑星が見え、ときどきハイパースペースで別の星系へ移る。感情には連動しない。光のリボンとは同時に出さず、「背景テーマ」で「なし」「光のリボン」「宇宙旅行」から1つ選ぶ。

2026-12-18　実装済み　[感情と声の調子に連動する会話背景「光のリボン」](avatar-reactive-backdrop-2026-12-18.md)・[使い方](../docs/avatar.md#光のリボン)　人物の後ろの空間を飛ぶ立体の帯（見本は Airtight Interactive の「Ribbons」）が、感情で色と本数、声の調子で速さと曲がり方、読み上げの音量で太さを変える。背景色・画像とは別枠で強さを選ぶ。固定試験と消音 Chromium で確認、実機器の見え方は未受入。

2026-12-18　[「アニメ」シェーダーの輪郭線とリムライトの改訂](avatar-shader-anime-2026-12-18.md)・[「ぬいぐるみ」シェーダーの毛足の改訂](avatar-shader-plush-2026-12-18.md)・[3Dモデルの表示調整（ズームの基準・上限・胸上）の改訂](avatar-view-framing-2026-12-18.md)・[「ホログラム」シェーダーの投影光への改訂](avatar-shader-hologram-2026-12-18.md)・[「クレイ」シェーダーの追加](avatar-shader-clay-2026-12-18.md)　消音 Chromium で確認、実機器の表示は未受入。

2026-12-17　[LLMの2ターン目以降を速くする実装計画](llm-response-latency-implementation-plan-2026-12-17.md)・[現状調査と合成比較](llm-response-latency-2026-12-17.md)・[実測と採否](verification/llm-response-latency-2026-12-17.md)　会話ログ、圧縮時の先頭要約、短い着手判定を実装。[再評価](verification/llm-response-latency-reevaluation-2026-12-17.md)後は思考の段階と自発行動の機会を維持し、判定と返答の統合を対象外とした。

2026-12-15　[読み上げで言語による切り替えを廃止](single-tts-2026-12-15.md)・[読み上げの区切りと読み方辞書](../docs/larm.md#読み上げの区切りと読み方辞書)。

2026-12-15　[通常音声対話のログ集約](voice-turn-logging-2026-12-15.md)・[運用ログの見方](../docs/logging.md#音声対話の1往復)。

2026-12-15　[通常音声の逐次認識](streaming-asr-2026-12-15.md)・[固定試験と実 LARM の比較](verification/streaming-asr-2026-12-15.md)　実機器の3往復は未受入。

2026-12-13　初回実装済み　[自発行動の改善計画](agency-initiative-improvement-plan-2026-12-13.md)・[実装と受入結果](verification/agency-initiative-implementation-2026-12-13.md)　[初回調査と修正](agency-initiative-2026-12-13.md)・[再レビュー](verification/agency-initiative-review-2026-12-13.md)。調査済みと判定された後の再検討、記憶更新時の再計画、質問待ちと伝達結果の確認。

2026-12-13　[2026-12-19 廃止](retire-web-blender-person-model-pipeline-collaboration-2026-12-19.md)　[Web Blender への集約の実装計画](.archived/web-blender-implementation-plan-2026-12-13.md)・[設計と互換性確認](.archived/web-blender-consolidation-2026-12-13.md)　作品管理・旧作と下書きの引継ぎ、実測・書き出し、旧担当の廃止。[実装結果と確認範囲](verification/web-blender-consolidation-2026-12-13.md)。

2026-12-13　設計案　[機能別 SDK 化と独立プロジェクトへの移管](sdk-refactoring-2026-12-13/README.md)　[複数セッションの分担と開始手順](sdk-refactoring-2026-12-13/sessions.md)・[本体から除く処理と残す責務](sdk-refactoring-2026-12-13/eumenes.md)・[受入と切り戻し](sdk-refactoring-2026-12-13/release.md)。各プロジェクトの実装計画は全体計画から参照。

2026-12-23　[Curiosity を通常サーバーから一時切り離し](curiosity-implementation-plan-2026-12-13.md#11-通常サーバーからの一時切り離し)　Curiosity 側で性能を測定し、投入可能と判断するまで通常サーバーには接続しない。[初回設計](curiosity-integration-2026-12-13.md)・[接続時の設計](curiosity-implementation-plan-2026-12-13.md#10-通常サーバーへの統合)・[隔離試験](verification/curiosity/README.md)・[接続時の受入記録](verification/curiosity/production-2026-12-23.md)

アーカイブには完了した計画、旧案、2026年12月9日までの残件資料を保管します。外部依存や機器受入を追う GitHub Issues は [旧残件目録の「待ち条件と保留案」](.archived/README.md#待ち条件と保留案) から参照できます。

人物モデルは、一つの toolchain で起動する専用エージェントとして初版を実装しました（[2026-12-19 廃止](retire-web-blender-person-model-pipeline-collaboration-2026-12-19.md)。作り直す予定）。採録、決定木の保存、初見の場面での再現を固定試験で確認し、本人参加の評価手順を整えています。 [人物モデルの設計と検証](.archived/person-model-domain-design-2026-12-09.md#10-初版の実装と受入)

## 実装計画（3セッションで着手）

2026-12-13　第3稿　[複合依頼の完遂・自律実行の継続・Personal World・自己改善の分担表](agent-reliability-implementation-plan-2026-12-12.md)　全16票を3セッションに分け、B が通し受入を集約する。[第2稿のレビュー記録](reviews/agent-reliability-2026-12-13.md)

- [A　複合依頼・3D・自己改善](.archived/agent-reliability-a-3d-improvement-2026-12-13.md)　F0、C1、C2、I1〜I3（6票）。3D の対象は[2026-12-19 廃止](retire-web-blender-person-model-pipeline-collaboration-2026-12-19.md)
- [B　自律実行・複数担当・製品統合](agent-reliability-b-agency-integration-2026-12-13.md)　R1〜R3、C3、PW5、V1（6票）
- [C　Personal World・WorldModel](agent-reliability-c-world-model-2026-12-13.md)　PW1〜PW4（4票）

## 従来の索引（説明は整理前の記録）

| 文書 | 状態 |
| --- | --- |
| [専用エージェントの共通基盤（記憶の共有・画面に結び付いた切替）と3Dモデリング担当の拡張](.archived/dedicated-agents-shared-memory-and-3d-agent-2026-12-09.md) | 2026-12-09・第3稿・合意待ち（第2稿で独立レビュー19件を反映）。3Dモデリング担当は[2026-12-19 廃止](retire-web-blender-person-model-pipeline-collaboration-2026-12-19.md)。利用者の決定「専用機能ごとに専用エージェント、記憶は共有」「同じエージェントに見せる（人格の共有）」「専用の作業中の自発行動は提案まで、勝手な改修はしない」「作業の記録は引き継がず、保存した結果は記憶へ記録して会話エージェントが把握する（`recordObservedResultInTransaction`）」。session 中の発言を記憶から外す印をやめ、message 単位の宛先の記録（`dialogue_session_messages`）で会話エージェントの反応だけを外す。読み手ごとの扱いを表で定義。専門担当に出所記録・採用時検査付きの `read_memory`・`read_history`。session の結果は `## State` の担当の作業の行に載せる。`screenBound` の担当は送信時の画面で宛先が決まり（未観測は従来どおり）、宛先の検査に画面の形を足す。1発言だけ会話へ渡す形。3D担当は Forma の接触・断面・浮きの実測行、保存版の履歴と復元、画面の選択の共有、会話ごとの下書き表示 |
| [専門担当が作る前に確認を重ねる問題の改善提案](specialist-over-asking-improvement-2026-12-09.md) | 2026-12-09・実装済み（利用者が4点を承認）。3D担当の実会話で6往復作らず聞き返した事例から。SKILL と共通規則の調整（尋ねる規則を「仮置きして書き、後で値を伝える」に、依頼は下書きを作る許可を含む、と明記）と、設計変更（質問を行動 `ask` にして host が項目で差し戻す、自分で決めた値は question でなく assumption、状態更新だけの不備で操作を捨てない）。Claude Code の代理回答・事前許可の明示を参照 |
| [専門担当の残りの課題の扱い](specialist-remaining-issues-2026-12-10.md) | 2026-12-10・実装済み（利用者が推奨どおりに承認）。拒否した出力の形をログ `shape` に残し文・空の出力に専用の直しの文、空の出力を1回の直しへ、閉じタグを host が除去、渡された発言の返事に別の担当へ依頼しない規則（`rules-passed`）、3D の SKILL `@5`（向きの基準と前後の値）。直しの推論だけへの schema は件数を見てから。ばらつき・「さっきの作業」の取り違えは数えるだけ |
| [3Dモデリング担当の「部品を倒す」操作](.archived/parametric3d-tilt-operation-2026-12-10.md) | 2026-12-10・[2026-12-19 廃止](retire-web-blender-person-model-pipeline-collaboration-2026-12-19.md)。実装済み（固定試験・実会話5回。すでにある部品を倒す依頼は向きが正しい。作る依頼に傾きを含む場合は同じターンで倒せず未解決）。回転の符号と軸を host が決める道具 `parametric3d.tilt-part`。スクリプトの末尾に1行足し、上端・下端の前後の位置を Forma の実測で返す |
| [専門担当のターンが返事なしで失敗したときの知らせ](specialist-silent-failure-notice-2026-12-10.md) | 2026-12-10・実装済み（固定試験。実会話は未確認）。時間切れも同じ失敗の文で知らせる（利用者の決定）。失敗したターンを host の固定文の返事（run は `completed`＋`error`）にして通常の採用の経路で保存・読み上げる。推論は足さない。session と宛先は担当のまま |
| [Eumenes 上で動くアプリを本体から分ける（オセロ・チェス・連鎖ドロップ対戦）](apps-separation-2026-12-06.md) | 2026-12-06・利用者の依頼（「eumenes本体とは一線を引きたい」「chess, オセロも合わせて」）・実装済み・固定試験済み。3アプリを `apps/<app>/`（domain・application・contexts・bundle・components・web）へ移し、本体は `apps/server.ts`・`schemas.ts`・`views.ts`・`web.ts` の登録口だけを参照する。記憶の対局結果は汎用の `recordObservedResultInTransaction` に一般化（namespace・semanticKey は不変）。保存済みの能力の版は変えない。境界検査で本体→アプリ直接参照とアプリ同士の参照を拒む |
| [オセロの画面の状態の随時共有と、会話が対戦相手になる対局](othello-sharing-and-opponent-2026-12-06.md) | 2026-12-06・利用者が推奨案で合意・実装済み・固定試験済み（実モデルでの3往復は未実施）。Web は画面の状態を変化のたびに送り、通知や自発の発話でも今の画面を使う。盤面を読む即時回答 `othello_board`。会話が相手の対局では、仕事が会話のモデルに合法手から選ばせ、domain が版・手番・合法手を確かめて置き、会話へ通知する。決められなければ止めて画面から再試行 |
| [オセロを会話と一緒に遊ぶ](othello-conversation-play-2026-12-06.md) | 2026-12-06・利用者の依頼・実装済み・固定試験済み（実モデルでの通し確認は未実施）。画面の着手を開いている会話へ通知し、会話は即時回答型 `othello_play` で利用者の石を置く。版・手番・合法手は backend が確認する |
| [会話から登録済みの画面を開く](conversation-artifact-open-2026-12-06.md) | 2026-12-06・実装済み。固定試験と、普段の会話で「オセロを開いて」と送って保存済み盤面を表示する通し確認に合格 |
| [会話からの Claude Code の依頼を、画面の端末の Claude Code が引き受ける](claude-code-terminal-supervision-2026-12-05.md) | 2026-12-05・利用者の決定・実装済み・固定試験済み（実画面は未確認）。`claude-code.request@8` で会話からの依頼を「Claude Code」画面の対話用端末へ渡す。登録目標は開発監督と同じく `claude-code.supervised` を使う |
| [「AIと接続」の削除を即時保存にし、区分の並びを縦の一覧にする](.archived/ai-connections-delete-and-navigation-2026-12-04.md) | 2026-12-04・第1稿・実装済み・固定試験済み。接続・モデル・保存済みキーの削除を確認後すぐ保存する（下書きを経由しない）。キー削除のスイッチを行の操作に置き換える。区分の多い設定画面は縦一覧（見出し・2行目・字下げ）にする。認証の表示に環境変数の既定を反映する |
| [調べものの深さを Codex が決める](.archived/web-note-auto-depth-2026-11-28.md) | 2026-11-28・合意済み・実装済み・固定試験済み・live 実施（2026-11-29。「不要」「要」は確認、「詳しく」は出ず）。live で見つかった聞き返しと本人の言葉の取り方を §12 で修正し、固定試験と再確認の live（「詳しく」でリサーチになる）まで済み。深さの指定（依頼文の詳しさ・指示文の3段階）を廃止し、深さの判断・時間・手数は調べもの担当の SystemContext と web-note の host に閉じる（会話エージェントは持たない）。通常は low で調べて Codex が深掘りの要否を判定し、要なら high で1回だけ深掘りする（全体5分）。利用者の言葉が詳しい調査をはっきり求めていれば high で最大15分。計画の細切れ・考察の段・記憶の整理は範囲外 |
| [自発の調べものと重なる依頼は「もう調べている」と答える](.archived/requested-research-first-2026-11-29.md) | 2026-11-29・第3稿・合意済み・実装済み・固定試験済み（live 未実施）。重なりは根拠にした本人の発言で決める（`eumenes-agency` 0.1.18 の `wordsSinceAsked`）。頼まれた依頼が走っている自発の調べものと重なれば新しく始めず、走っている方を頼まれたものに上げて「もう調べています」と返す。自発の調べものには制限を足さない |
| [失敗したrunのエラーレポート](.archived/run-error-report-design-2026-10-17.md) | 2026-11-29にアーカイブ。開発環境でWeb・API・CLIの本文と発生時のビルド・原因を照合済み。 |
| [登録目標の最後の判断と見直し予定](.archived/registered-goal-decision-summary-2026-11-29.md) | 2026-11-29・実装・固定試験済み。検証目標の理由と見直し時刻を実会話・一覧API・キューで照合済み。 |
| [目標の操作を memory に統合する設計](.archived/goal-memory-tool-integration-design-2026-11-29.md) | 実装・固定試験・自然文での登録の受入済み。2026-11-29にアーカイブ。 |
| [音声応答の次の句の先読み](.archived/voice-response-chunk-notification-2026-11-29.md) | 2026-11-29・合意待ち。確定発話の購読と再生権を結び付けて句を先読みする。 |
| [Live音声の設計](.archived/live-voice-design-2026-10-31.md) | 製品実装・固定検証済み。実API接続・本人の機器での3往復受入は未完了。[実装・検証記録](verification/live-voice-2026-10-31/results.md) |
| [共同作業の後続設計](.archived/collaboration-followup-design-2026-11-05.md) | 下書きと子操作連携は実装済み。一般化・通常候補への有効化・稼働受入は別扱い。手順の共同編集（下書き・評価）は[2026-12-19 廃止](retire-web-blender-person-model-pipeline-collaboration-2026-12-19.md)。 |
| [登録目標を「待機中の思考の連続」で進める再設計](.archived/goal-idle-deliberation-redesign-2026-11-26.md) | 2026-11-26・利用者合意（「本家取込を優先しましょう。このシナリオをちゃんとこなせるようにしたい」）・実装済み・固定試験済み・実稼働の確認待ち。`eumenes-thought-plan` 0.2.0 を取り込み、`decideGoalStep` を思考の1周（`goal-deliberation.ts`・`goal-thought-plan.json`）に置き換えた。待機の判定、推論しない経路、同じ方法の禁止、止まった待機の見直し間隔を実装（§9） |
| [担当への依頼を調べものと同じ流れにする（TODO廃止）](.archived/toolchain-assignment-as-research-2026-11-25.md) | 2026-11-25・合意済み（利用者「やってみてください」「そのままtodoを廃止して…」）。**第1段・第2段とも実装済み**（コミット `c2fc0969`）: 担当への依頼を agency の `delegatedTo` 項目（状態の `assignments`）として持ち、起動前の確認なしで利用者の依頼として始め、結果を作業報告メモで返す（agency 0.1.13）。画像・音楽・Excalidraw・command・pipeline・画面のフォーム送信も同じ流れ。TODO・確認 `c<n>`・`work` ツール・TODO通知 API・TODO 画面は廃止し、起動時に開いた TODO を一度だけ閉じる。検証: domain ごとの fixture 試験は通過。全体スイートの一括実行と独立レビューはコミット時点で未了、live（実モデル・実 Claude Code・実 LARM）と実機器は未実施。残りは §12。文書は [assignments.md](../docs/assignments.md) |
| [担当への依頼・第2段の実装設計（TODO・確認の全面廃止）](.archived/toolchain-assignment-stage2-implementation-2026-11-25.md) | 2026-11-25・上の設計の §11 の実装設計。実装済み（コミット `c2fc0969`）。新しい adapter は作らず、既存の起動口（task の持ち主・agent-runtime の選んだ実行・pipeline）へ `startKey` と依頼の詳細（`details`）を足す形にした。検証の状態は上の行と同じ（fixture のみ。live・実機器は未実施）。実施記録は上の設計の §12 |
| [Webアプリ開発の一括廃止](.archived/app-development-retirement-2026-12-05.md) | 2026-12-05・実装・開発環境の受入済み。旧アプリ4件を保全し、Works で会話からの編集と Chrome のプレビューを確認。 [旧制作経路の検証記録](verification/web-app-toolchain-2026-11-23/README.md)。 |
| [Canvasアプリの撤去](.archived/canvas-app-retirement-plan-2026-12-06.md) | 2026-12-06・撤去と開発反映を確認。10作品・17版を保全。[撤去前の取り込み設計](.archived/canvas-app-integration-2026-11-12.md) · [改善・検証の記録](.archived/canvas-app-improvement-plan-2026-11-23.md) |
| [記憶の想起の改善設計](.archived/memory-recall-improvement-2026-11-23.md) | 2026-11-23・推奨はすべて利用者が承認。live 評価の不合格 78 件の失敗の型、件数の上限と常時の区画の枠の考え直し、改善案の優先順 |
| [記憶の想起の改善: 実装設計](.archived/memory-recall-implementation-2026-11-23.md) | 2026-11-23・実装済み・fixture 検証済み。本番の掃除と L1→L2 の移し替えは適用済み、live 評価は行わない（利用者の判断）。coder の並列実装の単位・先に固定する契約・共有ファイル・migration・本番の記憶の掃除の手順・評価の分離・受入の条件 |
| [登録目標を離席中も進める設計と実装計画](.archived/registered-goal-autonomy-2026-11-23.md) | 2026-11-23・7段階を実装。会話から独立した永続キュー、範囲付き実作業、再起動からの復旧、独立検証・報告を接続。追加発話0件の実モデル通し受入に合格。[実装・検証記録](verification/goal-autonomy-2026-11-23/README.md) |
| [会話から依頼した仕事の継続・結果共有と読み上げの実装計画書](.archived/conversation-work-handoff-design-2026-11-23.md) | 2026-11-29にアーカイブ。端末・自律調査の残件と、音声の新計画へのリンクは残件一覧に記載。 |
| [記憶系の作り直し設計（即時の層と睡眠の層）](.archived/memory-architecture-redesign-2026-11-22.md) | 第2稿（独立レビュー反映）・方針と §13 の 9 件は利用者と合意済み（2026-11-22）。実装済み・fixture 検証済み（2026-11-23）。live 評価は初回の全件で基準との差なし（McNemar p=0.58）、不具合修正後の流し直しは途中。実装で決めたことは §16.3。会話中の記憶操作を Agency（即時の層）に、長い範囲の整理を記憶担当（睡眠の層）に分ける。記憶のツールは増やさない（引数は足す）。目標の二区画の一本化は別の設計。根拠は reports/ の調査報告書 |
| [会話エージェントのトークン効率改善と技術的負債解消 実装計画書](.archived/conversation-agent-token-efficiency-and-debt-plan-2026-11-22.md) | 第3稿・方針は利用者と合意済み（決定の一覧は §5）。Phase 0〜2（D5・D1・D3・E1・E2・C6・F1・D4・D2）は実装・fixture 検証済み（§6）。A2 前半は live 比較まで不採用。残りの項目は F1 採用後の live 計測（利用者の開始の指示）待ち。計測の整備3・調整2・確認つき調整3・設計変更14（思考レベルを全体設定にまとめる F1 を追加、C3 は取り下げ）。第1稿の C1・C2 は外した。効果の目標値は Phase 0 の計測後に置く |
| [Eumenes 開発監督の設計案](.archived/development-supervisor-design-2026-11-22.md) | 第4稿・利用者承認済み。実編集と受入、静的読解との並行、再起動・再計画の試験結果を §7 に記録 |
| [always-onのEumenes取り込み実装計画](.archived/agency-always-on-integration-plan-2026-11-08.md) | 2026-11-08、実装・固定検証を実施。独立推論、保存票・原観測、準備・通常応答、busy、排他的切替を接続。[実装・検証記録](verification/agency-always-on-integration-2026-11-08/README.md)。Live実配送の対応、全体検証の阻害、実モデル・利用者受入を区別して残す |
| [MarkdownとLARM常駐文書APIの接続](.archived/markdown-larm-documents-integration-2026-11-07.md) | 実装・固定試験・実LARM・実画面の保存と再読込みを確認。[手元の編集を残す競合解決](.archived/markdown-save-conflict-local-edit-2026-11-29.md)も確認済み。一括検証の再確認が残る。[検証記録](verification/markdown-larm-documents-2026-11-07/README.md) |
| [Markdown共同編集フルbundle・設計](.archived/markdown-collaboration-full-bundle-design-2026-11-07.md) | 2026-11-07、Docling Desk保存を優先したPlate編集・collaborator・Artifactの接続。固定試験済み、実Docling保存の受入待ち。[検証記録](verification/markdown-full-bundle-2026-11-07/README.md) |
| [Markdown共同編集・Plate最小構成の採用検証](verification/markdown-plate-2026-11-07/README.md) | 2026-11-07、隔離検証完了。本番採用保留。Markdown27ケースの保持、Chromiumの日本語composition、AIと未保存入力・保存応答・復元時の競合、SQLite永続化を確認。改行・表配置・リンクtitle等の保持とフル装飾に未達。Artifact内だけの画像案を作成、共同編集はcollaborator切替を前提。最小構成時点の記録。本体構築は上記フルbundle設計で継続 |
| [クラウドLLMの画像入力 調査と実装計画](.archived/cloud-image-input-implementation-plan-2026-11-07.md) | 推奨案D1〜D3で実装。Codexのネイティブ画像入力、経路別能力確認とUI、他クラウドの送信変換を接続。固定試験71件・Web8件・ブラウザー4件・型・ビルド成功。許可後に稼働API・Webへ反映し、Lunaへの実画像送信で図形の色・個数・配置と英数字の認識、回答採用、再読込を確認。能力を公開しない接続の有効化と全体gateの既存課題は残る |
| [全体課題の第1段階と振り分け改善案](.archived/project-issues-first-batch-2026-11-06.md) | 案A不採用、案Bと合意済み取消先選択を実装した当時の記録。旧 Router は契約7/5・指示v8。回答/取消・計画・計算snapshot・厳密出力の接続を修正し、自然依頼の二子実行と同じ親への回答/取消を観測。意味品質・遅延は未受入。EUM005と復元演習EUM013は完了。EUM003の完了報告・通知の追加案は利用者不要のため撤回・対応対象外 |
| [構造解析で取消先を選ぶ旧設計](.archived/router-cancellation-structure-design-2026-11-06.md) | 旧 Router で既存仕事の有限参照をLLMが選び、権限・状態を検査した記録。現在の取消は依頼項目を使う。[担当への依頼と結果の報告](../docs/assignments.md) |
| [Eumenes 全体課題一覧](project-issues-2026-11-06.md) | 2026-11-06の全体評価を修正・調査・受入用の33課題へ整理。事象、発生条件、影響、原因の確度、根拠、関連箇所、依存関係、完了条件を記載。個別機能は8単位で追跡。保守性の別改修と外部展開時の条件付き課題を区別し、CI検証は対象外 |
| [自律基盤の改善調査・設計](.archived/agency-autonomy-improvement-design-2026-11-05.md) / [P0・P1 実装依頼・受入計画](.archived/agency-shadow-p0-p1-implementation-request-2026-11-05.md) | 2026-11-05、調査・文書レビュー済みの設計案。DeepSeek参考実装との差分、P0の基準測定とP1の予約前Shadow、指標・受入条件・採用／不採用／保留を整理。レビュー10分類の指摘を修正し記録。作成時は文書化のみ許可で、実装・測定は未承認・未着手だった。同日、利用者がP0だけをClaude Code／Codex SDKへの委譲実装として承認。P0のfixture計測基盤を実装・受入検証済み（r1→親レビューR1〜R5→r2で受入、正本配置後に最終確認。[P0報告](verification/agency-shadow-p0-p1/p0-report.md)）。コード変更はAgencyの`eval/initiative`だけで、製品runtime・SystemContext・権限・設定・依存・配布物は不変。P1は結果確認待ちで未着手。実モデルの意味評価・holdout・live計量・製品反映は未実施 |
| [agent-roles-and-pursuit-integration-design-2026-11-03.md](.archived/agent-roles-and-pursuit-integration-design-2026-11-03.md) | 設計案・実装前。主人格の会話、目標を預かるPursuit、対話を引き継ぐ作成アシスト、狭い仕事を実施するSubエージェントの責務と連携を整理。既存の単発／session・TODO・Agency・Pipelineとの対応、Pursuitの開始／非同期再開の接続不足、段階導入と受入条件を記載。D-1〜D-8は合意待ち。製品コード・設定・依存・DBは変更していない |
| [toolchain-router-redesign-2026-11-01.md](.archived/toolchain-router-redesign-2026-11-01.md) / [旧LARM依頼案](.archived/larm-router-request-prompt-2026-11-01.md) | 廃止済み。2026-11-01に検討した会話前の専用 Router は、[2026-11-21の会話主導の担当選択](.archived/conversation-first-toolchain-2026-11-21.md) に置き換わった。旧案の測定と試行の記録。 |
| [会話前の Ruri 意図判定の廃止記録](.archived/intent-gate-design-2026-10-29.md) | 会話とツール利用を振り分けていた旧意図判定の呼び出しと設定を2026-11-05に撤去。 |
| [larm-capacity-wait-design-2026-11-01.md](.archived/larm-capacity-wait-design-2026-11-01.md) | 合意済み・実装済み・fixture検証済み（domain verify 成功。契約は利用者決定の HTTP 503 `resource_exhausted`・resource `memory`）。2026-11-01 利用者依頼「LARMのメモリー解放待ちとして待機状態にし、30秒毎にポーリングチャレンジ」「オンデマンド起動で動く機能全般にこれを入れたい」）。3D生成の実行中に画像生成が503（`larm_http_503`、本文のコードは未記録）で即失敗した。LARMの「空きがない」統一の拒否だけで判定し、失敗にせず `waiting_capacity` にして30秒ごと（`Retry-After` が長ければそれ）に同じ依頼を送り直す。上限は最初の拒否から30分で、処理時間とは別。対象は画像・ジャケット画像・音楽/効果音・3D送信・詳細分析・OCR/物体認識・Excalidraw・Docling。リアルタイム系・サービス試用・computeは外す。結果不明では送り直さない。利用者の追加指示「今回のロジックのみで再リクエストする形にリファクタリング」により、送り直しを larm の共通部品の3規則（空きなし・同じ接続の準備中・同じ Idempotency-Key の応答の喪失）に限り、接続作成の再送・詳細分析の claim 再試行・3D のキュー再実行と429待ち・Excalidraw の独自再接続・待機中の手動再試行を消す（§4.7）。再起動・live・実機器の受入は未実施 |
| [conversation-read-tools-design-2026-10-31.md](.archived/conversation-read-tools-design-2026-10-31.md) | 合意済み（2026-10-31 利用者回答「はい。この方針で良いです。tool chainの検索には入れたいですが、バンドル化は不要なツールですね」）・実装中。利用者（2026-10-31）「記憶と、会話ログ、サブエージェントの会話、実行ログについては、会話エージェントが、サブエージェントに頼まないで利用できる様にしたいです」）。読む道具を5つ、会話の回の道具（talk の呼出しの native tools、1回まで）にして判定に関係なく使えるようにする: `read_memory`（query 任意）・`read_history`（会話ログ）・`read_runs`（回の判定・担当・結果・運用ログの理由）・`read_agents`（担当の依頼・道具・結果・報告）・`read_world`（World の主張と収集資料）。ホストが読み、同じ回の2回目の呼出しが話す（サブエージェント・TODO なし）。選ぶ呼出しの `memory.recall` は外し、読む道具は bundle なしで担当の検索の索引に入れる（候補の execution `read`）。同日の `memory_check` は消した。調査型の `conversation_history` は古い会話まで遡る詳しい調査の担当として bundle で残す（操作8・モデル11、日時で絞った走査）。`world_query` は残す。ContextStill は接続後。段階 R1〜R4 |
| [local-choice-top-candidate-design-2026-10-31.md](.archived/local-choice-top-candidate-design-2026-10-31.md) | 案・合意待ち（2026-10-31 利用者依頼「ある程度迷ったら検索一位をつかって見る」）。選ぶ呼出しに「候補は検索で近い順、担当に迷ったらいちばん上」の決まりを足し、ask は対象が決まらないときだけ。選ぶ呼出しが出力の上限で切れたら、会話の回へ回さず、検索1位の担当（即答・パイプライン以外）に発言をそのまま依頼文にして頼む。上限・推論の設定は変えない。次の段（§5、設計のみ）は蓄積で迷わない: 成功で終わった過去の選択を「正解」とし、測って決めた類似度の線を越えれば候補に印、複数回同じなら選ぶ呼出しを待たずに頼む |
| [local-review-intake-plan-2026-10-30.md](.archived/local-review-intake-plan-2026-10-30.md) | 旧 local ハーネスのレビュー対応記録。Q1〜Q4で確認対象の保存、実行状況の確認、文脈と通し試験を整備した。受付方式は [会話主導の担当選択](.archived/conversation-first-toolchain-2026-11-21.md) に置き換わった。 |
| [toolchain-search-choice-design-2026-10-30.md](.archived/toolchain-search-choice-design-2026-10-30.md) | 合意済み（2026-10-30 利用者回答「はい。このまま実施してください」）。段階1・2は実装済み・fixture 検証済み（再起動後の検索の確認は未実施）。担当を専用・パイプライン・汎用（定義の `general`）に分け、候補を種類ごとの枠（専用3、パイプライン2・汎用2は1位との差 0.05 以内）で作る。選ぶ側に優先順位の決まり（全体をこなすパイプライン、専用が汎用より先）。検索ワードの役割を種類で分け、Web検索・作曲・画像・パイプライン制作の文を直す。過去の発言で順位を確かめる API と CLI。予約（`when`）とブラウザの汎用の担当は設計のみ |
| [local-harness-rebuild-plan-2026-10-30.md](.archived/local-harness-rebuild-plan-2026-10-30.md) | 旧 local ハーネスの再構築記録。P0〜P2・P4の実装、固定試験と実測の結果は本文の第11節。受付方式は [会話主導の担当選択](.archived/conversation-first-toolchain-2026-11-21.md) に置き換わった。 |
| [local-context-budget-design-2026-10-29.md](.archived/local-context-budget-design-2026-10-29.md) | ツールの履歴と知らせの行を外す部分（§4.3）は合意・実装済み（2026-10-29、fixture 検証済み）。残りは案・合意待ち。local ハーネス（LARM、LFM）で会話履歴を除いた入力を 5,000 token 以下にし、足すのは会話履歴（発言と返事の文）だけにする。ツールの履歴と知らせの行は入れない。記憶の tool を即答型の担当2つ（`memory.recall`・`memory.request`）に移し、tool を3本にする（両方のハーネス）。local は自分の文を持ち、担当の名前の一覧・agency の共通の4行・重なる案内を削り、State の印の3行を1行にする。固定の入力は概算 5,108→約4,150 token。LFM での計測（`empty` の形の token と14手の点）は合図の後 |
| [conversation-harness-design-2026-10-28.md](.archived/conversation-harness-design-2026-10-28.md) | 合意済み（2026-10-28）・実装中。会話の失敗は実装ではなくモデルの力の差だった（同じ連続依頼で強いクラウドのモデルは今の形 11〜12/12、LARM のモデルは 7〜9/12）。今の入力・ツール・関門の形を cloud ハーネスとして変えずに残し、LARM 向けの local ハーネスを別に作って、ローカルの正答率の調整はそちらだけで行う。会話の経路は既存の設定（`routes.llm` と会話モデルの資源）で選び、接続の種別でハーネスが決まる（run の中で切り替えない）。local の初期値は今の形＋reasoning medium の明示＋出力の上限 4096。調整は測定（`scripts/context-eval/harness.ts`）で点が上がったものだけを採る |
| [conversation-toolcall-reliability-design-2026-10-27.md](.archived/conversation-toolcall-reliability-design-2026-10-27.md) | 決定・実装済み（fixture 検証済み、本番は次の再起動で入る）。作る依頼でツールを呼ばない返事が続いた原因は、最近の会話の自分の文の真似。文だけの履歴は「ツールを呼ばずに答える」見本になる（失敗の後 0/18）。依頼の回の `find_toolchain`・`delegate` のやり取りを最近の会話にネイティブの形で残す（P1、失敗の後 13/18）。文脈係は strict schema で縛り、評価まで State に書かない（P2）。system の節の順は Role の直後に Toolchains・Tools（10/18→16〜18/18。最上部はかえって下がる）。最近の会話を入れない形（C）は同日に取りやめ。出力の暴走は P3 で測る |
| [rest-unified-standard-2026-10-27.md](.archived/rest-unified-standard-2026-10-27.md) | 案・合意待ち。REST の各 endpoint を domain の `contracts/endpoints.ts` に一度だけ定義する。server は `route(app, def, handler)` で登録し、入力の検証、本文の上限、成功の応答の `Cache-Control` を共通で行う。client は `request(t, def, input)` で呼び、応答を種類どおりに読む（JSON の検証、バイナリ、SSE、status つき、timeout）。エラーは表だけで status を決め、本文は `error`・`message`・`issues` に限る。route の直書き・入力の直読み・client の path の直書きを `scripts/rest-standard.ts` で禁止する。P0（共通部分）→ P1〜P4（domain の4群を並行）→ P5（検査を失敗の扱いにし、公開を絞る） |
| [conversation-input-spec-2026-10-26.md](conversation-input-spec-2026-10-26.md) | 実装済み（fixture 検証済み。P0 の live 測定・評価の再実行と実機器の受入は未実施）。Q1〜Q14 決定済み。会話の入力（ContextWindow）の新しい形。入力の位置を優先度で決める：先頭に SystemContext、中盤に長期記憶の趣向・傾向（固定、300 token、出所と日付付き）と最近の会話の文（自分からの話しかけも含む。区切りまで後ろに足すだけにしてキャッシュを効かせ、上限・話題の変わり目・30分の間で区切って短くし直す）、末尾の1つの user message に常に1つの「会話の状態」（State）と今の入力（利用者の発言かホストの知らせ）を見出しで分けて置く。ツールの行・調べた結果は次の回へ持ち越さず、全部は SQLite に残して担当で読む。記憶の詳しい中身と WorldModel は回ごとには入れず、要るときにツールで読む。ContextWindow の維持は背景の「文脈係」が担い、主会話と同じ先頭で State の手入れ・関係する記憶と World の注入（ホストが集めた候補から3件まで）・古い会話の区切りを行う。最近の会話は利用者と自分の発言の文だけで、ツールの行と知らせは入れない。State はホストの欄（今・仕事・提示中）と LLM が差分で更新する欄（話題・決まったこと・未解決）からなり、事実・出典・URL を書かない。指示は system にだけ置き（SystemContext は `## Role`〜`## Results` の8節、使う条件は system・ツールの働きと引数はツールの説明に分ける）、記憶・結果・会話はデータとして扱う。書式は4つの決まった markdown の見出しだけで、XML・JSON は入れない。区画と描き直し、episode の要約と窓の再構成を廃止。研究（42件）との対応を §16 にまとめた。v1・時系列の全部・本書・区切りなし・最近の会話なしを評価で比べ、本番は S1（SystemContext の組直し）・S2（純粋な会話と State のホストの欄）・S3（文脈係）の3段で切り替える。文脈係はエージェントの発言が届き終わった後に毎ターン試み、話し始めたら取り消す。旧版はブランチ `snapshot/context-window-v1-2026-10-25` |
| [larm-voice-connection-ready-request-prompt-2026-10-25.md](.archived/larm-voice-connection-ready-request-prompt-2026-10-25.md) | LARM への調査依頼 Prompt。LLM・ASR・TTS を含む接続が ready まで 6〜22 秒かかり、2026-10-25 21:22 には 2 分以上 ready にも失敗にもならなかった（その間 ASR は 15 秒で打ち切り、クラウドへ切替）。LARM 側の回答・修正待ち |
| [docling-desk-integration-design-2026-10-25.md](.archived/docling-desk-integration-design-2026-10-25.md) | 別タブの入口、Word/PDF OCR・停止・文書とログイン保持は以前の実接続確認済み。Eumenes側3件は修正済み。Docling側の解説事前判定・汎用warnings表示はコード修正・隔離fixture検証済みとの報告。配備・配信資産更新・実接続再受入は未実施。通信間隔案・ocr-host連携は別対応。全体gateも未完了。[受入記録](verification/docling-desk-2026-10-25/acceptance.md) |
| [resource-uri-implementation-plan-2026-10-25.md](.archived/resource-uri-implementation-plan-2026-10-25.md) | 合意済み・P0〜P6 実装・固定試験済み（§13）。live・実機器の受入（P7）とサーバー反映は未実施。Eumenes内のリソース（生成物・TODO・会話の出来事）を `eumenes://<kind>/<id>` で指し、種類の登録＋ResourceAdapter（データドリブン）で開く・再生する・読む・探す。TODOの報告にリンク（`links_json`）を付けて完了報告の吹き出しにチップを出し、agency の `HostTodo` に担当名と `nextActions` を渡す。サブエージェントに `RESOURCES` 区画と説明文、`delegate` の `refs`、結果の `links` の検査。会話エージェントは番号 `a<n>` と即答の担当 `resources`（find・open・play・read）、画面への指示 `screen_commands`。run `f4764696`・`a3c89c6e` の対策 |
| [ocr-correction-region-qr-design-2026-10-25.md](.archived/ocr-correction-region-qr-design-2026-10-25.md) | 合意済み。拡大・既存OCR行の矩形選択・QR復号を実装し、固定試験とブラウザ確認を実施。補正指示の新版は実LLMの品質受入未達。実カメラ・稼働サーバー反映は未確認 |
| [agency-conversation-agent-design-2026-10-25.md](.archived/agency-conversation-agent-design-2026-10-25.md) | 合意済み・実装中（§11.4）。現行の会話担当（dialogue の生成）を削除し、agency を唯一の会話エージェントにする。返事・自発発話・TODOの完了の報告はすべて agency が行い、会話の流れで必要なら担当（toolchain）を呼んでサブエージェントに渡す（agency 側は `ToolPort` の mock）。記憶は直接のツールのまま。伝え終えたTODOは `heard: full` で `archived`。分類と根拠の検査を廃止し、TODOの結果の検査に置き換える会話が返答なしで失敗した run `6839d520`・`5145885e` の対策 |
| [user-condition-implementation-plan-2026-10-24.md](.archived/user-condition-implementation-plan-2026-10-24.md) | 計画のみ・保留・未実装。Memory・WorldModel・ContextWindowの大改修後に再確認。本人が明言した一時的な状態を既存の短期記憶で保持し、少量を文脈に提示する案を比較検証する |
| [larm-connection-cache-design-2026-10-25.md](.archived/larm-connection-cache-design-2026-10-25.md) | Q1・Q2を合意・実装済み（§8）、Q3未着手。LARMの入力キャッシュは接続に結び付くため、主会話の接続を稼働中ずっと保ち、再起動をまたいで同じclientで取り戻す。補助は先頭ごとの最大2本の接続へ送る。liveで再起動後も11,628token再利用を確認 |
| [code-review-2026-10-24.md](verification/code-review-2026-10-24.md) | 未commit差分全体のレビューと修正・隔離検証。完了確認失敗の波及、保留報告の解除、schema変換を修正。LARM live受入と全体gateの既存違反は未完了 |
| [context-window-spec-2026-10-24.md](context-window-spec-2026-10-24.md) | 仕様・利用者合意済み・実装済み（fixture検証済み。live・実機器の受入は未実施。結果600 tokenの検査・tool結果の縮約・キャッシュ割合による再構成の判定・Agencyの自発発話の配信記録は未実装）。文脈の組立て（§5・§7・§12・§15）は[会話の入力仕様](conversation-input-spec-2026-10-26.md)に置き換え済み。会話エージェントのContextWindowの正本（文脈の組立てのほか）。出所・権限ラベル付きのJSON、出来事の流れ、計画窓80%と作業領域の確保、準備と再構成によるキャッシュの維持、固定4種のtool、TODOへの一本化と確認結果の枠、想起、評価基盤（context-eval）。生成の分析・発話の契約・依頼前の予告・構造の修正・実行の確認と、根拠となる観測（§22）も集約。旧ContextWindow設計・構造と評価・キャッシュ案・使用済みtoolchainの保持・再設計案・応答時間の改善計画・2段の初期判断・委譲前の一時回答・記憶と一時ソースの調査は削除済み |
| [context-window-layout-spec-2026-10-25.md](context-window-layout-spec-2026-10-25.md) | 置き換え済み（[会話の入力仕様](conversation-input-spec-2026-10-26.md)に全体を置き換え、実装も削除）。ContextWindow の構成仕様（ContextWindow仕様の§5・区画の置き場所と表記・§12.1・§12.4・自動想起・§15を置き換える）。共有の先頭（system・tools・タグ4区画 `<memory>`・`<history>`・`<state>`・`<log>`、1行1項目）と役割の末尾（主会話は `<now>`＋発言、背景は `<task>`）。log は追記だけ、短い番号で参照、今と過去を区画と「再開」の行で分ける。キャッシュされるもの・されないものの表、背景の呼出しも主会話の接続で先頭を共有。自動想起・会話の写しのメモを廃止 |
| [response-latency-implementation-2026-10-24.md](verification/response-latency-implementation-2026-10-24.md) | 実装・fixture・liveの記録。採否とProvider入力互換性、未受入項目を区別 |
| [larm-prompt-cache-request-prompt-2026-10-22.md](.archived/larm-prompt-cache-request-prompt-2026-10-22.md) | LARM への prompt キャッシュ（KV prefix 再利用）修正依頼 Prompt。同一 Connection・同一要求でも `cache_n` 0 を確認（2026-10-22）。LARM 側の回答・修正待ち |
| [browser-service-search-design-2026-10-21.md](.archived/browser-service-search-design-2026-10-21.md) | 自己評価を反映した設計案・実装前。共通子実行を再利用し、指定サイトの検索不能時は既存外部検索で補完。候補refと本文根拠の別契約、部分採取、330秒worker内の補完150秒予約、既存入口での早期観測→最小結合→複数サイト受入を定義 |
| [everyday-task-agent-implementation-plan-2026-10-21.md](.archived/everyday-task-agent-implementation-plan-2026-10-21.md) | 実装・固定検証済み、実モデル受入未達で無効を維持。合意済みの進行契約改訂を含む。task実行型、会話からの委譲/作業操作、必要時の能力探索、既存実行型との接続、原文とMemory等の参照、非同期完了・質問・訂正・取消、親子の予算、P0〜P6の検証・公開条件を定義。Pursuit/Harness2の取込は対象外 |
| [browser-tabs-toolchain-design-2026-10-18.md](.archived/browser-tabs-toolchain-design-2026-10-18.md) | 合意済み・S0〜S2実装中。利用者の普段のBraveをPlaywright MCP Bridge拡張機能とbackendの子プロセス`@playwright/mcp`で操作・撮影する（Eumenes自身のタブ、Eumenesが開いたタブ・リンクから開いたタブを含む）。品質75固定WebP、各辺2,500px超過の拒否。S1接続とローカル撮影、S2操作ループ、S3 LARM送信（保留）。実機でBraveへの接続・スナップショット・撮影・タブの捕捉を確認済み。専用Chromium案（archive）を置換え |
| [instant-3d-model-toolchain-design-2026-10-18.md](.archived/instant-3d-model-toolchain-design-2026-10-18.md) | 合意済み・実装・固定試験済み（§15）。モデルGrid・枠内詳細・共通画像選択（§8.5）も実装・fixture試験済み。端末画像の本番取込・一覧・content・断線回復・削除後非復活を確認済み。Google写真取込は実装・fixture済み、本人同意と稼働画面の受入は未実施。インスタント3Dモデル（LARM 3D API、catalogの `media.mesh.generate`）を単発型commandで登録する。生成はキューのジョブで受付・進捗・取消、保存済みの検索・表示・名前とタグの変更・削除、three.jsでの表示、完了の会話通知。LARM確定仕様と実装契約は§14 |
| [subagent-task-and-session-agents-design-2026-10-18.md](.archived/subagent-task-and-session-agents-design-2026-10-18.md) | 合意済み。P0〜P2は実装・固定試験済み（§17）。単発型・協働型の整理、共通のエージェント核（参考資料の囲みと現在の依頼、`reply`付きinvoke、ツールごとのやり直し）、セッション記録（失敗・中断も記憶）、作業文書の部分編集（`doc.edit`/`doc.write`）、UI自由制作の移行とソースの手直し。P3（共有・非同期ツール）は詳細設計の追記待ち、P4は未着手。ブラウザE2E・live・実機器は未実施 |
| [object-recognition-custom-training-concept-2026-10-18.md](.archived/object-recognition-custom-training-concept-2026-10-18.md) | コンセプト、着手予定なし。判別機（YOLO26）の追加学習で家の決まった物を検出する。学習はRTX 3080（Windows）が第1候補。10種類×300枚で人の作業7〜12時間の見積もり。ターンテーブル・ロボットアームによる撮影と枠付けの自動化ができたら再検討 |
| [object-recognition-targets-and-llm-handoff-design-2026-10-18.md](.archived/object-recognition-targets-and-llm-handoff-design-2026-10-18.md) | 物体認識で探す物を名前で指定（上流をYOLOE-26へ、上流への依頼が必要）。カメラ・画面キャプチャの静止画1枚と検出結果のメタ情報JSONを、「会話に追加」でチャット欄へ添付、または音声（見せるモード案・viewing＋ask）で会話LLMへ渡す。OCR連携はしない。合意済み（Q3・Q6は上流対応後）、実装中 |
| [spatial-model-catalog-2026-10-18.md](spatial-model-catalog-2026-10-18.md) | 案・合意待ち。Spatial監視銀河の全17体（Eumenes 13・LARM 4）の形と動きの目録。ChatGPTへのモデリング依頼仕様を兼ねる。使用率では色を変えず、溜まりと出来事で異常を出す。LARMに届かないときは星系ごと消す。将来のContextStill（5〜8体）は別の星系として見込む。要合意事項M1〜M8 |
| [toolchain-time-limits-design-2026-10-18.md](.archived/toolchain-time-limits-design-2026-10-18.md) | 合意済み・実装済み（fixture試験済み、live・実機は未了）。打ち切り時間（run・専門担当の1ターン・推論1回）をsession bindingの`timeLimits`で設定する。UI自由制作は run 20分・1ターン15分・推論10分 |
| [conversation-subagent-llm-refactoring-plan-2026-10-17.md](.archived/conversation-subagent-llm-refactoring-plan-2026-10-17.md) | 合意済み。Dに依存しないP2/P3はfixture済み（§8）。P0の前提差分は後続コミットでコードに入った。D1〜D13の結論とP1・P4・P5は未了 |
| [research-failure-reply-and-readahead-2026-10-17.md](.archived/research-failure-reply-and-readahead-2026-10-17.md) | 実装・fixture済み（音声経路を含む）。readAhead修正後の天気調査はlive成功。失敗時の読み上げのliveは未確認 |
| [codex-sdk-task-artifact-plan-2026-10-14.md](.archived/codex-sdk-task-artifact-plan-2026-10-14.md) | 共通KanbanとCodex SDK。P1〜P3とP4の隔離commit/pushは記録済み。改訂7の終了確認は実装し、ブラウザなし全件検証はpass。全子孫停止は未保証。P5は継続 |
| [kanban-claude-code-plan-2026-10-14.md](.archived/kanban-claude-code-plan-2026-10-14.md) | Claude Code実行。P1〜P3は実装・固定試験済み。実 `claude` のフック確認は記録済み。実 LARM の自然言語受入は未実施 |
| [web-research-cache-implementation-plan-2026-10-09.md](.archived/web-research-cache-implementation-plan-2026-10-09.md) | 第15〜17章のキャッシュとToolchain接続は記録済み。調査メモは未実装。公開Webは後続のguidedが正本 |
| [delegated-coding-implementation-2026-10-09/](.archived/delegated-coding-implementation-2026-10-09/README.md) | 01のタスク基盤は archive 済み。02の実CLI隔離と03のlive（Codex CLI を直接起動する runner と coding-supervision）は 2026-10-31 に中止し、コードを削除（[unreferenced-code-cleanup-plan-2026-10-31.md](.archived/unreferenced-code-cleanup-plan-2026-10-31.md) C6）。Codex は SDK 版で動く。04の会話配送、05のモーダル、07は未完了。06はfixture範囲のみ |
| [improvement-plan-2026-10-10.md](.archived/improvement-plan-2026-10-10.md) | 改善手順の初版。延期項目は第2版へ移管済み。残件は第2版の再確認節 |
| [improvement-plan-2026-10-10-r2.md](.archived/improvement-plan-2026-10-10-r2.md) | 第2版。2026-10-17再確認で FE-15 の bundle budget は入っていた。FE-4、VO-16、DT-11、DT-13のpeer、CI保留は残る。FE-9の対象画面は置換済み |
| [test-quality-improvement-options-2026-10-15.md](.archived/test-quality-improvement-options-2026-10-15.md) | Replay・JiTTest等の評価候補。2026-10-16時点でも未導入 |
| [external-apps-artifacts-implementation-plan-2026-10-09.md](.archived/external-apps-artifacts-implementation-plan-2026-10-09.md) | 外部アプリの汎用契約。実装前。個別アーティファクトは別計画で実装済み |
| [avatar-expression-context-design-2026-10-09.md](.archived/avatar-expression-context-design-2026-10-09.md) | 表情とTTS感情の設計。接続済みのLaya判断は別計画。チャンク判断とヒステリシスは未実装 |
| [decision-model-benchmark-design.md](.archived/decision-model-benchmark-design.md) | 初版スクリプトは実装済み（[scripts/decision-bench/README.md](../scripts/decision-bench/README.md)）。実時間保持とGPU/NPU利用率は未実装。製品経路には未接続 |

## archive 済み(spec/.archived/)

アーカイブ済み文書の一覧は [`.archived/README.md`](.archived/README.md#アーカイブ済み文書一覧2026-12-19-に-specreadmemd-から移動) へ移動しました（2026-12-19）。

## 検証記録・レビュー・資料

| 場所 | 内容 |
| --- | --- |
| [verification/](verification/) | 機能ごとの検証記録(fixture、live、実機器を分けて記録)と画面キャプチャ |
| [reviews/](reviews/) | コードレビューの記録 |
| [design/](design/) | 設計画像 |

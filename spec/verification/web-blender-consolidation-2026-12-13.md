# Web Blender 集約の実装と確認結果

2026年12月13日　[設計](../.archived/web-blender-consolidation-2026-12-13.md)・[実装計画](../.archived/web-blender-implementation-plan-2026-12-13.md)・使い方（`docs/web-blender.md`、[2026-12-19 廃止](../retire-web-blender-person-model-pipeline-collaboration-2026-12-19.md)）

## 変更範囲

- **Eumenes**　基準版 `41e65667`。アプリの登録と会話の入口を Web Blender 第2版に統合した。旧担当のセッションを終了し、旧定義、作品、全保存版、会話別の未保存原稿、過去の成果物リンクを保全した。インスタント3Dモデルは独立したまま利用できる。
- **Web Blender**　基準版 `7f83bbf`。作品と版を分け、既存シーンを最初の作品に割り当てる。履歴、選択、支点、検査条件を作品単位で扱う。両画面にライブラリ、部品の表示切替、実測、版指定の出力を追加した。
- **以前の作品を再開するとき**　Eumenes の一覧で旧版を選び、Sculta で再検査して候補と保存時の値を比較する。採用時に保存先を結び付ける。未採用の旧原稿は Eumenes に残る。削除操作は一覧から外す。保存済みの版は残る。

## 固定データによる検証

個人の作品や設定を試験用に複製せず、空の一時 SQLite と合成データを使った。変更前の部分試験は Eumenes 50件、Web Blender 34件が通過した。

| 対象 | 実行内容 | 結果 |
| --- | --- | --- |
| Web Blender | `bun run verify` | 45件、498検査が通過。型検査、整形、ビルドも成功 |
| Eumenes | `bun run typecheck`、`bun run toolchain:bundle -- check apps/web-blender/web-blender.bundle.json` | 型エラーなし。登録済みの定義と一致 |
| アプリと旧作品 | `bun test ./apps/web-blender/ ./api/application/media/model-archive.test.ts` | 12件通過 |
| 会話・記憶・旧作品 | `bun test ./api/domains/memory/test/ ./api/domains/dialogue/test/ ./api/application/media/model-archive.test.ts` | 784件通過 |
| 画面報告 | `bun x --no-install vitest run web/src/workspace/useScreenReporter.test.tsx` | 2件通過 |

各行に重複する試験がある。集計は実行単位で示した。

作業中の別変更を含めないよう、基準版と今回の変更を合わせた一時ディレクトリで次の検証を行った。

```sh
bun run verify -- --domain web-blender --domain parametric3d --domain capabilities --domain tool-runtime --domain resources
```

Bun 548件、Web 16件、DesignSystem 7件が通過した。対象外の警告は依存境界2件、行数2件、整形2件、未使用の import 1件。会話と記憶はサーバーを別途立ち上げる検証を避け、上表の各ドメイン試験で確認した。

### 確認した境界

- 新規環境と旧登録済み環境でそれぞれ2回起動した。通常の登録で旧担当は0件、Web Blender は1件。旧 bundle は変更前のファイルとバイト単位で一致した。
- [引継ぎ試験](../../api/application/media/model-archive.test.ts)で同名作品、52版の履歴、別会話の下書き、破棄済み原稿、旧リンクを確認した。他の会話を指定した下書きの取得は拒否された。
- 作品の再編集、名前変更、復元、削除、競合、再送、未採用候補の扱いを確認した。学習無効時は記録を追加せず、同じ作品を再保存して削除した後もその作品の有効な記録は1件だった。
- 実際に Sculta で形状を評価した。接触を失った椅子は指定角度を満たしても検査に合格しない。保存済みの GLB・PNG、STL の面数と長さ、3MF のモデルと単位、OBJ の座標、STEP の形状記述を調べた。

## 消音した Chromium での通し確認

両アプリのビルドを2画面で開き、HTTP とイベント配信を試験用の Hono にプロセス内で接続した。推論は固定応答、形状計算は実 Sculta。一時 DB を使った。作品管理の操作は[ブラウザ試験の共通手順](../../tests/browser/web-blender-library.ts)で確認した。

- **新規環境**　スタンドの背板を選び、会話から15度を10度に変更した。傾斜と接触の検査を通して採用し、別部品を手動で2 mm動かした。会話のリンクで第2版に戻り、その版の STL、OBJ、STEP、GLB、四面図、3MF をダウンロードした。作業を再開すると両画面が第3版になった。
- **更新環境**　旧作の第1版を比較して破棄し、第2版を採用した。名前を変更して旧第3版を採用し、移行後の前の版を閲覧しても別画面は変わらないことを確認した。復元、空作品の作成と切替、削除、部品の表示切替、下書きの比較と破棄、会話から別作品として80 × 80 × 5 mmの台座を作成するところまで通過した。
- **旧リンクと接続断**　過去の会話の旧 URI から同名2件のうち該当作品を開いた。接続断では表示のデータ種別が合わず一覧を開けない問題を修正した。再試験で52版のうち第7版の原稿と実測を閲覧し、再検査ボタンの無効化と接続回復後の自動再表示を確認した。

## 開発環境での確認

利用者の許可を受けて隣の Web Blender で `bun run dev`、Eumenes で `bun run dev:apply` を実行した。API と Web の反映に成功した。

- Web Blender の既定ポートは4318。消音した Chromium で読み取りだけを許可し、現在の版の描画とライブラリのサムネイル表示を確認した。
- Eumenes のアプリ一覧に Web Blender 第2版が1件、インスタント3Dモデルが1件あり、旧担当の入口はなかった。実際のイベント配信で更新を受け、両サービスのシーン・作品・版を照合した。作品別履歴、保存版の GLB ハッシュ、旧作一覧の API も確認した。
- **未確認**　利用者の実作品を使った採用・書き換え、実際の推論サービスを使う会話、専用の試験サーバー群を起動する [Playwright 試験](../../tests/browser/web-blender.spec.ts)全体の実行は行っていない。今回の Chromium 確認には外部 MCP と CLI を同時に使う通し操作を含めていない。

## 切り戻す場合

受付を止め、旧担当の登録と起動経路を含む版を用意し、旧登録の有効化を確認する。両 DB は保持し、過去のコピーで上書きしない。新しい作品、採用した版、旧作との対応を残し、終了したセッションを再実行しない。実環境での切り戻しは行っていない。

# 運用と継続性

第三者が保守を引き継げるよう、日常の保守・障害対応・保全の手順をまとめる。製品の仕様や判断方式は変えない。

## 保守の基本

- 変更前に対象 domain を決め、変更後は影響する利用側 domain も含めて `bun run verify -- --domain <name>` をローカルで実行する。fixture、live、実機器の結果は分けて記録する（[verification.md](verification.md)）。
- domain の業務判断・SQL・試験は各 domain に置く。下位 domain は上位 domain を参照しない。複数 domain の保存は単一 writer の transaction と公開操作で行う（[domains.md](domains.md)）。
- ツールチェーンの追加・改訂は bundle＋登録 adapter のデータドリブン形式で行う（[toolchain-extension.md](toolchain-extension.md)、[toolchain-extension-verification.md](toolchain-extension-verification.md)）。
- LLM・音声・画像・音楽の profile 名とモデル名はコードに書かない。SQLite に保存した設定と catalog から実行時に得た値だけを使う。

## 障害調査

1. `bun run logs -- --level warn` から始める。
2. runId・jobId・HTTP の `X-Request-Id` で JSONL を絞る（[logging.md](logging.md)）。
3. ログに会話本文・音声・認証情報・設定・Provider の生応答を渡さない。
4. 性能の切り分けは [performance.md](performance.md) の測定手順を使う。

サーバーの停止・起動・再起動は、利用者の明示的な許可を得てから行う。

## 保全

- 本体の既定 DB は `data/eumenes.sqlite3`（`EUMENES_DB` で変更）。同じディレクトリの `projects.sqlite3` が全プロジェクトを保持する。両DB、`data/keys/` 内の鍵、Memory/Worldの忘却journalを一緒に保全する。
- `bun run db:backup` は API 停止中に DB のバックアップを作る（起動中は拒否される）。作り方は [logging.md](logging.md) の「DBの手動バックアップ」。
- LARM の接続先は SQLite に保存済みの設定が正本。接続先の環境変数を要求したり、同じ接続先を利用者に再確認したりしない。

## 旧Canvas作品の保管と再表示

Canvasアプリの旧画面へのリンクは共通の利用不可表示になる。過去の会話に残る候補提示の通知と、保管した保存作品の一覧はそれぞれ参照できる。

保存作品は DB のディレクトリにある `retired-canvas/<退避世代>/` に保管する。`index.json` に作品名、作品 ID、現在版、版履歴を記録している。再表示する場合は `provenance.json` の固定版を使い、保管した `store.json` の複製を独立版の専用データディレクトリに置く。利用者の機器のループバックで作品一覧を開き、索引の作品と版を選ぶ。プレビューは独立したオリジンで実行する。[撤去時の保全・照合記録](../spec/.archived/canvas-app-retirement-plan-2026-12-06.md#7-保全と撤去の実施結果)

## バックアップからの復元

バックアップは、圧縮した SQLite ファイルだけである。`data/keys/settings.key`（`EUMENES_KEY_DIR` を使っている場合はそのディレクトリ、`EUMENES_SECRET_KEY` を使っている場合はその環境変数）は含まれない。鍵がないと、暗号化して保存した認証情報は読めない（[settings.md](settings.md)）。

既定の DB は `./data/eumenes.sqlite3` で、`EUMENES_DB` があればそのパスを使う。手動バックアップは DB と同じディレクトリに `<DBファイル名>.manual-<時刻>.bak.zst` として置かれる。同じ時刻ですでにファイルがあるときは末尾に `-1`、`-2` と付く。起動時に未適用の migration がある場合は、その直前に `<DBファイル名>.pre-migration-<時刻>.bak.zst` を作る。手動と起動時のどちらも、新しいものから3件だけ残す。`.zst` の付かない `.bak` は、圧縮を入れる前のものか、圧縮に失敗したもので、そのまま SQLite ファイルとして読める。

DB は WAL モードで開く。実行中の変更は `<DBパス>-wal` と `<DBパス>-shm` にあり得る。API は `<DBパス>.owner.lock` を排他で取る。ロックを取れないときは起動も `bun run db:backup` も拒否する。

1. 利用者が API を止める。
2. 本体とプロジェクトの両DB、それぞれの `-wal`・`-shm` を別名に退避する。WAL を残したままファイルを差し替えると、退避前の変更が復元先に載る。
3. 同じ手動バックアップで出力された `backupPath` と `projectBackupPath` の組を、`bun run db:unpack <バックアップ> <展開先>` で、それぞれ本体のパスと同じディレクトリの `projects.sqlite3` へ展開する。展開先にファイルがあるときは上書きせずに止まる。別の時点のファイルを組み合わせない。分離前のバックアップに戻す場合だけ、本体のバックアップ単体を戻し、起動時に専用DBを再作成する。
4. その DB と同じ時点の鍵（`data/keys/`、または当時の `EUMENES_KEY_DIR` / `EUMENES_SECRET_KEY`）を使う。
5. 利用者が API を起動する。
6. `bun run logs -- --level warn` で起動時の警告を確認する。

このコードが知らない migration が DB に記録されていると、起動は `migration_unknown_applied` で拒否する。新しい版の DB を古いコードで開いた場合がそれにあたる。拒否は migration を適用する前に起きる。

忘却journalも復元対象に含める。既定の `memory-forget-journal.jsonl`、同じ場所の `world-forget-journal.jsonl`、旧版のblock journalが残っている場合はそれも保全する。`EUMENES_MEMORY_JOURNAL` / `EUMENES_WORLD_JOURNAL` を指定した環境ではその実ファイルを使う。DBを古いbackupへ戻す場合も、保全できている最新の忘却journalを失わないようにする。復元後のrecoverで後から忘却した参照元を再失効させる。journalを失った古いDBだけでは、その後の忘却を再構成できない。

長期記憶のまとめを利用する環境では、同じ場所にある `<忘却 journal のパス>.review.jsonl` も最新のものを保全する。古い DB に戻すと、記憶の保留と本人が確認した解除を起動時に再適用する。`review_journal_inconsistent` が出た場合は、DB が記録した照合点を含む最新のファイルを確かめる。[記憶の保護記録](memory.md#重複した長期記憶のまとめ)

2026-11-06、検証専用のDB・鍵・ダミー認証情報で、backupと別ディレクトリへの復元を実施した。会話と未着手job、暗号化credentialの読取り、鍵欠落/別鍵の拒否、新しいmigrationを持つDBの拒否、異なる世代のWAL/SHMの退避、古いDB＋最新Memory journalによる参照失効を確認した。忘却はAIの参照元を失効させる契約であり、元の会話ログの物理削除とは異なる。実製品のDB/鍵を複製した演習ではない。Worldのjournal復旧は別のworld domain試験で扱う。[全体課題の記録](../spec/project-issues-2026-11-06.md)と `api/application/backup-restore.test.ts` を参照。

## 受入の状態管理

- 音声 MVP は実機器の3往復受入を通すまで完成を宣言しない（[acceptance.md](acceptance.md)）。
- README の実装表と受入表は、検証のたびに対象コミットと日付を合わせて更新する。

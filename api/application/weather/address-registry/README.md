# 天気予報の町名索引

出典はデジタル庁の[アドレス・ベース・レジストリ 全国町字マスター](https://www.digital.go.jp/policies/base_registry_address)（[利用規約](https://www.digital.go.jp/policies/base_registry_address_tos)）。配布元の2026年12月17日UTC更新のデータを加工した。現行町字から大字・町名と丁目を抽出し、全国地方公共団体コードの先頭5桁で市区町村・都道府県に結び付けた。町字ID、座標、郵便番号、住居番号は収録していない。

配布元の全国ZIPか、CSV一件を収めたZIPを取得し、ヘッダーに記載された版の日付を指定して生成する。出所・原本のSHA-256・行数は索引にも収録する。

```sh
python3 scripts/weather-town-index.py mt_town_all.csv.zip YYYY-MM-DD api/application/weather/address-registry/towns.json.gz
```

# H0　現行基準・既存差分・担当別出力

2026年12月13日 07:08:56 JST 照合。担当 H、利用側、**基準固定済み**。[全体計画](../../../sdk-refactoring-2026-12-13/README.md)・[分担](../../../sdk-refactoring-2026-12-13/sessions.md)・[H 担当票](../../../sdk-refactoring-2026-12-13/eumenes.md)。

## 目的・範囲・完了条件

画像・音楽・Excalidraw の現行の推論接続と合成例を固定し、IF が変更前の試験を開始できるようにする。CX の文脈計算と ME の記憶検索も参照版を固定する。H0 の完了条件は基準・差分・参照ファイル・担当と出力先の特定。固定例の実測は各担当の提供記録と H1 の受領記録に残す。

| リポジトリ | ブランチ | 基準 commit | 開始時の状態 |
| --- | --- | --- | --- |
| Eumenes | `main` | `6ff5e3ebfddf1aba3e7521731cb074f4691092ed` | 追跡済み既存変更28ファイル、stage 済み変更0。下記に未追跡の既存作業と計画も記録 |
| eumenes_memory | `main` | `5bd64540726d065d060cb752ea3e78942eeee6eb` | 照合時、作業ツリーと index は clean。H は読取りのみ |

IF1 の比較元は基準と一致した `inference`・`image`・`music`・`excalidraw` のコードと各固定試験。H は基準 commit と担当差分を隔離し、並行作業の結果に初回 SDK の判定を広げない。

## 担当と記録先

| 票 | 担当・編集範囲 | 成果の場所 |
| --- | --- | --- |
| H0・H1 | Eumenes H。H1 の本体試験と必要な接続は `api/application` | このファイル、`spec/verification/sdk-refactoring/H/H1-6ff5e3eb.md` |
| IF1・IF2 | Eumenes IF。3利用先と inference の契約・domain 試験。共有組立ては H へ | `spec/verification/sdk-refactoring/IF/IF1-6ff5e3eb.md`、`spec/verification/sdk-refactoring/IF/IF2-6ff5e3eb.md` |
| CX1 | Eumenes CX。文脈計算の現行例と公開型案 | `spec/verification/sdk-refactoring/CX/CX1-6ff5e3eb.md` |
| ME1 | eumenes_memory ME。フィルター適用後の検索比較と公開型案 | `../eumenes_memory/spec/reviews/sdk-refactoring/ME1-5bd6454.md` |

## 参照と既存の接続

- `scripts/domains.ts` は inference を Tier 2、画像・音楽・Excalidraw と memory を Tier 3、dialogue を Tier 5 に置く。3利用先の backend に inference の公開口への依存辺がある。 `scripts/boundaries.ts` は import・再公開・文字列の動的 import・型 import を解析する。相対パス以外は `@/`、`~/`、`api/`、`web/` の禁止 alias を除き読み飛ばす。非リテラルの動的 import は違反。配布公開先の追加検査は H4。
- `server-core.ts` の `buildCore` が `createInference` を一度生成する。 `server-services.ts` → `server-media.ts` の `buildMedia` で同じ実体を `createImage`、`createMusic`、`registerDrawingOperations` に渡す。Excalidraw のセッション管理には `createExcalidraw`、計画には `operations.ts` を使う。HTTP への引渡しは `server-app-services.ts` と `app-modules.ts`。提供側の公開口は `api/domains/inference/index.ts`。利用する操作は確保・実行・採用。
- IF の固定例は画像・音楽の `service.test.ts` と3利用先の `capacity-wait.test.ts`。H は `api/application/media/` にある image・music・excalidraw の E2E と共有組立て・失効の application 試験を対象とする。
- CX の純粋計算は `api/infrastructure/context-budget.ts`。inference の contracts から再公開され、dialogue・larm・memory・agent-runtime も使う。ME は `recall-score.ts`、`recall.ts`、`contracts/recall.ts` と既存試験を参照する。忘却を各 domain へ引き渡す登録口は `server-wiring.ts` の `registerForgetPurges`。

## 開始前からある作業

- Web Blender の変更先は `apps/web-blender/`、アプリ共通登録、`docs/web-blender.md`、`scripts/web-blender-fixture-server.ts`、`tests/browser/web-blender*`、3D・画面観察の Web コードと共有 resource・toolchain。共有の `server-app-services.ts`、`app-modules.ts`、`toolchain.fixture.ts` にはアプリのルート配線がある。
- Curiosity の変更先は `api/application/agency/curiosity-*`、dialogue の専門担当・世代確定周辺と `api/domains/dialogue/test/curiosity-receipts.fixture.ts`、tool runtime の契約、`scripts/verify-curiosity.ts`、`spec/curiosity-implementation-plan-2026-12-13.md`、`vendor/curiosity/`。 `package.json` と `bun.lock` にその依存差分がある。 `scripts/domains.ts` には Web Blender と Curiosity 等の試験登録がある。
- SDK 計画の `spec/sdk-refactoring-2026-12-13/` は開始時点で未追跡。共有の `spec/README.md` に既存の文書登録差分がある。

追跡済み既存作業28ファイルを対象にした `git diff --no-ext-diff --binary HEAD -- <表のパス>` の SHA-256 は `ef8b89a008498f9feb36af25f00e5c7d61be37015c0f3db018b7ffa2ae9dd32a`。未追跡パスとこの票の追加分は計算外。

<details>
<summary>既存差分の作業ツリー SHA-256</summary>

| パス | SHA-256 |
| --- | --- |
| `api/application/app-modules.ts` | `64f33e214dac6dda3dc62a9ffbde52d1f916b20b6b6adcbc354a1842e88b9eeb` |
| `api/application/resources/wiring.ts` | `6f4c889268c1a85ebf13ff089c7e401039a64df0327efe13475825434b9bfd90` |
| `api/application/server-app-services.ts` | `87109d3b9c1b346fbb3087cd0d78b2dd8b7c296ca1c6615f94cedb2b1a7581dd` |
| `api/application/toolchain/capability-seed.test.ts` | `709f1b4a4610cb3b73d150a125250d5babd3da71c2ba07b15ef5a3a8569656f7` |
| `api/application/toolchain/specialist-port.ts` | `3ab415696f69951a19fffb0962c2d78b51b84dcaea55537c507ea62db2449dc0` |
| `api/application/toolchain/toolchain-resources.fixture.ts` | `c7909cfbf36d80c9041a6dd7eb7c2c61347f57a5e7a6d96d9a6cc11a289f5209` |
| `api/application/toolchain/toolchain.fixture.ts` | `d788345ac4034662b6d0c962e65e85d222406e1705a1fb49a151e15db5169337` |
| `api/domains/capabilities/builtin/resource-kinds.ts` | `49b35d2b5d5dd55099035d3031bc52f4719feb2c548d10d74fd2f4455611b9af` |
| `api/domains/capabilities/test/resource-kinds.test.ts` | `b8f2ce2f4bb9e3268cfb2f9ed0e947118cf8faa534fe3dc06cffe7c2e144d974` |
| `api/domains/dialogue/contracts/index.ts` | `67dbe97d015d1406d6b86ae1262969f89e62d742c2395990d01d277b1ab088b6` |
| `api/domains/dialogue/contracts/specialist.ts` | `0b89ff31cbb537cdc8a59a12705f5fc3edf27f5fc5567226477c519d9e4d1a99` |
| `api/domains/dialogue/service/generation-settle.ts` | `07eb04efa73c405b712eb9ce4eee17fd09cd3ce813fa292838266cc22fbc6b6d` |
| `api/domains/dialogue/service/intake.ts` | `2f6a086c67e80ed3f1c653baa3cee24848a913325aae9611b8bec8a0f5922282` |
| `api/domains/dialogue/service/resource-context.ts` | `c40abb05608e7d7076c1927eaae17daf88d73e27715ab596091a4f3d0a747c9f` |
| `api/domains/dialogue/service/specialist-invoke.ts` | `6865b462df1d33bc632348ae46a5ca17365436a455c5c6aea0dd10ac75ddd774` |
| `api/domains/tool-runtime/contracts/adapters.ts` | `4688e39966318675e5e76eb11a6fdaacc79534e9a5f8e70c88f4518b1c3bd770` |
| `apps/README.md` | `bb29b9a7ee18308c42dd1c33043056255cd55371aaf50d24a492a95c10cb36d5` |
| `apps/schemas.ts` | `1647c613449ec4246f28c964b6504dd7351679ecd7d7aea607dec01dd9c90faa` |
| `apps/server.ts` | `60897e517a40f01f03950c636d6db929b2c9fe5707ae3db59ae460ac405cf490` |
| `apps/views.ts` | `9ca1587d43534e401f2d83a621eadfdf8ea57d5675fd17bc76f65abd36edbd12` |
| `apps/web.ts` | `092b990b412d37e82a5c6e4e784f80ea807042365d03ccc4b679dbadf2d36083` |
| `bun.lock` | `327b718983af632401c43c9fa77b10ec587191a7a0892be7bcfdacc2a052d781` |
| `package.json` | `3532efb45f2bd1c9fa4b544ffb8060980972eaa25dc8dc3ff696992f0a0e8b86` |
| `scripts/domains.ts` | `65b7ac17cb8f3a1e8d0b30489146921e5776b71eb3cc3c5b63c3b9a89cd15509` |
| `spec/README.md` | `2de75a374ad797eaf06efbba12d9b74a2bb5b6637babb297f56dfbf7bfc76168` |
| `web/src/domains/parametric3d/Parametric3dViewer.tsx` | `e4cbfb8e34be1992c375940f1f74d96c619c22ef4dc546dc9c463f0b107ee959` |
| `web/src/domains/parametric3d/cad-scene.ts` | `aea99ed0cfa21ac9ebc8209fa30c7fc9a77a45f972a4d4a8e7c701706a45d684` |
| `web/src/domains/toolchain-artifacts/screen-observation.ts` | `e715fad239ff9a61c01ea6f370d0adcc7d31265994c8d1d8e6c9d0b2761981cd` |

</details>

<details>
<summary>担当が固定する基準ファイルの SHA-256</summary>

Eumenes の `git show 6ff5e3eb:<path>` の実バイト。表の作業ツリーは開始時に同じ内容だった。

| パス | SHA-256 |
| --- | --- |
| `scripts/boundaries.ts` | `fcccb4d035fae686d453839d83c9f577cdf3ce3fe73e6366516e97688d98b034` |
| `api/application/server-core.ts` | `3406a1abe83716f8f0abab3ae75e670d12332b18075975f4f0dc3c2c268640ad` |
| `api/application/server-media.ts` | `fb5afea706ac4c187fccd522b47a6afae2a5ba3486ad3063210904454c184f86` |
| `api/application/server-services.ts` | `d8df8a6cee6591b59052e51fdbb14fb762d804287a96c649bf6bee159c639e90` |
| `api/application/server-wiring.ts` | `9a87821df42b55e7721837b1ac95009a4ea67c0fd64bf624ffe3a356ebf2cb07` |
| `api/domains/inference/index.ts` | `68c6c3cb86635586207b40bedd7f1379d74f6c22ad0807b3b8baa3af08b96d2a` |
| `api/domains/inference/contracts/index.ts` | `a85bea157cd1dea21732ebba7285bbd4748b663a6c7803b5f2e61998b5001d1c` |
| `api/domains/inference/service/index.ts` | `3b1eaf04b409e91fbe170a960613c4e065a54048c6dbb4e7acd4cf77560d5523` |
| `api/domains/inference/service/request-operations.ts` | `c423bc0b23642db68b116bcdb5e6c22dcdd9d729470c61eb9acee05edd809068` |
| `api/domains/inference/test/inference-control.test.ts` | `eb2a919acf918bf55051bdb8e894748201269077365ca099d79c41475923850a` |
| `api/domains/image/index.ts` | `7cc3f33813e5dab4bf9f999ff88bbd09f40df59a6e416b8bc51df20155da9d42` |
| `api/domains/image/service/index.ts` | `ae705ff7546abcbc76464ed0fcdd7c5627b4297749aecfd2bc229bc7760be890` |
| `api/domains/image/service/handlers.ts` | `b0bf8aec3a0286b403bac70f62ff42ab49d358a2c6e2dbc491c6e1c9fc02932c` |
| `api/domains/image/test/service.test.ts` | `8eb125a3b879dee01d3178d025c149c868076fe99e1173a1feb2b82ac9b777c3` |
| `api/domains/image/test/capacity-wait.test.ts` | `9580a586cd7909d2c5ac7b729a9bfaabfe9321309520e399736c210a41d26773` |
| `api/domains/music/index.ts` | `225d9cc61697c21ae06824acf8234a11a55cf806679af6dbb51f44fda91c4bb9` |
| `api/domains/music/service/index.ts` | `21d75cc7007260b7f13fa1526d4f871ca93400965138c6b8b37efa039c399aa5` |
| `api/domains/music/service/handlers.ts` | `6678231ace200685ed3172fd7cabf095f320c94b11a14c084d1d0944e6bbbcd6` |
| `api/domains/music/service/playback.ts` | `401397c41d5a0d11e59c58d00ee3f21614fbba4f9997d5115452d890b97a3a11` |
| `api/domains/music/test/service.test.ts` | `33dc44983d72a5802ff745042257886319e97c7b72137cab356f6df772dbe1cb` |
| `api/domains/music/test/capacity-wait.test.ts` | `bcab9739edfa34b02a6b342a6ec839b986df6859c620044b7b49ea3c1ff6b963` |
| `api/domains/excalidraw/index.ts` | `94bfd4804b968f5a5e515b56a4c8d5648425f7a8e6f0303032d66e380d04c5de` |
| `api/domains/excalidraw/service/index.ts` | `f9cedb2bda0bdfb1a0d38c86fd66f306514dd1935ac955216207f7895bdd9f50` |
| `api/domains/excalidraw/service/operations.ts` | `212c74fadcab6f87a236f242f3aa1387076e5dd9848ce70ee6261bbe3c323ff0` |
| `api/domains/excalidraw/test/capacity-wait.test.ts` | `b65d9b5d8ed65778bdbfc786b1be565fc161f223be99f54f9cd4a9de6e0fbd4b` |
| `api/application/media/image-e2e.test.ts` | `b6e6b9af8ef340d90dcd2e01327aab32477e9e8787339af3210e07f040debf07` |
| `api/application/media/music-e2e.test.ts` | `85cde479697d572c166083ddbc52aeae589d4760d7aad11d601f4fed90f431a4` |
| `api/application/media/excalidraw-e2e.test.ts` | `93221452726b9be0e951f99f958109d7ba590211e5f36d40749957c5cc3a6a5d` |
| `api/application/media/image.fixture.ts` | `ddeae509e4fbd2e1d1bd480c9f3692f823bde246a0225206f7bfe4b4b5ad85e0` |
| `api/application/media/music.fixture.ts` | `49e3f4567eaef9a7d297708fc5348e426082e3185432efca2c1b4bca8c6f5b7d` |
| `api/application/media/excalidraw.fixture.ts` | `c4aa395c0059daf6795f96e74c606e2846614306ee3b745df735a202a31d216b` |
| `api/infrastructure/context-budget.ts` | `c0b1381c6760f71a93302969255f48d356d37a68b71eb597aec7cfd1689b9988` |
| `api/domains/inference/contracts/context-budget.ts` | `d74e752736bfc74e956a9d515b262bd1115def1a64e2655ff31627577c1de6fa` |
| `api/domains/inference/test/context-budget.test.ts` | `9d5c1576c781a8aa64107dffe008f6436299cd4fc1bbe3df2f40ea3ab5a473c6` |
| `api/domains/inference/test/context-fit.test.ts` | `99c732ffca70c6459e71a9ba5de23c54a04fe6f257cff61f0e4b83503fa3a0e2` |
| `api/domains/larm/test/context-exact.test.ts` | `db7f87ad67056e3945d4d4b4601339858752366e74147046ec38e397f0b132e6` |
| `api/domains/dialogue/test/conversation-input.test.ts` | `561317a705e4359882444d44f1ba2ddcad9f3a296ccc0e46457e50b80f49359f` |
| `api/domains/memory/service/recall-score.ts` | `76ff32b052df094755e369b29893ea0237ceca5b24fe3af21db10d238e72cb3a` |
| `api/domains/memory/service/recall.ts` | `4d4b6703c0e76aae7db429026b2c1f1b8708cdd941bd7c777a441035545642fd` |
| `api/domains/memory/contracts/recall.ts` | `728db719cc32006d7454ee7699be8181946762679c7262e12cb972282132f466` |
| `api/domains/memory/test/recall.test.ts` | `e3753d0a1b49035da73a61d8a302c0a5b3280b7255caadc745cc3145816abf20` |
| `api/domains/memory/service/context-window.ts` | `0a3148f314464c0a812a59fbf5ac47af4a5e3dc6b83ea600566dd06cbce6a80e` |
| `api/domains/memory/service/shared-host.ts` | `3dd34e27bf88ff384d3377f5e812d0ec7ffd43c1133c9444ae9226aee83bc10d` |

</details>

<details>
<summary>Memory の配布実体・開発元と初回計画の SHA-256</summary>

| パス | SHA-256 |
| --- | --- |
| `vendor/eumenes-memory/eumenes-memory-0.0.6-a16777d3f9d9.tgz` | `a16777d3f9d953f90dc60554da6446a29d8de81c8c128daeda823dec809ebec7` |
| `vendor/eumenes-memory-host/eumenes-memory-host-0.2.2-f0408abf80d4.tgz` | `f0408abf80d48165882a828bba4c6eb2743dc520f06a33cac992b403a8833f93` |
| `../eumenes_memory/src/index.ts` | `f4d17f5d20962941487927fd80a2c9029a0f788eea2debea4959b60b3624da89` |
| `../eumenes_memory/src/domains/state/repository/search-index.ts` | `682d5ce4c10638ef133c844b40d89ab91dbbbeef3aa720a8fec47a00fce45214` |
| `../eumenes_memory/docs/host-guide.md` | `1ec9bfd89f5c4cc24fda0e891cb055edd33ab53fbd1264db774f4e1898eb65cf` |
| `spec/sdk-refactoring-2026-12-13/README.md` | `bf238b229b497e396edac037c9f2ed9e009a85d2060c61048c17319f85857665` |
| `spec/sdk-refactoring-2026-12-13/sessions.md` | `f431f64908b54f2c67485d73e2a01c9d1b4d4a4642c96b1bf372a9d983c557de` |
| `spec/sdk-refactoring-2026-12-13/contracts.md` | `6037de164ab2aabe4e307b5235761835015221ba0ba234fbd8d71813f593e293` |
| `spec/sdk-refactoring-2026-12-13/eumenes.md` | `919a38b83842182b6a66fbbe5c3cd807df5ca7765d76dfb745e949ce2d9612dd` |
| `spec/sdk-refactoring-2026-12-13/release.md` | `08e5bbb39a44f1aa9a633dffcc659b71206670f0658048add5c92f030efa9ef8` |
| `spec/sdk-refactoring-2026-12-13/inference.md` | `4ea38ba92352fb07d727a574e89638cd63213d1841c4a81a379f4c37bb22dc58` |
| `spec/sdk-refactoring-2026-12-13/context.md` | `fd47c57428abe006f8c8608d0fbd26d61c4a1c989e85ae60c8f24aa50bb8b678` |
| `spec/sdk-refactoring-2026-12-13/memory.md` | `48832da31b39b00865966633ad16544500c983e0a05f090379fc31e5d58d2bba` |

</details>

## 測定状態

基準の照合は `git status --short --branch`、`git rev-parse HEAD`、`git diff --cached --name-only`、上記の差分・個別 SHA-256。Bun 1.4.4。H0 作成時点の旧版 fixture の実測・既知失敗は未受領。IF1 の結果と H の固定コピーでの結果は H1 に記録する。live・実機器・通常環境は未実施。

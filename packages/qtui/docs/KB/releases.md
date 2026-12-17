# oc_core 发布记录（KB）

> 每次发布一行：tag / 源提交 / 内核 / 平台产物 / SHA256 / 冒烟结论。发布流程见 `../ops/release-runbook.md`；版本规则见 `v2-upgrade-roadmap.md` 6.1。
> 构建说明：同尺寸产物的字节内容不可复现（构建含非确定性），**以发布时 `.sha256` 侧车为准**。

| 日期 | tag | 源提交 | 内核 | 产物（平台） | SHA256 | 冒烟 |
|---|---|---|---|---|---|---|
| 2026-10-11 | `oc-headless-v0.1.0`（bootstrap 别名，冻结不回写） | `d42ac37bf4` | 2.0.26 | `oc_core-2.0.26-windows-x64.exe`（188,766,208 B） | `8D380B7553A52D3276A72D0D4FAC924DBC83F8EEF5D268335D83756C849D9883` | 独立复测通过（审计记录，见 `v2-upgrade-roadmap.md` 2.2） |
| 2026-10-11 | `oc-headless-v2.0.26` | `5f2b7ed4ed`（审计修复提交；tag 指向本记录提交） | 2.0.26 | `oc_core-2.0.26-windows-x64.exe`（188,766,208 B）+ `.sha256` | `ccdc8e9b89b4983f7cb4174c1464f24b3dd42e2d23dfd41f0d6845b28c81c79e` | `oc:smoke` PASS（info 200 + 版本一致 / 无凭据 401 / `server.connected` / stderr 空） |
| 2026-10-11 | `oc-headless-v2.0.26.1` | `f85ead60f9`（客户端 e2e 测试；tag 指向本记录提交） | 2.0.26 | 复用 `oc_core-2.0.26-windows-x64.exe`（内核未变；188,766,208 B） | `ccdc8e9b89b4983f7cb4174c1464f24b3dd42e2d23dfd41f0d6845b28c81c79e` | 客户端真实模型 e2e：`tst_v2_session` PASS（Zen `ling-3.1-flash-free` 流式回复 `hello from oc_core`）；ctest 3/3；`oc:sync --skip-typecheck` 工具链验证通过；`oc:contract` / `oc:smoke` PASS；CI `38127834212` 三平台全绿（Windows 2m47s / macOS 1m7s / Ubuntu 2m47s，产物 `oc_core-{Linux,Windows,macOS}` 含 `.sha256`） |
| 2026-10-29 | `oc-headless-v2.2.0` | `c32c227981`（同步上游 V2 2.2.0；tag 指向本记录提交） | 2.2.0 | `oc_core-2.2.0-windows-x64.exe`（227,193,344 B）+ `.sha256` | `8b022fb7d2db2266c64629fac70af4d0752c0e650e0d7d597a4282d21182d2ec` | `oc:contract` PASS（130 路径；较基线新增 12 条信息性路径）；`bun run typecheck` 36/36；`oc:build` 产出 216.7 MB；`oc:smoke` PASS（`/api/info` 200 + 版本 2.2.0 / 无凭据 401 / `server.connected` / stderr 空）；CI **待补**：仓库 GitHub Actions 被禁用（dispatch HTTP 422），恢复后补跑 |
| 2026-10-31 | `oc-headless-v2.2.5` | `2f409d1682`（同步上游 V2 2.2.0 → 2.2.5；tag 指向本记录提交） | 2.2.5 | `oc_core-2.2.5-windows-x64.exe`（234,496,512 B）+ `.sha256` | `f864f46d0dd459e187cc7c5b395d4f4ea041bd456eb0638c11c5190844c0ddbe` | `oc:contract` PASS（138 路径；较基线新增 20 条信息性路径）；`bun run typecheck` 36/36；`oc:build` 产出 223.6 MB；`oc:smoke` PASS（`/api/info` 200 + 版本 2.2.5 / 无凭据 401 / `server.connected` / stderr 空）；CI **待补**：仓库 GitHub Actions 被禁用（dispatch HTTP 422），恢复后补跑 |
| 2026-11-02 | 仅本地（无标签） | `29ab8a48a1` | 2.2.5 | `oc_core-2.2.5-windows-x64.exe`（238,231,040 B）+ `.sha256`、`build.json` | `a61ab0ded89aa76811dbc837bf6850bfeb9401218d021a6c543ce8b3b0e16724` | 官方 `dev@67139d6827` 同步；trim、客户端重新生成及契约门禁通过；根检查 36/36、SQLite 回归 8/8；隔离系统临时目录与随机端口下，info 200/版本一致、无凭据 401、SSE `server.connected`、stderr 空均通过；不推送、不运行远端 CI |
| 2026-11-18 | [`oc-headless-v2.3.0`](https://github.com/joe-ieta/OpenCode.My/releases/tag/oc-headless-v2.3.0) | `e932b3241b`（上游 `dev@0220248dc1`） | 2.3.0 | `oc_core-2.3.0-windows-x64.exe`（240,005,120 B）+ `.sha256` | `112af101f1792e23485717a401f5716d0515a1a38f4ec0adc9d48bf26bf73031` | 完整检查 36/36，14 个稳定 API 契约项和 187 个定向测试通过；Windows 本地版本、info HTTP 200、SSE `server.connected` 通过，公开下载已核验；GitHub Actions 被禁用（dispatch HTTP 422），三平台矩阵待补 |
| 2026-12-17 | [`oc-headless-v2.5.1`](https://github.com/joe-ieta/OpenCode.My/releases/tag/oc-headless-v2.5.1)（正式版） | `06f08e5bb8`（合并上游 `dev@d37b10ce1f`） | 2.5.1 | `oc_core-2.5.1-windows-x64.exe`（252,176,896 B）+ `.sha256` | `a19923c9dfdb84addd8c2543f996c2572e25ebf312a06cc0332f317730f55031` | `bun run check` 36/36；`oc:trim` / `oc:contract`（14 项稳定 API 契约）/ `check:drift` 通过；`oc:smoke` PASS（版本/info 200、无凭据 401、SSE `server.connected`、stderr 空）；已发布为非预发布正式版 |

## 备注

- `v0.1.0` 与 `v2.0.26` 产物尺寸相同但哈希不同：构建不可字节复现，发布以侧车哈希与复测为准。
- Zen 默认模型 `exo-free` 已弃用（410 `ModelDeprecated`）；端到端与演示使用 `opencode/ling-3.1-flash-free`（免费）或自配模型。
- 后续发布模板：`<tag> | <commit> | <kernel> | <artifact>(<bytes>) | <sha256> | <smoke>`。

## 2026-11-02 本地同步说明

- 从 `origin/oc-headless@ec1894086f` 拉取，吸收官方上游新增 84 个提交；合并提交 `cc14ebab3d`。SQLite 使用官方 Effect 客户端并保留数据库文件名诊断；本地回归断言按新客户端的 `executeValues` / `connect` 操作名更新，仍验证路径及 SQLite 错误码。
- 公开协议同步后从 `packages/client` 重新生成客户端，无实质差异；稳定 API 契约通过，不刷新基线。
- Windows 无符号链接权限，完整检查时临时展开 `packages/app/src/custom-elements.d.ts` 的目标内容，检查后恢复占位文件，未将平台处理写入源码提交。
- 已将当前顶层 GitHub 仓库约定同步到本分支。源码、记录、版本标签与二进制全部保留本地，不向任何远端推送。

## 2026-11-25 Windows x64 本机发布

- 内核 2.4.1；构建源提交 `b64c41e645fe8e76a7cd8b0556ca7292d99f4bff`，官方上游 `b5dba31bf20d758d86871af65d206a197d411a0c`。合并最新 dev，保留 V2 headless 补丁。
- `oc_core-2.4.1-windows-x64.exe`（251430400 B），SHA256：`4d40e653033d823bd654be3def3a38f21fa66cbb5af6e9831800055a80b7102e`；稳定文件 `oc_core.exe`、两份校验侧车及 `build.json` 已同步到主工作区 `artifacts/oc/`。
- 验证：check: 37/37；contract: 14 stable API entries; 34 added paths; PASS；clientGeneration: PASS；smoke: version/info 200 / unauthenticated 401 / SSE server.connected / empty stderr。全部使用隔离目录、临时数据库、随机凭据及独立端口。
- 按用户选择仅本机发布，未推送分支或标签、未创建远端 Release，未更改 Latest。

## 2026-11-25 Windows x64 本机发布

- 内核 2.4.1；构建源提交 `3fda511575d6e4d0ceea3e15f962cfd981e925af`，官方上游 `acce96c36e7a90c5b28eb106e628e84cba86d61d`。合并最新 dev，保留 V2 headless 补丁。
- `oc_core-2.4.1-windows-x64.exe`（251430400 B），SHA256：`4d40e653033d823bd654be3def3a38f21fa66cbb5af6e9831800055a80b7102e`；稳定文件 `oc_core.exe`、两份校验侧车及 `build.json` 已同步到主工作区 `artifacts/oc/`。
- 验证：check: 37/37；contract: 14 stable API entries; 34 added paths; PASS；clientGeneration: PASS; final upstream change does not alter API；smoke: version/info 200 / unauthenticated 401 / SSE server.connected / empty stderr。全部使用隔离目录、临时数据库、随机凭据及独立端口。
- 按用户选择仅本机发布，未推送分支或标签、未创建远端 Release，未更改 Latest。

## 2026-11-26 Windows x64 本机同步与重建

- 源码 `8054fd9075d46998f37d99ac7528a2fb01e21801`；上游 `5e000543a6b25da9e239bbfc39a74ababab58b50`；内核 2.4.1。仅本机保存提交及产物，无远端分支、标签或 Release 推送。
- 完整检查 37/37、客户端生成、14 项稳定 API 契约和隔离 Windows 冒烟通过（info 200/版本一致、无凭据 401、SSE 连接事件、stderr 空）。
- `oc_core-2.4.1-windows-x64.exe`：251791360 B，SHA256 `88f453106182d8af32b9d052efd26d35b888e368190682c258ed4ed1821aa7df`。主工作区 `artifacts/oc/` 提供稳定文件、版本文件、校验侧车和 `build.json`；原 3fda511575 构建保留在 `history/3fda511575/`。

## 2026-12-02 Windows x64 本机重建

- 内核 2.4.3。构建源码为 `7ea4303147b96b5c78c3b2bb6bd53c686fc356a4`，包含官方 `upstream/dev@a29a810267`，保留本地 Windows 重建历史。
- `artifacts/oc/rebuild-20261202-2.4.3/oc_core-2.4.3-windows-x64.exe` 为 243609600 字节，SHA-256 为 `5ae0ced544cc68722733d0031fb296f26571a0701917a490bbdd7f05a3b8ed84`。同目录保存校验文件和 `build.json`。
- 使用源码中的模型快照，SHA-256 为 `84218d33aacf0f589e872e5854b55f2b27b7a9da71bc7b1ff3bc64023f5f612f`。完整检查 38/38，headless 裁剪及 14 项稳定 API 契约通过。
- 隔离环境冒烟通过，包含版本、信息接口 200、未认证访问 401、SSE `server.connected` 和空 stderr。构建物仅在本机归档。

## 2026-12-17 Windows x64 本机同步与发布

- 内核 2.5.1；构建源提交 `06f08e5bb87f3b2544c776a458f2002e8ffa0105`（合并官方 `upstream/dev@d37b10ce1f`），上游已切换为 Rune 桌面，本线保留最小差异 headless 构建与 `packages/qtui`。
- `artifacts/oc/oc_core-2.5.1-windows-x64.exe`（252,176,896 B），SHA-256 `a19923c9dfdb84addd8c2543f996c2572e25ebf312a06cc0332f317730f55031`；稳定文件 `oc_core.exe`、两份校验侧车及 `build.json` 已同步到主工作区 `artifacts/oc/`，历史版本保留于 `history/` 与 `rebuild-20261202-2.4.3/`。
- 验证：`bun run check` 36/36；`oc:trim` PASS；`oc:contract` PASS（14 稳定 API 契约项）；`check:drift` PASS；`oc:smoke` PASS（版本/info 200、无凭据 401、SSE `server.connected`、stderr 空）。
- 本机验收阶段按默认流程未推送；同日按用户正式发布授权推送 `oc-headless` 分支与标签 `oc-headless-v2.5.1`，创建非预发布 GitHub Release（Windows x64 正式版，资产为版本化二进制与 `.sha256`）；未上传其他平台产物。

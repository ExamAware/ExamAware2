# HarmonyOS PC (OHOS) 开发指南

本文档使用AI生成，建议喂给Agent阅读或者作为参考资料。

桌面端采用多目标架构：共享业务代码只依赖平台能力声明，具体平台差异集中在主进程平台适配层、预加载桥接与插件 SDK 能力契约中。标准 Electron 平台行为保持不变，HarmonyOS PC 使用同一套桌面构建产物。

HarmonyOS 原生工程采用“应用覆盖层 + 本地 vendor 缓存 + 生成工作区”的方式管理：仓库只跟踪 ExamAware 的应用级覆盖文件，不跟踪上游 Electron OHOS 框架源码和二进制。

## 仓库结构与生成工作区

```text
platform/ohos/
├── README.md                 # vendor 缓存、覆盖层与命令说明
├── vendor.json               # 固定 vendor 版本、归档名、内部目录与 SHA-256
├── app/ohos_hap/**           # 仅 ExamAware 应用级覆盖文件（纳入版本控制）
├── .vendor-cache/            # 本地 vendor 归档/解压缓存（git 忽略）
└── .workspace/ohos_hap/      # 生成工作区：vendor + 覆盖层（git 忽略）
```

- `platform/ohos/vendor.json` 固定 Electron OHOS 运行时版本（当前 `37.3.0-20261113.1`，Electron 37.3.0 OHOS，Node ABI v138）、归档文件名、内部 `libelectron_138.tar.gz` 及 SHA-256。
- vendor 框架（`libelectron/ohos_hap` 下的 `electron`、`web_engine` ETS/配置/资源/`.so`）与运行时 payload 不提交到仓库；`pnpm ohos:prepare` 从本地归档解压到缓存后再与覆盖层组装到 `platform/ohos/.workspace/ohos_hap`。
- `platform/ohos/app/ohos_hap/**` 只包含覆盖路径：`AppScope/app.json5`、图标与字符串、`electron/src/main/module.json5`（`examaware` scheme、EntryAbility 窗口元数据）、权限 `usedScene`（`web_engine/src/main/module.json5`）、快捷方式 bundleName 以及忽略规则适配。当前没有自定义 ETS 覆盖；vendor ETS 保持原样。
- `web_engine/src/main/resources/resfile/`（Electron 运行时 payload、`.pak`、locale、ICU、V8 snapshot 等）只存在于生成工作区；`resfile/resources/app/` 由准备脚本重置为空占位目录，再由桌面构建同步写入。
- 顶层 `harmony/` 若存在，仅视为本地遗留构建产物/用户数据，已被 git 忽略，不是源码来源。

## 获取和更新 vendor

### 自动下载（推荐）

首次执行 `pnpm ohos:prepare` 时，如果本地没有归档、已解压 vendor 或缓存，脚本会自动从 `platform/ohos/vendor.json` 的下载元数据获取归档，无需用户自行寻找 Electron OHOS 预编译包，也不需要每个终端导出环境变量：脚本会自动读取仓库根目录 `.env.local`（复制 `.env.example` 后按需填写，git 忽略）。

- 发布地址：`vendor.json` 的 `downloadUrl` 指向 GitHub Release 标签 `ohos-vendor-37.3.0-20261113.1` 下的资产 `v37.3.0-20261113.1-release.zip`。
- 镜像：可在 `downloadUrls` 中追加镜像 URL，脚本按顺序尝试。
- 缓存位置：校验通过的归档保存到 `platform/ohos/.vendor-cache/v37.3.0-20261113.1-release.zip`（git 忽略），设置 `EXAMAWARE_OHOS_VENDOR_CACHE` 时保存到该目录。归档约 354 MB，只需下载一次，后续复用已解压缓存。
- 完整性：自动跟随 HTTP 重定向、显示下载进度、先校验 SHA-256 再将临时文件原子重命名到目标位置；失败不会留下半成品归档。
- 维护者操作：GitHub Release 资产需要维护者上传一次（见下文“发布 vendor Release 资产”）。在上传之前自动下载会给出明确错误，仍可使用下方本地来源。

本地来源优先级高于下载，支持以下可移植方式（不需要硬编码路径）：

1. `.env.local` 或环境变量设置 `OHOS_VENDOR_DIR=/path/to/extracted/libelectron/ohos_hap`（或其 `libelectron/` 父目录）。
2. `.env.local` 或环境变量设置 `OHOS_VENDOR_ARCHIVE=/path/to/v37.3.0-20261113.1-release.zip`。
3. 仓库本地缓存（离线推荐）：将 `v37.3.0-20261113.1-release.zip` 放到 `platform/ohos/.vendor-cache/v37.3.0-20261113.1-release.zip`（git 忽略）；解压缓存 `platform/ohos/.vendor-cache/37.3.0-20261113.1/ohos_hap` 会自动复用。
4. 在 `.env.local` 设置 `EXAMAWARE_OHOS_VENDOR_CACHE=/path/to/cache-dir`，并在该目录放置归档，或预放置解压结果 `<cache-dir>/37.3.0-20261113.1/ohos_hap`。
5. 用户目录下的 OS 缓存：`<home>/.cache/examaware/ohos/`（归档或解压缓存）。

下载覆盖项：

- `OHOS_VENDOR_URL=<url>`：替换 `vendor.json` 的主下载地址。
- `OHOS_VENDOR_URLS=<url1>,<url2>`：用逗号或空白分隔的镜像列表替换下载地址列表。
- `OHOS_VENDOR_OFFLINE=1`：禁止联网下载，要求已有本地归档或 vendor 来源。

`pnpm ohos:prepare` 使用 Node 库（`adm-zip` 与 `tar`，不依赖 `unzip`/`tar`/`cp` 等 shell 命令）解压归档、校验 `vendor.json` 中的 SHA-256，并按 `vendor.json` 的 `version` 缓存到 `<cache>/37.3.0-20261113.1/ohos_hap`。随后将 vendor 与 `platform/ohos/app/ohos_hap` 合并复制到 `platform/ohos/.workspace/ohos_hap`。解压时排除 vendor `docs/` 与 `lib.unstripped/`。首次解压后缓存会自动复用，后续 `pnpm ohos:prepare`、`ohos:sync`、`ohos:build`、`ohos:build:hap` 无需任何环境变量。

更新 vendor 时：

1. 获取新的 Electron OHOS 归档，更新 `platform/ohos/vendor.json`（version、archiveName、innerArchive、vendorPath、sha256、downloadUrl、downloadUrls）。
2. 替换本地缓存归档（`platform/ohos/.vendor-cache/`），或在 `.env.local` 更新 `OHOS_VENDOR_ARCHIVE` / `OHOS_VENDOR_DIR` 指向新版本。
3. 执行 `pnpm ohos:prepare`，比较新 vendor 与 `app/ohos_hap/**`，只调整确实需要的应用覆盖文件。
4. 只提交 `vendor.json`、`app/ohos_hap/**`、文档与脚本；不要提交 vendor 文件或二进制。

### 发布 vendor Release 资产（维护者）

自动下载依赖 `vendor.json` 中的 Release 资产地址。维护者需要将现有归档上传一次（不纳入版本控制）：

```sh
gh release create ohos-vendor-37.3.0-20261113.1 "<path-to-v37.3.0-20261113.1-release.zip>" \
  --repo ExamAware/ExamAware2 \
  --title "OHOS vendor 37.3.0-20261113.1" \
  --notes "Electron 37.3.0 OHOS runtime vendor archive."
# 如果标签已存在：
gh release upload ohos-vendor-37.3.0-20261113.1 "<path-to-v37.3.0-20261113.1-release.zip>" \
  --repo ExamAware/ExamAware2
```

临时覆盖可运行 `node packages/desktop/scripts/prepare-ohos-project.mjs --archive <path>`、`--vendor-dir <path>` 或 `--force`。

## 架构

- 共享能力契约：`packages/desktop/src/shared/platform/capabilities.ts` 定义 `PlatformCapabilities`、`ScreenWakeLock`、`NativeSystemCapabilities` 与 `DesktopPlatformBridge`。
- 主进程平台层：`packages/desktop/src/main/platform/` 中的 `electron.ts` 实现标准 Electron 适配，`ohos.ts` 实现 HarmonyOS 适配，`index.ts` 根据运行时目标选择唯一适配器。
- 预加载与渲染进程：预加载脚本通过 `window.api.platform` 暴露能力标志与原生系统能力；渲染进程通过 `@renderer/runtime/platform` 读取能力，业务组件不直接判断平台字符串。
- 插件 SDK：`packages/plugin-sdk/src/api/capabilities.ts` 导出 `PlatformApi`、`PlatformCapabilities` 与 `NativeSystemApi`，插件可通过 `context.api.platform.capabilities` 与 `hasCapability` 查询平台能力，并通过 `nativeSystem` 访问可选的原生系统集成。

主要能力差异：

| 能力                     | 标准 Electron         | HarmonyOS                        |
| ------------------------ | --------------------- | -------------------------------- |
| 共享与投送（Cast/Share） | 启用                  | 关闭                             |
| 发现页                   | 启用                  | 隐藏                             |
| 标题栏 overlay           | Windows/macOS 启用    | 关闭，使用原生窗口边框           |
| 托盘原生菜单             | 右键弹出              | 原生 StatusBarViewExtension 菜单 |
| 单实例锁与 activate 事件 | 启用                  | 由 UIAbility 管理，不注册        |
| 硬件加速                 | 启用                  | 关闭，使用软件渲染               |
| 深链协议注册             | 注册 `examaware` 协议 | 由 `module.json5` 注册           |
| 播放器屏幕常亮           | 无操作                | `powerSaveBlocker` 防止息屏      |
| 原生系统设置             | 不可用                | 通知、文件目录、应用信息         |

## 环境要求

- Node.js >= 22.22.1 与 pnpm 10.18.2
- DevEco Studio 与匹配 `compatibleSdkVersion 6.0.0(20)` 的 HarmonyOS / OpenHarmony SDK
- DevEco Studio 自带的 `hvigorw` 与 `ohpm`（`pnpm ohos:build:hap` 会自动执行 `ohpm install --all`）
- 本地 Electron OHOS 37.3.0 归档文件（由 `pnpm ohos:prepare` 自动下载或通过上述任一来源提供）
- 无需 Git LFS；仓库不跟踪 `.so` 文件

可选环境变量（写入仓库根目录 `.env.local` 即可，无需每个终端导出）：

| 变量                          | 说明                                                                       |
| ----------------------------- | -------------------------------------------------------------------------- |
| `OHOS_VENDOR_ARCHIVE`         | 指向本地 vendor 归档（zip 或内部 tar.gz）                                  |
| `OHOS_VENDOR_DIR`             | 指向已解压的 `libelectron/ohos_hap`（或其 `libelectron/` 父目录）          |
| `OHOS_VENDOR_URL`             | 替换 `vendor.json` 的自动下载主地址                                        |
| `OHOS_VENDOR_URLS`            | 用逗号或空白分隔的镜像地址列表替换下载地址列表                             |
| `OHOS_VENDOR_OFFLINE`         | 设为 `1` 时禁止自动下载，要求本地归档或 vendor 来源                        |
| `EXAMAWARE_OHOS_VENDOR_CACHE` | 自定义 vendor 缓存根目录                                                   |
| `OHOS_HAP_PATH`               | 使用已有的自定义生成工作区；不存在时 `prepare` 会生成到该路径              |
| `EXAMAWARE_HMOS_OUTPUT`       | 覆盖桌面解包输出目录（默认 `packages/desktop/out/hmos`）                   |
| `DEVECO_STUDIO_HOME`          | DevEco Studio 安装目录；`build-hmos-hap` 也会检查常见 OS 安装位置与 `PATH` |
| `DEVECO_SDK_HOME`             | HarmonyOS SDK 目录（默认 `$DEVECO_STUDIO_HOME/sdk`）                       |

## 常用命令

标准桌面开发与构建不受 OHOS 配置影响：

```sh
pnpm install
pnpm dev
pnpm build
```

OHOS 目标命令：

```sh
# 首次准备：需要时自动下载，解压 vendor 归档并组装生成工作区
pnpm ohos:prepare

# 准备生成工作区并同步已构建的 out/hmos 产物
pnpm ohos:sync

# 构建共享桌面资源、准备生成工作区并同步资源
pnpm ohos:build

# 构建资源后调用 DevEco hvigor 组装未签名 HAP
pnpm ohos:build:hap

# 构建并同步资源后输出 DevEco Studio 运行指引
pnpm ohos:dev
```

说明：

- `pnpm ohos:prepare` 对应 `packages/desktop/scripts/prepare-ohos-project.mjs`：优先定位本地 vendor（`.env.local` 覆盖、仓库 `.vendor-cache` 归档/解压缓存或 OS 缓存）；都没有时按 `vendor.json`（或 `OHOS_VENDOR_URL`/`OHOS_VENDOR_URLS`）自动下载归档到缓存（设置 `OHOS_VENDOR_OFFLINE=1` 时跳过），校验 SHA-256 后解压并复制 vendor + 覆盖层到 `platform/ohos/.workspace/ohos_hap`。默认复用 vendor 版本与覆盖层摘要均匹配的工作区，不需要 vendor 缓存或网络；vendor/覆盖层变化或 `--force` 才刷新。刷新时先停止 DevEco Run/编译，完成后在 DevEco Studio 重新加载项目。支持 `--archive <path>`、`--vendor-dir <path>` 与 `--force`。
- `pnpm ohos:sync` 先执行 `prepare:ohos`，再将桌面解包应用同步到 `<workspace>/web_engine/src/main/resources/resfile/resources/app`。
- `pnpm ohos:build` 依次执行 `electron-vite build`、`prepare:package`、`prepare:ohos`、`electron-builder --dir --config.asar=false --config.directories.output=out/hmos` 与资源同步。
- `pnpm ohos:build:hap` 在 `build:hmos` 之后运行 `scripts/build-hmos-hap.mjs`，先在生成工作区调用 DevEco `ohpm install --all`（Windows 为 `ohpm.bat`）生成 `oh_modules`，再调用 `hvigorw`（Windows 为 `hvigorw.bat`）执行 `assembleHap`，并将未签名 HAP 重命名到 `<workspace>/electron/build/default/outputs/default/examaware-harmonyos-pc-unsigned.hap`。
- `pnpm ohos:dev` 构建资源并同步后输出 DevEco Studio 运行指引；OHOS 运行时是本地 Electron 分支，`electron-vite dev` 热更新不适用，桌面代码修改后需重新执行该命令，再在 DevEco Studio 中运行 `electron` 模块。
- `build-hmos-hap` 通过 `DEVECO_STUDIO_HOME`、常见 OS 安装位置和 `PATH` 定位 `hvigorw`/`hvigorw.bat` 与 `ohpm`/`ohpm.bat`，并在 `hvigorw` 前自动执行 `ohpm install --all`；缺少 SDK、hvigor 或 ohpm 时会给出可操作的错误信息。
- 标准 `pnpm dev` 与各平台打包命令保持原有行为。

## 持续集成

`.github/workflows/ohos.yml` 是独立于标准桌面构建的 workflow。只有设置仓库变量 `OHOS_RUNNER` 时才会运行，未设置时任务直接跳过，不影响托管 CI。

自托管 runner 要求：

- 已安装 Node.js 22、pnpm 10.18.2
- 已安装 DevEco Studio 与对应 HarmonyOS SDK（通过 `DEVECO_STUDIO_HOME` / `DEVECO_SDK_HOME` 或常见安装位置提供）
- 通过仓库变量 `OHOS_VENDOR_ARCHIVE` 提供 vendor 归档路径，或提前将归档/解压缓存放入 runner 的 `platform/ohos/.vendor-cache/` 或用户缓存目录；也可在 runner 可访问 Release 资产时使用自动下载
- 可访问 `pnpm install --frozen-lockfile` 所需的依赖与 `@electron/asar` 构建环境

工作流会先构建 `rpc`、`core`、`player` 与 `plugin-sdk`，再执行 `pnpm ohos:build`（内部自动准备生成工作区并同步资源）与 hvigor HAP 组装，并上传未签名 HAP。

## 需要真实工具链验证的项目

以下内容无法仅靠标准桌面环境验证，需要在安装 DevEco Studio / HarmonyOS SDK 的机器与 2in1 真机上确认：

- `hvigorw assembleHap` 生成的未签名 HAP 可通过 `pnpm ohos:build:hap` 验证；签名、安装与真机运行流程仍需在 2in1 设备上确认
- HarmonyOS 运行时下 `systemPreferences` 提供的通知授权、目录授权、文件访问持久化与应用信息入口
- HarmonyOS 原生托盘菜单（StatusBarViewExtension）点击与弹窗行为
- 播放器窗口在 HarmonyOS 上的防息屏效果、全屏与置顶行为
- 深链 `examaware://` 由 `module.json5` 注册后的拉起链路
- 使用软件渲染时编辑器、播放器与插件窗口的绘制稳定性
- Electron 37.3.0 在 HarmonyOS 本地运行时与标准平台上的实际运行兼容性

# ExamAware2 知试

一款易用、跨平台的大屏考试信息展示工具.

![1764471277655](image/README/1764471277655.png)

![1764471408023](image/README/1764471408023.png)

![1764471428131](image/README/1764471428131.png)

## 启动开发模式

```bash
pnpm i
pnpm dev
```

或：

```bash
pnpm web:dev
```

## HarmonyOS PC 构建

（本部分由 AI 生成，本人确认应该是可用的，不可用请鞭打自己的 agent 修理一下，如果能修复并**经过人工审查后**提 pr 就再好不过了）

桌面端支持标准 Electron 与 HarmonyOS PC 双目标，构建脚本、能力契约与 DevEco 工程要求见 [docs/ohos-development.md](docs/ohos-development.md)。首次使用执行 `pnpm ohos:prepare` 即可：本地没有 vendor 归档时会自动下载约 354 MB 的预编译包到 git 忽略的缓存，之后复用已解压缓存，无需每个终端配置环境变量。常用命令：

```bash
pnpm ohos:prepare
pnpm ohos:build
pnpm ohos:build:hap
pnpm ohos:dev
```

标准开发与打包仍使用 `pnpm dev` 与原有各平台 `build:*` 命令，两者互不影响。

## IDE 开发与多仓库联调

（本部分由 DeepSeek 生成，可适度参考并灵活规划）

### 本地环境变量（一次配置，无需每个终端导出）

Node 脚本启动时会自动读取仓库根目录 `.env.local`、`.env` 与 `platform/ohos/.env.local`（均被 git 忽略），且不会覆盖当前终端已有的环境变量。首次使用复制 `.env.example` 为 `.env.local` 并按需填写即可；多数情况下无需任何变量：

- 本地控制协议默认使用兄弟仓库 `../ExamAware2-Projects/examaware-control/packages/control-protocol/src`。
- OHOS vendor 归档由 `pnpm ohos:prepare` 自动下载到 `platform/ohos/.vendor-cache/` 并解压，之后复用缓存；也可手动放入该目录或按 `.env.example` 配置本地来源。
- DevEco Studio 与 SDK 自动探测常见安装位置，必要时在 `.env.local` 设置 `DEVECO_STUDIO_HOME` 或 `DEVECO_SDK_HOME`。

推荐目录布局（多仓库配置使用相对路径，假定三个仓库位于同一父目录）：

```text
Projects/
  ExamAware2/                              # 本仓库（桌面端 monorepo）
  ExamAware2-Projects/
    examaware-control/                     # ExamAware Control 集控
    examaware-plugin-baozhong-exam-clock/
    examaware-plugin-ringtone-factory/
```

### VS Code

在仓库根目录打开 `ExamAware2.code-workspace`，即可同时加载桌面端、集控和两个插件仓库，并安装工作区推荐扩展（Vue (Official)、ESLint、Prettier、EditorConfig、Container Tools）。

- **任务**：`Tasks: Run Task` 中提供桌面端开发/构建/类型检查、`core` / `rpc` / `player` / `web` 的构建与开发、预构建与监听、测试、lint、文档开发，以及 `ExamAware: Control DB Up`、`ExamAware: Control DB Migrate`、`ExamAware: Control Dev Stack`、`ExamAware: Desktop Dev`、`ExamAware: Build Both`、`ExamAware: Full Stack` 等跨仓任务。`ExamAware: Full Stack` 会同时运行集控开发栈和本地协议源码模式下的桌面端开发。
- **调试桌面端**：先运行 `Desktop: Dev (Inspect)`（监听 Node inspector `5858` 与 Electron remote debugging `9222`），再在「运行和调试」中选择 `Desktop: Electron Main`、`Desktop: Electron Renderer` 或复合配置 `Desktop: Electron Main + Renderer` 附加。集控服务端可先运行 `Control Server Dev (Inspect)`，再附加 `Control: Attach to Server`；工作区还提供复合配置 `ExamAware: Attach Desktop + Control Server`。

### WebStorm / IntelliJ IDEA

- 打开本仓库根目录作为主项目，顶部运行配置会读取 `.run/` 中的共享 Shell 配置：`Desktop Dev`、`Desktop Dev (Local Protocol)`、`Desktop Build`、`Desktop Type Check`、`Libraries Prebuild`、`Test`、`Lint`、`Docs Dev`。集控及插件仓库各自也提供 `.run/` 配置。
- 如需在同一窗口跨仓跳转，可用 `File | Attach Project…` 附加其他仓库；注意 JetBrains 的附着项目符号对主项目可见但反向不可见，且附着项目的运行配置会被忽略，所以需要使用某个仓库的 `.run` 配置时，请将该仓库单独打开为主项目（或独立窗口）。
- 在 Settings → Languages & Frameworks → JavaScript Runtime 中对各项目选择 Node.js `>= 22.22.1` 与 pnpm `10.18.2`。多根工作区的 TypeScript 版本可在命令面板执行 `TypeScript: Select TypeScript Version` 选择工作区版本。
- `Desktop Dev (Local Protocol)` 等终端任务依赖 shell 能解析 `node` 与 `pnpm`。Linux/macOS 可使用默认 shell；Windows 建议使用 PowerShell 7 或 Git Bash。

### 同时开发桌面端与集控

1. 确保集控本地数据库可用并完成迁移：在集控仓库执行 `pnpm db:up`、`pnpm db:migrate`（或使用工作区任务 `ExamAware: Control DB Up` / `ExamAware: Control DB Migrate`）。
2. 启动集控开发栈：在集控仓库执行 `pnpm dev`（或工作区任务 `ExamAware: Control Dev Stack`，会启动协议监听、服务端与控制台）。
3. 启动桌面端开发：
   - 使用已安装的 `@dsz-examaware/control-protocol` 依赖：`pnpm dev`（或工作区任务 `ExamAware: Desktop Dev`）。
   - 同时修改控制协议源码：使用下方的本地协议源码模式。
4. 也可以直接运行工作区任务 `ExamAware: Full Stack` 一次启动集控 + 本地协议源码模式桌面端。前端控制台可通过 `http://localhost:5174` 访问（按集控仓库实际端口为准），桌面端开发窗口由 Electron 自动打开。

### 更新 `@dsz-examaware/control-protocol` 依赖

桌面端当前通过 Git 依赖引用集控仓库中的协议包。更新协议版本时：

```bash
pnpm --filter @dsz-examaware/desktop update @dsz-examaware/control-protocol
# 或在 packages/desktop 下：pnpm update @dsz-examaware/control-protocol
```

提交前检查并同步 `packages/desktop/package.json`（如引用/版本变化）与 `pnpm-lock.yaml`，CI 使用 frozen lockfile 安装。不要手改 `node_modules` 里的协议包。

### 本地控制协议源码开发模式

需要一边修改 `../ExamAware2-Projects/examaware-control/packages/control-protocol/src`，一边运行桌面端时，用本地协议源码模式即可，无需发布协议或改 `package.json`/锁文件：

```bash
node scripts/dev-local-protocol.mjs --help
node scripts/dev-local-protocol.mjs
node scripts/dev-local-protocol.mjs --inspect 5858 --remoteDebuggingPort 9222
```

- 脚本会定位 `../ExamAware2-Projects/examaware-control/packages/control-protocol/src`，校验 `index.ts` 存在，设置环境变量 `EXAMAWARE_CONTROL_PROTOCOL_SRC` 后启动桌面端开发（等价于 `pnpm desktop:dev`，其余参数原样传给 electron-vite）。也可在 VS Code 运行任务 `Desktop: Dev (Local Control Protocol)` 或 WebStorm 运行 `Desktop Dev (Local Protocol)`。
- 自定义源码位置：在仓库根目录 `.env.local` 中设置 `EXAMAWARE_CONTROL_PROTOCOL_SRC=/path/to/examaware-control/packages/control-protocol/src`（或该目录的 `index.ts`），脚本启动时自动读取，无需在每个终端导出；也可临时在当前终端覆盖。脚本始终会校验入口文件存在并给出明确报错。
- 设置该环境变量后，`packages/desktop/electron.vite.config.ts` 会把 `@dsz-examaware/control-protocol` 及其 `./exam-config` 子路径 alias 到本地源码，并在 main/preload 中排除外部化、在 renderer 中直接打包源码；同时允许开发服务器读取兄弟仓库源码目录。未设置时完全保持现有已安装 Git 依赖行为，生产构建和 CI 不应设置该变量。
- 也可直接验证本地 alias 构建：`EXAMAWARE_CONTROL_PROTOCOL_SRC=/path/to/examaware-control/packages/control-protocol/src pnpm --filter @dsz-examaware/desktop build`。默认（未设置环境变量）的构建命令保持 `pnpm build` / `pnpm --filter @dsz-examaware/desktop build` 不变。macOS/Linux 也可用相对路径，Windows 请按 shell 语法设置环境变量。
- 说明：源码 alias 作用于 Electron Vite 的运行时打包（main/preload/renderer）；`tsc` / `vue-tsc` 类型检查仍以已安装的 `@dsz-examaware/control-protocol` 类型声明为准，若同时修改了协议类型，请先更新依赖或在 TypeScript 中按需使用对应源码路径，确认类型检查也通过后再提交。修改完成后取消该环境变量即可恢复默认安装依赖行为。

## 集控项目去哪里了？

集控项目已迁至 [ExamAware-Control](https://github.com/ExamAware/ExamAware-Control)，开发与部署文档请查看独立仓库。

## 版权与开源

本项目由 hello8693 开发并享有著作权，已完成软件著作权登记（登记号 2026SR1176623，证书号 软著登字第18390904号）。项目以 GPL-3.0-only 开源，详见 [COPYRIGHT.md](COPYRIGHT.md) 与 [LICENSE](LICENSE)。

## 用户讨论社区

QQ 群： 901670561

智教联盟论坛板块：[ExamAware 板块](https://forum.smart-teach.cn/t/examaware)

# LiinoKit 桌面应用开发框架设计与实施计划

> 状态：设计提案，尚未实现。仓库事实引用以代码路径和符号为准。LiinoKit 是工作框架品牌，`@liinokit/*` 是提议的 npm scope；外部发布前须核实 npm scope 的所有权和可用性。框架包不得使用 `@dsz-examaware/*` scope。

## 1. 结论与决策摘要

**推荐路径：先在 ExamAware2 monorepo 内提取内部通用包，边界稳定且有第二个宿主后，再决定是否拆成独立仓库。** ExamAware2 继续作为第一宿主和迁移验收对象。框架代码先放在 `packages/liinokit/*`，业务代码继续留在 `packages/desktop` 及现有产品包中。

| 路径                    | 优点                                                                                                          | 代价与风险                                                                                                       | 建议门槛                                                                        |
| ----------------------- | ------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| monorepo 内部提取，推荐 | 可直接复用当前代码和测试；迁移时能一起改调用方；不需要现在确定独立仓库的 CI、发布和支持策略；便于保持插件兼容 | 产品和框架仍共享仓库节奏；边界容易被产品导入污染；需加依赖边界检查                                               | 第一阶段开始即禁止框架包导入 `@dsz-examaware/*`，并让 ExamAware 通过新 API 消费 |
| 立即新建框架仓库        | 所有权、发布和依赖边界更显式；可以独立接受贡献                                                                | 当前 SDK 含 ExamAware API 和旧 HostBuilder；跨仓库同步会增加兼容与发布成本；没有第二宿主验证通用性；容易过早抽象 | 暂不采用。只有第二宿主、兼容矩阵、独立构建发布和许可证决策通过后才评估          |

拆仓门槛：ExamAware2 与 `examples/minimal-host` 均只依赖框架公开接口；框架包无产品导入；旧插件兼容夹具验证通过；各包可独立构建和打包；Windows CI 与 OHOS 实际工具链的支持声明有证据；外部发布 scope、许可证和维护人已确认。

## 2. 现状盘点与约束

### 2.1 进程架构与启动

| 层           | 当前实现和已验证事实                                                                                                                                                                                                                                                           | 约束或差距                                                                                                                                                                            |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Main         | `packages/desktop/src/main/index.ts` 在 `app.whenReady()` 中创建 `MainContext`、配置 `WindowManager`、注册 IPC、启动产品服务并创建 `PluginHost`；约第 245-390 行。启动前也有 module-level 平台初始化和协议注册。退出由 `createShutdownCoordinator()` 统一协调，约第 181-220 行 | 这是 ExamAware 产品 composition root，不是中立 HostBuilder。启动中直接依赖 `controlService`、HTTP API、cast、time sync、tray、Electron `app` 和产品窗口                               |
| Preload      | `packages/desktop/src/preload/index.ts` 构建 `DesktopBridge`，在约第 255 行通过 `contextBridge.exposeInMainWorld('api', api)` 暴露 `window.api`                                                                                                                                | Bridge 同时有 files/windows/logging 等桌面 API 和 exam/player/control/cast 等业务 API。约第 32 行从 preload 的 `process.platform` 重算 capabilities，而非消费 main adapter 运行时快照 |
| Renderer     | `packages/desktop/src/renderer/src/main.ts:25-56` 调用 `createDesktopApp()`、安装模块并 mount。`renderer/src/app/createDesktopApp.ts:7-70` 定义最小 `AppContext`、provide/inject、effect disposal 和正序 install、逆序 uninstall                                               | Renderer 有自己的模块生命周期和上下文；与 main 的 `MainContext`、SDK `HostBuilder` 不是统一 host abstraction                                                                          |
| Main Context | `packages/desktop/src/main/runtime/mainContext.ts` 的 `createMainContext()` 暴露 `provide/inject/effect`，并包装 windows、IPC、shortcut、tray、menu、protocol、timer、fs                                                                                                       | `provides` 是字符串或 symbol 到 unknown 的 map；和 SDK token 容器重复但契约不同。上下文包装了很多 Electron 全局 API                                                                   |

### 2.2 DI、插件 SDK 和插件宿主

- `packages/plugin-sdk/src/hosting/serviceCollection.ts` 提供 token 注册、singleton/scoped/transient、`ServiceProvider` 和 dispose；`hostBuilder.ts` 的 `ExamAwareHostBuilder` 组合配置委托、中间件、hosted service、exposure，并构建 `PluginHost`；`hostApplication.ts` 实现 start/stop/dispose。这是**插件内部 host**，不是桌面应用主机 API。
- `packages/plugin-sdk/src/api/plugin.ts:19-95` 定义 V2 main/renderer context 和 `onLoad -> activate -> onReady` 生命周期；停用阶段执行 deactivate、activation disposable、scope dispose、onUnload，并合并清理错误。该生命周期是可复用基础。
- `packages/desktop/src/main/plugins/manifest.ts:52-178` 解析 `package.json.examaware`，按 API 版本 strictness 校验入口、权限、renderer activation、settings schema 和依赖。`resolvePluginPath()` 负责插件目录路径约束，约第 244 行起。
- `packages/desktop/src/main/plugins/compatibility.ts` 计算 semver 兼容；`main/plugins/graph.ts` 负责服务依赖拓扑和 cycle；`main/plugins/loader.ts:14` 的 `PluginLoader` 负责动态导入和 require cache purge。
- `packages/desktop/src/main/plugins/host.ts:245-410` 扫描插件、依赖排序、检查兼容、动态加载并处理 API V2 context；约第 409 行起处理 unload/reload。该类同时导入 Electron、产品 `controlService`、logging、`app`、路径、注册安装器和下载器，边界不是纯框架。
- Renderer 侧 `packages/desktop/src/renderer/src/runtime/desktopPluginHost.ts:170-290` 根据 plugin active 状态、入口和当前 window kind 同步 renderer runtime。它依赖 `window.api.plugins`，并动态 import renderer entry。
- V2 manifest 和 API 权限已有实际边界测试：`packages/desktop/tests/main/plugins/manifest.test.ts`、`compatibility.test.ts`。SDK 的 `tests/lifecycle.test.ts` 覆盖 cleanup 行为。

SDK 是 ExamAware 产品 SDK，不可直接改名当通用 SDK：`plugin-sdk/src/api/contracts.ts` 包含 `ExamConfig`、`PlayerApi`、`ExamsApi`、`ControlApi`、`CastApi`、Time 和产品插件 API。`plugin-sdk/package.json:50-55` 依赖 `@dsz-examaware/core`、`@dsz-examaware/rpc`、archiver、tar；Electron 与 Vue 是 optional peer。`plugin-sdk/src/index.ts:1-3` 同时导出 `hosting`、`rpc`、`api`。`README.md:175-181` 明确旧 HostBuilder 和 V1 helper 是兼容保留，新插件使用 V2。迁移必须保留 `@dsz-examaware/plugin-sdk` 的 V1/V2 既有消费面，不能让既有插件突然改依赖。

### 2.3 配置、窗口、IPC、平台

- `packages/desktop/src/main/config/configStore.ts:21-190` 是 singleton JSON store：`config.json`、懒加载、dotted-key、深合并、100ms debounce、写失败后显式 flush、向所有窗口广播变更。它对危险属性名做过滤，但没有统一 schema/version migration，当前直接 `writeFile`，不是 temp-file + atomic rename。`shared/types/desktop.ts:1` 的 `AppConfig` 是 `Record<string, any>`。
- 产品 plugin preferences 从 main startup 以 `userData/plugins/plugins.json` 初始化（`main/index.ts` 约第 310 行）；插件 settings/config 另由 `PluginHost` 管理。不得将现有 `config.json`、`plugins.json` 或 managed settings 的持久化语义做破坏性迁移。
- `packages/desktop/src/main/windows/windowManager.ts:30-160` 管理按 id 复用、重建、通用 BrowserWindow options、renderer-ready handshake、show/focus 和最终 DevTools 限制。`mainWindow.ts`、`settingsWindow.ts` 是产品窗口 wrapper；`playerWindow.ts` 有播放配置、kiosk/close guard、renderer ACK 等业务规则。当前 WindowManager 是框架候选，但不是中立类型。
- IPC contracts 在 `packages/desktop/src/shared/ipc/channels.ts`；`sender.ts:7-13` 提供 typed event sender；`main/ipc/registerIpcHandlers.ts:24-58` 组装 controllers 和 handlers。`channels.ts` 共享 DTO 仍导入 Electron 类型，例如 `BrowserWindowConstructorOptions`，需从 neutral contracts 清走。`WindowManager` renderer-ready 和 player handlers 以 `event.sender` 验证 sender，应该保留此类边界检查。
- 平台层由 `shared/platform/capabilities.ts:1-95`、`main/platform/types.ts`、`main/platform/electron.ts`、`main/platform/ohos.ts`、`renderer/src/runtime/platform.ts`、SDK `api/capabilities.ts` 共同表达。部分 capability 类型重复维护。Main SDK API context 没有 platform facade，renderer SDK context 则有 `platform`。
- OHOS 特殊行为目前落在 `main/platform/ohos.ts`，包括对 Electron `systemPreferences` 动态反射、目录权限/持久化授权、auto-start、wake lock、关闭 single-instance lock 和禁用硬件加速。`WindowManager` 在 OHOS renderer ready 后额外 focus（`main/windows/windowManager.ts`），这是 adapter/platform policy，不能变成所有调用方的 `if (openharmony)`。
- 仍有散落的 `process.platform`：例如 `main/index.ts`、`main/windows/mainWindow.ts`、`titleBarOverlay.ts`、`trayManager.ts`、`trayWindow.ts`、产品控制注册表。通用能力判断集中到 adapter；确实是产品规则的平台行为留在产品层，但不应复制为框架调用方条件分支。
- renderer theme 使用 `appearance.theme`，如 `renderer/src/app/modules/themeSync.ts:11` 与 `core/themeManager.ts`。主题、branding、logo、TDesign/EAUI 是业务消费者，不属于 framework core。

### 2.4 当前安全和配置约束

插件权限（`packages/plugin-sdk/src/api/permissions.ts`）是 SDK API 调用门禁，不能限制插件 main entry 的任意代码。Main plugin loader 在宿主进程 import 插件。MainContext 默认 `BrowserWindow` webPreferences 设 `sandbox: false`（`main/windows/windowManager.ts`）；产品主窗口还配置 `nodeIntegration: true`。因此当前模型只能描述为**受信插件模型**，不能称作安全沙箱。安全边界需要独立设计，不应靠 manifest permission 名称推断。

## 3. 框架边界与非目标

### 纳入框架

- HostBuilder、AppHost、DI token/容器、生命周期、scope、disposal 和错误聚合。
- 通用插件 manifest normalization、加载/卸载/enable/disable、版本兼容、依赖图、permissions policy hook。
- neutral IPC DTO、transport contract、preload/client adapter、sender/window ownership contract。
- generic config service、schema/migration contract、JSON backend、plugin settings isolation。
- generic window descriptors/handles/manager core、readiness 和生命周期。
- typed extension point、commands/events/menus/routes registry contract。
- platform capability IDs 和 platform operation interfaces；Electron 与 OHOS-Electron 实现。
- renderer runtime 和可选 Vue adapter。

### 明确排除

- 考试、exam editor、exam/player 播放及数据语义。
- 集控、managed policy、enrollment、control agent 和控制服务器。
- cast、发现、共享配置、学校/考试校时。
- ExamAware 主题、branding、素材，以及 `appearance.theme` 的产品策略。
- ExamAware home/editor/player/quick-start/control-bind 等贡献类型和具体 UI。
- ExamAware plugin store/source registry、安装源、下载器业务和 ExamAware manifest namespace。
- reminder sound packs、ExamAware HTTP business API、业务 deep links。
- TDesign、EAUI 和特定 Vue 组件实现。

框架允许宿主用 `registerContributionKind()` 增加自己的业务 contribution kind，但框架 core 不知道其业务语义。权限只限制 host 暴露的 API；除非另行实现 OS/process isolation，SDK permission 不能当作 plugin sandbox。

## 4. 包结构与模块拆分

LiinoKit 是工作框架品牌，`@liinokit/*` 是提议的 npm scope；外部发布前须核实 npm scope 的所有权和可用性。建议目录：

```text
packages/liinokit/
  contracts/
  host/
  electron-adapter/
  renderer/
  vue-adapter/
  plugin-host/
  plugin-sdk/
  plugin-cli/
  testing/
examples/minimal-host/
```

| 包                           | 职责与建议公开出口                                                                                                                                                                                       | 依赖规则                                                                                                                                                |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@liinokit/contracts`        | 纯类型、tokens、DTO、manifest、permission、capability、contribution、window 和 lifecycle contracts；`./index`、`./plugin`、`./platform` 可作为子路径                                                     | zero runtime dependency；不得依赖 Electron、Vue、Node host API 或产品包                                                                                 |
| `@liinokit/host`             | generic app runtime：DI、HostBuilder/AppHost/lifetime/scopes、config service/JSON backend、extension/command/event registries、window manager core、platform interfaces；定义可选 `TrayService` contract | 依赖 contracts 和必要的纯 JS semver/schema 基础设施；不包含 plugin discovery/runtime，不得依赖 Electron、Vue、`@dsz-examaware/core` 或其他产品包        |
| `@liinokit/plugin-host`      | optional main-process plugin discovery、manifest normalization/compatibility、dependency graph、CJS/ESM loader、plugin manager、permission runtime                                                       | 依赖 contracts + host；只有选择插件功能的应用才安装和装配，不得被 host 强制依赖                                                                         |
| `@liinokit/electron-adapter` | Electron main/preload adapters、window provider、IPC transport、标准 Electron platform adapter、OHOS-Electron adapter、Electron/OHOS `TrayService` providers                                             | 依赖 contracts、host；plugin-host integration 为可选 peer/module；Electron 作为 peer/runtime integration                                                |
| `@liinokit/renderer`         | 中立 renderer runtime、IPC client、renderer plugin host、contribution consumers、window context                                                                                                          | 依赖 contracts；不依赖 Vue 或 Electron 主进程对象。renderer plugin host 只消费 main plugin host 暴露的 typed bridge/state，不实现 main discovery/loader |
| `@liinokit/vue-adapter`      | Vue 3 `AppModule` adapter、router/menu adapters、contribution outlet/composables                                                                                                                         | 依赖 contracts、renderer；Vue 3 peer                                                                                                                    |
| `@liinokit/plugin-sdk`       | author API/lifecycle/tokens/manifest helpers；SDK declarations/runtime imports                                                                                                                           | 运行时直接依赖 contracts，不是 zero-dependency package；不得依赖 host internals、Electron runtime 或业务 API                                            |
| `@liinokit/plugin-cli`       | 插件 `create`/`pack` CLI 和模板/打包工具                                                                                                                                                                 | dev tool only；可依赖 SDK/contracts，并承载 `archiver`、`tar` 等 archive tooling，不由普通 SDK runtime consumers 安装                                   |
| `@liinokit/testing`          | fake platform、in-memory config、plugin harness、conformance helpers                                                                                                                                     | dev/test only；依赖 contracts/host；plugin-host test helpers 可作为可选子路径，不成为 app runtime dependency                                            |

```mermaid
flowchart TD
  C[contracts] --> H[host]
  C --> P[plugin-host optional]
  H --> P
  C --> R[renderer]
  C --> E[electron-adapter]
  H --> E
  P -. optional integration .-> E
  R --> V[vue-adapter]
  C --> S[plugin-sdk]
  S --> CLI[plugin-cli]
  H --> T[testing]
  P -. optional test helpers .-> T
  C --> T
  E --> A[ExamAware desktop host]
  H --> A
  P --> A
  R --> A
  V --> A
  S --> D[plugin authors]
```

LiinoKit 不 fork、修改、vendor 或 republish Electron 或 Vue。`@liinokit/electron-adapter` 与 `@liinokit/vue-adapter` 是 LiinoKit 的薄 adapter 层，不是 Electron/Vue 的 fork 或重打包发行版；`electron` 和 `vue` 仍是由消费应用提供的官方第三方 peer dependencies。ExamAware2 已依赖官方 Electron 和 Vue package，本方案不引入 fork 或替换版本。`@liinokit/host`、`@liinokit/contracts`、`@liinokit/plugin-host`、`@liinokit/plugin-sdk` 与 Electron/Vue 解耦；不使用 Vue 的应用可省略 `@liinokit/vue-adapter`。
边界规则：所有 framework 包不得 import `@dsz-examaware/*`；contracts 不含 runtime import；host 与 plugin-host 均不得 import Electron、Vue 或 `@dsz-examaware/core`；electron 不反向依赖产品 UI；plugin-sdk 不暴露 host private class；Vue 仅在 vue adapter；任何产品实现只能由 ExamAware composition root 注入。Generic runtime 留在 `host`；plugin discovery/loading/permission runtime 只在可选 `plugin-host`。增加独立 import-boundary lint/check script，不依赖 source-text Vitest assertions。更新 workspace 包匹配声明和 Vitest glob；落地前先确认根 workspace/Vitest 配置的实际文件，避免新造第二套配置。

## 5. 核心 API 设计

以下均为**提案**，不是当前实现。

### 5.1 DI、HostBuilder、AppHost 和生命周期

```ts
const host: AppHost = await HostBuilder.create({ appId: 'sample.host' })
  .usePlatform(electronPlatform())
  .useConfig(configStore)
  .addModule(coreModule)
  .build();

await host.start();
await host.stop();
await host.dispose();
```

Plugin support is opt-in: an app that needs plugins installs `@liinokit/plugin-host` and registers its `pluginHostModule(...)` as an app module. `HostBuilder` and `AppHost` do not import or pull in plugin discovery, loaders, or permission machinery.

```ts
interface AppModule {
  id: string;
  dependencies?: readonly ServiceToken<unknown>[];
  install(context: ModuleContext): void | Disposable | Promise<void | Disposable>;
  uninstall?(context: ModuleContext): void | Promise<void>;
}
interface AppHost {
  readonly services: ServiceResolver;
  readonly state: 'created' | 'starting' | 'running' | 'stopping' | 'stopped';
  start(): Promise<void>;
  stop(): Promise<void>;
  dispose(): Promise<void>;
  createScope(owner: string): ServiceScope;
}
```

当前 `ExamAwareHostBuilder` 是 `@dsz-examaware/plugin-sdk` 中已弃用的 plugin SDK V1 helper；它不是此处提案的 generic app host API。新 API 的 `HostBuilder.create(...)` 返回 `AppHost`，两者用途和命名空间必须明确分开。首期必须有 typed token、singleton/host scoped/window scoped/transient、注册校验、明确 resolve 边界和 reverse dispose。Build 阶段检测依赖缺失/循环。启动失败回滚已启动模块；dispose 对每项清理都执行，最后聚合错误。插件 activation scope 和窗口 scope 要求幂等释放。应用 host 生命周期和 plugin lifecycle 通过 module/runtime composition 组合，不把旧 V1 helper 复用为 app host。

### 5.2 Manifest、plugin runtime、兼容和权限

Generic manifest 和插件运行时归属可选的 `@liinokit/plugin-host`，不放入 generic app runtime `@liinokit/host`。Manifest 在插件 `package.json` 的 framework-neutral namespace 内声明，再由产品 adapter 读取旧 `package.json.examaware` 并 normalize。标准字段：`id`、`version`、`apiVersion`、`engines`、`targets`、`activation`、`permissions`、`requiresCapabilities`、`optionalCapabilities`、`services`、`settings`、`dependencies`。通用字段不得出现 exam/control/theme 概念。

```ts
interface PluginManifest {
  id: string;
  version: string;
  apiVersion: number;
  engines?: { host?: string; sdk?: string };
  targets: { main?: PluginEntryRef; renderer?: PluginEntryRef };
  activation?: { windows?: readonly string[] };
  permissions: readonly PermissionId[];
  requiresCapabilities?: readonly CapabilityId[];
  optionalCapabilities?: readonly CapabilityId[];
  services?: { provide?: readonly string[]; inject?: readonly string[] };
  settings?: { namespace?: string; schema?: string };
  dependencies?: readonly string[];
}
```

加载流程提案：discover -> parse/normalize -> path containment -> API/version/capability/permission policy -> dependency graph -> load main entry -> create permission-limited context -> activation -> load eligible renderer entries -> state events. Disable/unload/reload 必须停用 renderer/main runtimes、撤销 services、清空 owner scope、取消 routes/contributions，并报告 phase-specific error。

- 支持明确的 CJS/ESM entry metadata；不根据模糊扩展名猜测不兼容格式。Renderer assets 经 Electron adapter 注册的 asset protocol 提供；不得把任意文件 URL 或 raw BrowserWindow 传给 plugin。当前 main 在 `main/index.ts` 注册 privileged `plugin` scheme，后续沿用为 Electron adapter 功能，不是 contracts API。
- 入口和 schema 路径 resolve 后必须确认在插件 root 内；拒绝 traversal、未知 API major、未知 permission/capability 名称和无效结构。
- `engines.host`/`engines.sdk` 用 semver range；构建期 SDK dependency 与 host 接受 range 分开判定。裸版本兼容规则需固定并测试，不依赖 `semver.minVersion` 偶然解释。预发布版本策略需明确。
- required capability 缺失 -> incompatible 并列明缺失项；optional capability 缺失 -> context 返回 typed unavailable。权限由 centralized registry 定义；sensitive permission 交给通用 approval/policy hook，hook 可由宿主拒绝或附加组织策略，不出现 control 业务接口。上述 discovery、manifest normalization、compatibility、graph、loader、manager 和 permission runtime 均由可选 `@liinokit/plugin-host` 实现。
- 依赖图检测 missing provider、ambiguous provider 和 cycles；建议首期拒绝多 provider 歧义，除非 manifest 明确 bind provider。
- 保持进程内 plugin 是 trusted code。loader/permissions 不提供沙箱承诺。后续如需非信任插件必须另建 utility/worker process isolation、IPC allowlist、资源和崩溃策略。

### Tray service

`TrayService` 是可选 platform service：平台不支持时返回 typed unavailable，宿主也可不注册 tray。中立模型只描述宿主定义的 icon、labels、enabled/checked 状态、command/action token 和 menu tree，不包含考试或其他产品动作。Adapter 可选择 native context menu 或 custom popover/window：Electron 标准 adapter 使用 custom popover，OHOS-Electron adapter 使用 native menu。ExamAware 的 tray popover、ExamAware labels 和 actions 由产品 composition 注册到 service 上层；它们不属于 framework package。

### 5.3 窗口管理

```ts
interface WindowDescriptor<TContext = unknown> {
  id: string;
  route: string;
  context: TContext;
  policy: { reuse: 'focus' | 'recreate' | 'multiple'; show: 'on-ready' | 'immediate' };
  presentation?: {
    title?: string;
    width?: number;
    height?: number;
    minWidth?: number;
    minHeight?: number;
  };
}
interface WindowHandle {
  id: string;
  focus(): Promise<void>;
  close(reason?: string): Promise<void>;
  onClosed(listener: () => void): Disposable;
}
```

Core 只管理 logical id、reuse/recreate、state、scope、close request、renderer readiness 和 handles。Electron provider 创建 BrowserWindow 并负责 IPC sender ownership、preload、security defaults、frame/overlay。Plugin API 只能拿 `WindowHandle` 和受白名单限制的 descriptor，不拿 BrowserWindow 或 constructor options。Renderer readiness handshake 沿用当前 `windows.rendererReady` 概念，验证 sender 属于目标 window。close interception 是 host callback/policy，不硬编码 editor/player。OHOS 新窗口 focus 策略由平台 provider 实现。

### 5.4 Config service

```ts
interface ConfigNamespace<T> {
  id: string;
  version: number;
  defaults: T;
  schema: ConfigSchema<T>;
  migrate?(fromVersion: number, data: unknown): T;
}
interface ConfigService {
  register<T>(namespace: ConfigNamespace<T>): ConfigHandle<T>;
  flush(): Promise<void>;
  onWritePolicy?(policy: ConfigWritePolicy): Disposable;
}
interface ConfigHandle<T> {
  get(): Readonly<T>;
  update(patch: DeepPartial<T>): Promise<void>;
  replace(value: T): Promise<void>;
  onChanged(listener: (value: Readonly<T>) => void): Disposable;
}
```

Generic JSON backend should do serialized writes to temp file + atomic rename when supported, debounced updates, explicit flush, schema validation, versioned migrations, and change events. Errors must be visible to caller and diagnostics. `ConfigWritePolicy` is a generic authorize/reject hook before mutation, allowing the ExamAware adapter to enforce managed settings without framework knowledge of managed policy. Plugin settings are namespaced and isolated by plugin id and schema. First migration must preserve existing `config.json` shape and current plugin preference `plugins.json`; an ExamAware dotted-key facade maps old keys to namespaces until all product callers are migrated. Do not silently rename files or reset invalid values.

### 5.5 Extension points, commands, events, menus, routes

```ts
interface Contribution<TKind extends string, TPayload> {
  kind: TKind;
  owner: string;
  id: string;
  order?: number;
  scope: 'app' | 'window';
  payload: TPayload;
}
interface ContributionRegistry<TKind extends string, TPayload> {
  register(entry: Contribution<TKind, TPayload>): Disposable;
  list(kind: TKind, scope?: string): readonly Contribution<TKind, TPayload>[];
  subscribe(listener: () => void): Disposable;
}
```

Owner plus kind plus id is stable identity; registration returns an idempotent disposer; order is stable for equal order via registration sequence; duplicate policy is deterministic; unloading owner removes all entries. Commands use typed tokens and metadata. Menus reference command ids/tokens, not arbitrary callback payloads over IPC. Routes are renderer contributions with explicit window scope and host router adapter. Cross-process commands/events traverse typed transport and enforce sender, owner and permission checks. `@liinokit/vue-adapter` supplies router/menu adapters and contribution outlet/composables. Generic registry accepts custom kind schemas; ExamAware home/editor/player/quick-start/control-bind kinds remain product-owned modules.

### 5.6 Platform services and capability declarations

Neutral capabilities use stable ids. Proposed standard adapter mapping, based on the current `shared/platform/capabilities.ts`, `main/platform/electron.ts`, and `main/platform/ohos.ts` behavior:

| Capability id             | Standard Electron adapter                                                                    | OHOS-Electron adapter                                                        | Contract notes                                                                                                                                      |
| ------------------------- | -------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `window.titlebar.overlay` | Available on non-Linux Electron; unavailable on Linux                                        | Unavailable                                                                  | Mirrors current `supportsTitleBarOverlay` resolution                                                                                                |
| `window.nativeFrame`      | Unavailable as a framework native-frame mode                                                 | Available                                                                    | Mirrors current `usesNativeWindowFrame`: OHOS uses native frame, Electron does not                                                                  |
| `window.backdropFilter`   | Available                                                                                    | Unavailable                                                                  | Mirrors current backdrop capability flags                                                                                                           |
| `tray.nativeMenu`         | Unavailable; use the custom tray popover/window path                                         | Available                                                                    | Mirrors current `usesNativeTrayMenu` distinction                                                                                                    |
| `instance.single`         | Available via Electron single-instance lock                                                  | Unavailable; UIAbility launch type manages instances                         | Adapter owns policy; caller must not duplicate instance checks                                                                                      |
| `protocol.customScheme`   | Available via Electron protocol registration                                                 | Unavailable through this adapter contract                                    | Mirrors current protocol registration capability                                                                                                    |
| `app.activateEvent`       | Available                                                                                    | Unavailable                                                                  | Adapter may subscribe to Electron `activate` only when supported                                                                                    |
| `app.userModelId`         | Available                                                                                    | Unavailable                                                                  | Electron adapter applies application model id where supported                                                                                       |
| `startup.autorun`         | Available through Electron/platform-specific login settings or Linux autostart desktop entry | Available through OHOS-Electron login settings                               | Same service contract, platform-specific implementation                                                                                             |
| `power.displayWakeLock`   | Unavailable/noop in the current Electron adapter                                             | Available through `powerSaveBlocker`                                         | Preserve current reality for migration. A real Electron wake-lock implementation can be a separately scoped improvement, not a migration assumption |
| `hardware.acceleration`   | Available/enabled by default                                                                 | Unavailable; OHOS adapter disables hardware acceleration during initialize   | Capability describes the adapter's supported mode, not a request from business callers                                                              |
| `system.nativeInfo`       | Unavailable initially                                                                        | Available via bound `systemPreferences` bridge                               | Typed result reports unsupported/failed states                                                                                                      |
| `system.notification`     | Unavailable initially                                                                        | Available via bound `systemPreferences` permission request                   | Permission result is distinct from capability presence                                                                                              |
| `system.directory`        | Unavailable initially                                                                        | Available via bound `systemPreferences` directory permission request         | Return typed denied/unsupported/error result                                                                                                        |
| `files.accessPersistence` | Unavailable initially                                                                        | Available via bound `systemPreferences` persist/activate file access methods | File handlers invoke the service; they do not inspect target                                                                                        |

`window.focusOnShow` is **not** a public capability. It is an internal OHOS adapter/window-provider strategy used because a newly shown OHOS window may need explicit focus. It must never become a caller-facing branch or business capability. Similarly, `supportsCast`, `supportsShare`, and `supportsDiscover` are current ExamAware product feature flags, not general platform facilities. Move them to an ExamAware product capability/feature registry, outside `@liinokit/*`.

```ts
type CapabilityResult<T> =
  | { available: true; value: T }
  | { available: false; reason: 'unsupported' | 'denied' | 'unavailable'; detail?: string };
interface PlatformAdapter {
  readonly target: string;
  readonly capabilities: ReadonlySet<CapabilityId>;
  readonly windows: WindowPlatformService;
  readonly startup: StartupService;
  readonly system: NativeSystemService;
  readonly power: PowerService;
  readonly instance: InstanceService;
  readonly protocol: ProtocolService;
  readonly tray?: TrayService;
  initialize(): Promise<void> | void;
  dispose(): Promise<void> | void;
}
```

Services are the operational API. Capability set is for discovery/UI/activation and diagnostics, not a replacement for error-aware method calls. Host modules and plugins may declare `requiresCapabilities` and `optionalCapabilities`. If any required capability is missing, fail activation/load as incompatible and report the complete missing id list. Optional ids are exposed by typed `ctx.capabilities.availability(id)`; host service calls still return `CapabilityResult<T>` so unsupported, denied, and transiently unavailable remain distinguishable.

Electron and OHOS-Electron adapters implement the table above. At startup, main creates the adapter and sends one immutable, serializable capability snapshot through the typed preload bridge. Main and renderer receive the same snapshot from the main adapter; preload must not independently infer or recompute the target from `process.platform`. Runtime operations still go through IPC and the main adapter. Plugin contexts receive the same snapshot and typed client. `PlatformApi` should exist consistently in main and renderer contexts, with process-specific methods gated by API design.

### 5.7 IPC and bridge

Contracts define transport-neutral endpoint identifiers and DTOs without Electron types. Electron adapter maps them to `ipcMain/ipcRenderer`; `sendIpcEvent()`-style helper remains typed. Every invoke handler has validation, sender policy, bounded payload expectations and a typed result/error. Events are owner/window-scoped and disposable. Keep `window.api` as a compatibility facade during migration; implement it by adapting old channel names to new clients. Do not let generic contracts expose BrowserWindow options, Electron event objects, or functions sent over structured clone.

## 6. Plugin SDK 与宿主分层

- `@liinokit/plugin-sdk` 是插件作者使用的 API/lifecycle/tokens/manifest helper；其声明和运行时 imports 只依赖 contracts，不依赖 host 实现。create/pack CLI 单独放入 `@liinokit/plugin-cli`，避免普通 SDK 使用者安装归档工具。
- `@liinokit/plugin-host` 是可选 main-process host runtime，负责 discovery、真实 permission enforcement、context、scope、compatibility 和 manager；不使用插件的应用不会安装它。SDK 声明不等于宿主授予权限。
- `@liinokit/renderer` 内的 renderer plugin host 只消费 main plugin-host 经 IPC 提供的 plugin state 和 renderer entry/asset bridge，管理 renderer activation 和 contribution cleanup；它不扫描磁盘、不解析主进程 manifest，也不动态加载 main entry。
- `@dsz-examaware/plugin-sdk` remains an ExamAware product adapter. It composes ExamAware API modules such as exams/player/control/cast/time and maps generic host lifecycle/contribution/permission contracts into current V2 API.
- Preserve existing `@dsz-examaware/plugin-sdk` V1 and V2 exports and manifest behavior. Old V1 `HostBuilder`, `defineExamAwarePlugin` and string RPC remain deprecated compatibility within the ExamAware adapter until a declared product SDK major removes them. Never use old V1 HostBuilder as the generic application host API.
- Existing `definePluginApiModule()` (`packages/plugin-sdk/src/api/modules.ts`) already has useful `scope`, `dependencies`, `permissions`, `create()` and `own()` concepts. Move generic assembly mechanism to host/contracts; keep ExamAware module implementations in product adapter. Module permissions are declared and preflighted by host; actual service methods still enforce each operation.

## 7. 迁移步骤与兼容策略

采用 strangler approach：新包先被产品 adapter 调用，旧入口暂留并逐步转发；每阶段一个 acceptance gate。禁止一次性搬走整个 `PluginHost` 或改变配置数据格式。

| 阶段                            | 迁移范围和文件                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | 兼容策略                                                                                                                                                  | Acceptance gate / tests                                                                                                                                                                                                                                                               |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0. Baseline 和边界              | 记录当前 SDK V1/V2 manifest、channel、config 文件 shape、plugin install/settings、Electron/OHOS行为；增加 framework import boundary 检查                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | 零运行时变化                                                                                                                                              | 现有 `packages/desktop/tests` 和 `packages/plugin-sdk/tests` 基线；framework 目录无 `@dsz-examaware/*` imports                                                                                                                                                                        |
| 1. Contracts                    | 新建 `packages/liinokit/contracts`；抽 neutral token、lifecycle、manifest DTO、permission/capability/contribution/window/IPC contracts；审查 `shared/ipc/channels.ts` Electron 类型                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | 旧 SDK exports 和 `window.api` 不动；ExamAware adapter 暂时映射类型                                                                                       | contracts 可独立 type-check，zero runtime deps；lint/check script 禁止 Electron/Vue/Product imports                                                                                                                                                                                   |
| 2. Host core                    | 只提取 generic app runtime：DI、HostBuilder/AppHost、lifetime/scope、config service、registries、window/platform core；涉及 `plugin-sdk/src/hosting/*` 中可复用 primitives、`main/runtime/mainContext.ts`、`main/config/configStore.ts`、renderer registries。plugin runtime 不进入 `@liinokit/host`。明确删除或委托重复的 `packages/desktop/src/main/plugins/hosting/*` 8-file stale copy：它被 `main/plugins/types.ts` 和 `main/plugins/api/mainPluginApi.ts` 导入；先迁移这些 imports 到 framework/plugin-host 或 deprecated ExamAware SDK facade，再确认无引用后删除副本。记录 `plugin-sdk/package.json` 版本同步脚本与 desktop 版本耦合，framework packages 不得调用该脚本 | 旧 `ExamAwareHostBuilder` 留在产品 SDK 作为 deprecated compatibility-only plugin V1 helper；旧 config getter/setter façade 继续映射到旧文件和 dotted keys | app host 无插件依赖且无 Electron/Vue/`@dsz-examaware/core` imports；DI lifecycle/disposal、config debounce/flush/migration、contribution owner cleanup tests；`config.json` fixture 未丢值；duplicate hosting 无残留消费者后删除；neutral package version 不再由 desktop version 同步 |
| 3. Platform                     | 新建 Electron 与 OHOS adapter，把 `main/platform/*`、shared capability contracts、`renderer/src/runtime/platform.ts` 和 preload snapshot 接入。统一 `packages/desktop/src/shared/platform/capabilities.ts` 与 `packages/plugin-sdk/src/api/capabilities.ts` 的重复 `PlatformCapabilities` 定义：framework contracts 是单一来源，desktop/shared 和 SDK 先 re-export compatibility facades，将旧 `supports*` 名称映射到 neutral capability ids 或产品 feature flags；调用方迁完后删除 duplicate definitions                                                                                                                                                                       | 兼容旧 `window.api.platform`；所有旧 target/capability 值映射无差异；旧 facade 只做迁移映射，不另行维护能力值                                             | capability contract conformance tests；Electron 平台矩阵；OHOS mock tests 和实际设备 gate；preload 不再重算 target；两处旧定义被移除且兼容导出仍通过旧 consumer tests                                                                                                                 |
| 4. Windows 和 IPC               | adapter 接管 `main/windows/windowManager.ts`、preload/client、IPC transport；保持 `mainWindow/settingsWindow/playerWindow` wrappers 在产品层                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | channel alias 和 `window.api` façade 保留；可分 channel 切换，支持 feature flag 仅用于迁移期                                                              | 窗口复用/ready/sender isolation/release DevTools 的行为契约测试；主窗口 Electron 行为不变                                                                                                                                                                                             |
| 5. Plugin runtime + SDK adapter | 将 `main/plugins/{manifest,compatibility,graph,loader,host}` 拆到可选 `packages/liinokit/plugin-host`，ExamAware install/policy/API modules 留在产品层；renderer plugin host 改用 contracts 和 plugin-host bridge。完成 `packages/desktop/src/main/plugins/hosting/*` 8-file stale copy 的删除或委托：把 `main/plugins/types.ts`、`main/plugins/api/mainPluginApi.ts` 的相关 imports 迁至 framework/plugin-host 或 deprecated ExamAware SDK facade，并在无引用后删除重复实现。移除/retarget framework SDK 发布流程对 desktop version sync script 的调用，保留 ExamAware adapter 自身版本与 host range                                                                           | old `examaware` manifest normalize 到新内部模型；V1/V2 `@dsz-examaware/plugin-sdk` 入口、permissions 和 plugins 不破坏；保留 dependency/range 语义        | manifest/compatibility/graph/lifecycle/security tests；旧版插件 fixture 与当前 V2 fixture 兼容；plugin enable/reload/unload 所有 scope 清理；duplicate hosting 无消费者后删除；framework package versions 可独立于 desktop 发布                                                       |
| 6. Renderer/Vue                 | 从 `createDesktopApp`、`app/modules/*`、`routerRegistrarModule`、menu manager 和 plugin contribution registry 抽 renderer runtime/Vue adapter                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | 当前 Vue module install/uninstall 和 route/menu UI 继续作为产品 adapter                                                                                   | route/menu/command update，plugin disable 后清理，多个 window activation scope isolation                                                                                                                                                                                              |
| 7. 第二宿主                     | 新增 `examples/minimal-host`，仅依赖 `@liinokit/*`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | 不需要 ExamAware adapter；产品仍为第一真实消费方                                                                                                          | Electron host 可启动、窗口 ready、config、command/menu/route、sample plugin；import-boundary lint/check script 确认没有 ExamAware package imports                                                                                                                                     |
| 8. 拆仓评估                     | 对包独立 build/test/pack、release、provenance、support matrix、license 做完整评估                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | 仍可决定留 monorepo；不自动拆仓                                                                                                                           | 第二宿主和 ExamAware 均通过同一 public APIs；外部发布 scope、许可证、维护人和 CI 决策签字                                                                                                                                                                                             |

数据兼容必须维持 `userData/config.json`、`userData/plugins/plugins.json` 与 plugin settings 的含义。现存 managed settings 保存和清理继续由 ExamAware adapter 控制，框架只提供 `ConfigWritePolicy` hook。Behavior compatibility 包含 Electron 当前窗口 show/readiness、titlebar/tray、plugin activate/reload、OHOS show 后 focus 和 native file permission 行为。每阶段可通过 app composition 切回旧 provider；迁移完成并经过一个发布周期后才删除旧路径，禁止长期双写导致状态分叉。

## 8. 测试与示例宿主计划

### 现有基线

优先复用：

- `packages/desktop/tests/main/plugins/manifest.test.ts`
- `packages/desktop/tests/main/plugins/compatibility.test.ts`
- `packages/desktop/tests/main/plugins/graph.test.ts`
- `packages/desktop/tests/main/windows/windowManager.test.ts`
- `packages/desktop/tests/main/config/configStore.test.ts`
- `packages/desktop/tests/main/platform/ohos.test.ts`
- `packages/desktop/tests/shared/platformCapabilities.test.ts`
- `packages/plugin-sdk/tests/lifecycle.test.ts`

这些测试现在位于产品 package；迁移时只保留能验证可观察行为或公开 contract 的消费者测试，并补充必要的 framework conformance tests。测试应使用最小、确定性 fixture；不以 source-text、wiring、环境偶然值或 tautology assertions 作为 gate。

### 新测试矩阵

- Contracts：API shape、serializable DTO、token uniqueness、禁止不允许的 imports。
- Host：DI lifetime、app module lifecycle、reverse cleanup、cleanup error aggregation、window scope、config and extension registry behavior；generic host tests 不启动 plugin runtime。
- Plugin-host：未知 API/permission/capability、path traversal、CJS/ESM、range intersection、older SDK fixture、dependency graph、enable/disable/reload race、main/renderer owner scope revoke。
- Config：schema validation、migration、atomic replace failure、concurrent writes、flush、plugin namespace isolation、policy hook reject、旧文件兼容 fixture。
- Window/IPC：sender identity、renderer-ready handshake、invoke validation、payload boundary、window close/recreate、external open policy。
- Platform：Electron fakes 和 OHOS adapter fakes 的同一 conformance suite；真实 Windows packaging 只在 Windows CI 声称通过；OHOS 支持声明需实际 OHOS toolchain/device 验证。
- Vue：route/menu/contribution mount/unmount 与 owner cleanup；Vue peer 版本最低兼容测试。

### 示例宿主和 smoke plan

`examples/minimal-host` 是无 ExamAware 依赖的最小宿主，提供一扇窗口、一个 route、一个 command/menu、一个 config namespace。它默认只依赖 generic host；另设可选 plugin-host fixture/app variant 加载 sample plugin，验证不使用插件的宿主不会拉入 plugin machinery。插件只声明通用权限/能力。Smoke 流程：install package -> manifest validation -> start main -> renderer ready -> activate plugin -> execute command -> update config -> disable/unload -> 确认 route/menu/command/IPC listener 均清理 -> restart -> migration/config persistence check。仓库当前有大量 unit tests，但未确认已有稳定 Electron e2e 基础设施；首期不要把 headful e2e 当唯一验收。Windows 与 OHOS claims 按实际 CI/device gate。

## 9. 版本与发布策略

- 内部阶段使用 workspace `0.x`，每个 package 独立 semver；引入 changesets 或等价的显式 changelog/release tooling，避免 desktop product version 与 framework package 偶然同号。
- 分开管理 framework package version、plugin `apiVersion`、host supported SDK range 和 ExamAware product version。API major 代表兼容断点，不能用桌面版本替代。
- 维护 host x SDK x plugin API 兼容表；每个 release 用上一版本构建的 plugin fixture 测试。deprecation 至少跨一个明确兼容窗口，不允许静默删 V1/V2 manifest 路径。
- `@liinokit/plugin-sdk` 可提供 ESM/CJS、`.d.ts` 和 exports map；其 runtime dependency 仅为 contracts，不是 zero-dependency package。`create`/`pack` CLI 与 archive tooling 放在 `@liinokit/plugin-cli`，该包可依赖 `archiver`、`tar`，不由普通 SDK consumers 安装。contracts 不必同时发布 CJS，除非下游确有 require 使用场景。Electron/Vue 作为 peer where appropriate，不能被 SDK bundle 内嵌成运行时。
- 当前产品发布存在明确版本耦合：`packages/plugin-sdk/package.json` 的 `prepublishOnly` 执行 `scripts/sync-plugin-sdk-version.mjs`，把 SDK version 同步为 desktop version；`packages/desktop/package.json` 声明 `examaware.pluginSdk: ">=1.0.0 <2.0.0"`。这是迁移项，不是框架默认策略。framework packages 必须在独立发布前脱离 desktop product release cadence，使用 independent semver 和 changesets。保留 ExamAware product adapter 自身的版本与 host/plugin SDK range，建立 `framework runtime version x plugin API major x ExamAware product adapter/SDK range` 兼容矩阵。移除或 retarget sync script，使它只服务产品 adapter，不在 neutral SDK/host package 发布时运行。
- 发布前运行 package pack、检查 tarball 文件列表、exports/types、无 workspace protocol/runtime dependency，并跑消费 fixture 安装验证。framework package 的版本不能由 desktop version 脚本覆盖。
- 当前仓库 root 与 plugin SDK 是 GPL-3.0-only（见 root/package manifests）。内部阶段默认保持仓库当前许可证政策；外部发布前由负责人明确每个框架包是否同许可证、是否要独立授权及贡献条款，不能静默改许可证。
- 外部发布前确定 scope/品牌、npm 2FA/provenance/trusted publishing、维护人、漏洞报告方式、支持平台和 release CI。Standalone repo 不是发布的先决条件；先在 monorepo 发布也必须先满足这些治理门槛。

## 10. 主要风险与缓解

| 风险                       | 影响                                                | 缓解                                                                                  | Gate                                                        |
| -------------------------- | --------------------------------------------------- | ------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| ExamAware 业务泄漏进框架   | 第二宿主无法复用，API 被产品语义锁定                | import boundary、neutral contracts、业务 API 全放产品 adapter                         | framework import-lint 通过且 minimal host 无 ExamAware deps |
| 过早抽象                   | 为假想宿主设计复杂 API，迁移反而更慢                | 先迁当前真实调用方，再做第二宿主验证                                                  | 第二宿主通过同一公共 API 后才拆仓                           |
| SDK 与 host runtime 漂移   | 插件编译成功但运行 contract 不兼容                  | 分离 SDK/API/host/product versions，兼容表和旧插件 fixture                            | 每个兼容区间有 fixture test                                 |
| V1/V2 插件回归             | 既有插件启动失败或权限含义改变                      | 保留 `@dsz-examaware/plugin-sdk` adapter，normalize 旧 manifest，major release 才移除 | 代表性旧插件 fixture 在新 host load/unload                  |
| 配置数据损坏               | 用户设置、plugin config、managed values 丢失        | schema migration、原文件 fixture、原子写、兼容 facade、先读后删                       | upgrade/downgrade fixture 以及失败注入测试                  |
| 生命周期泄漏或竞态         | 关闭/重载后留 IPC/窗口/计时器/贡献                  | owner scopes、idempotent disposal、reverse cleanup、状态机                            | 重复 disable/reload/stop 测试无残留                         |
| capability drift/OHOS 差异 | caller 误判功能存在或行为不一致                     | typed operation result、adapter conformance、target 快照一致                          | Electron matrix + OHOS 实机 gate                            |
| 插件安全误解               | 权限被误当 sandbox，main process 可执行插件任意代码 | 明示 trusted plugin model、严格 IPC/sender boundary、独立 isolation roadmap           | 不出现 sandbox 承诺；安全评审确认 threat model              |
| npm/packaging 失败         | workspace deps、types、native module 或 CLI 缺失    | pack tarball 检查、外部消费 fixture、各 OS CI                                         | `pnpm pack`/fixture install 和目标平台构建通过              |
| Vue/Electron 耦合          | contracts/core 被特定框架锁住                       | optional adapters、peer deps、neutral DTO                                             | contracts/host 独立 type-check 和 build                     |
| 拆独立仓库成本             | 重复 CI、发布同步和 issue triage                    | 等第二宿主通过再拆；对照实际维护成本                                                  | 拆仓评审包含维护 owner 与 release SLA                       |
| 许可证/品牌风险            | 无意改变 GPL/授权或误用产品品牌                     | 内部先保持现状；发布前法律和品牌决策                                                  | 发布前 scope、license、provenance 书面确认                  |

## 11. 开放问题与默认建议

1. **是否目标包含非 Electron 宿主？** 默认先支持 Electron 与 OHOS-Electron adapter；contracts 留平台中立，不承诺浏览器或原生移动平台。
2. **插件信任边界是什么？** 默认本地插件均视为受信代码；permissions 是 API 门禁，不是隔离。需要不信任市场插件时另开 OS/process sandbox 设计。
3. **manifest namespace 最终名称是什么？** 默认 `desktopPlugin`，由 ExamAware adapter 继续读 `examaware`；命名在公开规范前冻结。
4. **插件 semver 范围默认策略？** 默认 API major 必须匹配，host/sdk range 按 semver satisfies；invalid/missing major 明确兼容 policy，不静默降级。预发布 range 需在实现前列成规则和测试。
5. **多插件同一 contribution id 怎么处理？** 默认 identity 为 owner/kind/id，跨插件可并存；产品可以声明唯一 slot，冲突时返回可诊断错误，禁止后写覆盖前写。
6. **config schema 技术选型？** 默认以 contracts 定义独立 `ConfigSchema<T>`，先不把某个 JSON Schema 库作为公开 API；需要运行时校验时在 host 内 adapter 化。
7. **platform unsupported 的调用结果？** 默认 typed `available:false` 并带 reason/detail，不返回模糊 false，不在调用方 catch 后假装成功。
8. **是否重构 `window.api` 一次到位？** 默认不做破坏性切换，按 channel 分批 adapter；只有兼容测试覆盖后才删旧 façade。
9. **SDK V1 何时移除？** 默认本轮不移除；保留在 `@dsz-examaware/plugin-sdk`，等产品 major release 和迁移数据确认后另行决定。
10. **何时拆仓？** 默认仅在 minimal host 和 ExamAware 同时消费公共 API、跨平台/打包/license/governance gate 通过后评估，不预设一定拆仓。
11. **外部发布许可证与 scope？** 默认内部包遵从仓库现有 GPL-3.0-only；外部发布前由品牌、法律和维护负责人确定最终 scope、品牌、许可证以及 trusted publishing 配置。

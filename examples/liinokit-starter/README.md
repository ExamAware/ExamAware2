# LiinoKit Starter

Minimal Electron + Vue 3 + TDesign desktop application built on LiinoKit (`@liinokit/*`).
LiinoKit is a neutral desktop application foundation: contracts, host runtime, Electron
main/preload adapter, browser-safe renderer runtime, and an optional Vue shell adapter.
ExamAware business packages are not part of LiinoKit.

## Package layout

| Package                      | Role                                                                                                          |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `@liinokit/contracts`        | Neutral contracts, tokens, DTOs, logging, deep-link parsing, bridge types                                     |
| `@liinokit/host`             | DI, `HostBuilder`/`AppHost`, config service, window manager core, commands, events, contributions             |
| `@liinokit/electron-adapter` | Electron main/preload runtime, window provider, IPC, logging, deep links, platform services                   |
| `@liinokit/renderer`         | Browser-safe renderer runtime: bridge access, config store, logging client, deep-link dispatch                |
| `@liinokit/vue-adapter`      | Vue 3 + TDesign shell, window frame/controls, settings shell, logs/home/notification views, deep-link routing |

Dependency direction: `contracts` <- `host` / `renderer` <- `electron-adapter` / `vue-adapter`.
Framework packages do not import ExamAware packages. Only the starter app wires app-specific
identity, routes, labels, config namespaces, and UI pages.

## Quickstart

Run from the repository root:

```sh
pnpm install
pnpm liinokit:starter:dev
pnpm liinokit:starter:build
pnpm liinokit:starter:typecheck
```

Framework-only commands:

```sh
pnpm liinokit:build
pnpm liinokit:typecheck
pnpm liinokit:test
pnpm --filter @liinokit/vue-adapter test
```

`pnpm liinokit:starter:dev` starts electron-vite development mode for the starter. The other
commands build or validate the starter and framework packages without launching a GUI.

## Starter structure

```text
examples/liinokit-starter/
├── electron.vite.config.ts        # main/renderer build config
├── package.json                   # app scripts and workspace dependencies
├── tsconfig.node.json             # main process type-check config
├── tsconfig.web.json              # renderer type-check config
└── src/
    ├── main/
    │   ├── index.ts               # createElectronRuntime options, app identity, window options
    │   └── config.ts              # config namespaces: appearance, logging, example
    └── renderer/
        ├── index.html
        └── src/
            ├── main.ts            # createLiinoKitApp shell/routes/settings options
            └── views/
                ├── ExampleView.vue
                └── ExampleSettings.vue
```

### Change app identity and options

Edit `src/main/index.ts`:

- `appId`, `appName`, `scheme`: passed to `createElectronRuntime`; change them for a real app.
- `logDirectory`, `logPrefix`, `loggerLevel`: log file location and prefix; the starter uses
  `app.getPath('userData')` and the app name only as starter-chosen values.
- `configNamespaces`: provided by `src/main/config.ts`.
- `renderer.devUrl` / `renderer.htmlFile` / `renderer.hashRoute`: renderer location options.
- `mainWindow`: descriptor with `id`, `route`, reuse/show policy, and presentation options
  (title, size, minimum size, frame style, background color).
- Lifecycle flags: `singleInstance`, `reopenMainOnActivate`, `quitWhenAllWindowsClosed`,
  `openMainWindow`.
- `onConfigReady`, `onReady`, `modules`, `configureHost`, `protocols`: hooks for app-specific
  wiring.

Framework defaults contain no starter identity, scheme, namespace, or path. Change the starter
options and `src/renderer/src/main.ts` labels/routes/namespaces together when renaming the app.

### Add a page, navigation item, and deep-link route

1. Add a Vue view under `src/renderer/src/views/` (for example `ReportsView.vue`).
2. Register it in `createLiinoKitApp({ routes: [...], navigation: [...], shell: {...} })` in
   `src/renderer/src/main.ts`:

```ts
{
  path: '/reports',
  name: 'reports',
  component: ReportsView,
  meta: { title: '报告', deepLink: 'reports' }
}
```

3. Add a navigation entry: `{ id: 'reports', label: '报告', to: '/reports', order: 30 }`.
4. Deep-link route behavior comes from `meta.deepLink`: a string or string array pattern with
   literal segments, `:param`, optional trailing `:param?`, and trailing `*`. The shell routes
   (`home`, `settings`, `logs`) are configured through `shell` options; custom routes use your
   own `meta.deepLink` and component.

### Add a settings page

Settings pages are registered in two places:

- Built-in pages (`appearance`, `logging`, `about`) come from the shell options
  `shell.settingsPages` and render using the configured appearance/logging namespaces.
- App-specific pages are passed in `settings: [{ id, title, component, order }]`, and loaded by
  `SettingsShell` on the `/settings/:page?` route. The starter registers
  `ExampleSettings` this way.

### Add a config namespace (main + renderer)

Config namespaces are defined and registered in the main process before renderer access:

1. Define `ConfigSchema<T>` and `ConfigNamespace<T>` in `src/main/config.ts` (id, version,
   defaults, schema validate/parse, optional migrate).
2. Add the namespace to `starterConfigNamespaces` passed to `createElectronRuntime`.
3. Read and write it in renderer code with
   `useConfig<T>('your.namespace', defaults)` from `@liinokit/vue-adapter`.
4. Names used by the shell must match `themeNamespace` and `loggingNamespace` in
   `createLiinoKitApp`; there are no hidden starter namespace defaults in the framework.

The starter uses `app.appearance`, `app.logging`, and `app.example`; these names are app-owned
starter choices.

### Commands, events, contributions, windows, and logging

- Host runtime exports `CommandRegistry`, `EventBus`, and `ContributionRegistry` from
  `@liinokit/host`, with typed tokens from `@liinokit/contracts`
  (`createCommandToken`, `createEventToken`, `createServiceToken`). `HostBuilder` supports
  `configureServices`, `addModule`, `useConfig`, and `usePlatform`; `createElectronRuntime` accepts
  `modules` and `configureHost` for app wiring. Registrations return disposers, and modules can
  clean up in reverse order.
- Renderer code should use the provided adapters instead of raw Electron APIs:
  `const { minimize, toggleMaximize, close, isMaximized } = useWindowControls()`, and
  `useLiinoKit().runtime.logging.push/list/clear/openDirectory` or `useConfig`/`useTheme` from
  `@liinokit/vue-adapter`. The starter's `ExampleView` demonstrates config updates, logging, and
  deep-link dispatch.
- The preload bridge is exposed as `window.liinokit` (`LiinoKitBridge`); no raw `ipcRenderer`,
  `BrowserWindow`, or Electron module is exposed to renderer code.

### Deep links: main route vs renderer route

- **Main route:** exact or parameterized routes registered with
  `runtime.deepLinks.registerRoute(pattern, handler)` are handled in the main process. Returning
  `false` leaves the link unhandled so it can still be forwarded to the renderer. The starter
  registers `logs/open` in main to open the log directory.
- **Renderer route:** unhandled valid links are forwarded to ready windows through
  `deepLinks.onOpened`; `@liinokit/vue-adapter` matches payloads against route `meta.deepLink`
  patterns and navigates with `router.replace`.
- **Testing links:** the starter scheme is `liinokit-starter`. In a dev environment with the
  protocol registered by the OS/Electron, try:
  - `open "liinokit-starter://settings/logging"`
  - `open "liinokit-starter://example?from=demo"`
  - `open "liinokit-starter://logs/open"`

  On Windows use the equivalent `start`/shell command. Protocol registration and actual OS
  delivery depend on development or installed app setup; renderer route matching is covered by
  the framework route tests without requiring a GUI.

### TDesign and UI customization

The starter imports `tdesign-vue-next/es/style/index.css` and
`@liinokit/vue-adapter/style.css`, then uses TDesign components in its example views. The Vue
adapter shell, window frame, controls, settings, logs, and about views also use TDesign
components and `--lk-*` CSS variables. Customize styles through the adapter's CSS variables and
your own page components.

## Runtime bridge API summary

`window.liinokit` is typed by `LiinoKitBridge`:

- `app.info()` / `app.platform()` / `app.openExternal(url)`
- `config.get(namespace)` / `config.update(namespace, patch)` /
  `config.replace(namespace, value)` / `config.onChanged(listener)`
- `logging.push(input)` / `logging.list(filter)` / `logging.clear()` /
  `logging.openDirectory()` / `logging.onEntry(listener)`
- `windows.ready()` / `minimize()` / `toggleMaximize()` / `close()` / `isMaximized()` /
  `onMaximized()` / `onUnmaximized()`
- `deepLinks.onOpened(listener)` / `deepLinks.dispatch(raw)`

Security defaults in the Electron window provider and preload adapter:

- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`
- Packaged builds disable DevTools
- New-window and external-navigation requests are denied; allowed `http`, `https`, and `mailto`
  URLs are opened with the system shell
- IPC handlers reject requests whose sender is not a managed window; window controls are scoped
  to the sender's window
- Deep-link payload length is bounded; config and logging inputs are validated/sanitized

## Copy the starter as a new project

1. Copy `examples/liinokit-starter` to a new directory.
2. Replace `workspace:*` dependencies with published versions or copied local package paths for
   `@liinokit/contracts`, `@liinokit/host`, `@liinokit/electron-adapter`, `@liinokit/renderer`, and
   `@liinokit/vue-adapter`.
3. Change `package.json` name, `src/main/index.ts` (`appId`, `appName`, `scheme`, log paths, window
   options), `src/main/config.ts` namespace ids/schemas, and `src/renderer/src/main.ts` app name,
   shell labels/routes/namespaces, navigation, and custom routes/settings.
4. Update `tsconfig*.json` path mappings if packages are no longer workspace links.
5. Run the new project's typecheck and production build; register the new scheme with your
   installer/OS setup before testing OS deep-link delivery.

No ExamAware business code or branding is included in the starter or framework packages.

## Verification status

Covered by repository checks: package builds, type-checks, framework unit tests including deep-link
route matching, and electron-vite production compilation of the starter. Not verified here: live
Electron GUI launch, OS protocol registration/delivery, and electron-builder packaging.

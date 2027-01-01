# @liinokit/electron-adapter

Electron main-process and preload adapters for LiinoKit. Electron is an official
peer dependency supplied by the consuming application; this package does not fork
or republish Electron.

## Public API

- `createElectronRuntime(options)` composes the Electron app lifecycle, LiinoKit
  host, config service, logging, window provider, deep-link service, and IPC
  bridge. Application identity, deep-link scheme, renderer location, preload
  path, config namespaces, log directory/prefix, main window descriptor, and
  lifecycle strategy are all required options owned by the consuming app.
  `start()` is idempotent; `dispose()` closes windows, flushes config and logs,
  stops the host, and cleans up platform resources.
- `ElectronPlatformAdapter` implements the neutral platform services and exposes
  `capabilities` plus `platformSnapshot()`. Window title bar colors and sizing
  are passed through `titleBarTheme` rather than baked into the adapter.
- `ElectronWindowProvider` creates secure BrowserWindows and implements
  `WindowProvider`; use it through the runtime's `WindowManager` instead of
  exposing raw BrowserWindow instances to renderer or plugin code.
- `DeepLinkRouter` is the platform-neutral route/middleware dispatcher.
  `ElectronDeepLinkService` connects it to OS protocol events, queues payloads
  until startup, and forwards unhandled links to ready renderer windows.
- `LogService` provides a bounded in-memory buffer, level/search filtering,
  serialized JSON-lines file persistence, safe detail sanitization, and owned log
  file cleanup.

## Runtime usage

```ts
const runtime = createElectronRuntime({
  appId: 'com.example.app',
  appName: 'Example App',
  scheme: 'example-app',
  configNamespaces: namespaces,
  logDirectory: join(app.getPath('userData'), 'logs'),
  logPrefix: normalizeLogPrefix('Example App'),
  loggerLevel: 'info',
  preloadPath: resolveDefaultPreloadPath(),
  openMainWindow: true,
  renderer: {
    devUrl: process.env.ELECTRON_RENDERER_URL,
    htmlFile: join(app.getPath('appData'), 'renderer/index.html')
  },
  mainWindow: windowDescriptor,
  singleInstance: true,
  reopenMainOnActivate: true,
  quitWhenAllWindowsClosed: true
});

runtime.deepLinks.registerRoute('items/open', async () => {
  await runtime.logger.openDirectory();
  return true;
});

await runtime.start();
```

## Deep links and bridge

Deep links use `scheme://route/segments?query`. Main handlers are registered by
pattern (`settings/:page?`, `files/*`, or an exact path) and receive
`(payload, match)`. Return `false` to leave the route unhandled; returning `true`
or void marks it handled. Unhandled valid links are queued and forwarded to
ready renderer windows through the `deepLinks.onOpened` bridge event.

The preload script exposes only `window.liinokit` (`LiinoKitBridge`) through
`contextBridge`: app info, config, logging, window controls, and deep links. No
IPC object or raw BrowserWindow is exposed. The built preload uses only
`electron` contextBridge/ipcRenderer APIs and bundles local channel constants.

## Security defaults

BrowserWindow webPreferences enforce `contextIsolation: true`,
`nodeIntegration: false`, `sandbox: true`, `webSecurity: true`, and disable
DevTools in packaged builds. Window-open requests and external navigation are
denied; only `http`, `https`, and `mailto` URLs are opened through the system
shell. IPC handlers accept only events from managed webContents, validate
payload shapes, and scope window controls to the sender's window.

## Electron and OHOS boundary

Electron platform quirks stay in `ElectronPlatformAdapter`; callers ask for
capabilities/services instead of checking target names. OHOS-specific behavior
belongs in a separate OHOS adapter implementation and must not leak into runtime
callers.

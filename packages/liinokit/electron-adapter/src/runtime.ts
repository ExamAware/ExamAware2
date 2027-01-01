import type { AppHost, ConfigHandle, ConfigService, WindowHandle } from '@liinokit/contracts';
import {
  createConfigService,
  HostBuilder,
  JsonFileConfigBackend,
  WindowManager
} from '@liinokit/host';
import { app, protocol } from 'electron';
import type { CustomScheme, Event as ElectronEvent } from 'electron';
import { join } from 'node:path';
import { channels } from './channels.js';
import { ElectronDeepLinkService } from './deep-link-service.js';
import { installElectronIpc } from './ipc.js';
import type { LogService } from './logging.js';
import { ElectronPlatformAdapter } from './platform.js';
import { resolveUserDataPath } from './runtime-support.js';
import type {
  ElectronRuntime,
  ElectronRuntimeOptions,
  ElectronRuntimePlatform
} from './runtime-types.js';
import {
  createRuntimeLogger,
  registerRuntimeConfig,
  registerRuntimeProtocols
} from './runtime-services.js';
import { ElectronWindowProvider } from './window-provider.js';

export { resolveDefaultPreloadPath } from './runtime-support.js';
export type {
  ElectronRuntime,
  ElectronRuntimeConfigContext,
  ElectronRuntimeOptions,
  ElectronRuntimePlatform,
  ElectronRuntimeProtocol
} from './runtime-types.js';

export function createElectronRuntime(options: ElectronRuntimeOptions): ElectronRuntime {
  if (!options.scheme.trim()) throw new Error('Deep-link scheme cannot be empty');
  app.setName(options.appName);
  const appId = options.appId;
  const logger: LogService = createRuntimeLogger(options);
  const platform: ElectronRuntimePlatform =
    options.platformAdapter ??
    new ElectronPlatformAdapter({
      ...options.platformOptions,
      appUserModelId: options.platformOptions?.appUserModelId ?? appId
    });
  let primary = true;
  let singleInstanceHandled = false;
  if (options.singleInstance && platform.acquireSingleInstanceLockSync) {
    const lock = platform.acquireSingleInstanceLockSync();
    singleInstanceHandled = true;
    primary = lock.available ? lock.value.acquired : true;
  }
  if (options.singleInstance && singleInstanceHandled && !primary) app.quit();

  let deepLinkReadyNotifier: (() => void) | undefined;
  const provider = new ElectronWindowProvider({
    renderer: options.renderer,
    preloadPath: options.preloadPath,
    devTools: options.devTools,
    isPackaged: options.isPackaged ?? (() => app.isPackaged),
    readyTimeoutMs: options.readyTimeoutMs,
    logger: {
      warn: (message, detail) => logger.warn(message, detail, 'window-provider'),
      error: (message, detail) => logger.error(message, detail, 'window-provider')
    },
    onWindowReady: () => deepLinkReadyNotifier?.()
  });
  const deepLinks = new ElectronDeepLinkService({
    scheme: options.scheme,
    logger: {
      warn: (message, detail) => logger.warn(message, detail, 'deep-link'),
      error: (message, detail) => logger.error(message, detail, 'deep-link')
    },
    isReady: () => app.isReady(),
    sendToRenderer: (payload) =>
      provider.sendToReadyWindows(channels.deepLinks.opened, payload) > 0,
    onEnsureReady: () => focusMainWindow(),
    onSecondInstance: () => focusMainWindow()
  });
  deepLinkReadyNotifier = () => deepLinks.notifyRendererReady();
  platform.setWindowResolver?.((windowId) => provider.getBrowserWindow(windowId));
  const windows = new WindowManager(provider);

  let host: AppHost | undefined;
  let config: ConfigService | undefined;
  const configHandles = new Map<string, ConfigHandle<unknown>>();
  const configListenerDisposers: Array<() => void> = [];
  const ipcDisposers: Array<() => void> = [];
  const protocolDisposers: Array<() => void> = [];
  const runtimeDisposers: Array<() => void> = [];
  let startPromise: Promise<void> | undefined;
  let disposePromise: Promise<void> | undefined;
  let allowQuit = false;
  let disposed = false;
  let started = false;
  let pendingFocusMain = false;

  function getConfigHandle<T>(namespace: string): ConfigHandle<T> | undefined {
    const handle = configHandles.get(namespace);
    // The caller supplies the namespace type matching its registered schema.
    return handle ? (handle as unknown as ConfigHandle<T>) : undefined;
  }

  async function openMainWindow(): Promise<WindowHandle> {
    if (disposePromise) throw new Error('Electron runtime is disposed');
    if (!started) throw new Error('Electron runtime is not started');
    return windows.open(options.mainWindow);
  }

  async function focusMainWindow(): Promise<void> {
    if (disposed || !started) {
      pendingFocusMain = true;
      return;
    }
    try {
      const handle = await openMainWindow();
      await handle.focus();
    } catch (error) {
      logger.warn('Failed to focus main window', error, 'runtime');
    }
  }

  async function startCore(): Promise<void> {
    if (!primary) {
      app.quit();
      return;
    }
    if (options.singleInstance && !singleInstanceHandled) {
      const lock = await platform.instance.requestSingleInstanceLock();
      singleInstanceHandled = true;
      primary = lock.available ? lock.value.acquired : true;
      if (!primary) {
        app.quit();
        return;
      }
    }
    await app.whenReady();
    const configPath = options.configPath ?? join(resolveUserDataPath(), 'config.json');
    const configService = await createConfigService(new JsonFileConfigBackend(configPath));
    config = configService;
    const registered = await registerRuntimeConfig(
      configService,
      options.configNamespaces,
      provider
    );
    for (const [id, handle] of registered.handles) configHandles.set(id, handle);
    configListenerDisposers.push(...registered.disposers);
    runtimeDisposers.push(
      logger.subscribe((entry) => {
        provider.sendToReadyWindows(channels.logging.entry, entry);
      })
    );
    await options.onConfigReady?.({ config: configService, logger, getConfigHandle });

    const builder = HostBuilder.create({ appId });
    builder.useConfig(configService);
    builder.usePlatform(platform);
    if (options.configureHost) await options.configureHost(builder);
    for (const module of options.modules ?? []) builder.addModule(module);
    const builtHost = await builder.build();
    host = builtHost;
    await builtHost.start();

    protocolDisposers.push(
      ...(await registerRuntimeProtocols(platform, options.protocols, logger))
    );
    ipcDisposers.push(
      installElectronIpc({
        logger,
        platform,
        provider,
        deepLinks,
        configHandles
      })
    );
    started = true;
    if (options.openMainWindow) await openMainWindow();
    await deepLinks.flushQueue();
    if (pendingFocusMain) {
      pendingFocusMain = false;
      await focusMainWindow();
    }
    await options.onReady?.(runtime);
    logger.info('Application ready', { appId, scheme: options.scheme, configPath }, 'runtime');
  }

  function start(): Promise<void> {
    if (startPromise) return startPromise;
    if (disposePromise) return Promise.reject(new Error('Electron runtime has been disposed'));
    startPromise = startCore().catch(async (error: unknown) => {
      logger.error('Electron runtime startup failed', error, 'runtime');
      try {
        await dispose();
      } catch (disposeError) {
        logger.error(
          'Electron runtime cleanup after failed startup also failed',
          disposeError,
          'runtime'
        );
      }
      throw error;
    });
    return startPromise;
  }

  async function disposeInternal(): Promise<void> {
    if (disposed) return;
    disposed = true;
    app.removeListener('before-quit', onBeforeQuit);
    app.removeListener('window-all-closed', onWindowAllClosed);
    app.removeListener('activate', onActivate);
    try {
      deepLinks.dispose();
    } catch (error) {
      logger.warn('Deep-link cleanup failed', error, 'runtime');
    }
    for (const dispose of ipcDisposers.splice(0)) {
      try {
        dispose();
      } catch {
        // Continue disposing remaining IPC handlers.
      }
    }
    for (const dispose of protocolDisposers.splice(0)) {
      try {
        dispose();
      } catch {
        // Continue disposing remaining protocol handlers.
      }
    }
    for (const dispose of runtimeDisposers.splice(0)) {
      try {
        dispose();
      } catch {
        // Continue disposing remaining runtime resources.
      }
    }
    for (const dispose of configListenerDisposers.splice(0)) {
      try {
        dispose();
      } catch {
        // Continue disposing remaining config listeners.
      }
    }
    const errors: unknown[] = [];
    try {
      await windows.dispose();
    } catch (error) {
      errors.push(error);
    }
    if (host) {
      try {
        await host.dispose();
      } catch (error) {
        errors.push(error);
      }
      host = undefined;
    } else if (config) {
      try {
        await config.dispose();
      } catch (error) {
        errors.push(error);
      }
    }
    config = undefined;
    configHandles.clear();
    try {
      await logger.close();
    } catch (error) {
      errors.push(error);
    }
    try {
      provider.dispose();
    } catch (error) {
      errors.push(error);
    }
    try {
      platform.dispose();
    } catch (error) {
      errors.push(error);
    }
    if (errors.length > 0) throw new AggregateError(errors, 'Electron runtime disposal failed');
  }

  function dispose(): Promise<void> {
    if (!disposePromise) disposePromise = disposeInternal();
    return disposePromise;
  }

  function onBeforeQuit(event: ElectronEvent): void {
    if (allowQuit) return;
    event.preventDefault();
    if (!disposePromise) disposePromise = disposeInternal();
    void disposePromise
      .catch((error: unknown) => {
        logger.error('Electron runtime disposal failed during quit', error, 'runtime');
      })
      .finally(() => {
        allowQuit = true;
        app.quit();
      });
  }

  function onWindowAllClosed(): void {
    if (disposed || disposePromise) return;
    if (options.quitWhenAllWindowsClosed) app.quit();
  }

  function onActivate(): void {
    if (disposed || !started || !options.reopenMainOnActivate) return;
    void focusMainWindow();
  }

  if (primary) {
    const privileged: CustomScheme[] = [];
    for (const entry of options.protocols ?? []) {
      if (entry.privileges) privileged.push({ scheme: entry.scheme, privileges: entry.privileges });
    }
    if (privileged.length > 0) protocol.registerSchemesAsPrivileged(privileged);
  }
  app.on('before-quit', onBeforeQuit);
  if (options.quitWhenAllWindowsClosed) app.on('window-all-closed', onWindowAllClosed);
  if (options.reopenMainOnActivate) app.on('activate', onActivate);
  if (primary) deepLinks.initialize();

  const runtime: ElectronRuntime = {
    logger,
    platform,
    windows,
    deepLinks,
    get host() {
      return host;
    },
    get config() {
      return config;
    },
    get configHandles() {
      return configHandles;
    },
    getConfigHandle,
    start,
    dispose,
    openMainWindow
  };
  return runtime;
}

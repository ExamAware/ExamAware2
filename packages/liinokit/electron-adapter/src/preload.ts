import { contextBridge, ipcRenderer } from 'electron';
import type { IpcRendererEvent } from 'electron';
import type {
  LiinoKitBridge,
  LogEntry,
  ConfigChangeEvent,
  DeepLinkPayload
} from '@liinokit/contracts';
import { channels, WINDOW_ID_ARG_PREFIX } from './channels.js';

function readWindowId(): string {
  const argument = process.argv.find((arg) => arg.startsWith(WINDOW_ID_ARG_PREFIX));
  return argument ? argument.slice(WINDOW_ID_ARG_PREFIX.length) : 'unknown';
}

function subscribe<TPayload>(channel: string, listener: (payload: TPayload) => void): () => void {
  const wrapped = (_event: IpcRendererEvent, payload: TPayload) => listener(payload);
  ipcRenderer.on(channel, wrapped);
  return () => {
    ipcRenderer.removeListener(channel, wrapped);
  };
}

const bridge: LiinoKitBridge = {
  app: {
    info: () => ipcRenderer.invoke(channels.app.info),
    platform: () => ipcRenderer.invoke(channels.app.platform),
    openExternal: (url) => ipcRenderer.invoke(channels.app.openExternal, url)
  },
  config: {
    get: (namespace) => ipcRenderer.invoke(channels.config.get, namespace),
    update: (namespace, patch) => ipcRenderer.invoke(channels.config.update, namespace, patch),
    replace: (namespace, value) => ipcRenderer.invoke(channels.config.replace, namespace, value),
    onChanged: (listener) =>
      subscribe<ConfigChangeEvent<unknown>>(channels.config.changed, listener)
  },
  logging: {
    push: (input) => ipcRenderer.send(channels.logging.push, input),
    list: (filter) => ipcRenderer.invoke(channels.logging.list, filter),
    clear: () => ipcRenderer.invoke(channels.logging.clear),
    openDirectory: () => ipcRenderer.invoke(channels.logging.openDirectory),
    onEntry: (listener) => subscribe<LogEntry>(channels.logging.entry, listener)
  },
  windows: {
    windowId: readWindowId(),
    ready: () => ipcRenderer.send(channels.windows.ready),
    minimize: () => ipcRenderer.send(channels.windows.minimize),
    toggleMaximize: () => ipcRenderer.send(channels.windows.toggleMaximize),
    close: () => ipcRenderer.send(channels.windows.close),
    isMaximized: () => ipcRenderer.invoke(channels.windows.isMaximized),
    onMaximized: (listener) => subscribe<void>(channels.windows.maximized, () => listener()),
    onUnmaximized: (listener) => subscribe<void>(channels.windows.unmaximized, () => listener())
  },
  deepLinks: {
    onOpened: (listener) => subscribe<DeepLinkPayload>(channels.deepLinks.opened, listener),
    dispatch: (raw) => ipcRenderer.invoke(channels.deepLinks.dispatch, raw)
  }
};

if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('liinokit', bridge);
  } catch (error) {
    console.error('[liinokit] failed to expose preload bridge', error);
  }
} else {
  Object.assign(globalThis, { liinokit: bridge });
}

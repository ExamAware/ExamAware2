import type {
  ConfigChangeEvent,
  ConfigHandle,
  LogFilter,
  LogLevel,
  PlatformAdapter,
  RendererLogInput
} from '@liinokit/contracts';
import { logLevels } from '@liinokit/contracts';
import { app, ipcMain, shell } from 'electron';
import type { IpcMainEvent, WebContents } from 'electron';
import { channels } from './channels.js';
import type { ElectronDeepLinkService } from './deep-link-service.js';
import type { LogService } from './logging.js';
import { platformSnapshot } from './platform-capabilities.js';
import { isExternalUrlAllowed } from './window-options.js';
import type { ElectronWindowProvider } from './window-provider.js';

const LEVEL_SET = new Set<string>(logLevels as readonly string[]);

export interface ElectronIpcDependencies {
  readonly logger: LogService;
  readonly platform: PlatformAdapter;
  readonly provider: ElectronWindowProvider;
  readonly deepLinks: ElectronDeepLinkService;
  readonly configHandles: ReadonlyMap<string, ConfigHandle<unknown>>;
}

function requireString(value: unknown, name: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`Invalid ${name}`);
  return value;
}

function requireRecord(value: unknown, name: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`Invalid ${name}`);
  }
  return value as Record<string, unknown>;
}

function parseLogFilter(value: unknown): LogFilter {
  if (value === undefined || value === null) return {};
  const raw = requireRecord(value, 'log filter');
  const filter: { level?: LogLevel | 'all'; source?: string; search?: string; limit?: number } = {};
  if (typeof raw.level === 'string' && (raw.level === 'all' || LEVEL_SET.has(raw.level))) {
    filter.level = raw.level as LogLevel | 'all';
  }
  if (typeof raw.source === 'string') filter.source = raw.source;
  if (typeof raw.search === 'string') filter.search = raw.search;
  if (typeof raw.limit === 'number' && Number.isFinite(raw.limit)) filter.limit = raw.limit;
  return filter;
}

function sanitizeRendererLog(value: unknown): RendererLogInput {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { level: 'info', message: '[Invalid renderer log]', source: 'renderer' };
  }
  const raw = value as Record<string, unknown>;
  const level =
    typeof raw.level === 'string' && LEVEL_SET.has(raw.level) ? (raw.level as LogLevel) : 'info';
  const message =
    typeof raw.message === 'string'
      ? raw.message.slice(0, 10000)
      : '[Invalid renderer log message]';
  const source = typeof raw.source === 'string' ? raw.source.slice(0, 200) : 'renderer';
  return {
    level,
    message,
    source,
    ...(raw.detail !== undefined ? { detail: raw.detail } : {})
  };
}

export function installElectronIpc(deps: ElectronIpcDependencies): () => void {
  const disposers: Array<() => void> = [];
  const requireSender = (event: { sender: WebContents }): string => {
    const surfaceId = deps.provider.surfaceIdForSender(event.sender);
    if (!surfaceId) throw new Error('IPC request rejected: sender is not a managed window');
    return surfaceId;
  };
  const handle = (channel: string, callback: (...args: unknown[]) => unknown): void => {
    ipcMain.handle(channel, async (event, ...args: unknown[]) => {
      requireSender(event);
      return await callback(...args);
    });
    disposers.push(() => ipcMain.removeHandler(channel));
  };
  const on = (channel: string, callback: (surfaceId: string, ...args: unknown[]) => void): void => {
    const listener = (event: IpcMainEvent, ...args: unknown[]) => {
      const surfaceId = deps.provider.surfaceIdForSender(event.sender);
      if (!surfaceId) return;
      try {
        callback(surfaceId, ...args);
      } catch (error) {
        deps.logger.warn('IPC handler failed', { channel, error }, 'runtime');
      }
    };
    ipcMain.on(channel, listener);
    disposers.push(() => ipcMain.removeListener(channel, listener));
  };

  handle(channels.app.info, () => ({
    name: app.getName(),
    version: app.getVersion(),
    platform: process.platform,
    isPackaged: app.isPackaged,
    logDirectory: deps.logger.directory
  }));
  handle(channels.app.platform, () => platformSnapshot(deps.platform.capabilities, 'electron'));
  handle(channels.app.openExternal, async (rawUrl) => {
    const url = requireString(rawUrl, 'external URL');
    if (!isExternalUrlAllowed(url)) throw new Error('Unsupported external URL');
    await shell.openExternal(url);
  });
  handle(channels.config.get, (namespace) => {
    const id = requireString(namespace, 'config namespace');
    return deps.configHandles.get(id)?.get();
  });
  handle(channels.config.update, async (namespace, patch) => {
    const id = requireString(namespace, 'config namespace');
    const payload = requireRecord(patch, 'config patch');
    const configHandle = deps.configHandles.get(id);
    if (!configHandle) throw new Error(`Unknown configuration namespace: ${id}`);
    await configHandle.update(payload);
    return configHandle.get();
  });
  handle(channels.config.replace, async (namespace, value) => {
    const id = requireString(namespace, 'config namespace');
    const configHandle = deps.configHandles.get(id);
    if (!configHandle) throw new Error(`Unknown configuration namespace: ${id}`);
    await configHandle.replace(value);
    return configHandle.get();
  });
  handle(channels.logging.list, (filter) => deps.logger.list(parseLogFilter(filter)));
  handle(channels.logging.clear, async () => {
    await deps.logger.clear();
  });
  handle(channels.logging.openDirectory, async () => {
    await deps.logger.openDirectory();
  });
  on(channels.logging.push, (_surfaceId, rawInput) => {
    deps.logger.push(sanitizeRendererLog(rawInput));
  });
  on(channels.windows.minimize, (surfaceId) => deps.provider.minimize(surfaceId));
  on(channels.windows.toggleMaximize, (surfaceId) => deps.provider.toggleMaximize(surfaceId));
  on(channels.windows.close, (surfaceId) => {
    void deps.provider.close({ id: surfaceId }, 'renderer').catch((error: unknown) => {
      deps.logger.warn('Failed to close window from renderer', error, 'window-provider');
    });
  });
  ipcMain.removeHandler(channels.windows.isMaximized);
  ipcMain.handle(channels.windows.isMaximized, (event) => {
    const surfaceId = requireSender(event);
    return deps.provider.isMaximized(surfaceId);
  });
  disposers.push(() => ipcMain.removeHandler(channels.windows.isMaximized));
  handle(channels.deepLinks.dispatch, async (raw) => {
    const value = requireString(raw, 'deep link');
    if (value.length > 8192) throw new Error('Deep link is too long');
    return await deps.deepLinks.dispatch(value);
  });

  return () => {
    for (const dispose of disposers.splice(0)) {
      try {
        dispose();
      } catch {
        // Continue cleaning up remaining IPC handlers.
      }
    }
  };
}

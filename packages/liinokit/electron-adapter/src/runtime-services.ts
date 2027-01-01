import type {
  ConfigChangeEvent,
  ConfigHandle,
  ConfigNamespace,
  ConfigService,
  PlatformAdapter
} from '@liinokit/contracts';
import { shell } from 'electron';
import { channels } from './channels.js';
import { LogService } from './logging.js';
import type { ElectronRuntimeOptions, ElectronRuntimeProtocol } from './runtime-types.js';
import type { ElectronWindowProvider } from './window-provider.js';

export interface RegisteredRuntimeConfig {
  readonly handles: Map<string, ConfigHandle<unknown>>;
  readonly disposers: Array<() => void>;
}

export function createRuntimeLogger(options: ElectronRuntimeOptions): LogService {
  return new LogService({
    directory: options.logDirectory,
    prefix: options.logPrefix,
    level: options.loggerLevel,
    openDirectory: async (target) => {
      const error = await shell.openPath(target);
      if (error) throw new Error(error);
    }
  });
}

export async function registerRuntimeConfig(
  config: ConfigService,
  namespaces: readonly ConfigNamespace<unknown>[] | undefined,
  provider: ElectronWindowProvider
): Promise<RegisteredRuntimeConfig> {
  const handles = new Map<string, ConfigHandle<unknown>>();
  const disposers: Array<() => void> = [];
  for (const namespace of namespaces ?? []) {
    const handle = await config.register(namespace);
    handles.set(namespace.id, handle);
    disposers.push(
      handle.onChanged((event: ConfigChangeEvent<unknown>) => {
        provider.sendToAllWindows(channels.config.changed, event);
      })
    );
  }
  return { handles, disposers };
}

export async function registerRuntimeProtocols(
  platform: PlatformAdapter,
  protocols: readonly ElectronRuntimeProtocol[] | undefined,
  logger: LogService
): Promise<Array<() => void>> {
  const disposers: Array<() => void> = [];
  for (const entry of protocols ?? []) {
    if (!entry.handler) continue;
    const result = await platform.protocol.register(entry.scheme, entry.handler);
    if (result.available) {
      disposers.push(() => {
        void result.value.dispose();
      });
    } else {
      logger.warn(
        'Protocol handler was not registered',
        { scheme: entry.scheme, reason: result.reason, detail: result.detail },
        'runtime'
      );
    }
  }
  return disposers;
}

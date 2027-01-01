import type {
  CapabilityResult,
  Disposable,
  NativeSystemInfo,
  PlatformAdapter,
  PlatformCapabilities,
  PlatformSnapshot,
  ProtocolRequest,
  ProtocolResponse,
  StartupService,
  WindowPlatformService
} from '@liinokit/contracts';
import { capabilityAvailable, capabilityUnavailable } from '@liinokit/contracts';
import { app, powerSaveBlocker, protocol } from 'electron';
import type { BrowserWindow } from 'electron';
import { createElectronCapabilities, platformSnapshot } from './platform-capabilities.js';
import {
  ElectronWindowPlatformService,
  type ElectronTitleBarTheme
} from './platform-window-service.js';

export { platformSnapshot } from './platform-capabilities.js';
export type { ElectronTitleBarTheme } from './platform-window-service.js';

export interface ElectronPlatformAdapterOptions {
  readonly appUserModelId?: string;
  readonly platform?: NodeJS.Platform;
  readonly titleBarTheme?: ElectronTitleBarTheme;
}

export class ElectronPlatformAdapter implements PlatformAdapter {
  readonly capabilities: PlatformCapabilities;
  readonly windows: WindowPlatformService;
  readonly startup: StartupService;
  readonly system: PlatformAdapter['system'];
  readonly power: PlatformAdapter['power'];
  readonly instance: PlatformAdapter['instance'];
  readonly protocol: PlatformAdapter['protocol'];
  readonly tray = undefined;
  private readonly platform: NodeJS.Platform;
  private readonly appUserModelId?: string;
  private readonly windowService: ElectronWindowPlatformService;
  private readonly wakeLocks = new Set<number>();
  private readonly protocolDisposers = new Map<string, () => void>();
  private disposed = false;

  constructor(options: ElectronPlatformAdapterOptions = {}) {
    this.platform = options.platform ?? process.platform;
    this.appUserModelId = options.appUserModelId;
    this.capabilities = createElectronCapabilities(this.platform);
    this.windowService = new ElectronWindowPlatformService(
      (id) => this.capabilities.has(id),
      options.titleBarTheme
    );
    this.windows = this.windowService;
    this.startup = {
      isEnabled: async () => this.getStartupEnabled(),
      setEnabled: async (enabled) => this.setStartupEnabled(enabled)
    };
    this.system = {
      getInfo: async () =>
        capabilityUnavailable<NativeSystemInfo>(
          'unsupported',
          'Native system info is not available in the Electron adapter'
        ),
      requestNotification: async () =>
        capabilityUnavailable<boolean>(
          'unsupported',
          'Native notifications are not available in the Electron adapter'
        ),
      requestUserDirectories: async () =>
        capabilityUnavailable<boolean>(
          'unsupported',
          'Directory permission requests are not available in the Electron adapter'
        ),
      openApplicationInfo: async () =>
        capabilityUnavailable<void>(
          'unsupported',
          'Application info is not available in the Electron adapter'
        )
    };
    this.power = {
      acquireDisplayWakeLock: async (reason) => this.acquireWakeLock(reason)
    };
    this.instance = {
      requestSingleInstanceLock: async () => this.acquireSingleInstanceLockSync()
    };
    this.protocol = {
      register: async (scheme, handler) => this.registerProtocol(scheme, handler)
    };
  }

  setWindowResolver(resolver: (windowId: string) => BrowserWindow | undefined): void {
    this.windowService.setResolver(resolver);
  }

  snapshot(): PlatformSnapshot {
    return platformSnapshot(this.capabilities, 'electron');
  }

  initialize(): void {
    if (this.appUserModelId && this.capabilities.has('app.userModelId')) {
      try {
        app.setAppUserModelId(this.appUserModelId);
      } catch {
        // Application model id is best-effort and platform-specific.
      }
    }
  }

  acquireSingleInstanceLockSync(): CapabilityResult<{ readonly acquired: boolean }> {
    if (!this.capabilities.has('instance.single')) {
      return capabilityUnavailable('unsupported', 'Single instance lock is not supported');
    }
    try {
      return capabilityAvailable({ acquired: app.requestSingleInstanceLock() });
    } catch (error) {
      return capabilityUnavailable(
        'failed',
        error instanceof Error ? error.message : String(error)
      );
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.windowService.dispose();
    for (const dispose of this.protocolDisposers.values()) {
      try {
        dispose();
      } catch {
        // Individual protocol cleanup errors must not block adapter disposal.
      }
    }
    this.protocolDisposers.clear();
    for (const id of Array.from(this.wakeLocks)) {
      try {
        if (powerSaveBlocker.isStarted(id)) powerSaveBlocker.stop(id);
      } catch {
        // Ignore wake-lock release failure during shutdown.
      }
    }
    this.wakeLocks.clear();
  }

  private async getStartupEnabled(): Promise<CapabilityResult<boolean>> {
    if (this.platform !== 'darwin' && this.platform !== 'win32') {
      return capabilityUnavailable(
        'unsupported',
        'Startup autorun is implemented only for Electron on macOS and Windows'
      );
    }
    try {
      return capabilityAvailable(Boolean(app.getLoginItemSettings().openAtLogin));
    } catch (error) {
      return capabilityUnavailable(
        'failed',
        error instanceof Error ? error.message : String(error)
      );
    }
  }

  private async setStartupEnabled(enabled: boolean): Promise<CapabilityResult<void>> {
    if (this.platform !== 'darwin' && this.platform !== 'win32') {
      return capabilityUnavailable(
        'unsupported',
        'Startup autorun is implemented only for Electron on macOS and Windows'
      );
    }
    try {
      app.setLoginItemSettings({ openAtLogin: enabled });
      return capabilityAvailable(undefined);
    } catch (error) {
      return capabilityUnavailable(
        'failed',
        error instanceof Error ? error.message : String(error)
      );
    }
  }

  private async acquireWakeLock(reason = 'display'): Promise<CapabilityResult<Disposable>> {
    if (this.disposed) return capabilityUnavailable('unavailable', 'Platform adapter is disposed');
    if (!this.capabilities.has('power.displayWakeLock')) {
      return capabilityUnavailable('unsupported', 'Display wake lock is not supported');
    }
    try {
      const id = powerSaveBlocker.start('prevent-display-sleep');
      this.wakeLocks.add(id);
      return capabilityAvailable({
        dispose: () => {
          if (!this.wakeLocks.delete(id)) return;
          try {
            if (powerSaveBlocker.isStarted(id)) powerSaveBlocker.stop(id);
          } catch {
            // Ignore wake-lock release failure.
          }
        }
      });
    } catch (error) {
      return capabilityUnavailable(
        'failed',
        error instanceof Error ? error.message : String(error)
      );
    }
  }

  private async registerProtocol(
    scheme: string,
    handler: (request: ProtocolRequest) => ProtocolResponse | Promise<ProtocolResponse>
  ): Promise<CapabilityResult<Disposable>> {
    if (this.disposed) return capabilityUnavailable('unavailable', 'Platform adapter is disposed');
    if (!this.capabilities.has('protocol.customScheme')) {
      return capabilityUnavailable('unsupported', 'Custom protocol registration is not supported');
    }
    if (typeof protocol.handle !== 'function') {
      return capabilityUnavailable('unsupported', 'Electron protocol.handle is unavailable');
    }
    const normalized = scheme.trim().toLowerCase();
    if (!/^[a-z][a-z0-9+.-]*$/.test(normalized)) {
      return capabilityUnavailable('failed', `Invalid protocol scheme: ${scheme}`);
    }
    if (this.protocolDisposers.has(normalized)) {
      return capabilityUnavailable('unavailable', `Protocol already registered: ${normalized}`);
    }
    try {
      await protocol.handle(normalized, async (request) => {
        const headers: Record<string, string> = {};
        request.headers.forEach((value, key) => {
          headers[key] = value;
        });
        const result = await handler({ url: request.url, method: request.method, headers });
        const responseHeaders = result.headers ? { ...result.headers } : undefined;
        const body =
          result.body === undefined
            ? null
            : typeof result.body === 'string'
              ? result.body
              : Uint8Array.from(result.body);
        return new Response(body, { status: result.status, headers: responseHeaders });
      });
      const dispose = () => {
        this.protocolDisposers.delete(normalized);
        try {
          protocol.unhandle(normalized);
        } catch {
          // Protocol may already be gone.
        }
      };
      this.protocolDisposers.set(normalized, dispose);
      return capabilityAvailable({ dispose });
    } catch (error) {
      return capabilityUnavailable(
        'failed',
        error instanceof Error ? error.message : String(error)
      );
    }
  }
}

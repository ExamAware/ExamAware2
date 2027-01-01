import type {
  CapabilityResult,
  WindowPlatformOptions,
  WindowPlatformService
} from '@liinokit/contracts';
import { capabilityAvailable, capabilityUnavailable } from '@liinokit/contracts';
import type { BrowserWindow } from 'electron';

export interface ElectronTitleBarTheme {
  readonly height: number;
  readonly backgroundColor: string;
  readonly lightSymbolColor: string;
  readonly darkSymbolColor: string;
}

export class ElectronWindowPlatformService implements WindowPlatformService {
  private resolver?: (windowId: string) => BrowserWindow | undefined;
  private disposed = false;

  constructor(
    private readonly hasCapability: (
      id: 'window.titlebar.overlay' | 'window.backdropFilter'
    ) => boolean,
    private readonly titleBarTheme?: ElectronTitleBarTheme
  ) {}

  setResolver(resolver: (windowId: string) => BrowserWindow | undefined): void {
    this.resolver = resolver;
  }

  dispose(): void {
    this.disposed = true;
    this.resolver = undefined;
  }

  async configure(
    windowId: string,
    options: WindowPlatformOptions
  ): Promise<CapabilityResult<void>> {
    if (this.disposed) return capabilityUnavailable('unavailable', 'Platform adapter is disposed');
    if (options.nativeFrame === true) {
      return capabilityUnavailable(
        'unsupported',
        'Native frame is selected when the window is created'
      );
    }
    if (options.titlebarOverlay === true && !this.hasCapability('window.titlebar.overlay')) {
      return capabilityUnavailable(
        'unsupported',
        'Title bar overlay is not supported on this platform'
      );
    }
    if (options.backdrop === true && !this.hasCapability('window.backdropFilter')) {
      return capabilityUnavailable(
        'unsupported',
        'Backdrop filter is not supported on this platform'
      );
    }
    const window = this.resolveWindow(windowId);
    if (!window || window.isDestroyed()) {
      return capabilityUnavailable('unavailable', `Window not found: ${windowId}`);
    }
    if (options.titlebarOverlay === true) {
      if (!this.titleBarTheme) {
        return capabilityUnavailable('unavailable', 'Title bar theme is not configured');
      }
      try {
        if (typeof window.setTitleBarOverlay !== 'function') {
          return capabilityUnavailable('unsupported', 'Window does not support title bar overlay');
        }
        window.setTitleBarOverlay({
          color: this.titleBarTheme.backgroundColor,
          height: this.titleBarTheme.height,
          symbolColor: this.titleBarTheme.lightSymbolColor
        });
      } catch (error) {
        return capabilityUnavailable(
          'failed',
          error instanceof Error ? error.message : String(error)
        );
      }
    }
    return capabilityAvailable(undefined);
  }

  async setTitlebarTheme(
    windowId: string,
    theme: 'light' | 'dark'
  ): Promise<CapabilityResult<void>> {
    if (this.disposed) return capabilityUnavailable('unavailable', 'Platform adapter is disposed');
    if (!this.hasCapability('window.titlebar.overlay')) {
      return capabilityUnavailable(
        'unsupported',
        'Title bar overlay is not supported on this platform'
      );
    }
    if (!this.titleBarTheme) {
      return capabilityUnavailable('unavailable', 'Title bar theme is not configured');
    }
    const window = this.resolveWindow(windowId);
    if (!window || window.isDestroyed()) {
      return capabilityUnavailable('unavailable', `Window not found: ${windowId}`);
    }
    try {
      if (typeof window.setTitleBarOverlay !== 'function') {
        return capabilityUnavailable('unsupported', 'Window does not support title bar overlay');
      }
      window.setTitleBarOverlay({
        color: this.titleBarTheme.backgroundColor,
        height: this.titleBarTheme.height,
        symbolColor:
          theme === 'dark'
            ? this.titleBarTheme.darkSymbolColor
            : this.titleBarTheme.lightSymbolColor
      });
      return capabilityAvailable(undefined);
    } catch (error) {
      return capabilityUnavailable(
        'failed',
        error instanceof Error ? error.message : String(error)
      );
    }
  }

  private resolveWindow(windowId: string): BrowserWindow | undefined {
    return this.resolver?.(windowId);
  }
}

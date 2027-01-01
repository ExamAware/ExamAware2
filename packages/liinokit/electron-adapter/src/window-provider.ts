import type {
  Disposable,
  WindowDescriptor,
  WindowLifecycleEvent,
  WindowProvider,
  WindowSurface
} from '@liinokit/contracts';
import { BrowserWindow, shell } from 'electron';
import type { WebContents } from 'electron';
import { buildRendererUrl, buildWindowOptions } from './window-options.js';
import {
  configureWindowNavigation,
  isDefaultPackaged,
  type ElectronWindowProviderOptions,
  type SurfaceRecord,
  type WindowProviderLogger
} from './window-provider-support.js';
import {
  attachSurfaceEvents,
  createSurfaceRecord,
  emitSurfaceEvent,
  finalizeSurfaceClosed,
  markSurfaceReady,
  type SurfaceCallbacks
} from './window-record.js';

export type {
  ElectronWindowProviderOptions,
  WindowProviderLogger
} from './window-provider-support.js';

export class ElectronWindowProvider implements WindowProvider {
  private readonly records = new Map<string, SurfaceRecord>();
  private readonly senderSurfaces = new Map<number, string>();
  private readonly logger?: WindowProviderLogger;
  private readonly readyTimeoutMs: number;
  private readonly closeTimeoutMs: number;
  private readonly callbacks: SurfaceCallbacks;
  private sequence = 0;
  private disposed = false;

  constructor(private readonly options: ElectronWindowProviderOptions) {
    if (!options.renderer.htmlFile.trim()) throw new Error('Renderer htmlFile cannot be empty');
    if (!options.preloadPath.trim()) throw new Error('Preload path cannot be empty');
    this.logger = options.logger;
    this.readyTimeoutMs = options.readyTimeoutMs ?? 5000;
    this.closeTimeoutMs = options.closeTimeoutMs ?? 2000;
    this.callbacks = {
      ready: (record, reason) => this.markReady(record, reason),
      closed: (record) => this.finalizeClosed(record),
      report: (level, message, detail) => this.report(level, message, detail)
    };
  }

  async create<TContext>(descriptor: WindowDescriptor<TContext>): Promise<WindowSurface> {
    this.assertActive();
    if (!descriptor.id.trim()) throw new Error('Window descriptor id cannot be empty');
    if (!descriptor.route.trim()) throw new Error(`Window route cannot be empty: ${descriptor.id}`);
    const surface: WindowSurface = { id: `liinokit-window-${++this.sequence}` };
    const window = new BrowserWindow(
      buildWindowOptions({
        descriptor,
        preloadPath: this.options.preloadPath,
        windowId: surface.id,
        isPackaged: isDefaultPackaged(this.options),
        devTools: this.options.devTools,
        defaultBackgroundColor: this.options.defaultBackgroundColor
      })
    );
    const record = createSurfaceRecord(surface, descriptor, window, this.callbacks);
    this.records.set(surface.id, record);
    this.senderSurfaces.set(record.webContentsId, surface.id);
    void record.readySignal.promise.catch(() => undefined);
    attachSurfaceEvents(record, this.readyTimeoutMs, this.callbacks);
    configureWindowNavigation(window, this.options.renderer, {
      report: this.callbacks.report,
      openExternal: (url) => this.openExternal(url)
    });
    const location = buildRendererUrl(descriptor.route, this.options.renderer);
    const load =
      typeof location === 'string'
        ? window.loadURL(location)
        : window.loadFile(location.file, { hash: location.hash });
    void load.catch((error: unknown) => {
      this.report('error', 'Failed to load renderer', error);
    });
    return surface;
  }

  ready(surface: WindowSurface): Promise<void> {
    return this.requireRecord(surface).readySignal.promise;
  }

  show(surface: WindowSurface): void {
    const record = this.requireRecord(surface);
    if (record.closed || record.window.isDestroyed())
      throw new Error(`Window is closed: ${surface.id}`);
    if (record.window.isMinimized()) record.window.restore();
    record.window.show();
  }

  focus(surface: WindowSurface): void {
    const record = this.requireRecord(surface);
    if (record.closed || record.window.isDestroyed())
      throw new Error(`Window is closed: ${surface.id}`);
    if (record.window.isMinimized()) record.window.restore();
    record.window.focus();
  }

  async close(surface: WindowSurface, _reason?: string): Promise<void> {
    const record = this.records.get(surface.id);
    if (!record || record.closed) return;
    if (record.window.isDestroyed()) {
      this.finalizeClosed(record);
      return;
    }
    if (!record.closing) {
      record.closing = true;
      try {
        record.window.close();
      } catch (error) {
        this.report('warn', 'Failed to close window', error);
        record.window.destroy();
        this.finalizeClosed(record);
        return;
      }
    }
    await new Promise<void>((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(() => {
        if (!record.closed && !record.window.isDestroyed()) record.window.destroy();
        this.finalizeClosed(record);
        finish();
      }, this.closeTimeoutMs);
      record.closedSignal.promise.then(finish, finish);
    });
  }

  isVisible(surface: WindowSurface): boolean {
    const record = this.requireRecord(surface);
    return !record.closed && !record.window.isDestroyed() && record.window.isVisible();
  }

  on(surface: WindowSurface, event: WindowLifecycleEvent, listener: () => void): Disposable {
    if (typeof listener !== 'function')
      throw new TypeError('Window lifecycle listener must be a function');
    const record = this.records.get(surface.id);
    if (!record || (event === 'closed' && record.closed)) {
      if (event === 'closed') listener();
      return { dispose() {} };
    }
    if (event === 'ready' && record.readyResolved) listener();
    let listeners = record.listeners.get(event);
    if (!listeners) record.listeners.set(event, (listeners = new Set()));
    listeners.add(listener);
    return {
      dispose: () => {
        listeners?.delete(listener);
      }
    };
  }

  getBrowserWindow(windowId: string): BrowserWindow | undefined {
    const bySurface = this.records.get(windowId);
    if (bySurface && !bySurface.closed && !bySurface.window.isDestroyed()) return bySurface.window;
    for (const record of this.records.values()) {
      if (record.descriptor.id === windowId && !record.closed && !record.window.isDestroyed()) {
        return record.window;
      }
    }
    return undefined;
  }

  surfaceIdForSender(sender: WebContents): string | undefined {
    const surfaceId = this.senderSurfaces.get(sender.id);
    if (!surfaceId) return undefined;
    const record = this.records.get(surfaceId);
    if (!record || record.closed || record.window.isDestroyed()) return undefined;
    return surfaceId;
  }

  minimize(surfaceId: string): void {
    const record = this.records.get(surfaceId);
    if (record && !record.closed && !record.window.isDestroyed()) record.window.minimize();
  }

  toggleMaximize(surfaceId: string): void {
    const record = this.records.get(surfaceId);
    if (!record || record.closed || record.window.isDestroyed()) return;
    if (record.window.isMaximized()) record.window.unmaximize();
    else record.window.maximize();
  }

  isMaximized(surfaceId: string): boolean {
    const record = this.records.get(surfaceId);
    return Boolean(
      record && !record.closed && !record.window.isDestroyed() && record.window.isMaximized()
    );
  }

  sendToReadyWindows(channel: string, ...args: unknown[]): number {
    let sent = 0;
    for (const record of this.records.values()) {
      if (!record.readyResolved || record.closed || record.window.isDestroyed()) continue;
      record.window.webContents.send(channel, ...args);
      sent += 1;
    }
    return sent;
  }

  sendToAllWindows(channel: string, ...args: unknown[]): number {
    let sent = 0;
    for (const record of this.records.values()) {
      if (record.closed || record.window.isDestroyed()) continue;
      record.window.webContents.send(channel, ...args);
      sent += 1;
    }
    return sent;
  }

  hasOpenWindows(): boolean {
    return Array.from(this.records.values()).some(
      (record) => !record.closed && !record.window.isDestroyed()
    );
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const record of Array.from(this.records.values())) {
      if (!record.window.isDestroyed()) record.window.destroy();
      this.finalizeClosed(record);
    }
    this.records.clear();
    this.senderSurfaces.clear();
  }

  private async openExternal(url: string): Promise<void> {
    try {
      await shell.openExternal(url);
    } catch (error) {
      this.report('warn', 'Failed to open external URL', error);
    }
  }

  private markReady(record: SurfaceRecord, reason: string): void {
    if (record.closed || record.readyResolved) return;
    markSurfaceReady(record, this.callbacks);
    try {
      this.options.onWindowReady?.(record.surface.id);
    } catch (error) {
      this.report('warn', `Window ready callback failed (${reason})`, error);
    }
  }

  private finalizeClosed(record: SurfaceRecord): void {
    if (record.closed) return;
    finalizeSurfaceClosed(record, this.callbacks);
    this.records.delete(record.surface.id);
    this.senderSurfaces.delete(record.webContentsId);
    try {
      this.options.onWindowClosed?.(record.surface.id);
    } catch (error) {
      this.report('warn', 'Window closed callback failed', error);
    }
  }

  private requireRecord(surface: WindowSurface): SurfaceRecord {
    const record = this.records.get(surface.id);
    if (!record) throw new Error(`Window surface not found: ${surface.id}`);
    return record;
  }

  private report(level: 'warn' | 'error', message: string, detail: unknown): void {
    if (this.logger) this.logger[level](`[window-provider] ${message}`, detail);
  }

  private assertActive(): void {
    if (this.disposed) throw new Error('Window provider is disposed');
  }
}

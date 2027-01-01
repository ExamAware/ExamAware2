import type { WindowDescriptor, WindowLifecycleEvent, WindowSurface } from '@liinokit/contracts';
import type { BrowserWindow, IpcMainEvent } from 'electron';
import { app } from 'electron';
import { pathToFileURL } from 'node:url';
import { isExternalUrlAllowed, type ElectronRendererOptions } from './window-options.js';

export interface WindowProviderLogger {
  warn(message: string, detail?: unknown): void;
  error(message: string, detail?: unknown): void;
}

export interface ElectronWindowProviderOptions {
  readonly renderer: ElectronRendererOptions;
  readonly preloadPath: string;
  readonly devTools?: boolean;
  readonly isPackaged?: boolean | (() => boolean);
  readonly readyTimeoutMs?: number;
  readonly closeTimeoutMs?: number;
  readonly defaultBackgroundColor?: string;
  readonly logger?: WindowProviderLogger;
  readonly onWindowReady?: (surfaceId: string) => void;
  readonly onWindowClosed?: (surfaceId: string) => void;
}

export interface Deferred<T> {
  readonly promise: Promise<T>;
  readonly resolve: (value: T | PromiseLike<T>) => void;
  readonly reject: (reason?: unknown) => void;
}

export function deferred<T>(): Deferred<T> {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

export interface SurfaceRecord {
  readonly surface: WindowSurface;
  readonly descriptor: WindowDescriptor;
  readonly window: BrowserWindow;
  readonly webContentsId: number;
  readonly readySignal: Deferred<void>;
  readonly closedSignal: Deferred<void>;
  readonly emitted: Set<WindowLifecycleEvent>;
  readonly listeners: Map<WindowLifecycleEvent, Set<() => void>>;
  readonly ipcReadyListener: (event: IpcMainEvent) => void;
  readyResolved: boolean;
  closed: boolean;
  readyTimer?: ReturnType<typeof setTimeout>;
  closing: boolean;
}

export function isDefaultPackaged(options: ElectronWindowProviderOptions): boolean {
  if (typeof options.isPackaged === 'function') return options.isPackaged();
  return options.isPackaged ?? app.isPackaged;
}

export function isNavigationAllowed(target: string, options: ElectronRendererOptions): boolean {
  try {
    const destination = new URL(target);
    if (options.devUrl) return destination.origin === new URL(options.devUrl).origin;
    const allowed = new URL(pathToFileURL(options.htmlFile).href);
    return destination.protocol === 'file:' && destination.pathname === allowed.pathname;
  } catch {
    return false;
  }
}

export interface NavigationCallbacks {
  report(level: 'warn' | 'error', message: string, detail: unknown): void;
  openExternal(url: string): Promise<void>;
}

export function configureWindowNavigation(
  window: BrowserWindow,
  renderer: ElectronRendererOptions,
  callbacks: NavigationCallbacks
): void {
  window.webContents.setWindowOpenHandler((details) => {
    if (isExternalUrlAllowed(details.url)) void callbacks.openExternal(details.url);
    return { action: 'deny' };
  });
  window.webContents.on('will-navigate', (event, url) => {
    if (isNavigationAllowed(url, renderer)) return;
    event.preventDefault();
    if (isExternalUrlAllowed(url)) void callbacks.openExternal(url);
  });
  window.webContents.on('will-attach-webview', (event) => {
    event.preventDefault();
  });
}

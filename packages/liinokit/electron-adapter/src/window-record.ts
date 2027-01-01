import type { WindowLifecycleEvent } from '@liinokit/contracts';
import { ipcMain } from 'electron';
import type { BrowserWindow, IpcMainEvent } from 'electron';
import { channels } from './channels.js';
import { deferred, type SurfaceRecord } from './window-provider-support.js';

export interface SurfaceCallbacks {
  ready(record: SurfaceRecord, reason: string): void;
  closed(record: SurfaceRecord): void;
  report(level: 'warn' | 'error', message: string, detail: unknown): void;
}

export function createSurfaceRecord(
  surface: SurfaceRecord['surface'],
  descriptor: SurfaceRecord['descriptor'],
  window: BrowserWindow,
  callbacks: SurfaceCallbacks
): SurfaceRecord {
  const record: SurfaceRecord = {
    surface,
    descriptor,
    window,
    webContentsId: window.webContents.id,
    readySignal: deferred<void>(),
    closedSignal: deferred<void>(),
    emitted: new Set(),
    listeners: new Map(),
    ipcReadyListener: (event: IpcMainEvent) => {
      if (record.closed || event.sender !== record.window.webContents) return;
      callbacks.ready(record, 'renderer-ready');
    },
    readyResolved: false,
    closed: false,
    closing: false
  };
  return record;
}

export function attachSurfaceEvents(
  record: SurfaceRecord,
  readyTimeoutMs: number,
  callbacks: SurfaceCallbacks
): void {
  const { window } = record;
  window.once('ready-to-show', () => callbacks.ready(record, 'ready-to-show'));
  window.on('show', () => emitSurfaceEvent(record, 'shown', callbacks.report));
  window.on('focus', () => emitSurfaceEvent(record, 'focused', callbacks.report));
  window.on('maximize', () =>
    sendSurfaceChannel(record, channels.windows.maximized, callbacks.report)
  );
  window.on('unmaximize', () =>
    sendSurfaceChannel(record, channels.windows.unmaximized, callbacks.report)
  );
  window.on('closed', () => callbacks.closed(record));
  ipcMain.on(channels.windows.ready, record.ipcReadyListener);
  record.readyTimer = setTimeout(() => callbacks.ready(record, 'timeout'), readyTimeoutMs);
}

export function markSurfaceReady(record: SurfaceRecord, callbacks: SurfaceCallbacks): void {
  record.readyResolved = true;
  if (record.readyTimer) clearTimeout(record.readyTimer);
  record.readySignal.resolve();
  emitSurfaceEvent(record, 'ready', callbacks.report);
}

export function finalizeSurfaceClosed(record: SurfaceRecord, callbacks: SurfaceCallbacks): void {
  record.closed = true;
  if (record.readyTimer) clearTimeout(record.readyTimer);
  ipcMain.removeListener(channels.windows.ready, record.ipcReadyListener);
  if (!record.readyResolved) {
    record.readySignal.reject(new Error(`Window closed before ready: ${record.surface.id}`));
  }
  record.closedSignal.resolve();
  emitSurfaceEvent(record, 'closed', callbacks.report);
  record.listeners.clear();
}

export function emitSurfaceEvent(
  record: SurfaceRecord,
  event: WindowLifecycleEvent,
  report: SurfaceCallbacks['report']
): void {
  record.emitted.add(event);
  for (const listener of Array.from(record.listeners.get(event) ?? [])) {
    try {
      listener();
    } catch (error) {
      report('warn', `Window listener failed for ${event}`, error);
    }
  }
}

export function sendSurfaceChannel(
  record: SurfaceRecord,
  channel: string,
  report: SurfaceCallbacks['report']
): void {
  if (record.closed || record.window.isDestroyed()) return;
  try {
    record.window.webContents.send(channel);
  } catch (error) {
    report('warn', 'Failed to send window event', error);
  }
}

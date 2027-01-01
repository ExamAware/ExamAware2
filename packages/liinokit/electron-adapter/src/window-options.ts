import type { WindowDescriptor } from '@liinokit/contracts';
import type { BrowserWindowConstructorOptions } from 'electron';
import { WINDOW_ID_ARG_PREFIX } from './channels.js';

export interface ElectronRendererOptions {
  readonly devUrl?: string;
  readonly htmlFile: string;
  readonly hashRoute?: boolean;
}

export type RendererLocation = string | { readonly file: string; readonly hash: string };

export interface BuildWindowOptionsInput {
  readonly descriptor: WindowDescriptor;
  readonly preloadPath: string;
  readonly windowId: string;
  readonly isPackaged: boolean;
  readonly devTools?: boolean;
  readonly platform?: NodeJS.Platform;
  readonly defaultBackgroundColor?: string;
}

export function normalizeRoute(route: string): string {
  const trimmed = route.trim();
  if (!trimmed) return '/';
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

export function buildRendererUrl(
  route: string,
  options: ElectronRendererOptions
): RendererLocation {
  const normalized = normalizeRoute(route);
  const useHash = options.hashRoute !== false;
  if (options.devUrl) {
    const base = options.devUrl.replace(/#.*$/, '').replace(/\/+$/, '');
    return useHash ? `${base}/#${normalized}` : `${base}${normalized}`;
  }
  return { file: options.htmlFile, hash: useHash ? normalized : '' };
}

export function isExternalUrlAllowed(raw: string): boolean {
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' || url.protocol === 'http:' || url.protocol === 'mailto:';
  } catch {
    return false;
  }
}

export function buildWindowOptions(
  input: BuildWindowOptionsInput
): BrowserWindowConstructorOptions {
  const presentation = input.descriptor.presentation ?? {};
  const platform = input.platform ?? process.platform;
  const customFrame = presentation.frame === 'custom';
  const frameOptions: BrowserWindowConstructorOptions = customFrame
    ? platform === 'darwin'
      ? { titleBarStyle: 'hiddenInset' }
      : { frame: false }
    : { frame: true };
  const isPackaged = input.isPackaged;
  const devTools = !isPackaged && (input.devTools ?? true);

  const backgroundColor = presentation.backgroundColor ?? input.defaultBackgroundColor;
  return {
    ...frameOptions,
    show: false,
    ...(backgroundColor !== undefined ? { backgroundColor } : {}),
    ...(presentation.width !== undefined ? { width: presentation.width } : {}),
    ...(presentation.height !== undefined ? { height: presentation.height } : {}),
    ...(presentation.minWidth !== undefined ? { minWidth: presentation.minWidth } : {}),
    ...(presentation.minHeight !== undefined ? { minHeight: presentation.minHeight } : {}),
    ...(presentation.title !== undefined ? { title: presentation.title } : {}),
    ...(presentation.resizable !== undefined ? { resizable: presentation.resizable } : {}),
    ...(presentation.fullscreen !== undefined ? { fullscreen: presentation.fullscreen } : {}),
    ...(presentation.alwaysOnTop !== undefined ? { alwaysOnTop: presentation.alwaysOnTop } : {}),
    webPreferences: {
      preload: input.preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      devTools,
      additionalArguments: [`${WINDOW_ID_ARG_PREFIX}${input.windowId}`]
    }
  };
}

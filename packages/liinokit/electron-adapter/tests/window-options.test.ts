import type { WindowDescriptor } from '@liinokit/contracts';
import { describe, expect, it } from 'vitest';
import {
  buildRendererUrl,
  buildWindowOptions,
  isExternalUrlAllowed
} from '../src/window-options.js';

const descriptor: WindowDescriptor = {
  id: 'main',
  route: '/',
  presentation: {
    title: 'Starter',
    width: 1180,
    height: 760,
    frame: 'custom',
    backgroundColor: '#f5f6f7'
  }
};

describe('electron window helpers', () => {
  it('builds hash routes for dev and file renderers', () => {
    expect(
      buildRendererUrl('settings', { devUrl: 'http://localhost:5173/', htmlFile: 'index.html' })
    ).toBe('http://localhost:5173/#/settings');
    expect(buildRendererUrl('/', { htmlFile: 'renderer/index.html' })).toEqual({
      file: 'renderer/index.html',
      hash: '/'
    });
  });

  it('keeps security defaults, devtools packaged guard, and platform frame mapping', () => {
    const base = {
      descriptor,
      preloadPath: 'preload.cjs',
      windowId: 'liinokit-window-1',
      isPackaged: false
    };
    const mac = buildWindowOptions({ ...base, platform: 'darwin', devTools: true });
    expect(mac.titleBarStyle).toBe('hiddenInset');
    expect(mac.frame).toBeUndefined();
    expect(mac.webPreferences).toMatchObject({
      preload: 'preload.cjs',
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      devTools: true,
      additionalArguments: ['--liinokit-window-id=liinokit-window-1']
    });

    const windows = buildWindowOptions({ ...base, platform: 'win32' });
    expect(windows.frame).toBe(false);
    const packaged = buildWindowOptions({
      ...base,
      platform: 'linux',
      isPackaged: true,
      devTools: true
    });
    expect(packaged.frame).toBe(false);
    expect(packaged.webPreferences?.devTools).toBe(false);
    expect(isExternalUrlAllowed('https://example.com')).toBe(true);
    expect(isExternalUrlAllowed('mailto:user@example.com')).toBe(true);
    expect(isExternalUrlAllowed('file:///etc/passwd')).toBe(false);
  });
});

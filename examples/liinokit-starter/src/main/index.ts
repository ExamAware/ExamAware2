import type { LogLevel } from '@liinokit/contracts';
import {
  createElectronRuntime,
  normalizeLogPrefix,
  resolveDefaultPreloadPath
} from '@liinokit/electron-adapter';
import { app } from 'electron';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { starterConfigNamespaces, type LoggingConfig } from './config.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const APP_NAME = 'LiinoKit Starter';
const APP_ID = 'com.liinokit.starter';
const DEEP_LINK_SCHEME = 'liinokit-starter';

function createStarterRuntime() {
  return createElectronRuntime({
    appId: APP_ID,
    appName: APP_NAME,
    scheme: DEEP_LINK_SCHEME,
    configNamespaces: starterConfigNamespaces,
    logDirectory: join(app.getPath('userData'), 'logs'),
    logPrefix: normalizeLogPrefix(APP_NAME),
    loggerLevel: 'info',
    preloadPath: resolveDefaultPreloadPath(),
    openMainWindow: true,
    singleInstance: true,
    reopenMainOnActivate: true,
    quitWhenAllWindowsClosed: true,
    onConfigReady: ({ getConfigHandle, logger }) => {
      const loggingHandle = getConfigHandle<LoggingConfig>('app.logging');
      if (!loggingHandle) return;
      logger.setLevel(loggingHandle.get().level as LogLevel);
      loggingHandle.onChanged((event) => {
        logger.setLevel(event.current.level);
      });
    },
    renderer: {
      devUrl: process.env.ELECTRON_RENDERER_URL,
      htmlFile: join(__dirname, '../renderer/index.html'),
      hashRoute: true
    },
    mainWindow: {
      id: 'main',
      route: '/',
      policy: { reuse: 'focus', show: 'on-ready' },
      presentation: {
        title: 'LiinoKit Starter',
        width: 1180,
        height: 760,
        minWidth: 900,
        minHeight: 600,
        frame: 'custom',
        backgroundColor: '#f5f6f7'
      }
    },
    onReady: (readyRuntime) => {
      readyRuntime.logger.info('LiinoKit Starter ready', { scheme: DEEP_LINK_SCHEME }, 'starter');
    }
  });
}

try {
  const runtime = createStarterRuntime();
  runtime.deepLinks.registerRoute('logs/open', async () => {
    await runtime.logger.openDirectory();
    return true;
  });
  runtime.start().catch((error: unknown) => {
    runtime.logger.error('LiinoKit Starter failed to start', error, 'starter');
    console.error('[liinokit-starter] failed to start', error);
    app.quit();
  });
} catch (error) {
  console.error('[liinokit-starter] failed to create runtime', error);
  app.quit();
}

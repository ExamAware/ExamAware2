import { app } from 'electron';
import { createRequire } from 'node:module';
import { join } from 'node:path';

export function resolveDefaultPreloadPath(): string {
  const localRequire = createRequire(join(app.getAppPath(), 'package.json'));
  return localRequire.resolve('@liinokit/electron-adapter/preload');
}

export function resolveUserDataPath(): string {
  return app.getPath('userData');
}

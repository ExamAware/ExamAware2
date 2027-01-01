import { readFileSync, writeFileSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createCliUI } from './lib/cli-ui.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, '..');
const desktopPkgPath = path.join(root, 'packages/desktop/package.json');
const sdkPkgPath = path.join(root, 'packages/plugin-sdk/package.json');

function readJson(filePath) {
  return JSON.parse(readFileSync(filePath, 'utf-8'));
}

const ui = createCliUI({
  name: 'sync-plugin-sdk-version',
  title: 'ExamAware | Plugin SDK version sync'
});

try {
  const desktopPkg = readJson(desktopPkgPath);
  const sdkPkg = readJson(sdkPkgPath);

  if (sdkPkg.version !== desktopPkg.version) {
    sdkPkg.version = desktopPkg.version;
    writeFileSync(sdkPkgPath, JSON.stringify(sdkPkg, null, 2) + '\n');
    ui.success(`Plugin SDK version synced to ${sdkPkg.version}`, [
      'packages/plugin-sdk/package.json updated'
    ]);
  } else {
    ui.info(`Plugin SDK version already in sync (${sdkPkg.version})`);
  }
} catch (error) {
  ui.error(error, [
    'Verify packages/desktop/package.json and packages/plugin-sdk/package.json contain valid JSON.'
  ]);
  process.exitCode = 1;
}

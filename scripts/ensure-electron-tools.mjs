import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ELECTRON_VERSION = '35.2.0';
const ELECTRON_BUILDER_VERSION = '26.0.12';

const rootDir = process.cwd();
const hasElectron = fs.existsSync(path.join(rootDir, 'node_modules/electron/package.json'));
const hasBuilder = fs.existsSync(path.join(rootDir, 'node_modules/electron-builder/package.json'));

if (hasElectron && hasBuilder) {
  process.exit(0);
}

console.log(
  `[Feodalebi Desktop] Installing desktop packaging tools on-demand (electron@${ELECTRON_VERSION}, electron-builder@${ELECTRON_BUILDER_VERSION})...`,
);

const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const res = spawnSync(
  npmCmd,
  [
    'install',
    '--no-save',
    '--no-audit',
    '--no-fund',
    `electron@${ELECTRON_VERSION}`,
    `electron-builder@${ELECTRON_BUILDER_VERSION}`,
  ],
  {
    cwd: rootDir,
    stdio: 'inherit',
  },
);

if (res.status !== 0) {
  console.error('[Feodalebi Desktop] Failed to install Electron desktop tools.');
  process.exit(res.status ?? 1);
}

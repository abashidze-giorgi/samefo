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

// Node.js >= 18.20 / 22 on Windows requires shell: true when spawning .cmd batch scripts (CVE-2024-27980)
const isWin = process.platform === 'win32';
const res = spawnSync(
  isWin ? 'npm.cmd' : 'npm',
  [
    'install',
    '--no-save',
    '--no-audit',
    '--no-fund',
    '--legacy-peer-deps',
    `electron@${ELECTRON_VERSION}`,
    `electron-builder@${ELECTRON_BUILDER_VERSION}`,
  ],
  {
    cwd: rootDir,
    stdio: 'inherit',
    shell: isWin,
  },
);

if (res.error) {
  console.error('[Feodalebi Desktop] Failed to spawn npm:', res.error.message);
  process.exit(1);
}

if (res.status !== 0) {
  console.error(
    `[Feodalebi Desktop] Failed to install Electron desktop tools (exit code ${res.status ?? 'unknown'}).`,
  );
  process.exit(res.status ?? 1);
}

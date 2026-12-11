import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const outDir = path.resolve(rootDir, 'dist-electron');

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

const sharedConfig = {
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  sourcemap: false,
  minify: false,
  logLevel: 'info',
};

// 1. Electron Main Process
await build({
  ...sharedConfig,
  entryPoints: [path.resolve(rootDir, 'electron/main.ts')],
  outfile: path.join(outDir, 'main.cjs'),
  external: ['electron'],
});

// 2. Context-Isolated Preload IPC Bridge
await build({
  ...sharedConfig,
  entryPoints: [path.resolve(rootDir, 'electron/preload.ts')],
  outfile: path.join(outDir, 'preload.cjs'),
  external: ['electron'],
});

// 3. Dedicated Node.js CPU Worker Thread (Embedded Express + WebSocket Simulation Engine)
await build({
  ...sharedConfig,
  entryPoints: [path.resolve(rootDir, 'electron/serverWorker.ts')],
  outfile: path.join(outDir, 'serverWorker.cjs'),
  external: [
    'electron',
    'express',
    'ws',
    'dotenv',
    'firebase-admin',
    'firebase-admin/*',
    '@google/genai',
    'vite',
    'esbuild',
    'body-parser',
    'content-type',
    'cookie',
    'depd',
    'destroy',
    'ee-first',
    'encodeurl',
    'escape-html',
    'etag',
    'finalhandler',
    'fresh',
    'http-errors',
    'iconv-lite',
    'inherits',
    'ipaddr.js',
    'media-typer',
    'merge-descriptors',
    'methods',
    'mime',
    'mime-types',
    'ms',
    'negotiator',
    'on-finished',
    'parseurl',
    'path-to-regexp',
    'proxy-addr',
    'qs',
    'range-parser',
    'raw-body',
    'safe-buffer',
    'safer-buffer',
    'send',
    'serve-static',
    'setprototypeof',
    'side-channel',
    'statuses',
    'toidentifier',
    'type-is',
    'undici',
    'utils-merge',
    'vary',
  ],
});

console.log('[Feodalebi Desktop] Electron bundles compiled to dist-electron/');

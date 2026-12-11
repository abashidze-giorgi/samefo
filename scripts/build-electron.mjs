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
  ],
});

console.log('[Feodalebi Desktop] Electron bundles compiled to dist-electron/');

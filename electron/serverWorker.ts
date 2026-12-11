import { parentPort, workerData } from 'node:worker_threads';

process.env.FEODALEBI_EMBEDDED_WORKER = '1';
process.env.NODE_ENV = 'production';

interface ServerWorkerData {
  dataDir: string;
  distDir: string;
  appRoot: string;
  preferredPort?: number;
}

const config = (workerData ?? {}) as ServerWorkerData;

async function boot() {
  const { setDesktopDataDir, startFeodalebiServer } = await import('../server.ts');

  const handle = await startFeodalebiServer({
    port: config.preferredPort ?? 3000,
    host: '127.0.0.1',
    desktopDataDir: config.dataDir,
    staticDistDir: config.distDir,
    appRoot: config.appRoot,
    isDesktop: true,
  });

  parentPort?.postMessage({
    type: 'ready',
    port: handle.port,
    url: handle.url,
  });

  parentPort?.on('message', (msg: { type?: string; dataDir?: string }) => {
    if (msg?.type === 'update-data-dir' && typeof msg.dataDir === 'string') {
      setDesktopDataDir(msg.dataDir);
    } else if (msg?.type === 'shutdown') {
      void handle.close().finally(() => {
        process.exit(0);
      });
    }
  });
}

boot().catch((err) => {
  parentPort?.postMessage({
    type: 'error',
    error: err instanceof Error ? err.message : String(err),
  });
  process.exit(1);
});

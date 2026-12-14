import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import crypto from 'node:crypto';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { DesktopDiskManager } from './diskManager.ts';
import { DesktopAutoUpdater } from './autoUpdater.ts';
import type {
  DesktopChooseDataDirResult,
  DesktopGoogleSignInResult,
  DesktopHardwareSettings,
  DesktopManifestState,
  DesktopSystemInfo,
} from '../src/desktop/types.ts';

const isSingleInstance = app.requestSingleInstanceLock();
if (!isSingleInstance) {
  app.quit();
}

const diskManager = new DesktopDiskManager(
  app.getPath('userData'),
  app.getPath('documents'),
);
const autoUpdater = new DesktopAutoUpdater({
  currentVersion: app.getVersion(),
  tempRootDir: app.getPath('temp'),
  onQuitForInstall: () => {
    app.quit();
  },
});
let currentSettings: DesktopHardwareSettings = diskManager.readHardwareSettingsSync();
const hardwareAccelerationAtLaunch = currentSettings.hardwareAcceleration;

// Configure Chromium GPU acceleration switches strictly before app.whenReady()
if (hardwareAccelerationAtLaunch) {
  app.commandLine.appendSwitch('force_high_performance_gpu');
  app.commandLine.appendSwitch('ignore-gpu-blocklist');
  app.commandLine.appendSwitch('enable-webgl');
  app.commandLine.appendSwitch('enable-accelerated-2d-canvas');
  app.commandLine.appendSwitch('enable-gpu-rasterization');
  if (process.platform === 'win32') {
    app.commandLine.appendSwitch('use-angle', 'd3d11');
  }
  if (currentSettings.targetFps === 0) {
    app.commandLine.appendSwitch('disable-gpu-vsync');
  }
} else {
  app.disableHardwareAcceleration();
}

let mainWindow: BrowserWindow | null = null;
let serverWorker: Worker | null = null;
let embeddedServerUrl = 'http://localhost:3000';
let simulationWorkerActive = false;

function resolveAppResourcesRoot(): string {
  if (app.isPackaged) {
    return app.getAppPath();
  }
  return path.resolve(__dirname, '..');
}

function resolveUnpackedResourcesRoot(): string {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'app.asar.unpacked');
  }
  return path.resolve(__dirname, '..');
}

function startEmbeddedSimulationWorker(): Promise<string> {
  return new Promise((resolve, reject) => {
    const devExternalUrl = process.env.FEODALEBI_DESKTOP_DEV_URL?.trim();
    if (devExternalUrl) {
      embeddedServerUrl = devExternalUrl;
      simulationWorkerActive = false;
      resolve(devExternalUrl);
      return;
    }

    const unpackedRoot = resolveUnpackedResourcesRoot();
    const distDir = path.join(unpackedRoot, 'dist');
    const workerScriptPath = app.isPackaged
      ? path.join(unpackedRoot, 'dist-electron', 'serverWorker.cjs')
      : path.join(__dirname, 'serverWorker.cjs');

    const worker = new Worker(workerScriptPath, {
      workerData: {
        dataDir: diskManager.getDataDir(),
        distDir,
        appRoot: unpackedRoot,
        preferredPort: Number(process.env.PORT) || 3000,
      },
    });
    serverWorker = worker;

    const timeout = setTimeout(() => {
      reject(new Error('Embedded simulation worker startup timed out.'));
    }, 20_000);

    worker.on(
      'message',
      (msg: { type?: string; url?: string; port?: number; error?: string }) => {
        if (msg?.type === 'ready' && msg.url) {
          clearTimeout(timeout);
          embeddedServerUrl = msg.url;
          simulationWorkerActive = true;
          resolve(msg.url);
        } else if (msg?.type === 'error') {
          clearTimeout(timeout);
          reject(new Error(msg.error || 'Embedded server worker error.'));
        }
      },
    );

    worker.on('error', (err) => {
      clearTimeout(timeout);
      simulationWorkerActive = false;
      reject(err);
    });

    worker.on('exit', () => {
      simulationWorkerActive = false;
      serverWorker = null;
    });
  });
}

function isAllowedAuthPopupUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1'
    ) {
      return true;
    }
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'accounts.google.com' ||
      host.endsWith('.google.com') ||
      host.endsWith('.firebaseapp.com') ||
      host.endsWith('.googleapis.com')
    );
  } catch {
    return false;
  }
}

const DESKTOP_AUTH_PROTOCOL = 'feodalebi';
const DEFAULT_AUTH_BRIDGE_ORIGIN = 'https://samefo-448980144596.europe-west1.run.app';
const SYSTEM_AUTH_TIMEOUT_MS = 3 * 60 * 1000;

interface PendingSystemAuthSession {
  authUrl: string;
  promise: Promise<DesktopGoogleSignInResult>;
  cancel: (result?: DesktopGoogleSignInResult) => void;
}

let pendingSystemAuth: PendingSystemAuthSession | null = null;

function registerDesktopProtocolClient(): void {
  try {
    if (process.defaultApp && process.argv.length >= 2) {
      app.setAsDefaultProtocolClient(DESKTOP_AUTH_PROTOCOL, process.execPath, [
        path.resolve(process.argv[1]),
      ]);
    } else {
      app.setAsDefaultProtocolClient(DESKTOP_AUTH_PROTOCOL);
    }
  } catch {
    // Non-fatal; NSIS installer registers feodalebi:// in Windows Registry
  }
}

function bringMainWindowToFront(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }
  if (!mainWindow.isVisible()) {
    mainWindow.show();
  }
  const wasAlwaysOnTop = mainWindow.isAlwaysOnTop();
  try {
    mainWindow.setAlwaysOnTop(true);
    mainWindow.focus();
    app.focus({ steal: true });
  } catch {
    // ignore focus errors on restricted window managers
  }
  if (!wasAlwaysOnTop) {
    setTimeout(() => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.setAlwaysOnTop(false);
      }
    }, 150);
  }
}

function renderLoopbackCallbackHtml(options: {
  ok: boolean;
  title: string;
  heading: string;
  body: string;
}): string {
  const accentColor = options.ok ? '#C89B3C' : '#E07A7A';
  const autoReturnScript = options.ok
    ? `<script>
      setTimeout(function () {
        try { window.location.href = '${DESKTOP_AUTH_PROTOCOL}://auth-complete'; } catch (e) {}
      }, 120);
    </script>`
    : '';

  return `<!DOCTYPE html>
<html lang="ka">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${options.title}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px;
      background: #1B241E;
      color: #F2E9D8;
      font-family: "Segoe UI", system-ui, -apple-system, sans-serif;
    }
    .panel {
      width: 100%;
      max-width: 440px;
      background: #24201B;
      border: 1px solid rgba(218, 200, 168, 0.22);
      border-radius: 10px;
      padding: 28px 26px;
      text-align: center;
    }
    .kicker {
      font-size: 12px;
      letter-spacing: 0.04em;
      color: ${accentColor};
      font-weight: 600;
      margin-bottom: 10px;
    }
    h1 {
      margin: 0 0 10px;
      font-size: 21px;
      line-height: 1.3;
      color: #F2E9D8;
    }
    p {
      margin: 0 0 22px;
      font-size: 14px;
      line-height: 1.55;
      color: #B8AA92;
    }
    .btn {
      display: inline-block;
      padding: 12px 22px;
      border-radius: 6px;
      background: #9E2A2B;
      color: #F2E9D8;
      text-decoration: none;
      font-size: 14px;
      font-weight: 600;
    }
    .btn:hover { background: #B43435; }
  </style>
</head>
<body>
  <main class="panel">
    <div class="kicker">ფეოდალები · Windows აპლიკაცია</div>
    <h1>${options.heading}</h1>
    <p>${options.body}</p>
    <a class="btn" href="${DESKTOP_AUTH_PROTOCOL}://auth-complete">ფეოდალებში დაბრუნება</a>
  </main>
  ${autoReturnScript}
</body>
</html>`;
}

function parseCallbackPayload(
  rawBody: string,
  contentType: string,
  queryParams: URLSearchParams,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of queryParams.entries()) {
    out[k] = v;
  }
  const trimmed = rawBody.trim();
  if (!trimmed) return out;
  if (contentType.includes('application/json')) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === 'string') out[k] = v;
      }
      return out;
    } catch {
      return out;
    }
  }
  const form = new URLSearchParams(trimmed);
  for (const [k, v] of form.entries()) {
    out[k] = v;
  }
  return out;
}

function performSystemBrowserGoogleSignIn(): Promise<DesktopGoogleSignInResult> {
  if (pendingSystemAuth) {
    void shell.openExternal(pendingSystemAuth.authUrl);
    return pendingSystemAuth.promise;
  }

  const expectedState = crypto.randomBytes(16).toString('hex');
  const bridgeOrigin = (
    process.env.FEODALEBI_DESKTOP_AUTH_BRIDGE_URL?.trim() ||
    DEFAULT_AUTH_BRIDGE_ORIGIN
  ).replace(/\/+$/, '');

  let settleRef: (res: DesktopGoogleSignInResult) => void = () => {};
  let settled = false;
  let loopbackServer: http.Server | null = null;
  let timeoutId: ReturnType<typeof setTimeout> | null = null;

  const cleanup = (delayCloseMs = 0) => {
    if (timeoutId) {
      clearTimeout(timeoutId);
      timeoutId = null;
    }
    const srv = loopbackServer;
    loopbackServer = null;
    if (srv) {
      if (delayCloseMs > 0) {
        setTimeout(() => {
          try {
            srv.close();
          } catch {
            // ignore
          }
        }, delayCloseMs);
      } else {
        try {
          srv.close();
        } catch {
          // ignore
        }
      }
    }
  };

  const promise = new Promise<DesktopGoogleSignInResult>((resolve) => {
    settleRef = (res: DesktopGoogleSignInResult) => {
      if (settled) return;
      settled = true;
      pendingSystemAuth = null;
      resolve(res);
    };

    const server = http.createServer((req, res) => {
      const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
      if (reqUrl.pathname !== '/auth-callback') {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
      }

      const chunks: Buffer[] = [];
      let totalBytes = 0;
      let tooLarge = false;

      req.on('data', (chunk: Buffer) => {
        totalBytes += chunk.length;
        if (totalBytes > 64 * 1024) {
          tooLarge = true;
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });

      req.on('end', () => {
        if (tooLarge) {
          res.writeHead(413, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Payload Too Large');
          return;
        }

        const rawBody = Buffer.concat(chunks).toString('utf-8');
        const contentType = String(req.headers['content-type'] || '').toLowerCase();
        const payload = parseCallbackPayload(rawBody, contentType, reqUrl.searchParams);

        if (payload.state !== expectedState) {
          res.writeHead(400, {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store',
          });
          res.end(
            renderLoopbackCallbackHtml({
              ok: false,
              title: 'ავტორიზაცია ვერ დადასტურდა — ფეოდალები',
              heading: 'უსაფრთხოების შემოწმება ვერ გაიარა',
              body: 'დაბრუნდით Windows აპლიკაციაში და ხელახლა სცადეთ Google ანგარიშით შესვლა.',
            }),
          );
          return;
        }

        const errorText = payload.error?.trim();
        const accessToken = payload.accessToken?.trim() || payload.access_token?.trim();
        const idToken = payload.idToken?.trim() || payload.id_token?.trim();

        if (errorText === 'canceled') {
          res.writeHead(200, {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store',
          });
          res.end(
            renderLoopbackCallbackHtml({
              ok: false,
              title: 'ავტორიზაცია გაუქმებულია — ფეოდალები',
              heading: 'ავტორიზაცია გაუქმდა',
              body: 'შეგიძლიათ დახუროთ ეს გვერდი და დაბრუნდეთ ფეოდალებში.',
            }),
          );
          cleanup(1200);
          bringMainWindowToFront();
          settleRef({ ok: false, canceled: true });
          return;
        }

        if (errorText || (!accessToken && !idToken)) {
          const friendlyErr =
            errorText || 'Google ავტორიზაციის ტოკენი ვერ დაბრუნდა.';
          res.writeHead(200, {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store',
          });
          res.end(
            renderLoopbackCallbackHtml({
              ok: false,
              title: 'ავტორიზაციის შეცდომა — ფეოდალები',
              heading: 'ავტორიზაცია ვერ დასრულდა',
              body: friendlyErr,
            }),
          );
          cleanup(1200);
          bringMainWindowToFront();
          settleRef({ ok: false, error: friendlyErr });
          return;
        }

        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          'Referrer-Policy': 'no-referrer',
        });
        res.end(
          renderLoopbackCallbackHtml({
            ok: true,
            title: 'ავტორიზაცია დასრულებულია — ფეოდალები',
            heading: 'ავტორიზაცია წარმატებით დასრულდა',
            body: 'შეგიძლიათ დახუროთ ბრაუზერის ეს ტაბი და დაბრუნდეთ ფეოდალების Windows აპლიკაციაში.',
          }),
        );

        cleanup(1500);
        bringMainWindowToFront();
        settleRef({
          ok: true,
          accessToken: accessToken || undefined,
          idToken: idToken || undefined,
        });
      });
    });

    loopbackServer = server;
    server.on('error', (err) => {
      cleanup(0);
      settleRef({
        ok: false,
        error: `ლოკალური ავტორიზაციის სერვერი ვერ ჩაირთო: ${err.message}`,
      });
    });

    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr !== 'object' || !addr.port) {
        cleanup(0);
        settleRef({
          ok: false,
          error: 'ლოკალური პორტის მიღება ვერ მოხერხდა.',
        });
        return;
      }

      const authBridgeUrl = new URL(bridgeOrigin);
      authBridgeUrl.searchParams.set('desktop_auth_port', String(addr.port));
      authBridgeUrl.searchParams.set('desktop_auth_state', expectedState);

      const authUrlString = authBridgeUrl.toString();
      pendingSystemAuth = {
        authUrl: authUrlString,
        promise,
        cancel: (customResult) => {
          cleanup(0);
          settleRef(customResult ?? { ok: false, canceled: true });
        },
      };

      timeoutId = setTimeout(() => {
        cleanup(0);
        settleRef({
          ok: false,
          error: 'ბრაუზერში ავტორიზაციის დრო ამოიწურა (3 წუთი). სცადეთ თავიდან.',
        });
      }, SYSTEM_AUTH_TIMEOUT_MS);

      void shell.openExternal(authUrlString).catch((err) => {
        cleanup(0);
        settleRef({
          ok: false,
          error:
            err instanceof Error
              ? `სისტემური ბრაუზერი ვერ გაიხსნა: ${err.message}`
              : 'სისტემური ბრაუზერი ვერ გაიხსნა.',
        });
      });
    });
  });

  return promise;
}

function createMainWindow(targetUrl: string): BrowserWindow {
  const iconPath = path.join(
    resolveAppResourcesRoot(),
    'public',
    'pwa-512x512.png',
  );

  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    backgroundColor: '#1B241E',
    title: 'ფეოდალები — საქართველოს სტრატეგია',
    icon: iconPath,
    autoHideMenuBar: true,
    show: false,
    fullscreen: currentSettings.fullscreen,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
      spellcheck: false,
    },
  });

  // Allow Firebase / Google Sign-In popup windows; open external links in default OS browser
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedAuthPopupUrl(url)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 520,
          height: 680,
          autoHideMenuBar: true,
          backgroundColor: '#1B241E',
          webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
          },
        },
      };
    }
    if (/^https?:\/\//i.test(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  // Support F11 fullscreen shortcut natively
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.key === 'F11') {
      event.preventDefault();
      const next = !win.isFullScreen();
      win.setFullScreen(next);
      currentSettings = { ...currentSettings, fullscreen: next };
      void diskManager.writeHardwareSettings(currentSettings);
    }
  });

  win.once('ready-to-show', () => {
    win.show();
  });

  win.on('closed', () => {
    mainWindow = null;
  });

  void win.loadURL(targetUrl);
  return win;
}

function registerIpcHandlers(): void {
  ipcMain.handle('feodalebi:getSystemInfo', (): DesktopSystemInfo => {
    const cpus = os.cpus();
    return {
      platform: process.platform,
      arch: process.arch,
      cpuModel: cpus[0]?.model?.trim() || 'CPU',
      cpuCores: cpus.length || 1,
      totalMemoryBytes: os.totalmem(),
      freeMemoryBytes: os.freemem(),
      appVersion: app.getVersion(),
      electronVersion: process.versions.electron || 'unknown',
      nodeVersion: process.versions.node || 'unknown',
      isFullscreen: mainWindow ? mainWindow.isFullScreen() : currentSettings.fullscreen,
      hardwareAccelerationActive: hardwareAccelerationAtLaunch,
      serverUrl: embeddedServerUrl,
      simulationWorkerActive,
    };
  });

  ipcMain.handle('feodalebi:getDiskStats', async () => {
    return diskManager.getDiskStats();
  });

  ipcMain.handle(
    'feodalebi:chooseDataDir',
    async (_evt, migrateExisting = true): Promise<DesktopChooseDataDirResult> => {
      const result = await dialog.showOpenDialog(mainWindow ?? undefined, {
        title: 'აირჩიეთ თამაშის საქაღალდე მყარ დისკზე',
        defaultPath: diskManager.getDataDir(),
        properties: ['openDirectory', 'createDirectory'],
      });
      if (result.canceled || result.filePaths.length === 0) {
        return { canceled: true };
      }

      const chosen = result.filePaths[0];
      try {
        const migrated = await diskManager.setAndMigrateDataDir(
          chosen,
          Boolean(migrateExisting),
        );
        if (serverWorker) {
          serverWorker.postMessage({
            type: 'update-data-dir',
            dataDir: migrated.dataDir,
          });
        }
        return {
          canceled: false,
          dataDir: migrated.dataDir,
          migratedFiles: migrated.migratedFiles,
          migratedBytes: migrated.migratedBytes,
        };
      } catch (err) {
        return {
          canceled: false,
          error:
            err instanceof Error
              ? err.message
              : 'არჩეულ საქაღალდეში ჩაწერის უფლება ვერ მოიძებნა.',
        };
      }
    },
  );

  ipcMain.handle('feodalebi:openDataDir', async () => {
    const errText = await shell.openPath(diskManager.getDataDir());
    return errText ? { ok: false, error: errText } : { ok: true };
  });

  ipcMain.handle('feodalebi:getHardwareSettings', () => {
    return {
      ...currentSettings,
      fullscreen: mainWindow ? mainWindow.isFullScreen() : currentSettings.fullscreen,
    };
  });

  ipcMain.handle(
    'feodalebi:updateHardwareSettings',
    async (_evt, partial: Partial<DesktopHardwareSettings>) => {
      const next: DesktopHardwareSettings = {
        ...currentSettings,
        ...partial,
      };
      currentSettings = next;
      await diskManager.writeHardwareSettings(next);

      if (mainWindow && typeof partial.fullscreen === 'boolean') {
        mainWindow.setFullScreen(partial.fullscreen);
      }

      const requiresRestart =
        next.hardwareAcceleration !== hardwareAccelerationAtLaunch;

      return { settings: next, requiresRestart };
    },
  );

  ipcMain.handle('feodalebi:toggleFullscreen', async () => {
    if (!mainWindow) return false;
    const next = !mainWindow.isFullScreen();
    mainWindow.setFullScreen(next);
    currentSettings = { ...currentSettings, fullscreen: next };
    await diskManager.writeHardwareSettings(currentSettings);
    return next;
  });

  ipcMain.handle('feodalebi:relaunchApp', () => {
    app.relaunch();
    app.exit(0);
  });

  ipcMain.handle('feodalebi:signInWithGoogle', () => {
    return performSystemBrowserGoogleSignIn();
  });

  ipcMain.handle('feodalebi:reopenGoogleSignInBrowser', async () => {
    if (!pendingSystemAuth) return { ok: false };
    try {
      await shell.openExternal(pendingSystemAuth.authUrl);
      return { ok: true };
    } catch {
      return { ok: false };
    }
  });

  ipcMain.handle('feodalebi:cancelGoogleSignIn', () => {
    if (pendingSystemAuth) {
      pendingSystemAuth.cancel({ ok: false, canceled: true });
    }
    return { ok: true };
  });

  ipcMain.handle('feodalebi:getAutoUpdateState', () => {
    return autoUpdater.getState();
  });

  ipcMain.handle('feodalebi:checkDesktopUpdate', () => {
    return autoUpdater.checkAndDownloadUpdate();
  });

  ipcMain.handle('feodalebi:installDownloadedUpdate', () => {
    return autoUpdater.installDownloadedUpdate();
  });

  ipcMain.handle(
    'feodalebi:writeAsset',
    (_evt, relPath: string, bytes: Uint8Array) => {
      return diskManager.writeAsset(relPath, bytes);
    },
  );

  ipcMain.handle('feodalebi:hasAsset', (_evt, relPath: string) => {
    return diskManager.hasAsset(relPath);
  });

  ipcMain.handle('feodalebi:readAssetText', (_evt, relPath: string) => {
    return diskManager.readAssetText(relPath);
  });

  ipcMain.handle('feodalebi:pruneAssets', (_evt, validRelPaths: string[]) => {
    return diskManager.pruneAssets(validRelPaths);
  });

  ipcMain.handle('feodalebi:clearAssets', () => {
    return diskManager.clearAssets();
  });

  ipcMain.handle('feodalebi:readManifestState', () => {
    return diskManager.readManifestState();
  });

  ipcMain.handle(
    'feodalebi:writeManifestState',
    (_evt, state: DesktopManifestState | null) => {
      return diskManager.writeManifestState(state);
    },
  );

  ipcMain.handle('feodalebi:readConfigJson', (_evt, name: string) => {
    return diskManager.readConfigJson(name);
  });

  ipcMain.handle(
    'feodalebi:writeConfigJson',
    (_evt, name: string, value: unknown) => {
      return diskManager.writeConfigJson(name, value);
    },
  );

  ipcMain.handle(
    'feodalebi:writeEstateSave',
    (_evt, sectorId: string, payload: unknown) => {
      return diskManager.writeEstateSave(sectorId, payload);
    },
  );

  ipcMain.handle('feodalebi:readEstateSave', (_evt, sectorId: string) => {
    return diskManager.readEstateSave(sectorId);
  });

  ipcMain.handle('feodalebi:deleteEstateSave', (_evt, sectorId: string) => {
    return diskManager.deleteEstateSave(sectorId);
  });

  ipcMain.handle('feodalebi:listEstateSaves', () => {
    return diskManager.listEstateSaves();
  });
}

app.on('second-instance', (_event, commandLine) => {
  const hasProtocolArg = commandLine.some((arg) =>
    arg.toLowerCase().startsWith(`${DESKTOP_AUTH_PROTOCOL}://`),
  );
  if (hasProtocolArg || mainWindow) {
    bringMainWindowToFront();
  }
});

app.on('open-url', (event, url) => {
  event.preventDefault();
  if (url.toLowerCase().startsWith(`${DESKTOP_AUTH_PROTOCOL}://`)) {
    bringMainWindowToFront();
  }
});

app.whenReady().then(async () => {
  registerDesktopProtocolClient();
  registerIpcHandlers();
  autoUpdater.subscribe((state) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('feodalebi:autoUpdateState', state);
    }
  });
  try {
    const serverUrl = await startEmbeddedSimulationWorker();
    mainWindow = createMainWindow(serverUrl);
    autoUpdater.startAutoChecks(app.isPackaged);
  } catch (err) {
    dialog.showErrorBox(
      'ფეოდალები — გაშვების შეცდომა',
      err instanceof Error ? err.message : String(err),
    );
    app.quit();
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createMainWindow(embeddedServerUrl);
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', () => {
  if (pendingSystemAuth) {
    pendingSystemAuth.cancel({ ok: false, canceled: true });
  }
  autoUpdater.stopAutoChecks();
  if (serverWorker) {
    try {
      serverWorker.postMessage({ type: 'shutdown' });
    } catch {
      // ignore
    }
  }
});

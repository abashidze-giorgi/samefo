import { app, BrowserWindow, dialog, ipcMain, session, shell } from 'electron';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { DesktopDiskManager } from './diskManager.ts';
import { DesktopAutoUpdater } from './autoUpdater.ts';
import firebaseConfig from '../firebase-applet-config.json' with { type: 'json' };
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
  app.commandLine.appendSwitch('enable-gpu-rasterization');
  app.commandLine.appendSwitch('enable-zero-copy');
  app.commandLine.appendSwitch('ignore-gpu-blocklist');
  app.commandLine.appendSwitch('enable-features', 'CanvasOopRasterization');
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

let activeAuthPromise: Promise<DesktopGoogleSignInResult> | null = null;

function buildCleanChromeUserAgent(rawUa: string): string {
  return rawUa
    .replace(/\s*Electron\/[^\s]+/gi, '')
    .replace(/\s*react-example\/[^\s]+/gi, '')
    .replace(/\s*Feodalebi\/[^\s]+/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function extractGoogleOAuthTokensFromUrl(
  rawUrl: string,
  redirectPrefix: string,
  expectedState: string,
): { matchedCallback: boolean; result?: DesktopGoogleSignInResult } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { matchedCallback: false };
  }

  const normalizedBase = `${parsed.origin}${parsed.pathname}`;
  if (normalizedBase !== redirectPrefix) {
    return { matchedCallback: false };
  }

  const hashParams = new URLSearchParams(
    parsed.hash.startsWith('#') ? parsed.hash.slice(1) : parsed.hash,
  );
  const queryParams = parsed.searchParams;

  const errorCode = hashParams.get('error') || queryParams.get('error');
  const errorDesc =
    hashParams.get('error_description') || queryParams.get('error_description');
  if (errorCode) {
    if (errorCode === 'access_denied') {
      return { matchedCallback: true, result: { ok: false, canceled: true } };
    }
    return {
      matchedCallback: true,
      result: {
        ok: false,
        error: errorDesc || `Google OAuth შეცდომა (${errorCode}).`,
      },
    };
  }

  const accessToken = hashParams.get('access_token') || queryParams.get('access_token');
  const idToken = hashParams.get('id_token') || queryParams.get('id_token');
  if (!accessToken && !idToken) {
    return { matchedCallback: true };
  }

  const returnedState = hashParams.get('state') || queryParams.get('state');
  if (returnedState !== expectedState) {
    return {
      matchedCallback: true,
      result: {
        ok: false,
        error: 'უსაფრთხოების state პარამეტრი არ დაემთხვა. სცადეთ თავიდან.',
      },
    };
  }

  return {
    matchedCallback: true,
    result: {
      ok: true,
      accessToken: accessToken || undefined,
      idToken: idToken || undefined,
    },
  };
}

function performNativeGoogleSignIn(): Promise<DesktopGoogleSignInResult> {
  if (activeAuthPromise) {
    return activeAuthPromise;
  }

  const clientId = (firebaseConfig.oAuthClientId ?? '').trim();
  const authDomain = (firebaseConfig.authDomain ?? '').trim();
  if (!clientId || !authDomain) {
    return Promise.resolve({
      ok: false,
      error: 'Firebase Google OAuth კონფიგურაცია არასრულია.',
    });
  }

  const redirectUri = `https://${authDomain}/__/auth/handler`;
  const expectedState = crypto.randomBytes(16).toString('hex');
  const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  authUrl.searchParams.set('client_id', clientId);
  authUrl.searchParams.set('redirect_uri', redirectUri);
  authUrl.searchParams.set('response_type', 'token');
  authUrl.searchParams.set('scope', 'openid email profile');
  authUrl.searchParams.set('state', expectedState);
  authUrl.searchParams.set('prompt', 'select_account');

  const authPartition = 'persist:feodalebi-auth';
  const authSession = session.fromPartition(authPartition);
  const cleanUa = buildCleanChromeUserAgent(app.userAgentFallback);
  if (cleanUa) {
    authSession.setUserAgent(cleanUa);
  }

  const iconPath = path.join(
    resolveAppResourcesRoot(),
    'public',
    'pwa-512x512.png',
  );

  const runPromise = new Promise<DesktopGoogleSignInResult>((resolve) => {
    let settled = false;
    const authWin = new BrowserWindow({
      width: 520,
      height: 680,
      parent: mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined,
      modal: Boolean(mainWindow && !mainWindow.isDestroyed()),
      autoHideMenuBar: true,
      backgroundColor: '#1B241E',
      title: 'Google ავტორიზაცია — ფეოდალები',
      icon: iconPath,
      webPreferences: {
        partition: authPartition,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        spellcheck: false,
      },
    });

    if (cleanUa && typeof authWin.webContents.setUserAgent === 'function') {
      authWin.webContents.setUserAgent(cleanUa);
    }

    const onBeforeRedirect = (details: Electron.OnBeforeRedirectDetails) => {
      handlePossibleCallback(details.redirectURL);
    };
    authSession.webRequest.onBeforeRedirect(onBeforeRedirect);

    const settle = (res: DesktopGoogleSignInResult) => {
      if (settled) return;
      settled = true;
      activeAuthPromise = null;
      try {
        authSession.webRequest.onBeforeRedirect(null);
      } catch {
        // ignore cleanup error
      }
      if (!authWin.isDestroyed()) {
        authWin.close();
      }
      resolve(res);
    };

    const handlePossibleCallback = (
      rawUrl: string,
      preventable?: { preventDefault: () => void },
    ) => {
      if (settled) return;
      const parsed = extractGoogleOAuthTokensFromUrl(
        rawUrl,
        redirectUri,
        expectedState,
      );
      if (parsed.matchedCallback && parsed.result) {
        preventable?.preventDefault();
        settle(parsed.result);
      }
    };

    authWin.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\//i.test(url)) {
        void shell.openExternal(url);
      }
      return { action: 'deny' };
    });

    authWin.webContents.on('will-redirect', (event, url) => {
      handlePossibleCallback(url, event);
    });
    authWin.webContents.on('will-navigate', (event, url) => {
      handlePossibleCallback(url, event);
    });
    authWin.webContents.on('did-navigate', (_event, url) => {
      handlePossibleCallback(url);
    });
    authWin.webContents.on('did-navigate-in-page', (_event, url) => {
      handlePossibleCallback(url);
    });
    authWin.webContents.on('did-finish-load', async () => {
      if (settled || authWin.isDestroyed()) return;
      try {
        const href = await authWin.webContents.executeJavaScript(
          'window.location.href',
        );
        if (typeof href === 'string') {
          handlePossibleCallback(href);
        }
      } catch {
        // ignore if window closed mid-navigation
      }
    });
    authWin.webContents.on(
      'did-fail-load',
      (_event, errorCode, errorDesc, _validatedUrl, isMainFrame) => {
        // -3 is ERR_ABORTED when we preventDefault/close on successful callback redirect
        if (!isMainFrame || settled || errorCode === -3) return;
        settle({
          ok: false,
          error: `Google ავტორიზაციის ფანჯარა ვერ ჩაიტვირთა (${errorDesc || errorCode}).`,
        });
      },
    );

    authWin.on('closed', () => {
      settle({ ok: false, canceled: true });
    });

    void authWin.loadURL(
      authUrl.toString(),
      cleanUa ? { userAgent: cleanUa } : undefined,
    );
  });

  activeAuthPromise = runPromise;
  return runPromise;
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
    return performNativeGoogleSignIn();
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

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

app.whenReady().then(async () => {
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
  autoUpdater.stopAutoChecks();
  if (serverWorker) {
    try {
      serverWorker.postMessage({ type: 'shutdown' });
    } catch {
      // ignore
    }
  }
});

import { contextBridge, ipcRenderer } from 'electron';
import type {
  DesktopAutoUpdateState,
  DesktopHardwareSettings,
  DesktopManifestState,
  FeodalebiDesktopBridge,
} from '../src/desktop/types.ts';

const bridge: FeodalebiDesktopBridge = {
  isDesktop: true,
  getSystemInfo: () => ipcRenderer.invoke('feodalebi:getSystemInfo'),
  getDiskStats: () => ipcRenderer.invoke('feodalebi:getDiskStats'),
  chooseDataDir: (migrateExisting = true) =>
    ipcRenderer.invoke('feodalebi:chooseDataDir', migrateExisting),
  openDataDir: () => ipcRenderer.invoke('feodalebi:openDataDir'),
  getHardwareSettings: () => ipcRenderer.invoke('feodalebi:getHardwareSettings'),
  updateHardwareSettings: (partial: Partial<DesktopHardwareSettings>) =>
    ipcRenderer.invoke('feodalebi:updateHardwareSettings', partial),
  toggleFullscreen: () => ipcRenderer.invoke('feodalebi:toggleFullscreen'),
  relaunchApp: () => ipcRenderer.invoke('feodalebi:relaunchApp'),
  signInWithGoogle: () => ipcRenderer.invoke('feodalebi:signInWithGoogle'),
  reopenGoogleSignInBrowser: () =>
    ipcRenderer.invoke('feodalebi:reopenGoogleSignInBrowser'),
  cancelGoogleSignIn: () => ipcRenderer.invoke('feodalebi:cancelGoogleSignIn'),

  getAutoUpdateState: () => ipcRenderer.invoke('feodalebi:getAutoUpdateState'),
  checkDesktopUpdate: () => ipcRenderer.invoke('feodalebi:checkDesktopUpdate'),
  installDownloadedUpdate: () =>
    ipcRenderer.invoke('feodalebi:installDownloadedUpdate'),
  onAutoUpdateState: (listener: (state: DesktopAutoUpdateState) => void) => {
    const wrapped = (_event: Electron.IpcRendererEvent, state: DesktopAutoUpdateState) => {
      listener(state);
    };
    ipcRenderer.on('feodalebi:autoUpdateState', wrapped);
    return () => {
      ipcRenderer.removeListener('feodalebi:autoUpdateState', wrapped);
    };
  },

  writeAsset: (relPath: string, bytes: Uint8Array) =>
    ipcRenderer.invoke('feodalebi:writeAsset', relPath, bytes),
  hasAsset: (relPath: string) => ipcRenderer.invoke('feodalebi:hasAsset', relPath),
  readAssetText: (relPath: string) =>
    ipcRenderer.invoke('feodalebi:readAssetText', relPath),
  pruneAssets: (validRelPaths: string[]) =>
    ipcRenderer.invoke('feodalebi:pruneAssets', validRelPaths),
  clearAssets: () => ipcRenderer.invoke('feodalebi:clearAssets'),

  readManifestState: () => ipcRenderer.invoke('feodalebi:readManifestState'),
  writeManifestState: (state: DesktopManifestState | null) =>
    ipcRenderer.invoke('feodalebi:writeManifestState', state),
  readConfigJson: (name: string) =>
    ipcRenderer.invoke('feodalebi:readConfigJson', name),
  writeConfigJson: (name: string, value: unknown) =>
    ipcRenderer.invoke('feodalebi:writeConfigJson', name, value),

  writeEstateSave: (sectorId: string, payload: unknown) =>
    ipcRenderer.invoke('feodalebi:writeEstateSave', sectorId, payload),
  readEstateSave: (sectorId: string) =>
    ipcRenderer.invoke('feodalebi:readEstateSave', sectorId),
  deleteEstateSave: (sectorId: string) =>
    ipcRenderer.invoke('feodalebi:deleteEstateSave', sectorId),
  listEstateSaves: () => ipcRenderer.invoke('feodalebi:listEstateSaves'),
};

contextBridge.exposeInMainWorld('feodalebiDesktop', bridge);

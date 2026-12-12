import type { AssetCategory } from '../game/assetDownloader.ts';

export type DesktopRenderQuality = 'high' | 'balanced' | 'performance';

export type DesktopTargetFps = 60 | 120 | 0;

export interface DesktopHardwareSettings {
  /** Uses Chromium discrete/hardware GPU acceleration flags (applies on restart) */
  hardwareAcceleration: boolean;
  /** Target render FPS cap: 60, 120, or 0 for uncapped monitor refresh rate */
  targetFps: DesktopTargetFps;
  /** Canvas DPR / render sharpness preset */
  renderQuality: DesktopRenderQuality;
  /** Native OS fullscreen window state */
  fullscreen: boolean;
  /** Run embedded game simulation server on a dedicated Node.js CPU worker thread */
  simulationWorkerEnabled: boolean;
}

export const DEFAULT_DESKTOP_HARDWARE_SETTINGS: DesktopHardwareSettings = {
  hardwareAcceleration: true,
  targetFps: 60,
  renderQuality: 'high',
  fullscreen: false,
  simulationWorkerEnabled: true,
};

export interface DesktopSystemInfo {
  platform: string;
  arch: string;
  cpuModel: string;
  cpuCores: number;
  totalMemoryBytes: number;
  freeMemoryBytes: number;
  appVersion: string;
  electronVersion: string;
  nodeVersion: string;
  isFullscreen: boolean;
  hardwareAccelerationActive: boolean;
  serverUrl: string;
  simulationWorkerActive: boolean;
}

export interface DesktopCategoryBreakdown {
  image: { count: number; bytes: number };
  audio: { count: number; bytes: number };
  video: { count: number; bytes: number };
  map: { count: number; bytes: number };
  config: { count: number; bytes: number };
}

export interface DesktopDiskStats {
  dataDir: string;
  defaultDataDir: string;
  diskTotalBytes: number;
  diskFreeBytes: number;
  diskUsedBytes: number;
  assetsCount: number;
  assetsBytes: number;
  savesCount: number;
  savesBytes: number;
  configBytes: number;
  totalGameBytes: number;
  categories: DesktopCategoryBreakdown;
}

export interface DesktopChooseDataDirResult {
  canceled: boolean;
  dataDir?: string;
  migratedFiles?: number;
  migratedBytes?: number;
  error?: string;
}

export interface DesktopStoredFileMeta {
  hash: string;
  size: number;
  cachedAt: number;
  source: 'server' | 'github';
  category: AssetCategory;
  diskPath: string;
}

export interface DesktopManifestState {
  version: string;
  lastSyncedAt: number;
  totalBytes: number;
  files: Record<string, DesktopStoredFileMeta>;
}

export type DesktopAutoUpdateStatus =
  | 'idle'
  | 'checking'
  | 'up-to-date'
  | 'downloading'
  | 'downloaded'
  | 'installing'
  | 'error';

export interface DesktopAutoUpdateState {
  status: DesktopAutoUpdateStatus;
  currentVersion: string;
  latestVersion: string | null;
  downloadPercent: number;
  downloadedBytes: number;
  totalBytes: number;
  installerPath: string | null;
  releaseUrl: string | null;
  error: string | null;
  checkedAt: number | null;
}

export interface DesktopGoogleSignInResult {
  ok: boolean;
  idToken?: string;
  accessToken?: string;
  canceled?: boolean;
  error?: string;
}

export interface FeodalebiDesktopBridge {
  readonly isDesktop: true;
  getSystemInfo(): Promise<DesktopSystemInfo>;
  getDiskStats(): Promise<DesktopDiskStats>;
  chooseDataDir(migrateExisting?: boolean): Promise<DesktopChooseDataDirResult>;
  openDataDir(): Promise<{ ok: boolean; error?: string }>;
  getHardwareSettings(): Promise<DesktopHardwareSettings>;
  updateHardwareSettings(
    partial: Partial<DesktopHardwareSettings>,
  ): Promise<{
    settings: DesktopHardwareSettings;
    requiresRestart: boolean;
  }>;
  toggleFullscreen(): Promise<boolean>;
  relaunchApp(): Promise<void>;

  // Native System-Browser OAuth + Loopback + feodalebi:// deep-link focus
  signInWithGoogle(): Promise<DesktopGoogleSignInResult>;
  reopenGoogleSignInBrowser(): Promise<{ ok: boolean }>;
  cancelGoogleSignIn(): Promise<{ ok: boolean }>;

  // Native GitHub Releases Desktop Auto-Updater
  getAutoUpdateState(): Promise<DesktopAutoUpdateState>;
  checkDesktopUpdate(): Promise<DesktopAutoUpdateState>;
  installDownloadedUpdate(): Promise<{ ok: boolean; error?: string }>;
  onAutoUpdateState(listener: (state: DesktopAutoUpdateState) => void): () => void;

  // Hard-disk game assets (assets/)
  writeAsset(
    relPath: string,
    bytes: Uint8Array,
  ): Promise<{ ok: boolean; size: number; error?: string }>;
  hasAsset(relPath: string): Promise<boolean>;
  readAssetText(relPath: string): Promise<string | null>;
  pruneAssets(validRelPaths: string[]): Promise<{ removed: number }>;
  clearAssets(): Promise<{ ok: boolean }>;

  // Hard-disk manifest & configs (config/)
  readManifestState(): Promise<DesktopManifestState | null>;
  writeManifestState(state: DesktopManifestState | null): Promise<{ ok: boolean }>;
  readConfigJson<T = unknown>(name: string): Promise<T | null>;
  writeConfigJson(name: string, value: unknown): Promise<{ ok: boolean }>;

  // Hard-disk atomic estate saves (saves/)
  writeEstateSave(
    sectorId: string,
    payload: unknown,
  ): Promise<{ ok: boolean; bytes?: number; error?: string }>;
  readEstateSave<T = unknown>(sectorId: string): Promise<T | null>;
  deleteEstateSave(sectorId: string): Promise<{ ok: boolean }>;
  listEstateSaves(): Promise<Array<{ sectorId: string; size: number; updatedAtMs: number }>>;
}

declare global {
  interface Window {
    feodalebiDesktop?: FeodalebiDesktopBridge;
  }
}

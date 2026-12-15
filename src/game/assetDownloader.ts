/**
 * Hybrid High-Capacity Local Disk Asset Sync Engine (OPFS + Cache Storage + IndexedDB)
 * Engineered for 500 MB – 2 GB+ game assets (sprites, audio/music, video, configs).
 * - OPFS (Origin Private File System): Primary disk file system with chunked streaming (zero RAM bloat).
 * - Cache Storage: 0ms HTTP/Canvas interception via Workbox Service Worker for images/audio/config.
 * - IndexedDB: Per-file resumable SHA-256 checkpoints & game-parameters.json snapshot.
 * - Pre-flight StorageManager quota check + live MB/s speed & ETA calculation.
 * - Primary source: Same-origin Render server; automatic fallback: GitHub Raw (abashidze-giorgi/samefo).
 */

import {
  clearOpfsRoot,
  formatBytesHuman,
  getOpfsFile,
  getOpfsObjectUrl,
  getOpfsRelativePath,
  getStorageQuotaInfo,
  hasOpfsFile,
  isOpfsSupported,
  pruneOpfsFiles,
  requestPersistentStorage,
  writeBlobToOpfs,
  writeStreamToOpfs,
  type StorageQuotaInfo,
} from './opfsStorage.ts';
import { getDesktopBridge } from '../desktop/desktopBridge.ts';
import type { DesktopDiskStats } from '../desktop/types.ts';
import {
  computeAssetDeltaPlan,
  type AssetCategory,
  type AssetDeltaPlan,
  type AssetIntegrityProbe,
  type ManifestAssetEntry,
  type StoredFileMeta,
} from './assetDeltaPlanner.ts';

export {
  computeAssetDeltaPlan,
  formatBytesHuman,
  requestPersistentStorage,
  type AssetCategory,
  type AssetDeltaPlan,
  type AssetIntegrityProbe,
  type ManifestAssetEntry,
  type StorageQuotaInfo,
  type StoredFileMeta,
};

export const ASSET_CACHE_NAME = 'feodalebi-assets-v1';
const IDB_NAME = 'feodalebi-local-store';
const IDB_VERSION = 1;
const STORE_META = 'meta';
const STORE_CONFIGS = 'configs';

const DEFAULT_GITHUB_RAW_BASE =
  'https://raw.githubusercontent.com/abashidze-giorgi/samefo/main';

/**
 * Converts a logical asset URL (e.g. /assets/sprites/... or /src/assets/images/...)
 * into its direct GitHub Raw CDN URL so game media never consumes app-server bandwidth.
 */
export function toGitHubRawAssetUrl(
  localUrl: string,
  githubBaseUrl: string = DEFAULT_GITHUB_RAW_BASE,
): string {
  if (!localUrl) return localUrl;
  if (/^https?:\/\//i.test(localUrl) || localUrl.startsWith('blob:')) {
    return localUrl;
  }
  const cleanBase = (githubBaseUrl || DEFAULT_GITHUB_RAW_BASE).replace(/\/+$/, '');
  const cleanUrl = localUrl.startsWith('/') ? localUrl : `/${localUrl}`;
  if (cleanUrl.startsWith('/src/')) {
    return `${cleanBase}${cleanUrl}`;
  }
  return `${cleanBase}/public${cleanUrl}`;
}

// Files larger than 25 MB (or any video) stream directly into OPFS without duplicating into Cache Storage.
const LARGE_OPFS_ONLY_BYTES = 25 * 1024 * 1024;

export type SyncSource = 'cache' | 'server' | 'github' | 'hybrid';
export type StorageEngineMode = 'desktop-disk' | 'opfs+cache' | 'cache';

export type CategoryStorageBreakdown = Record<
  AssetCategory,
  { count: number; bytes: number }
>;

export interface VersionManifest {
  version: string;
  baseVersion?: string;
  buildTimestamp: number;
  minClientVersion?: string;
  githubBaseUrl?: string;
  totalBytes?: number;
  assetCount?: number;
  assets: ManifestAssetEntry[];
}

export interface SyncProgress {
  statusText: string;
  progressPercent: number;
  downloadedBytes: number;
  totalBytes: number;
  completedFiles: number;
  totalFiles: number;
  deltaDownloadedBytes?: number;
  deltaTotalBytes?: number;
  deltaCompletedFiles?: number;
  deltaTotalFiles?: number;
  unchangedFiles?: number;
  isDeltaUpdate?: boolean;
  currentCategory: 'manifest' | AssetCategory | 'done';
  activeSource: SyncSource;
  storageMode: StorageEngineMode;
  bytesPerSec: number;
  etaSeconds: number | null;
  version: string;
  isComplete: boolean;
  wasUpToDate: boolean;
  resumedFiles?: number;
  hasError?: boolean;
  insufficientSpace?: boolean;
  requiredBytes?: number;
  availableBytes?: number;
  errorMessage?: string;
  canContinueOffline?: boolean;
}

export interface LocalCacheStats {
  version: string | null;
  cachedFileCount: number;
  totalBytes: number;
  lastSyncedAt: number | null;
  persistentGranted: boolean;
  opfsActive: boolean;
  desktopDiskActive?: boolean;
  desktopDisk?: DesktopDiskStats;
  storageMode: StorageEngineMode;
  quota: StorageQuotaInfo;
  categories: CategoryStorageBreakdown;
}

interface StoredManifestMeta {
  version: string;
  lastSyncedAt: number;
  totalBytes: number;
  files: Record<string, StoredFileMeta>;
}

function emptyCategoryBreakdown(): CategoryStorageBreakdown {
  return {
    image: { count: 0, bytes: 0 },
    audio: { count: 0, bytes: 0 },
    video: { count: 0, bytes: 0 },
    map: { count: 0, bytes: 0 },
    config: { count: 0, bytes: 0 },
  };
}

function openLocalDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_META)) {
          db.createObjectStore(STORE_META);
        }
        if (!db.objectStoreNames.contains(STORE_CONFIGS)) {
          db.createObjectStore(STORE_CONFIGS);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbGet<T>(storeName: string, key: string): Promise<T | null> {
  const db = await openLocalDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbSet(
  storeName: string,
  key: string,
  value: unknown,
): Promise<void> {
  const db = await openLocalDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function fetchWithHeaderTimeout(
  url: string,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      cache: 'no-store',
      signal: controller.signal,
    });
    clearTimeout(timer);
    return res;
  } catch (err) {
    clearTimeout(timer);
    throw err;
  }
}

async function fetchVersionManifestHybrid(): Promise<{
  manifest: VersionManifest;
  source: 'server' | 'github';
} | null> {
  const cacheBust = `t=${Date.now()}`;

  // 1. Primary: Same-origin Render / local server
  try {
    const res = await fetchWithHeaderTimeout(`/version.json?${cacheBust}`, 5000);
    if (res.ok) {
      const parsed = (await res.json()) as VersionManifest;
      if (
        parsed &&
        typeof parsed.version === 'string' &&
        Array.isArray(parsed.assets)
      ) {
        return { manifest: parsed, source: 'server' };
      }
    }
  } catch {
    // Fall through to GitHub Raw
  }

  // 2. Fallback: GitHub Raw repository manifest
  try {
    const ghRes = await fetchWithHeaderTimeout(
      `${DEFAULT_GITHUB_RAW_BASE}/public/version.json?${cacheBust}`,
      7000,
    );
    if (ghRes.ok) {
      const parsed = (await ghRes.json()) as VersionManifest;
      if (
        parsed &&
        typeof parsed.version === 'string' &&
        Array.isArray(parsed.assets)
      ) {
        return { manifest: parsed, source: 'github' };
      }
    }
  } catch {
    // Both sources unreachable
  }

  return null;
}

function guessContentType(url: string, fallback: string): string {
  const lower = url.toLowerCase();
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.ogg')) return 'audio/ogg';
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.m4a')) return 'audio/mp4';
  if (lower.endsWith('.mp4')) return 'video/mp4';
  if (lower.endsWith('.webm')) return 'video/webm';
  if (lower.endsWith('.mov')) return 'video/quicktime';
  if (lower.endsWith('.json')) return 'application/json; charset=utf-8';
  return fallback || 'application/octet-stream';
}

function isOpfsOnlyAsset(
  asset: ManifestAssetEntry,
  opfsSupported: boolean,
): boolean {
  return (
    opfsSupported &&
    (asset.category === 'video' || asset.size >= LARGE_OPFS_ONLY_BYTES)
  );
}

async function openAssetResponseHybrid(
  asset: ManifestAssetEntry,
  githubBaseUrl: string,
): Promise<{ response: Response; contentType: string; source: 'server' | 'github' }> {
  const cleanBase = (githubBaseUrl || DEFAULT_GITHUB_RAW_BASE).replace(/\/+$/, '');
  const cleanPath = asset.githubPath.replace(/^\/+/, '');
  const ghUrl = `${cleanBase}/${cleanPath}?v=${asset.hash}`;

  // Media assets load from GitHub Raw in production to keep app-server bandwidth near zero,
  // with an automatic local same-origin fallback during dev preview before assets are pushed.
  if (asset.category !== 'config') {
    try {
      const ghRes = await fetchWithHeaderTimeout(ghUrl, 18000);
      if (ghRes.ok) {
        return {
          response: ghRes,
          contentType: guessContentType(
            asset.url,
            ghRes.headers.get('content-type') || '',
          ),
          source: 'github',
        };
      }
      if (!import.meta.env?.DEV) {
        throw new Error(`GitHub Raw HTTP ${ghRes.status} (${asset.githubPath})`);
      }
    } catch (ghErr) {
      if (!import.meta.env?.DEV) {
        throw ghErr;
      }
    }

    const localRes = await fetchWithHeaderTimeout(`${asset.url}?v=${asset.hash}`, 10000);
    if (!localRes.ok) {
      throw new Error(`HTTP ${localRes.status} (${asset.url})`);
    }
    return {
      response: localRes,
      contentType: guessContentType(
        asset.url,
        localRes.headers.get('content-type') || '',
      ),
      source: 'server',
    };
  }

  // Config JSON: try GitHub Raw first, fall back to same-origin server
  try {
    const ghRes = await fetchWithHeaderTimeout(ghUrl, 12000);
    if (ghRes.ok) {
      return {
        response: ghRes,
        contentType: guessContentType(
          asset.url,
          ghRes.headers.get('content-type') || '',
        ),
        source: 'github',
      };
    }
  } catch {
    // Fall through to same-origin config
  }

  const res = await fetchWithHeaderTimeout(`${asset.url}?v=${asset.hash}`, 10000);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} (${asset.url})`);
  }
  return {
    response: res,
    contentType: guessContentType(
      asset.url,
      res.headers.get('content-type') || '',
    ),
    source: 'server',
  };
}

/**
 * Reads a Response stream with live chunk progress callbacks and assembles a Blob.
 */
async function readResponseToBlobWithProgress(
  response: Response,
  contentType: string,
  onChunkBytes: (bytes: number) => void,
): Promise<Blob> {
  if (!response.body || typeof response.body.getReader !== 'function') {
    const blob = await response.blob();
    if (blob.size > 0) onChunkBytes(blob.size);
    return blob;
  }

  const reader = response.body.getReader();
  const chunks: ArrayBuffer[] = [];

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        const copy = new Uint8Array(value.byteLength);
        copy.set(value);
        chunks.push(copy.buffer);
        onChunkBytes(value.byteLength);
      }
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // Ignore already released
    }
  }

  return new Blob(chunks, { type: contentType });
}

function categoryLabelKa(category: AssetCategory): string {
  if (category === 'image') return 'სპრაიტებისა და სურათების ჩაწერა დისკზე...';
  if (category === 'audio') return 'აუდიო და მუსიკის ჩაწერა დისკზე...';
  if (category === 'video') return 'ვიდეო რესურსების ნაკადური ჩაწერა OPFS-ში...';
  if (category === 'map') return 'საქართველოს და 10×10 რუკის ბლუპრინტების ჩამოტვირთვა...';
  return 'თამაშის კონფიგურაციის სინქრონიზაცია...';
}

export async function loadCachedGameParameters<T = unknown>(): Promise<T | null> {
  const desktop = getDesktopBridge();
  if (desktop) {
    const fromDisk = await desktop.readConfigJson<T>('game-parameters').catch(() => null);
    if (fromDisk) return fromDisk;
  }
  return idbGet<T>(STORE_CONFIGS, 'game-parameters');
}

/**
 * Reads an asset directly from local hard disk (Desktop Electron), OPFS (zero-copy ObjectURL), or Cache Storage.
 * Ideal for large videos, background music, and high-res textures.
 * Callers should only revoke returned URLs when they start with 'blob:'.
 */
export async function readLocalAssetUrl(
  url: string,
  category?: AssetCategory,
): Promise<string | null> {
  const inferredCategory: AssetCategory =
    category ??
    (/\.(mp4|webm|mov)$/i.test(url)
      ? 'video'
      : /\.(mp3|ogg|wav|m4a)$/i.test(url)
        ? 'audio'
        : /\.json$/i.test(url)
          ? 'config'
          : 'image');
  const relPath = getOpfsRelativePath(inferredCategory, url);

  const desktop = getDesktopBridge();
  if (desktop) {
    const existsOnDisk = await desktop.hasAsset(relPath).catch(() => false);
    if (existsOnDisk) {
      const encodedRel = relPath
        .split('/')
        .map((seg) => encodeURIComponent(seg))
        .join('/');
      return `/desktop-assets/${encodedRel}`;
    }
  }

  const opfsActive = await isOpfsSupported();
  if (opfsActive) {
    const opfsUrl = await getOpfsObjectUrl(relPath);
    if (opfsUrl) return opfsUrl;
  }

  if (typeof caches !== 'undefined') {
    const cache = await caches.open(ASSET_CACHE_NAME).catch(() => null);
    if (cache) {
      const matched = await cache.match(url).catch(() => undefined);
      if (matched) {
        const blob = await matched.blob();
        if (blob.size > 0) return URL.createObjectURL(blob);
      }
    }
  }

  return null;
}

/**
 * Reads an asset's raw File/Blob from OPFS first, then Cache Storage.
 */
export async function readLocalAssetBlob(
  url: string,
  category?: AssetCategory,
): Promise<Blob | null> {
  const inferredCategory: AssetCategory =
    category ??
    (url.startsWith('/assets/maps/')
      ? 'map'
      : /\.(mp4|webm|mov)$/i.test(url)
        ? 'video'
        : /\.(mp3|ogg|wav|m4a)$/i.test(url)
          ? 'audio'
          : /\.json$/i.test(url)
            ? 'config'
            : 'image');

  const opfsActive = await isOpfsSupported();
  if (opfsActive) {
    const relPath = getOpfsRelativePath(inferredCategory, url);
    const opfsFile = await getOpfsFile(relPath);
    if (opfsFile) return opfsFile;
  }

  if (typeof caches !== 'undefined') {
    const cache = await caches.open(ASSET_CACHE_NAME).catch(() => null);
    if (cache) {
      const matched = await cache.match(url).catch(() => undefined);
      if (matched) {
        const blob = await matched.blob();
        if (blob.size > 0) return blob;
      }
    }
  }

  return null;
}

/**
 * Reads a cached text/JSON asset directly from Desktop hard disk, OPFS, or Cache Storage.
 */
export async function readLocalAssetText(
  url: string,
  category?: AssetCategory,
): Promise<string | null> {
  const inferredCategory: AssetCategory =
    category ?? (url.startsWith('/assets/maps/') ? 'map' : 'config');
  const relPath = getOpfsRelativePath(inferredCategory, url);

  const desktop = getDesktopBridge();
  if (desktop) {
    const text = await desktop.readAssetText(relPath).catch(() => null);
    if (typeof text === 'string' && text.length > 0) return text;
  }

  const blob = await readLocalAssetBlob(url, inferredCategory);
  if (blob) {
    try {
      const text = await blob.text();
      if (text.length > 0) return text;
    } catch {
      // Ignore read failure
    }
  }

  return null;
}

export async function getLocalCacheStats(): Promise<LocalCacheStats> {
  const desktop = getDesktopBridge();
  if (desktop) {
    const [diskStats, manifestState] = await Promise.all([
      desktop.getDiskStats(),
      desktop.readManifestState().catch(() => null),
    ]);
    const quota: StorageQuotaInfo = {
      usageBytes: diskStats.diskUsedBytes,
      quotaBytes: diskStats.diskTotalBytes,
      availableBytes: diskStats.diskFreeBytes,
      usagePercent:
        diskStats.diskTotalBytes > 0
          ? Math.min(100, (diskStats.diskUsedBytes / diskStats.diskTotalBytes) * 100)
          : 0,
      persistentGranted: true,
      opfsSupported: false,
    };
    return {
      version: manifestState?.version ?? null,
      cachedFileCount: diskStats.assetsCount,
      totalBytes: diskStats.assetsBytes,
      lastSyncedAt: manifestState?.lastSyncedAt ?? null,
      persistentGranted: true,
      opfsActive: false,
      desktopDiskActive: true,
      desktopDisk: diskStats,
      storageMode: 'desktop-disk',
      quota,
      categories: diskStats.categories,
    };
  }

  const [stored, quota] = await Promise.all([
    idbGet<StoredManifestMeta>(STORE_META, 'manifest'),
    getStorageQuotaInfo(),
  ]);

  const storageMode: StorageEngineMode = quota.opfsSupported
    ? 'opfs+cache'
    : 'cache';
  const categories = emptyCategoryBreakdown();

  if (!stored || !stored.files) {
    return {
      version: null,
      cachedFileCount: 0,
      totalBytes: 0,
      lastSyncedAt: null,
      persistentGranted: quota.persistentGranted,
      opfsActive: quota.opfsSupported,
      storageMode,
      quota,
      categories,
    };
  }

  let computedBytes = 0;
  const entries = Object.values(stored.files);
  for (const meta of entries) {
    const cat: AssetCategory =
      meta.category === 'audio' ||
      meta.category === 'video' ||
      meta.category === 'map' ||
      meta.category === 'config'
        ? meta.category
        : 'image';
    const sz = Math.max(0, Number(meta.size || 0));
    categories[cat].count += 1;
    categories[cat].bytes += sz;
    computedBytes += sz;
  }

  return {
    version: stored.version,
    cachedFileCount: entries.length,
    totalBytes: computedBytes || stored.totalBytes || 0,
    lastSyncedAt: stored.lastSyncedAt || null,
    persistentGranted: quota.persistentGranted,
    opfsActive: quota.opfsSupported,
    storageMode,
    quota,
    categories,
  };
}

export async function clearLocalAssetCache(): Promise<void> {
  const desktop = getDesktopBridge();
  await Promise.all([
    desktop ? desktop.clearAssets().catch(() => {}) : Promise.resolve(),
    typeof caches !== 'undefined'
      ? caches.delete(ASSET_CACHE_NAME).catch(() => {})
      : Promise.resolve(),
    clearOpfsRoot().catch(() => {}),
    idbSet(STORE_META, 'manifest', null),
    idbSet(STORE_CONFIGS, 'game-parameters', null),
  ]);
}

export async function checkAndDownloadAssets(
  onProgress: (progress: SyncProgress) => void,
): Promise<SyncProgress> {
  const desktop = getDesktopBridge();
  if (!desktop) {
    void requestPersistentStorage();
  }

  const [storedMeta, quotaBefore] = desktop
    ? await Promise.all([
        desktop
          .readManifestState()
          .then((m) =>
            m
              ? ({
                  version: m.version,
                  lastSyncedAt: m.lastSyncedAt,
                  totalBytes: m.totalBytes,
                  files: Object.fromEntries(
                    Object.entries(m.files).map(([k, v]) => [
                      k,
                      {
                        hash: v.hash,
                        size: v.size,
                        cachedAt: v.cachedAt,
                        source: v.source,
                        category: v.category,
                        opfsPath: v.diskPath,
                      },
                    ]),
                  ),
                } satisfies StoredManifestMeta)
              : null,
          )
          .catch(() => null),
        desktop.getDiskStats().then((d) => ({
          usageBytes: d.diskUsedBytes,
          quotaBytes: d.diskTotalBytes,
          availableBytes: d.diskFreeBytes,
          usagePercent:
            d.diskTotalBytes > 0 ? (d.diskUsedBytes / d.diskTotalBytes) * 100 : 0,
          persistentGranted: true,
          opfsSupported: false,
        })),
      ])
    : await Promise.all([
        idbGet<StoredManifestMeta>(STORE_META, 'manifest'),
        getStorageQuotaInfo(),
      ]);

  const opfsSupported = !desktop && quotaBefore.opfsSupported;
  const storageMode: StorageEngineMode = desktop
    ? 'desktop-disk'
    : opfsSupported
      ? 'opfs+cache'
      : 'cache';
  const previousFiles = storedMeta?.files ?? {};

  onProgress({
    statusText: desktop
      ? 'ვერსიისა და მყარი დისკის შემოწმება...'
      : 'ვერსიისა და ლოკალური დისკის შემოწმება...',
    progressPercent: 4,
    downloadedBytes: 0,
    totalBytes: storedMeta?.totalBytes ?? 0,
    completedFiles: 0,
    totalFiles: Object.keys(previousFiles).length,
    currentCategory: 'manifest',
    activeSource: 'cache',
    storageMode,
    bytesPerSec: 0,
    etaSeconds: null,
    version: storedMeta?.version ?? '—',
    isComplete: false,
    wasUpToDate: false,
  });

  const fetched = await fetchVersionManifestHybrid();

  // Offline / unreachable handling
  if (!fetched) {
    if (storedMeta && Object.keys(previousFiles).length > 0) {
      const offlineDone: SyncProgress = {
        statusText: 'ოფლაინ რეჟიმი — იტვირთება ლოკალური დისკიდან',
        progressPercent: 100,
        downloadedBytes: storedMeta.totalBytes,
        totalBytes: storedMeta.totalBytes,
        completedFiles: Object.keys(previousFiles).length,
        totalFiles: Object.keys(previousFiles).length,
        currentCategory: 'done',
        activeSource: 'cache',
        storageMode,
        bytesPerSec: 0,
        etaSeconds: 0,
        version: storedMeta.version,
        isComplete: true,
        wasUpToDate: true,
        canContinueOffline: true,
      };
      onProgress(offlineDone);
      return offlineDone;
    }

    const failedState: SyncProgress = {
      statusText: 'ვერ მოხერხდა სერვერთან ან GitHub-თან დაკავშირება.',
      progressPercent: 0,
      downloadedBytes: 0,
      totalBytes: 0,
      completedFiles: 0,
      totalFiles: 0,
      currentCategory: 'manifest',
      activeSource: 'server',
      storageMode,
      bytesPerSec: 0,
      etaSeconds: null,
      version: '—',
      isComplete: false,
      wasUpToDate: false,
      hasError: true,
      errorMessage:
        'შეამოწმეთ ინტერნეტ-კავშირი და სცადეთ თავიდან რესურსების ჩამოსატვირთად.',
      canContinueOffline: false,
    };
    onProgress(failedState);
    return failedState;
  }

  const { manifest, source: manifestSource } = fetched;
  const assets = manifest.assets;
  const totalFiles = assets.length;
  const totalBytes =
    manifest.totalBytes || assets.reduce((acc, a) => acc + (a.size || 0), 0);
  const githubBaseUrl = manifest.githubBaseUrl || DEFAULT_GITHUB_RAW_BASE;

  const cache =
    !desktop && typeof caches !== 'undefined'
      ? await caches.open(ASSET_CACHE_NAME).catch(() => null)
      : null;

  // Probe local integrity & build immutable SHA-256 delta plan (Law 15)
  const probesByUrl: Record<string, AssetIntegrityProbe> = {};
  const probeQueue = [...assets];
  const probeWorkers = Math.min(16, probeQueue.length);

  await Promise.all(
    Array.from({ length: probeWorkers }, async () => {
      while (probeQueue.length > 0) {
        const asset = probeQueue.shift();
        if (!asset) break;

        const prev = previousFiles[asset.url];
        const opfsPath = getOpfsRelativePath(asset.category, asset.url);
        const opfsOnly = isOpfsOnlyAsset(asset, opfsSupported);
        const hashMatches = Boolean(prev && prev.hash && prev.hash === asset.hash);

        if (!hashMatches) {
          probesByUrl[asset.url] = {
            existsInPrimaryStore: false,
            existsInCacheStore: false,
            needsOpfsOnly: desktop ? true : opfsOnly,
          };
          continue;
        }

        if (desktop) {
          const hasDisk = await desktop.hasAsset(opfsPath).catch(() => false);
          probesByUrl[asset.url] = {
            existsInPrimaryStore: hasDisk,
            existsInCacheStore: false,
            needsOpfsOnly: true,
          };
        } else {
          const [hasOpfs, hasCache] = await Promise.all([
            opfsSupported ? hasOpfsFile(opfsPath) : Promise.resolve(false),
            !opfsOnly && cache
              ? cache
                  .match(asset.url)
                  .then((m) => Boolean(m))
                  .catch(() => false)
              : Promise.resolve(false),
          ]);
          probesByUrl[asset.url] = {
            existsInPrimaryStore: opfsSupported ? hasOpfs : hasCache,
            existsInCacheStore: cache ? hasCache : true,
            needsOpfsOnly: opfsOnly || !cache,
          };
        }
      }
    }),
  );

  const deltaPlan = computeAssetDeltaPlan(assets, previousFiles, probesByUrl);
  const toDownload: ManifestAssetEntry[] = [...deltaPlan.toDownload];
  const nextFiles: Record<string, StoredFileMeta> = {};

  for (const [url, prev] of Object.entries(deltaPlan.unchangedFiles)) {
    const assetMatch = assets.find((a) => a.url === url);
    const opfsPath = getOpfsRelativePath(prev.category, url);
    const opfsOnly = assetMatch ? isOpfsOnlyAsset(assetMatch, opfsSupported) : false;
    nextFiles[url] = {
      ...prev,
      opfsPath: desktop || opfsSupported ? opfsPath : prev.opfsPath,
      storedInOpfs: opfsSupported,
      storedInCache: !desktop && !opfsOnly && Boolean(cache),
    };
  }

  let baselineBytes = deltaPlan.unchangedBytes;
  let completedFiles = deltaPlan.unchangedCount;

  // Local self-healing: if OPFS has the matching-hash file but Cache Storage evicted it,
  // copy locally from OPFS into Cache Storage with 0 network bytes downloaded.
  if (!desktop && cache && deltaPlan.toHealCacheFromOpfs.length > 0) {
    for (const { asset, prev } of deltaPlan.toHealCacheFromOpfs) {
      const opfsPath = getOpfsRelativePath(asset.category, asset.url);
      let healed = false;
      try {
        const opfsFile = await getOpfsFile(opfsPath);
        if (opfsFile && opfsFile.size > 0) {
          const contentType = guessContentType(asset.url, opfsFile.type || '');
          const responseToStore = new Response(opfsFile, {
            status: 200,
            statusText: 'OK',
            headers: {
              'Content-Type': contentType,
              'Content-Length': String(opfsFile.size),
              'X-Feodalebi-Hash': asset.hash,
              'X-Feodalebi-Source': prev.source || 'opfs-heal',
            },
          });
          await cache.put(asset.url, responseToStore);
          healed = true;
        }
      } catch {
        healed = false;
      }

      if (!healed) {
        delete nextFiles[asset.url];
        baselineBytes = Math.max(0, baselineBytes - Math.max(0, asset.size || 0));
        completedFiles = Math.max(0, completedFiles - 1);
        toDownload.push(asset);
      }
    }
  }

  const resumedFiles = completedFiles;

  // Fast path: everything is already intact on local disk with matching hashes
  if (toDownload.length === 0) {
    if (desktop) {
      await desktop
        .writeManifestState({
          version: manifest.version,
          lastSyncedAt: Date.now(),
          totalBytes,
          files: Object.fromEntries(
            Object.entries(nextFiles).map(([k, v]) => [
              k,
              {
                hash: v.hash,
                size: v.size,
                cachedAt: v.cachedAt,
                source: v.source,
                category: v.category,
                diskPath: v.opfsPath || getOpfsRelativePath(v.category, k),
              },
            ]),
          ),
        })
        .catch(() => {});
    } else {
      await idbSet(STORE_META, 'manifest', {
        version: manifest.version,
        lastSyncedAt: Date.now(),
        totalBytes,
        files: nextFiles,
      } satisfies StoredManifestMeta);
    }

    const upToDateState: SyncProgress = {
      statusText: desktop
        ? 'მყარი დისკის რესურსები განახლებულია'
        : 'ლოკალური დისკის რესურსები განახლებულია',
      progressPercent: 100,
      downloadedBytes: totalBytes,
      totalBytes,
      completedFiles: totalFiles,
      totalFiles,
      deltaDownloadedBytes: 0,
      deltaTotalBytes: 0,
      deltaCompletedFiles: 0,
      deltaTotalFiles: 0,
      unchangedFiles: totalFiles,
      isDeltaUpdate: false,
      currentCategory: 'done',
      activeSource: 'cache',
      storageMode,
      bytesPerSec: 0,
      etaSeconds: 0,
      version: manifest.version,
      isComplete: true,
      wasUpToDate: true,
    };
    onProgress(upToDateState);
    return upToDateState;
  }

  // Pre-flight disk quota verification strictly for delta download bytes
  const deltaTotalFiles = toDownload.length;
  const requiredDownloadBytes = toDownload.reduce(
    (sum, item) => sum + Math.max(0, item.size || 0),
    0,
  );
  const isDeltaUpdate = resumedFiles > 0;
  // Require ~5% headroom (or dual-store factor for non-video assets when both OPFS+Cache are used)
  const estimatedDiskNeed = toDownload.reduce((sum, item) => {
    const sz = Math.max(0, item.size || 0);
    if (desktop) return sum + sz;
    return sum + (isOpfsOnlyAsset(item, opfsSupported) ? sz : opfsSupported && cache ? sz * 2 : sz);
  }, 0);
  const safetyRequiredBytes = Math.round(estimatedDiskNeed * 1.05);

  if (
    quotaBefore.quotaBytes > 0 &&
    requiredDownloadBytes > 0 &&
    quotaBefore.availableBytes < safetyRequiredBytes
  ) {
    const lowSpaceState: SyncProgress = {
      statusText: 'მოწყობილობის დისკზე საკმარისი ადგილი არ არის.',
      progressPercent: isDeltaUpdate
        ? 0
        : Math.round((baselineBytes / Math.max(1, totalBytes)) * 100),
      downloadedBytes: baselineBytes,
      totalBytes,
      completedFiles,
      totalFiles,
      deltaDownloadedBytes: 0,
      deltaTotalBytes: requiredDownloadBytes,
      deltaCompletedFiles: 0,
      deltaTotalFiles,
      unchangedFiles: resumedFiles,
      isDeltaUpdate,
      currentCategory: 'manifest',
      activeSource: manifestSource,
      storageMode,
      bytesPerSec: 0,
      etaSeconds: null,
      version: manifest.version,
      isComplete: false,
      wasUpToDate: false,
      hasError: true,
      insufficientSpace: true,
      requiredBytes: safetyRequiredBytes,
      availableBytes: quotaBefore.availableBytes,
      errorMessage: `საჭიროა ${formatBytesHuman(safetyRequiredBytes)}, ხოლო ბრაუზერის საცავში თავისუფალია ${formatBytesHuman(quotaBefore.availableBytes)}. გაათავისუფლეთ ადგილი მოწყობილობაზე და სცადეთ თავიდან.`,
      canContinueOffline: Object.keys(previousFiles).length > 0,
    };
    onProgress(lowSpaceState);
    return lowSpaceState;
  }

  let usedServer = manifestSource === 'server';
  let usedGithub = manifestSource === 'github';
  let failedCount = 0;
  let liveSessionBytes = 0;
  let deltaCompletedFiles = 0;
  let lastProgressEmitMs = 0;

  // Sliding window for accurate live download speed (MB/s) & ETA
  const speedWindow: Array<{ t: number; bytes: number }> = [];
  const computeSpeedAndEta = (
    currentDeltaDownloaded: number,
  ): { bytesPerSec: number; etaSeconds: number | null } => {
    const now = performance.now();
    const cutoff = now - 3000;
    while (speedWindow.length > 0 && speedWindow[0].t < cutoff) {
      speedWindow.shift();
    }
    if (speedWindow.length === 0) {
      return { bytesPerSec: 0, etaSeconds: null };
    }
    const sumBytes = speedWindow.reduce((s, item) => s + item.bytes, 0);
    const elapsedMs = Math.max(250, now - speedWindow[0].t);
    const bytesPerSec = Math.round((sumBytes / elapsedMs) * 1000);
    const remaining = Math.max(0, requiredDownloadBytes - currentDeltaDownloaded);
    const etaSeconds =
      bytesPerSec > 0 ? Math.max(1, Math.ceil(remaining / bytesPerSec)) : null;
    return { bytesPerSec, etaSeconds };
  };

  const resolveActiveSource = (): SyncSource => {
    if (usedServer && usedGithub) return 'hybrid';
    if (usedGithub) return 'github';
    return 'server';
  };

  const emitProgress = (category: AssetCategory, force = false) => {
    const now = performance.now();
    if (!force && now - lastProgressEmitMs < 110) return;
    lastProgressEmitMs = now;

    const deltaDownloaded = Math.min(requiredDownloadBytes, liveSessionBytes);
    const currentDownloaded = Math.min(
      totalBytes,
      baselineBytes + liveSessionBytes,
    );
    const { bytesPerSec, etaSeconds } = computeSpeedAndEta(deltaDownloaded);
    const pct = isDeltaUpdate
      ? Math.min(
          99,
          Math.max(
            2,
            Math.round((deltaDownloaded / Math.max(1, requiredDownloadBytes)) * 100),
          ),
        )
      : Math.min(
          99,
          Math.max(
            5,
            Math.round((currentDownloaded / Math.max(1, totalBytes)) * 100),
          ),
        );

    onProgress({
      statusText: categoryLabelKa(category),
      progressPercent: pct,
      downloadedBytes: currentDownloaded,
      totalBytes,
      completedFiles,
      totalFiles,
      deltaDownloadedBytes: deltaDownloaded,
      deltaTotalBytes: requiredDownloadBytes,
      deltaCompletedFiles,
      deltaTotalFiles,
      unchangedFiles: resumedFiles,
      isDeltaUpdate,
      currentCategory: category,
      activeSource: resolveActiveSource(),
      storageMode,
      bytesPerSec,
      etaSeconds,
      resumedFiles,
      version: manifest.version,
      isComplete: false,
      wasUpToDate: false,
    });
  };

  // Serialized per-file checkpointing (hard disk on Desktop, IndexedDB on Web)
  let checkpointChain: Promise<void> = Promise.resolve();
  const persistCheckpoint = () => {
    const snapshotFiles = { ...nextFiles };
    const snapshotBytes = Object.values(snapshotFiles).reduce(
      (sum, f) => sum + (f.size || 0),
      0,
    );
    checkpointChain = checkpointChain
      .then(() => {
        if (desktop) {
          return desktop
            .writeManifestState({
              version: storedMeta?.version ?? manifest.version,
              lastSyncedAt: Date.now(),
              totalBytes: snapshotBytes,
              files: Object.fromEntries(
                Object.entries(snapshotFiles).map(([k, v]) => [
                  k,
                  {
                    hash: v.hash,
                    size: v.size,
                    cachedAt: v.cachedAt,
                    source: v.source,
                    category: v.category,
                    diskPath: v.opfsPath || getOpfsRelativePath(v.category, k),
                  },
                ]),
              ),
            })
            .then(() => {});
        }
        return idbSet(STORE_META, 'manifest', {
          version: storedMeta?.version ?? manifest.version,
          lastSyncedAt: Date.now(),
          totalBytes: snapshotBytes,
          files: snapshotFiles,
        } satisfies StoredManifestMeta);
      })
      .catch(() => {});
  };

  emitProgress(toDownload[0].category, true);

  // Stream & persist missing/updated files with bounded concurrency
  const queue = [...toDownload];
  const workerCount = Math.min(desktop ? 6 : 4, queue.length);

  const runWorker = async () => {
    while (queue.length > 0) {
      const asset = queue.shift();
      if (!asset) break;

      const opfsPath = getOpfsRelativePath(asset.category, asset.url);
      const opfsOnly = isOpfsOnlyAsset(asset, opfsSupported);
      let fileStreamedBytes = 0;

      const onChunk = (chunkBytes: number) => {
        fileStreamedBytes += chunkBytes;
        liveSessionBytes += chunkBytes;
        speedWindow.push({ t: performance.now(), bytes: chunkBytes });
        emitProgress(asset.category, false);
      };

      try {
        const opened = await openAssetResponseHybrid(asset, githubBaseUrl);
        if (opened.source === 'server') usedServer = true;
        if (opened.source === 'github') usedGithub = true;

        let finalSize = 0;

        if (desktop) {
          // Desktop Electron mode: write directly to the user's hard disk (zero browser cache)
          const blob = await readResponseToBlobWithProgress(
            opened.response,
            opened.contentType,
            onChunk,
          );
          if (blob.size <= 0) {
            throw new Error(`Empty response (${asset.url})`);
          }
          const arrBuf = await blob.arrayBuffer();
          const writeRes = await desktop.writeAsset(opfsPath, new Uint8Array(arrBuf));
          if (!writeRes.ok) {
            throw new Error(writeRes.error || `Disk write failed (${asset.url})`);
          }
          finalSize = writeRes.size || blob.size;

          if (
            asset.category === 'config' &&
            asset.url.endsWith('game-parameters.json')
          ) {
            try {
              const text = await blob.text();
              const parsedJson = JSON.parse(text);
              await desktop.writeConfigJson('game-parameters', parsedJson);
            } catch {
              // Non-fatal JSON parse failure
            }
          }
        } else if (opfsOnly && opened.response.body) {
          // Pure streaming directly to OPFS disk (zero RAM spike for large videos/packs)
          finalSize = await writeStreamToOpfs(
            opfsPath,
            opened.response.body,
            onChunk,
          );
          if (finalSize <= 0) {
            throw new Error(`Empty OPFS stream (${asset.url})`);
          }
        } else {
          // Stream chunks with live speed telemetry, then persist to Cache Storage + OPFS
          const blob = await readResponseToBlobWithProgress(
            opened.response,
            opened.contentType,
            onChunk,
          );
          if (blob.size <= 0) {
            throw new Error(`Empty response (${asset.url})`);
          }
          finalSize = blob.size;

          if (cache && !opfsOnly) {
            const responseToStore = new Response(blob, {
              status: 200,
              statusText: 'OK',
              headers: {
                'Content-Type': opened.contentType,
                'Content-Length': String(blob.size),
                'X-Feodalebi-Hash': asset.hash,
                'X-Feodalebi-Source': opened.source,
              },
            });
            await cache.put(asset.url, responseToStore);
          }

          if (opfsSupported) {
            await writeBlobToOpfs(opfsPath, blob).catch((opfsErr) => {
              console.warn(`OPFS write fallback for ${asset.url}:`, opfsErr);
            });
          }

          if (
            asset.category === 'config' &&
            asset.url.endsWith('game-parameters.json')
          ) {
            try {
              const text = await blob.text();
              const parsedJson = JSON.parse(text);
              await idbSet(STORE_CONFIGS, 'game-parameters', parsedJson);
            } catch {
              // Non-fatal JSON parse failure
            }
          }
        }

        // Reconcile any minor difference between manifest expected size and actual streamed size
        if (fileStreamedBytes < asset.size) {
          liveSessionBytes += asset.size - fileStreamedBytes;
        }

        nextFiles[asset.url] = {
          hash: asset.hash,
          size: finalSize || asset.size,
          cachedAt: Date.now(),
          source: opened.source,
          category: asset.category,
          opfsPath: desktop || opfsSupported ? opfsPath : undefined,
          storedInOpfs: opfsSupported,
          storedInCache: !desktop && !opfsOnly && Boolean(cache),
        };

        // Immediately checkpoint this file so resume picks up right here
        persistCheckpoint();
      } catch (err) {
        console.warn(`Failed to sync asset ${asset.url}:`, err);
        failedCount += 1;
        // Roll back partial bytes from failed attempt
        liveSessionBytes = Math.max(0, liveSessionBytes - fileStreamedBytes);
        if (previousFiles[asset.url]) {
          nextFiles[asset.url] = previousFiles[asset.url];
        }
      } finally {
        completedFiles += 1;
        deltaCompletedFiles += 1;
        emitProgress(asset.category, true);
      }
    }
  };

  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
  await checkpointChain;

  // Prune obsolete files so old versions don't bloat disk
  if (desktop) {
    const validDiskPaths = assets.map((a) =>
      getOpfsRelativePath(a.category, a.url),
    );
    await desktop.pruneAssets(validDiskPaths).catch(() => {});
  } else {
    if (cache) {
      const validCacheUrls = new Set(
        assets
          .filter((a) => !isOpfsOnlyAsset(a, opfsSupported))
          .map((a) => new URL(a.url, window.location.origin).href),
      );
      try {
        const existingRequests = await cache.keys();
        for (const req of existingRequests) {
          if (!validCacheUrls.has(req.url)) {
            await cache.delete(req);
          }
        }
      } catch {
        // Ignore cleanup errors
      }
    }

    if (opfsSupported) {
      const validOpfsPaths = new Set(
        assets.map((a) => getOpfsRelativePath(a.category, a.url)),
      );
      await pruneOpfsFiles(validOpfsPaths).catch(() => {});
    }
  }

  // Finalize persisted metadata
  if (Object.keys(nextFiles).length > 0) {
    const finalStoredBytes = Object.values(nextFiles).reduce(
      (sum, f) => sum + (f.size || 0),
      0,
    );
    const finalVersion =
      failedCount === 0
        ? manifest.version
        : storedMeta?.version ?? manifest.version;
    if (desktop) {
      await desktop
        .writeManifestState({
          version: finalVersion,
          lastSyncedAt: Date.now(),
          totalBytes: finalStoredBytes || totalBytes,
          files: Object.fromEntries(
            Object.entries(nextFiles).map(([k, v]) => [
              k,
              {
                hash: v.hash,
                size: v.size,
                cachedAt: v.cachedAt,
                source: v.source,
                category: v.category,
                diskPath: v.opfsPath || getOpfsRelativePath(v.category, k),
              },
            ]),
          ),
        })
        .catch(() => {});
    } else {
      await idbSet(STORE_META, 'manifest', {
        version: finalVersion,
        lastSyncedAt: Date.now(),
        totalBytes: finalStoredBytes || totalBytes,
        files: nextFiles,
      } satisfies StoredManifestMeta);
    }
  }

  if (failedCount > 0 && Object.keys(nextFiles).length === 0) {
    const errState: SyncProgress = {
      statusText: 'რესურსების ჩამოტვირთვა შეწყდა.',
      progressPercent: 0,
      downloadedBytes: 0,
      totalBytes,
      completedFiles: 0,
      totalFiles,
      deltaDownloadedBytes: 0,
      deltaTotalBytes: requiredDownloadBytes,
      deltaCompletedFiles: 0,
      deltaTotalFiles,
      unchangedFiles: resumedFiles,
      isDeltaUpdate,
      currentCategory: 'manifest',
      activeSource: resolveActiveSource(),
      storageMode,
      bytesPerSec: 0,
      etaSeconds: null,
      version: manifest.version,
      isComplete: false,
      wasUpToDate: false,
      hasError: true,
      errorMessage: `ვერ ჩამოიტვირთა ${failedCount} ფაილი. სცადეთ თავიდან.`,
      canContinueOffline: false,
    };
    onProgress(errState);
    return errState;
  }

  const finalState: SyncProgress = {
    statusText:
      failedCount > 0
        ? `სინქრონიზაცია დასრულდა (${failedCount} ფაილი გადაიდო)`
        : isDeltaUpdate
          ? `განახლდა ${deltaTotalFiles} ფაილი`
          : desktop
            ? 'ყველა რესურსი შენახულია კომპიუტერის მყარ დისკზე'
            : opfsSupported
              ? 'ყველა რესურსი შენახულია ლოკალურ OPFS დისკზე'
              : 'ყველა რესურსი შენახულია მოწყობილობაზე',
    progressPercent: 100,
    downloadedBytes: totalBytes,
    totalBytes,
    completedFiles: totalFiles,
    totalFiles,
    deltaDownloadedBytes: requiredDownloadBytes,
    deltaTotalBytes: requiredDownloadBytes,
    deltaCompletedFiles: deltaTotalFiles,
    deltaTotalFiles,
    unchangedFiles: resumedFiles,
    isDeltaUpdate,
    currentCategory: 'done',
    activeSource: resolveActiveSource(),
    storageMode,
    bytesPerSec: 0,
    etaSeconds: 0,
    version: manifest.version,
    isComplete: true,
    wasUpToDate: false,
  };
  onProgress(finalState);
  return finalState;
}

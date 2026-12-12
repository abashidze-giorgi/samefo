/**
 * OPFS (Origin Private File System) Local Disk Storage Driver
 * Provides streaming chunk-by-chunk disk writes (zero RAM accumulation for 500 MB - 2 GB+ assets),
 * directory-based file management, obsolete file pruning, and StorageManager quota monitoring.
 * Gracefully degrades on browsers without writable OPFS support (e.g., older iOS Safari WebKit).
 */

const OPFS_ROOT_DIR = 'feodalebi-assets';

export type OpfsAssetCategory = 'image' | 'audio' | 'video' | 'config' | 'map';

export interface StorageQuotaInfo {
  usageBytes: number;
  quotaBytes: number;
  availableBytes: number;
  usagePercent: number;
  persistentGranted: boolean;
  opfsSupported: boolean;
}

let cachedOpfsSupport: boolean | null = null;

/**
 * Formats byte counts into human-readable Georgian/metric units (B, KB, MB, GB).
 */
export function formatBytesHuman(bytes: number): string {
  const safe = Math.max(0, Number.isFinite(bytes) ? bytes : 0);
  if (safe >= 1024 * 1024 * 1024) {
    return `${(safe / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }
  if (safe >= 1024 * 1024) {
    return `${(safe / (1024 * 1024)).toFixed(safe >= 100 * 1024 * 1024 ? 1 : 2)} MB`;
  }
  if (safe >= 1024) {
    return `${(safe / 1024).toFixed(1)} KB`;
  }
  return `${Math.round(safe)} B`;
}

/**
 * Maps an asset category and URL into a safe normalized relative path under OPFS_ROOT_DIR.
 * Preserves the 4-level hierarchical sprite structure:
 *   /assets/sprites/{principality}/{category}/{element}/{state}/{file}
 *   -> sprites/{principality}/{category}/{element}/{state}/{file}
 */
export function getOpfsRelativePath(
  category: OpfsAssetCategory,
  assetUrl: string,
): string {
  const cleanUrl = assetUrl.split('?')[0].split('#')[0];

  const spritesPrefix = '/assets/sprites/';
  if (cleanUrl.startsWith(spritesPrefix)) {
    const subPath = cleanUrl
      .slice(spritesPrefix.length)
      .split('/')
      .filter(Boolean)
      .map((seg) => seg.replace(/[^a-zA-Z0-9._-]/g, '_'))
      .join('/');
    if (subPath.length > 0) {
      return `sprites/${subPath}`;
    }
  }

  const mapsPrefix = '/assets/maps/';
  if (cleanUrl.startsWith(mapsPrefix)) {
    const subPath = cleanUrl
      .slice(mapsPrefix.length)
      .split('/')
      .filter(Boolean)
      .map((seg) => seg.replace(/[^a-zA-Z0-9._-]/g, '_'))
      .join('/');
    if (subPath.length > 0) {
      return `maps/${subPath}`;
    }
  }

  const folder =
    category === 'image'
      ? 'images'
      : category === 'audio'
        ? 'audio'
        : category === 'video'
          ? 'video'
          : category === 'map'
            ? 'maps'
            : 'config';

  const rawName = cleanUrl.split('/').filter(Boolean).pop() || 'asset.bin';
  const safeName = rawName.replace(/[^a-zA-Z0-9._-]/g, '_');
  return `${folder}/${safeName}`;
}

/**
 * Checks whether the current browser supports Origin Private File System
 * with main-thread FileSystemWritableFileStream support.
 */
export async function isOpfsSupported(): Promise<boolean> {
  if (cachedOpfsSupport !== null) return cachedOpfsSupport;
  if (
    typeof window === 'undefined' ||
    typeof navigator === 'undefined' ||
    !navigator.storage ||
    typeof navigator.storage.getDirectory !== 'function'
  ) {
    cachedOpfsSupport = false;
    return false;
  }

  try {
    const proto =
      typeof FileSystemFileHandle !== 'undefined'
        ? (FileSystemFileHandle.prototype as unknown as {
            createWritable?: unknown;
          })
        : null;
    if (!proto || typeof proto.createWritable !== 'function') {
      cachedOpfsSupport = false;
      return false;
    }

    const root = await navigator.storage.getDirectory();
    if (!root || typeof root.getDirectoryHandle !== 'function') {
      cachedOpfsSupport = false;
      return false;
    }

    // Verify we can actually open our application root directory (blocks restricted private modes)
    await root.getDirectoryHandle(OPFS_ROOT_DIR, { create: true });
    cachedOpfsSupport = true;
    return true;
  } catch {
    cachedOpfsSupport = false;
    return false;
  }
}

async function getAppRootDir(
  create: boolean,
): Promise<FileSystemDirectoryHandle | null> {
  if (!(await isOpfsSupported())) return null;
  try {
    const root = await navigator.storage.getDirectory();
    return await root.getDirectoryHandle(OPFS_ROOT_DIR, { create });
  } catch {
    return null;
  }
}

async function resolveParentDirAndFilename(
  relPath: string,
  createDirs: boolean,
): Promise<{ dir: FileSystemDirectoryHandle; fileName: string } | null> {
  const parts = relPath
    .split('/')
    .map((p) => p.trim())
    .filter((p) => p.length > 0 && p !== '.' && p !== '..');
  if (parts.length === 0) return null;

  let current = await getAppRootDir(createDirs);
  if (!current) return null;

  for (let i = 0; i < parts.length - 1; i++) {
    try {
      current = await current.getDirectoryHandle(parts[i], {
        create: createDirs,
      });
    } catch {
      return null;
    }
  }

  return { dir: current, fileName: parts[parts.length - 1] };
}

/**
 * Streams a ReadableStream directly into an OPFS file chunk-by-chunk without holding
 * the complete payload in RAM. Cleans up partial files on stream failure.
 */
export async function writeStreamToOpfs(
  relPath: string,
  stream: ReadableStream<Uint8Array>,
  onChunkBytes?: (chunkBytes: number) => void,
): Promise<number> {
  const target = await resolveParentDirAndFilename(relPath, true);
  if (!target) {
    throw new Error('OPFS directory unavailable');
  }

  const handle = await target.dir.getFileHandle(target.fileName, {
    create: true,
  });
  if (typeof handle.createWritable !== 'function') {
    throw new Error('OPFS createWritable unsupported');
  }

  const writable = await handle.createWritable();
  const reader = stream.getReader();
  let writtenBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        // Ensure a standard ArrayBuffer-backed view for strict TS/DOM compatibility
        const chunkCopy = new Uint8Array(value.byteLength);
        chunkCopy.set(value);
        await writable.write(chunkCopy);
        writtenBytes += value.byteLength;
        onChunkBytes?.(value.byteLength);
      }
    }
    await writable.close();
    return writtenBytes;
  } catch (err) {
    await writable.abort(err).catch(() => {});
    await target.dir.removeEntry(target.fileName).catch(() => {});
    throw err;
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // Ignore already released reader
    }
  }
}

/**
 * Writes a Blob into an OPFS file.
 */
export async function writeBlobToOpfs(
  relPath: string,
  blob: Blob,
): Promise<number> {
  const target = await resolveParentDirAndFilename(relPath, true);
  if (!target) return 0;

  const handle = await target.dir.getFileHandle(target.fileName, {
    create: true,
  });
  if (typeof handle.createWritable !== 'function') return 0;

  const writable = await handle.createWritable();
  try {
    await writable.write(blob);
    await writable.close();
    return blob.size;
  } catch (err) {
    await writable.abort(err).catch(() => {});
    await target.dir.removeEntry(target.fileName).catch(() => {});
    throw err;
  }
}

/**
 * Checks whether a non-empty file exists at relPath in OPFS.
 */
export async function hasOpfsFile(relPath: string): Promise<boolean> {
  const target = await resolveParentDirAndFilename(relPath, false);
  if (!target) return false;
  try {
    const handle = await target.dir.getFileHandle(target.fileName, {
      create: false,
    });
    const file = await handle.getFile();
    return file.size > 0;
  } catch {
    return false;
  }
}

/**
 * Returns a zero-copy File handle reference from OPFS, or null if absent.
 */
export async function getOpfsFile(relPath: string): Promise<File | null> {
  const target = await resolveParentDirAndFilename(relPath, false);
  if (!target) return null;
  try {
    const handle = await target.dir.getFileHandle(target.fileName, {
      create: false,
    });
    const file = await handle.getFile();
    return file.size > 0 ? file : null;
  } catch {
    return null;
  }
}

/**
 * Creates a browser ObjectURL pointing directly to an OPFS file on disk.
 * Callers should revoke the URL via URL.revokeObjectURL() when finished.
 */
export async function getOpfsObjectUrl(relPath: string): Promise<string | null> {
  const file = await getOpfsFile(relPath);
  if (!file) return null;
  return URL.createObjectURL(file);
}

/**
 * Deletes a single file from OPFS if it exists.
 */
export async function deleteOpfsFile(relPath: string): Promise<void> {
  const target = await resolveParentDirAndFilename(relPath, false);
  if (!target) return;
  await target.dir.removeEntry(target.fileName).catch(() => {});
}

/**
 * Removes any files stored under OPFS_ROOT_DIR that are no longer listed in validRelPaths.
 */
export async function pruneOpfsFiles(validRelPaths: Set<string>): Promise<void> {
  const appRoot = await getAppRootDir(false);
  if (!appRoot || typeof appRoot.entries !== 'function') return;

  const scanDir = async (dir: FileSystemDirectoryHandle, prefix: string) => {
    if (typeof dir.entries !== 'function') return;
    try {
      for await (const [name, handle] of dir.entries()) {
        const currentPath = prefix ? `${prefix}/${name}` : name;
        if (handle.kind === 'directory') {
          await scanDir(handle, currentPath);
        } else if (handle.kind === 'file') {
          if (!validRelPaths.has(currentPath)) {
            await dir.removeEntry(name).catch(() => {});
          }
        }
      }
    } catch {
      // Ignore iteration errors on restricted environments
    }
  };

  await scanDir(appRoot, '');
}

/**
 * Completely removes the OPFS application asset directory.
 */
export async function clearOpfsRoot(): Promise<void> {
  if (!(await isOpfsSupported())) return;
  try {
    const root = await navigator.storage.getDirectory();
    await root.removeEntry(OPFS_ROOT_DIR, { recursive: true });
  } catch {
    // Directory may not exist yet
  }
}

/**
 * Requests browser persistent storage so the OS will not evict downloaded game assets.
 */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (
      typeof navigator !== 'undefined' &&
      navigator.storage &&
      typeof navigator.storage.persisted === 'function'
    ) {
      const already = await navigator.storage.persisted();
      if (already) return true;
      if (typeof navigator.storage.persist === 'function') {
        return await navigator.storage.persist();
      }
    }
  } catch {
    // Browser may restrict persist() outside installed PWA
  }
  return false;
}

/**
 * Queries real-time disk storage quota & usage via StorageManager.estimate().
 */
export async function getStorageQuotaInfo(): Promise<StorageQuotaInfo> {
  const opfsSupported = await isOpfsSupported();
  let usageBytes = 0;
  let quotaBytes = 0;
  let persistentGranted = false;

  try {
    if (typeof navigator !== 'undefined' && navigator.storage) {
      if (typeof navigator.storage.estimate === 'function') {
        const est = await navigator.storage.estimate();
        usageBytes = Math.max(0, Number(est.usage ?? 0));
        quotaBytes = Math.max(0, Number(est.quota ?? 0));
      }
      if (typeof navigator.storage.persisted === 'function') {
        persistentGranted = await navigator.storage.persisted();
      }
    }
  } catch {
    // Fallback to zeros if StorageManager is unavailable
  }

  const availableBytes = Math.max(0, quotaBytes - usageBytes);
  const usagePercent =
    quotaBytes > 0
      ? Math.min(100, Math.round((usageBytes / quotaBytes) * 1000) / 10)
      : 0;

  return {
    usageBytes,
    quotaBytes,
    availableBytes,
    usagePercent,
    persistentGranted,
    opfsSupported,
  };
}

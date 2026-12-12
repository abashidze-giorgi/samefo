import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type {
  DesktopCategoryBreakdown,
  DesktopDiskStats,
  DesktopHardwareSettings,
  DesktopManifestState,
} from '../src/desktop/types.ts';
import { DEFAULT_DESKTOP_HARDWARE_SETTINGS } from '../src/desktop/types.ts';

const BOOTSTRAP_FILE_NAME = 'feodalebi-bootstrap.json';
const HARDWARE_SETTINGS_FILE = 'desktop-settings.json';
const MANIFEST_STATE_FILE = 'manifest-state.json';

interface BootstrapConfig {
  dataDir: string;
}

export class DesktopDiskManager {
  private readonly bootstrapFilePath: string;
  private readonly defaultDataDir: string;
  private activeDataDir: string;

  constructor(userDataDir: string, documentsDir: string) {
    this.bootstrapFilePath = path.join(userDataDir, BOOTSTRAP_FILE_NAME);
    this.defaultDataDir = path.join(documentsDir || userDataDir, 'Feodalebi');
    this.activeDataDir = this.loadPersistedDataDir();
    this.ensureDirectoryTreeSync(this.activeDataDir);
  }

  public getDataDir(): string {
    return this.activeDataDir;
  }

  public getDefaultDataDir(): string {
    return this.defaultDataDir;
  }

  public getAssetsDir(): string {
    return path.join(this.activeDataDir, 'assets');
  }

  public getSavesDir(): string {
    return path.join(this.activeDataDir, 'saves');
  }

  public getConfigDir(): string {
    return path.join(this.activeDataDir, 'config');
  }

  private loadPersistedDataDir(): string {
    try {
      if (fs.existsSync(this.bootstrapFilePath)) {
        const raw = fs.readFileSync(this.bootstrapFilePath, 'utf-8');
        const parsed = JSON.parse(raw) as Partial<BootstrapConfig>;
        if (typeof parsed.dataDir === 'string' && parsed.dataDir.trim().length > 0) {
          const resolved = path.resolve(parsed.dataDir.trim());
          this.ensureDirectoryTreeSync(resolved);
          return resolved;
        }
      }
    } catch {
      // Fall back to default Documents/Feodalebi folder
    }
    return this.defaultDataDir;
  }

  private persistBootstrapPointerSync(nextDir: string): void {
    const dir = path.dirname(this.bootstrapFilePath);
    fs.mkdirSync(dir, { recursive: true });
    this.writeFileAtomicSync(
      this.bootstrapFilePath,
      Buffer.from(JSON.stringify({ dataDir: nextDir }, null, 2) + '\n', 'utf-8'),
    );
  }

  private ensureDirectoryTreeSync(rootDir: string): void {
    fs.mkdirSync(path.join(rootDir, 'assets'), { recursive: true });
    fs.mkdirSync(path.join(rootDir, 'saves'), { recursive: true });
    fs.mkdirSync(path.join(rootDir, 'config'), { recursive: true });
  }

  /**
   * Resolves a relative path strictly inside the allowed parent directory.
   * Rejects path traversal ("..", absolute paths, null bytes).
   */
  public resolveSafePath(baseDir: string, relPath: string): string {
    const cleaned = String(relPath || '')
      .replace(/\0/g, '')
      .replace(/\\/g, '/')
      .replace(/^\/+/, '');
    if (!cleaned || cleaned.includes('..')) {
      throw new Error('Invalid relative disk path.');
    }
    const baseResolved = path.resolve(baseDir);
    const target = path.resolve(baseResolved, cleaned);
    if (
      target !== baseResolved &&
      !target.startsWith(baseResolved + path.sep)
    ) {
      throw new Error('Path traversal blocked.');
    }
    return target;
  }

  private sanitizeSafeKey(key: string): string {
    const safe = String(key || '')
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 128);
    if (!safe) {
      throw new Error('Invalid identifier for disk storage.');
    }
    return safe;
  }

  private writeFileAtomicSync(targetPath: string, data: Buffer): void {
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    const tmpPath = `${targetPath}.tmp-${process.pid}-${Date.now()}-${Math.random()
      .toString(36)
      .slice(2, 8)}`;
    fs.writeFileSync(tmpPath, data);
    fs.renameSync(tmpPath, targetPath);
  }

  private async writeFileAtomic(targetPath: string, data: Buffer | Uint8Array): Promise<void> {
    await fsp.mkdir(path.dirname(targetPath), { recursive: true });
    const tmpPath = `${targetPath}.tmp-${process.pid}-${Date.now()}-${Math.random()
      .toString(36)
      .slice(2, 8)}`;
    await fsp.writeFile(tmpPath, data);
    await fsp.rename(tmpPath, targetPath);
  }

  // ---- Hardware Settings (sync read available before app.whenReady) ----

  public readHardwareSettingsSync(): DesktopHardwareSettings {
    try {
      const target = path.join(this.getConfigDir(), HARDWARE_SETTINGS_FILE);
      if (!fs.existsSync(target)) {
        return { ...DEFAULT_DESKTOP_HARDWARE_SETTINGS };
      }
      const parsed = JSON.parse(
        fs.readFileSync(target, 'utf-8'),
      ) as Partial<DesktopHardwareSettings>;
      return {
        hardwareAcceleration:
          typeof parsed.hardwareAcceleration === 'boolean'
            ? parsed.hardwareAcceleration
            : DEFAULT_DESKTOP_HARDWARE_SETTINGS.hardwareAcceleration,
        targetFps:
          parsed.targetFps === 60 || parsed.targetFps === 120 || parsed.targetFps === 0
            ? parsed.targetFps
            : DEFAULT_DESKTOP_HARDWARE_SETTINGS.targetFps,
        renderQuality:
          parsed.renderQuality === 'high' ||
          parsed.renderQuality === 'balanced' ||
          parsed.renderQuality === 'performance'
            ? parsed.renderQuality
            : DEFAULT_DESKTOP_HARDWARE_SETTINGS.renderQuality,
        fullscreen:
          typeof parsed.fullscreen === 'boolean'
            ? parsed.fullscreen
            : DEFAULT_DESKTOP_HARDWARE_SETTINGS.fullscreen,
        simulationWorkerEnabled:
          typeof parsed.simulationWorkerEnabled === 'boolean'
            ? parsed.simulationWorkerEnabled
            : DEFAULT_DESKTOP_HARDWARE_SETTINGS.simulationWorkerEnabled,
      };
    } catch {
      return { ...DEFAULT_DESKTOP_HARDWARE_SETTINGS };
    }
  }

  public async writeHardwareSettings(
    settings: DesktopHardwareSettings,
  ): Promise<void> {
    const target = path.join(this.getConfigDir(), HARDWARE_SETTINGS_FILE);
    await this.writeFileAtomic(
      target,
      Buffer.from(JSON.stringify(settings, null, 2) + '\n', 'utf-8'),
    );
  }

  // ---- Assets on Real Hard Disk (assets/) ----

  public async writeAsset(
    relPath: string,
    bytes: Uint8Array,
  ): Promise<{ ok: boolean; size: number; error?: string }> {
    try {
      const target = this.resolveSafePath(this.getAssetsDir(), relPath);
      await this.writeFileAtomic(target, bytes);
      return { ok: true, size: bytes.byteLength };
    } catch (err) {
      return {
        ok: false,
        size: 0,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  public async hasAsset(relPath: string): Promise<boolean> {
    try {
      const target = this.resolveSafePath(this.getAssetsDir(), relPath);
      const stat = await fsp.stat(target);
      return stat.isFile() && stat.size > 0;
    } catch {
      return false;
    }
  }

  public async readAssetText(relPath: string): Promise<string | null> {
    try {
      const target = this.resolveSafePath(this.getAssetsDir(), relPath);
      return await fsp.readFile(target, 'utf-8');
    } catch {
      return null;
    }
  }

  public async pruneAssets(validRelPaths: string[]): Promise<{ removed: number }> {
    const validSet = new Set(
      validRelPaths.map((p) => p.replace(/\\/g, '/').replace(/^\/+/, '')),
    );
    const assetsRoot = this.getAssetsDir();
    let removed = 0;

    const walk = async (dir: string, prefix: string): Promise<void> => {
      let entries: fs.Dirent[];
      try {
        entries = await fsp.readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          await walk(full, rel);
          try {
            const left = await fsp.readdir(full);
            if (left.length === 0) await fsp.rmdir(full);
          } catch {
            // ignore
          }
        } else if (entry.isFile() && !validSet.has(rel)) {
          await fsp.unlink(full).catch(() => {});
          removed += 1;
        }
      }
    };

    await walk(assetsRoot, '');
    return { removed };
  }

  public async clearAssets(): Promise<{ ok: boolean }> {
    const assetsRoot = this.getAssetsDir();
    await fsp.rm(assetsRoot, { recursive: true, force: true }).catch(() => {});
    await fsp.mkdir(assetsRoot, { recursive: true });
    await this.writeManifestState(null);
    return { ok: true };
  }

  // ---- Manifest & Configs (config/) ----

  public async readManifestState(): Promise<DesktopManifestState | null> {
    return this.readConfigJson<DesktopManifestState>(MANIFEST_STATE_FILE.replace('.json', ''));
  }

  public async writeManifestState(
    state: DesktopManifestState | null,
  ): Promise<{ ok: boolean }> {
    const target = path.join(this.getConfigDir(), MANIFEST_STATE_FILE);
    if (!state) {
      await fsp.unlink(target).catch(() => {});
      return { ok: true };
    }
    await this.writeFileAtomic(
      target,
      Buffer.from(JSON.stringify(state, null, 2) + '\n', 'utf-8'),
    );
    return { ok: true };
  }

  public async readConfigJson<T = unknown>(name: string): Promise<T | null> {
    try {
      const safe = this.sanitizeSafeKey(name);
      const target = path.join(this.getConfigDir(), `${safe}.json`);
      const text = await fsp.readFile(target, 'utf-8');
      return JSON.parse(text) as T;
    } catch {
      return null;
    }
  }

  public async writeConfigJson(
    name: string,
    value: unknown,
  ): Promise<{ ok: boolean }> {
    const safe = this.sanitizeSafeKey(name);
    const target = path.join(this.getConfigDir(), `${safe}.json`);
    if (value === null || value === undefined) {
      await fsp.unlink(target).catch(() => {});
      return { ok: true };
    }
    await this.writeFileAtomic(
      target,
      Buffer.from(JSON.stringify(value, null, 2) + '\n', 'utf-8'),
    );
    return { ok: true };
  }

  // ---- Atomic Estate Saves (saves/) ----

  public async writeEstateSave(
    sectorId: string,
    payload: unknown,
  ): Promise<{ ok: boolean; bytes?: number; error?: string }> {
    try {
      const safe = this.sanitizeSafeKey(sectorId);
      const target = path.join(this.getSavesDir(), `${safe}.json`);
      const buf = Buffer.from(JSON.stringify(payload), 'utf-8');
      await this.writeFileAtomic(target, buf);
      return { ok: true, bytes: buf.byteLength };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  public async readEstateSave<T = unknown>(sectorId: string): Promise<T | null> {
    try {
      const safe = this.sanitizeSafeKey(sectorId);
      const target = path.join(this.getSavesDir(), `${safe}.json`);
      const raw = await fsp.readFile(target, 'utf-8');
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }

  public async deleteEstateSave(sectorId: string): Promise<{ ok: boolean }> {
    try {
      const safe = this.sanitizeSafeKey(sectorId);
      const target = path.join(this.getSavesDir(), `${safe}.json`);
      await fsp.unlink(target).catch(() => {});
      return { ok: true };
    } catch {
      return { ok: false };
    }
  }

  public async listEstateSaves(): Promise<
    Array<{ sectorId: string; size: number; updatedAtMs: number }>
  > {
    const savesDir = this.getSavesDir();
    const list: Array<{ sectorId: string; size: number; updatedAtMs: number }> = [];
    try {
      const entries = await fsp.readdir(savesDir, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
        const full = path.join(savesDir, entry.name);
        const stat = await fsp.stat(full).catch(() => null);
        if (!stat) continue;
        list.push({
          sectorId: entry.name.slice(0, -'.json'.length),
          size: stat.size,
          updatedAtMs: Math.round(stat.mtimeMs),
        });
      }
    } catch {
      // ignore
    }
    return list.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  }

  // ---- Folder Migration & Real OS Disk Space Stats ----

  public async setAndMigrateDataDir(
    nextDirRaw: string,
    migrateExisting = true,
  ): Promise<{
    dataDir: string;
    migratedFiles: number;
    migratedBytes: number;
  }> {
    const nextDir = path.resolve(nextDirRaw);
    if (nextDir === this.activeDataDir) {
      return { dataDir: nextDir, migratedFiles: 0, migratedBytes: 0 };
    }

    // Verify write permission on destination before switching
    await fsp.mkdir(nextDir, { recursive: true });
    const probeFile = path.join(nextDir, `.feodalebi-write-test-${Date.now()}`);
    await fsp.writeFile(probeFile, 'ok');
    await fsp.unlink(probeFile);

    this.ensureDirectoryTreeSync(nextDir);

    let migratedFiles = 0;
    let migratedBytes = 0;

    if (migrateExisting) {
      const copyTree = async (srcDir: string, dstDir: string): Promise<void> => {
        let entries: fs.Dirent[];
        try {
          entries = await fsp.readdir(srcDir, { withFileTypes: true });
        } catch {
          return;
        }
        await fsp.mkdir(dstDir, { recursive: true });
        for (const entry of entries) {
          const src = path.join(srcDir, entry.name);
          const dst = path.join(dstDir, entry.name);
          if (entry.isDirectory()) {
            await copyTree(src, dst);
          } else if (entry.isFile()) {
            const stat = await fsp.stat(src).catch(() => null);
            await fsp.copyFile(src, dst);
            migratedFiles += 1;
            migratedBytes += stat?.size ?? 0;
          }
        }
      };

      for (const sub of ['assets', 'saves', 'config']) {
        await copyTree(path.join(this.activeDataDir, sub), path.join(nextDir, sub));
      }
    }

    this.activeDataDir = nextDir;
    this.persistBootstrapPointerSync(nextDir);

    return {
      dataDir: nextDir,
      migratedFiles,
      migratedBytes,
    };
  }

  public async getDiskStats(): Promise<DesktopDiskStats> {
    const categories: DesktopCategoryBreakdown = {
      image: { count: 0, bytes: 0 },
      audio: { count: 0, bytes: 0 },
      video: { count: 0, bytes: 0 },
      map: { count: 0, bytes: 0 },
      config: { count: 0, bytes: 0 },
    };

    let assetsCount = 0;
    let assetsBytes = 0;

    const classifyAsset = (
      relPath: string,
      fileName: string,
    ): keyof DesktopCategoryBreakdown => {
      const normalizedRel = relPath.replace(/\\/g, '/').toLowerCase();
      if (normalizedRel.startsWith('maps/')) return 'map';
      const lower = fileName.toLowerCase();
      if (/\.(mp3|ogg|wav|m4a|flac)$/.test(lower)) return 'audio';
      if (/\.(mp4|webm|mov|mkv)$/.test(lower)) return 'video';
      if (lower.endsWith('.json')) return 'config';
      return 'image';
    };

    const walkAssets = async (dir: string, prefix = ''): Promise<void> => {
      let entries: fs.Dirent[];
      try {
        entries = await fsp.readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        const full = path.join(dir, entry.name);
        const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
        if (entry.isDirectory()) {
          await walkAssets(full, rel);
        } else if (entry.isFile()) {
          const stat = await fsp.stat(full).catch(() => null);
          if (!stat) continue;
          const cat = classifyAsset(rel, entry.name);
          categories[cat].count += 1;
          categories[cat].bytes += stat.size;
          assetsCount += 1;
          assetsBytes += stat.size;
        }
      }
    };

    await walkAssets(this.getAssetsDir());

    const saves = await this.listEstateSaves();
    const savesCount = saves.length;
    const savesBytes = saves.reduce((sum, s) => sum + s.size, 0);

    let configBytes = 0;
    try {
      const cfgEntries = await fsp.readdir(this.getConfigDir(), {
        withFileTypes: true,
      });
      for (const entry of cfgEntries) {
        if (!entry.isFile()) continue;
        const stat = await fsp.stat(path.join(this.getConfigDir(), entry.name)).catch(() => null);
        if (stat) configBytes += stat.size;
      }
    } catch {
      // ignore
    }

    let diskTotalBytes = 0;
    let diskFreeBytes = 0;
    try {
      const st = await fsp.statfs(this.activeDataDir);
      diskTotalBytes = Number(st.bsize) * Number(st.blocks);
      diskFreeBytes = Number(st.bsize) * Number(st.bavail);
    } catch {
      // statfs fallback if unsupported on an older OS
    }

    const diskUsedBytes = Math.max(0, diskTotalBytes - diskFreeBytes);

    return {
      dataDir: this.activeDataDir,
      defaultDataDir: this.defaultDataDir,
      diskTotalBytes,
      diskFreeBytes,
      diskUsedBytes,
      assetsCount,
      assetsBytes,
      savesCount,
      savesBytes,
      configBytes,
      totalGameBytes: assetsBytes + savesBytes + configBytes,
      categories,
    };
  }
}

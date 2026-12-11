import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { DesktopAutoUpdateState } from '../src/desktop/types.ts';
import {
  compareSemverVersions,
  GITHUB_RELEASES_API_LATEST,
  GITHUB_RELEASES_API_LIST,
  isTrustedGitHubReleaseUrl,
  parseGitHubReleaseToDesktopInfo,
  type GitHubReleaseRaw,
} from '../src/desktop/releaseInfo.ts';

type StateListener = (state: DesktopAutoUpdateState) => void;

export class DesktopAutoUpdater {
  private readonly currentVersion: string;
  private readonly tempUpdatesDir: string;
  private readonly onQuitForInstall: () => void;
  private readonly listeners = new Set<StateListener>();
  private state: DesktopAutoUpdateState;
  private activePromise: Promise<DesktopAutoUpdateState> | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private startupTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(options: {
    currentVersion: string;
    tempRootDir: string;
    onQuitForInstall: () => void;
  }) {
    this.currentVersion = options.currentVersion;
    this.tempUpdatesDir = path.join(options.tempRootDir, 'feodalebi-updates');
    this.onQuitForInstall = options.onQuitForInstall;
    this.state = {
      status: 'idle',
      currentVersion: this.currentVersion,
      latestVersion: null,
      downloadPercent: 0,
      downloadedBytes: 0,
      totalBytes: 0,
      installerPath: null,
      releaseUrl: null,
      error: null,
      checkedAt: null,
    };
  }

  public getState(): DesktopAutoUpdateState {
    return { ...this.state };
  }

  public subscribe(listener: StateListener): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private updateState(partial: Partial<DesktopAutoUpdateState>): DesktopAutoUpdateState {
    this.state = { ...this.state, ...partial };
    const snap = this.getState();
    for (const listener of this.listeners) {
      try {
        listener(snap);
      } catch {
        // Ignore renderer channel errors when window is closing
      }
    }
    return snap;
  }

  /**
   * Removes previously downloaded temporary installer .exe files after an upgrade succeeds.
   */
  public cleanupStaleInstallers(): void {
    try {
      if (!fs.existsSync(this.tempUpdatesDir)) return;
      const entries = fs.readdirSync(this.tempUpdatesDir, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isFile()) continue;
        const full = path.join(this.tempUpdatesDir, entry.name);
        if (entry.name.endsWith('.part') || entry.name.endsWith('.exe')) {
          try {
            fs.rmSync(full, { force: true });
          } catch {
            // File may still be locked by OS; skip cleanly
          }
        }
      }
    } catch {
      // Non-fatal cleanup error
    }
  }

  /**
   * Starts automatic background checks (shortly after boot and every 2 hours).
   */
  public startAutoChecks(isPackaged: boolean): void {
    this.cleanupStaleInstallers();
    if (!isPackaged) return;

    this.startupTimer = setTimeout(() => {
      void this.checkAndDownloadUpdate();
    }, 12_000);

    this.pollTimer = setInterval(() => {
      void this.checkAndDownloadUpdate();
    }, 2 * 60 * 60 * 1000);
  }

  public stopAutoChecks(): void {
    if (this.startupTimer) {
      clearTimeout(this.startupTimer);
      this.startupTimer = null;
    }
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  private async fetchLatestReleaseFromGitHub() {
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'User-Agent': `feodalebi-desktop/${this.currentVersion}`,
    };

    try {
      const latestRes = await fetch(GITHUB_RELEASES_API_LATEST, {
        headers,
        signal: AbortSignal.timeout(10_000),
      });
      if (latestRes.ok) {
        const parsed = parseGitHubReleaseToDesktopInfo(
          (await latestRes.json()) as GitHubReleaseRaw,
        );
        if (parsed.available) return parsed;
      }
    } catch {
      // Fallback to list endpoint below
    }

    const listRes = await fetch(GITHUB_RELEASES_API_LIST, {
      headers,
      signal: AbortSignal.timeout(10_000),
    });
    if (listRes.ok) {
      const list = (await listRes.json()) as GitHubReleaseRaw[];
      if (Array.isArray(list)) {
        for (const item of list) {
          const parsed = parseGitHubReleaseToDesktopInfo(item);
          if (parsed.available) return parsed;
        }
      }
    }

    return parseGitHubReleaseToDesktopInfo(null);
  }

  public async checkAndDownloadUpdate(): Promise<DesktopAutoUpdateState> {
    if (this.activePromise) {
      return this.activePromise;
    }
    if (this.state.status === 'downloaded' || this.state.status === 'installing') {
      return this.getState();
    }

    const run = async (): Promise<DesktopAutoUpdateState> => {
      this.updateState({
        status: 'checking',
        error: null,
        checkedAt: Date.now(),
      });

      try {
        const release = await this.fetchLatestReleaseFromGitHub();
        if (!release.available || !release.version) {
          return this.updateState({
            status: 'up-to-date',
            latestVersion: this.currentVersion,
            releaseUrl: release.releasesPageUrl,
            checkedAt: Date.now(),
          });
        }

        const isNewer =
          compareSemverVersions(release.version, this.currentVersion) > 0;
        if (!isNewer) {
          return this.updateState({
            status: 'up-to-date',
            latestVersion: release.version,
            releaseUrl: release.releasesPageUrl,
            checkedAt: Date.now(),
          });
        }

        // Automatic in-app .exe installer download is supported on Windows
        if (
          process.platform !== 'win32' ||
          !release.windowsInstallerUrl ||
          !isTrustedGitHubReleaseUrl(release.windowsInstallerUrl)
        ) {
          return this.updateState({
            status: 'up-to-date',
            latestVersion: release.version,
            releaseUrl: release.releasesPageUrl,
            checkedAt: Date.now(),
          });
        }

        fs.mkdirSync(this.tempUpdatesDir, { recursive: true });
        const safeVersion = release.version.replace(/[^0-9A-Za-z.-]/g, '_');
        const finalInstallerPath = path.join(
          this.tempUpdatesDir,
          `feodalebi-update-${safeVersion}.exe`,
        );
        const tempPartPath = `${finalInstallerPath}.part`;

        // If already downloaded cleanly on disk, reuse immediately
        if (
          fs.existsSync(finalInstallerPath) &&
          release.windowsInstallerSize &&
          fs.statSync(finalInstallerPath).size === release.windowsInstallerSize
        ) {
          return this.updateState({
            status: 'downloaded',
            latestVersion: release.version,
            downloadPercent: 100,
            downloadedBytes: release.windowsInstallerSize,
            totalBytes: release.windowsInstallerSize,
            installerPath: finalInstallerPath,
            releaseUrl: release.releasesPageUrl,
          });
        }

        this.updateState({
          status: 'downloading',
          latestVersion: release.version,
          downloadPercent: 0,
          downloadedBytes: 0,
          totalBytes: release.windowsInstallerSize ?? 0,
          releaseUrl: release.releasesPageUrl,
          error: null,
        });

        const downloadRes = await fetch(release.windowsInstallerUrl, {
          headers: {
            'User-Agent': `feodalebi-desktop/${this.currentVersion}`,
          },
          redirect: 'follow',
        });

        if (!downloadRes.ok || !downloadRes.body) {
          throw new Error(`ჩამოტვირთვა ვერ მოხერხდა (HTTP ${downloadRes.status})`);
        }
        if (downloadRes.url && !isTrustedGitHubReleaseUrl(downloadRes.url)) {
          throw new Error('განახლების მისამართი არ ემთხვევა ოფიციალურ GitHub-ს.');
        }

        const headerLen = Number(downloadRes.headers.get('content-length') || 0);
        const totalBytes =
          headerLen > 0 ? headerLen : (release.windowsInstallerSize ?? 0);

        const outStream = fs.createWriteStream(tempPartPath);
        const reader = downloadRes.body.getReader();
        let downloadedBytes = 0;
        let lastEmitMs = 0;

        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value && value.byteLength > 0) {
              if (!outStream.write(Buffer.from(value))) {
                await new Promise<void>((resolve) => outStream.once('drain', resolve));
              }
              downloadedBytes += value.byteLength;
              const now = Date.now();
              if (now - lastEmitMs >= 160) {
                lastEmitMs = now;
                const percent =
                  totalBytes > 0
                    ? Math.min(99, Math.round((downloadedBytes / totalBytes) * 100))
                    : 0;
                this.updateState({
                  status: 'downloading',
                  downloadPercent: percent,
                  downloadedBytes,
                  totalBytes,
                });
              }
            }
          }
          await new Promise<void>((resolve, reject) => {
            outStream.on('error', reject);
            outStream.end(() => resolve());
          });
        } catch (streamErr) {
          outStream.destroy();
          try {
            fs.rmSync(tempPartPath, { force: true });
          } catch {
            // ignore
          }
          throw streamErr;
        }

        if (downloadedBytes < 1024 * 100) {
          fs.rmSync(tempPartPath, { force: true });
          throw new Error('ჩამოტვირთული ინსტალერი დაზიანებულია ან არასრულია.');
        }

        fs.renameSync(tempPartPath, finalInstallerPath);

        return this.updateState({
          status: 'downloaded',
          latestVersion: release.version,
          downloadPercent: 100,
          downloadedBytes,
          totalBytes: totalBytes || downloadedBytes,
          installerPath: finalInstallerPath,
          releaseUrl: release.releasesPageUrl,
          error: null,
        });
      } catch (err) {
        return this.updateState({
          status: 'error',
          error:
            err instanceof Error
              ? err.message
              : 'განახლების შემოწმება ვერ მოხერხდა.',
        });
      }
    };

    this.activePromise = run().finally(() => {
      this.activePromise = null;
    });
    return this.activePromise;
  }

  /**
   * Launches the downloaded one-click NSIS installer and quits the current app so it upgrades
   * cleanly and automatically re-opens on the new version.
   */
  public installDownloadedUpdate(): { ok: boolean; error?: string } {
    const target = this.state.installerPath;
    if (!target || !fs.existsSync(target)) {
      return { ok: false, error: 'ჩამოტვირთული განახლების ფაილი ვერ მოიძებნა.' };
    }

    this.updateState({ status: 'installing', error: null });

    try {
      const child = spawn(target, [], {
        detached: true,
        stdio: 'ignore',
        windowsHide: false,
      });
      child.unref();
      setTimeout(() => {
        this.onQuitForInstall();
      }, 350);
      return { ok: true };
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'ინსტალერის გაშვება ვერ მოხერხდა.';
      this.updateState({ status: 'error', error: msg });
      return { ok: false, error: msg };
    }
  }
}

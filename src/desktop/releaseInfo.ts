export const GITHUB_REPO_OWNER = 'abashidze-giorgi';
export const GITHUB_REPO_NAME = 'samefo';
export const GITHUB_RELEASES_API_LATEST = `https://api.github.com/repos/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases/latest`;
export const GITHUB_RELEASES_API_LIST = `https://api.github.com/repos/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases?per_page=5`;
export const GITHUB_RELEASES_PAGE_URL = `https://github.com/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases/latest`;

export interface DesktopReleaseInfo {
  available: boolean;
  version: string | null;
  tagName: string | null;
  publishedAt: string | null;
  releaseNotes: string | null;
  windowsInstallerUrl: string | null;
  windowsInstallerName: string | null;
  windowsInstallerSize: number | null;
  windowsPortableUrl: string | null;
  windowsPortableName: string | null;
  windowsPortableSize: number | null;
  releasesPageUrl: string;
}

export interface GitHubReleaseAssetRaw {
  name?: string;
  browser_download_url?: string;
  size?: number;
}

export interface GitHubReleaseRaw {
  tag_name?: string;
  name?: string;
  draft?: boolean;
  prerelease?: boolean;
  published_at?: string;
  body?: string;
  html_url?: string;
  assets?: GitHubReleaseAssetRaw[];
}

const TRUSTED_DOWNLOAD_PREFIX = `https://github.com/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases/download/`;

/**
 * Validates that a download URL belongs strictly to the official Feodalebi GitHub repository
 * or GitHub's official release asset CDN hosts.
 */
export function isTrustedGitHubReleaseUrl(rawUrl: string | null | undefined): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    if (rawUrl.startsWith(TRUSTED_DOWNLOAD_PREFIX)) return true;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'objects.githubusercontent.com' ||
      host === 'release-assets.githubusercontent.com'
    );
  } catch {
    return false;
  }
}

export function normalizeVersionTag(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim().replace(/^v/i, '');
  const match = trimmed.match(/^(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/);
  return match ? match[1] : null;
}

/**
 * Compares two semver strings (major.minor.patch). Returns >0 if a > b, <0 if a < b, 0 if equal.
 */
export function compareSemverVersions(a: string, b: string): number {
  const cleanA = (normalizeVersionTag(a) ?? '0.0.0').split('-')[0];
  const cleanB = (normalizeVersionTag(b) ?? '0.0.0').split('-')[0];
  const partsA = cleanA.split('.').map((n) => Number.parseInt(n, 10) || 0);
  const partsB = cleanB.split('.').map((n) => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i += 1) {
    const diff = (partsA[i] ?? 0) - (partsB[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

export function parseGitHubReleaseToDesktopInfo(
  release: GitHubReleaseRaw | null | undefined,
): DesktopReleaseInfo {
  const fallback: DesktopReleaseInfo = {
    available: false,
    version: null,
    tagName: null,
    publishedAt: null,
    releaseNotes: null,
    windowsInstallerUrl: null,
    windowsInstallerName: null,
    windowsInstallerSize: null,
    windowsPortableUrl: null,
    windowsPortableName: null,
    windowsPortableSize: null,
    releasesPageUrl: GITHUB_RELEASES_PAGE_URL,
  };

  if (!release || release.draft) {
    return fallback;
  }

  const assets = Array.isArray(release.assets) ? release.assets : [];
  const exeAssets = assets.filter(
    (a) =>
      typeof a?.name === 'string' &&
      a.name.toLowerCase().endsWith('.exe') &&
      isTrustedGitHubReleaseUrl(a.browser_download_url),
  );

  // Prioritize NSIS one-click Setup installer over portable .exe
  const nsisAsset =
    exeAssets.find((a) => {
      const lower = a.name!.toLowerCase();
      return (
        (lower.includes('nsis') || lower.includes('setup') || lower.includes('installer')) &&
        !lower.includes('portable')
      );
    }) ??
    exeAssets.find((a) => !a.name!.toLowerCase().includes('portable')) ??
    null;

  const portableAsset =
    exeAssets.find((a) => a.name!.toLowerCase().includes('portable')) ?? null;

  const primaryAsset = nsisAsset ?? portableAsset;
  const version =
    normalizeVersionTag(release.tag_name) ?? normalizeVersionTag(release.name);

  return {
    available: Boolean(primaryAsset && version),
    version,
    tagName: typeof release.tag_name === 'string' ? release.tag_name : null,
    publishedAt: typeof release.published_at === 'string' ? release.published_at : null,
    releaseNotes:
      typeof release.body === 'string' && release.body.trim().length > 0
        ? release.body.trim().slice(0, 600)
        : null,
    windowsInstallerUrl: primaryAsset?.browser_download_url ?? null,
    windowsInstallerName: primaryAsset?.name ?? null,
    windowsInstallerSize:
      typeof primaryAsset?.size === 'number' && Number.isFinite(primaryAsset.size)
        ? primaryAsset.size
        : null,
    windowsPortableUrl: portableAsset?.browser_download_url ?? null,
    windowsPortableName: portableAsset?.name ?? null,
    windowsPortableSize:
      typeof portableAsset?.size === 'number' && Number.isFinite(portableAsset.size)
        ? portableAsset.size
        : null,
    releasesPageUrl:
      typeof release.html_url === 'string' &&
      release.html_url.startsWith(
        `https://github.com/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/`,
      )
        ? release.html_url
        : GITHUB_RELEASES_PAGE_URL,
  };
}

let cachedClientRelease: { fetchedAt: number; data: DesktopReleaseInfo } | null = null;
const CLIENT_RELEASE_CACHE_TTL_MS = 2 * 60 * 1000;

export async function fetchLatestDesktopRelease(
  forceRefresh = false,
): Promise<DesktopReleaseInfo> {
  const now = Date.now();
  if (
    !forceRefresh &&
    cachedClientRelease &&
    now - cachedClientRelease.fetchedAt < CLIENT_RELEASE_CACHE_TTL_MS
  ) {
    return cachedClientRelease.data;
  }

  try {
    const res = await fetch(
      `/api/desktop-release${forceRefresh ? `?t=${now}` : ''}`,
      {
        cache: 'no-store',
        headers: { Accept: 'application/json' },
      },
    );
    if (res.ok) {
      const data = (await res.json()) as DesktopReleaseInfo;
      if (data && typeof data === 'object' && typeof data.releasesPageUrl === 'string') {
        cachedClientRelease = { fetchedAt: now, data };
        return data;
      }
    }
  } catch {
    // Fall through to safe fallback
  }

  return {
    available: false,
    version: null,
    tagName: null,
    publishedAt: null,
    releaseNotes: null,
    windowsInstallerUrl: null,
    windowsInstallerName: null,
    windowsInstallerSize: null,
    windowsPortableUrl: null,
    windowsPortableName: null,
    windowsPortableSize: null,
    releasesPageUrl: GITHUB_RELEASES_PAGE_URL,
  };
}

/**
 * Triggers a direct browser file download without using window.open().
 */
export function triggerDirectExeDownload(url: string, filename?: string | null): boolean {
  if (!isTrustedGitHubReleaseUrl(url) || typeof document === 'undefined') {
    return false;
  }
  const anchor = document.createElement('a');
  anchor.href = url;
  if (filename) {
    anchor.download = filename;
  }
  anchor.rel = 'noopener noreferrer';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  return true;
}

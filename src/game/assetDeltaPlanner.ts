export type AssetCategory = 'image' | 'audio' | 'video' | 'config' | 'map';

export interface ManifestAssetEntry {
  id: string;
  category: AssetCategory;
  url: string;
  githubPath: string;
  size: number;
  hash: string;
}

export interface StoredFileMeta {
  hash: string;
  size: number;
  cachedAt: number;
  source: 'server' | 'github';
  category: AssetCategory;
  opfsPath?: string;
  storedInOpfs?: boolean;
  storedInCache?: boolean;
}

export interface AssetIntegrityProbe {
  existsInPrimaryStore: boolean;
  existsInCacheStore: boolean;
  needsOpfsOnly: boolean;
}

export interface AssetDeltaPlan {
  toDownload: ManifestAssetEntry[];
  toHealCacheFromOpfs: Array<{ asset: ManifestAssetEntry; prev: StoredFileMeta }>;
  unchangedFiles: Record<string, StoredFileMeta>;
  obsoleteUrls: string[];
  unchangedCount: number;
  unchangedBytes: number;
  deltaTotalFiles: number;
  deltaTotalBytes: number;
  totalFiles: number;
  totalBytes: number;
}

/**
 * Immutable Delta-Only Asset Planner (Law 15).
 * Always compares each remote asset's SHA-256 content hash against locally verified files:
 * - Same hash + verified on disk/OPFS -> skip network download (heal Cache Storage locally if needed).
 * - New URL, changed hash, or missing on disk -> queue in `toDownload`.
 * Never exposes any bypass flag to re-download unchanged assets.
 */
export function computeAssetDeltaPlan(
  assets: ManifestAssetEntry[],
  previousFiles: Record<string, StoredFileMeta>,
  probesByUrl: Record<string, AssetIntegrityProbe>,
): AssetDeltaPlan {
  const toDownload: ManifestAssetEntry[] = [];
  const toHealCacheFromOpfs: Array<{ asset: ManifestAssetEntry; prev: StoredFileMeta }> = [];
  const unchangedFiles: Record<string, StoredFileMeta> = {};

  let unchangedCount = 0;
  let unchangedBytes = 0;
  let totalBytes = 0;

  const activeUrlSet = new Set<string>();

  for (const asset of assets) {
    activeUrlSet.add(asset.url);
    const assetSize = Math.max(0, Number(asset.size || 0));
    totalBytes += assetSize;

    const prev = previousFiles[asset.url];
    const probe = probesByUrl[asset.url] ?? {
      existsInPrimaryStore: false,
      existsInCacheStore: false,
      needsOpfsOnly: false,
    };

    const hashMatches = Boolean(prev && prev.hash && prev.hash === asset.hash);

    if (hashMatches && prev) {
      if (probe.existsInPrimaryStore) {
        if (!probe.needsOpfsOnly && !probe.existsInCacheStore) {
          toHealCacheFromOpfs.push({ asset, prev });
        }
        unchangedFiles[asset.url] = prev;
        unchangedCount += 1;
        unchangedBytes += assetSize;
        continue;
      }

      if (!probe.needsOpfsOnly && probe.existsInCacheStore) {
        unchangedFiles[asset.url] = prev;
        unchangedCount += 1;
        unchangedBytes += assetSize;
        continue;
      }
    }

    toDownload.push(asset);
  }

  const obsoleteUrls: string[] = [];
  for (const prevUrl of Object.keys(previousFiles)) {
    if (!activeUrlSet.has(prevUrl)) {
      obsoleteUrls.push(prevUrl);
    }
  }

  const deltaTotalFiles = toDownload.length;
  const deltaTotalBytes = toDownload.reduce(
    (sum, item) => sum + Math.max(0, Number(item.size || 0)),
    0,
  );

  return {
    toDownload,
    toHealCacheFromOpfs,
    unchangedFiles,
    obsoleteUrls,
    unchangedCount,
    unchangedBytes,
    deltaTotalFiles,
    deltaTotalBytes,
    totalFiles: assets.length,
    totalBytes,
  };
}

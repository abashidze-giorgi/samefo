import { readLocalAssetText, toGitHubRawAssetUrl } from '../../game/assetDownloader.ts';
import type { GlobalRegionId } from '../types.ts';

export interface VillageBlueprintRoad {
  k: 'c' | 'v';
  w: 1 | 2;
  pts: Array<[number, number]>;
}

export interface VillageBlueprintEntry {
  id: string;
  slotW: number;
  slotH: number;
  totalW: number;
  totalH: number;
  hasRiver: boolean;
  riverName: string | null;
  riverSlots: number[];
  /** [vx, vy, width][] */
  riverPolyline: Array<[number, number, number]>;
  roads: VillageBlueprintRoad[];
  gridSize: number;
  terrainRle: string;
}

export interface RegionalVillageBlueprintPack {
  version: number;
  regionId: GlobalRegionId;
  slotW: number;
  slotH: number;
  gridCols: number;
  gridRows: number;
  villageCount: number;
  villages: Record<string, VillageBlueprintEntry>;
}

export interface GeorgiaCountryBlueprint {
  version: number;
  slotWidth: number;
  slotHeight: number;
  gridCols: number;
  gridRows: number;
  villageWidth: number;
  villageHeight: number;
  totals: {
    regions: number;
    municipalities: number;
    adminUnits: number;
    villages: number;
    riverVillages: number;
    totalSectors: number;
    tilesPerSector: number;
    totalTilesAcrossGeorgia: number;
  };
  regions: Array<{
    id: GlobalRegionId;
    name: string;
    styleId: string;
    municipalityCount: number;
    villageCount: number;
    slotCount: number;
    packUrl: string;
    packBytes: number;
    packHash: string;
  }>;
}

let countryBlueprintCache: GeorgiaCountryBlueprint | null = null;
let countryBlueprintPromise: Promise<GeorgiaCountryBlueprint | null> | null = null;

const regionalPackCache = new Map<string, RegionalVillageBlueprintPack>();
const regionalPackPromises = new Map<
  string,
  Promise<RegionalVillageBlueprintPack | null>
>();

async function loadJsonBlueprintHybrid<T>(url: string): Promise<T | null> {
  // 1. Local disk / OPFS / Cache Storage (0ms offline-ready)
  try {
    const localText = await readLocalAssetText(url, 'map');
    if (localText) {
      return JSON.parse(localText) as T;
    }
  } catch {
    // Fall through to network
  }

  // 2. Direct GitHub Raw CDN (primary in production) or same-origin dev endpoint
  const candidates = import.meta.env?.DEV
    ? [url, toGitHubRawAssetUrl(url)]
    : [toGitHubRawAssetUrl(url), url];

  for (const candidate of candidates) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 9000);
      const res = await fetch(candidate, { signal: controller.signal });
      clearTimeout(timer);
      if (res.ok) {
        return (await res.json()) as T;
      }
    } catch {
      // Try next candidate
    }
  }

  return null;
}

export async function loadGeorgiaCountryBlueprint(): Promise<GeorgiaCountryBlueprint | null> {
  if (countryBlueprintCache) return countryBlueprintCache;
  if (countryBlueprintPromise) return countryBlueprintPromise;

  countryBlueprintPromise = loadJsonBlueprintHybrid<GeorgiaCountryBlueprint>(
    '/assets/maps/georgia-country-blueprint.json',
  )
    .then((parsed) => {
      if (parsed && parsed.totals && Array.isArray(parsed.regions)) {
        countryBlueprintCache = parsed;
        return parsed;
      }
      return null;
    })
    .finally(() => {
      countryBlueprintPromise = null;
    });

  return countryBlueprintPromise;
}

export async function loadRegionalVillageBlueprintPack(
  regionId: GlobalRegionId,
): Promise<RegionalVillageBlueprintPack | null> {
  const existing = regionalPackCache.get(regionId);
  if (existing) return existing;

  const inflight = regionalPackPromises.get(regionId);
  if (inflight) return inflight;

  const url = `/assets/maps/villages/${regionId}.json`;
  const promise = loadJsonBlueprintHybrid<RegionalVillageBlueprintPack>(url)
    .then((parsed) => {
      if (parsed && parsed.villages && typeof parsed.villages === 'object') {
        regionalPackCache.set(regionId, parsed);
        return parsed;
      }
      return null;
    })
    .finally(() => {
      regionalPackPromises.delete(regionId);
    });

  regionalPackPromises.set(regionId, promise);
  return promise;
}

export async function loadVillageBlueprint(
  regionId: GlobalRegionId,
  villageId: string,
): Promise<VillageBlueprintEntry | null> {
  const pack = await loadRegionalVillageBlueprintPack(regionId);
  if (!pack) return null;
  return pack.villages[villageId] ?? null;
}

/**
 * Decodes compact RLE terrain string ('p','f','h','m','r','b') into numeric codes:
 * 0 = plain, 1 = forest, 2 = hill, 3 = mountain, 4 = river, 5 = riverbank.
 */
export function decodeRleTerrainGrid(rle: string, totalCells: number): Uint8Array {
  const out = new Uint8Array(totalCells);
  let pos = 0;
  let i = 0;
  while (i < rle.length && pos < totalCells) {
    const ch = rle[i++];
    let count = 0;
    while (i < rle.length) {
      const code = rle.charCodeAt(i);
      if (code >= 48 && code <= 57) {
        count = count * 10 + (code - 48);
        i++;
      } else {
        break;
      }
    }
    const run = count > 0 ? count : 1;
    const val =
      ch === 'f'
        ? 1
        : ch === 'h'
          ? 2
          : ch === 'm'
            ? 3
            : ch === 'r'
              ? 4
              : ch === 'b'
                ? 5
                : 0;
    const end = Math.min(totalCells, pos + run);
    out.fill(val, pos, end);
    pos = end;
  }
  return out;
}

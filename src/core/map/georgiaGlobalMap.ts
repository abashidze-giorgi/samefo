import type {
  GlobalRegionDef,
  GlobalRegionId,
  GlobalSectorDef,
} from '../types.ts';
import {
  HIERARCHY_REGIONS,
  HIERARCHY_VILLAGES,
  REGION_MAP,
  makeVillagePlotId,
  normalizeGlobalRegionId,
  resolveHierarchyContextForSector,
} from './georgiaHierarchy.ts';

/**
 * Canonical 12-region definitions powered by georgia_admin_hierarchy_9e39f473.json
 */
export const GEORGIA_REGIONS: GlobalRegionDef[] = HIERARCHY_REGIONS.map((r) => ({
  id: r.id,
  name: r.name,
  subtitle: r.subtitle,
  path: r.path,
  labelX: r.labelX,
  labelY: r.labelY,
  fill: r.fill,
  biomeBias: r.biomeBias,
}));

export const GEORGIA_SECTORS: GlobalSectorDef[] = HIERARCHY_VILLAGES.map((v) => ({
  id: v.id,
  regionId: v.regionId,
  name: v.name,
  x: v.x,
  y: v.y,
  defaultSeed: v.defaultSeed,
}));

const DEFAULT_VILLAGE = HIERARCHY_VILLAGES.find((v) => v.municipalityId === 'kobuleti') ?? HIERARCHY_VILLAGES[0];
export const DEFAULT_SECTOR_ID = makeVillagePlotId(DEFAULT_VILLAGE.id, 0);
export const DEFAULT_REGION_ID: GlobalRegionId = DEFAULT_VILLAGE.regionId;

export function getRegionById(regionId: string | undefined): GlobalRegionDef {
  const norm = normalizeGlobalRegionId(regionId);
  const found = REGION_MAP.get(norm);
  if (found) {
    return {
      id: found.id,
      name: found.name,
      subtitle: found.subtitle,
      path: found.path,
      labelX: found.labelX,
      labelY: found.labelY,
      fill: found.fill,
      biomeBias: found.biomeBias,
    };
  }
  return GEORGIA_REGIONS[0];
}

export function getSectorById(sectorId: string | undefined): GlobalSectorDef {
  const ctx = resolveHierarchyContextForSector(sectorId);
  return {
    id: sectorId || makeVillagePlotId(ctx.village.id, ctx.slotIndex),
    regionId: ctx.region.id,
    name: `${ctx.village.name} (#${ctx.slotIndex + 1})`,
    x: ctx.village.x,
    y: ctx.village.y,
    defaultSeed: ctx.village.defaultSeed + ctx.slotIndex * 17,
  };
}

export function getSectorsForRegion(regionId: GlobalRegionId): GlobalSectorDef[] {
  const norm = normalizeGlobalRegionId(regionId);
  return GEORGIA_SECTORS.filter((s) => s.regionId === norm);
}

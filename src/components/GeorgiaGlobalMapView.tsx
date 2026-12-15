import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Castle,
  ChevronRight,
  Compass,
  Crown,
  Dice5,
  Mountain,
  RefreshCw,
  Search,
  ShieldAlert,
  Swords,
  Trees,
  Users,
  Waves,
} from 'lucide-react';
import {
  RESOURCE_IDS,
  type ExpeditionRecord,
  type ExpeditionSupplyBundle,
  type GeorgiaHierarchyVillage,
  type GlobalRegionId,
  type GlobalSectorDef,
  type GlobalSectorRecord,
  type ResourceId,
  type ResourceParam,
  type RoadTier,
  type UnitParam,
  type UserProfileDoc,
  type VillageRegistryDoc,
} from '../core/types.ts';
import { createEmptyResources } from '../core/parameters.ts';
import { getRegionById } from '../core/map/georgiaGlobalMap.ts';
import {
  getContinuousVillageLayout,
  sampleContinuousBiomeTile,
  sampleVillageRiverDistance,
} from '../core/map/continuousWorld.ts';
import {
  decodeRleTerrainGrid,
  loadGeorgiaCountryBlueprint,
  loadVillageBlueprint,
  type VillageBlueprintEntry,
} from '../core/map/mapBlueprintLoader.ts';
import {
  ADMIN_UNIT_MAP,
  buildGlobalMunicipalityRoads,
  GEORGIA_RIVERS,
  HIERARCHY_ADMIN_UNITS,
  HIERARCHY_MUNICIPALITIES,
  HIERARCHY_REGIONS,
  HIERARCHY_VILLAGES,
  makeVillagePlotId,
  MUNICIPALITY_MAP,
  REGION_MAP,
  resolveCascadeSovereignty,
  resolveHierarchyContextForSector,
  VILLAGE_MAP,
  VILLAGE_SLOT_CAPACITY,
} from '../core/map/georgiaHierarchy.ts';

type AtlasLevel = 'region' | 'municipality' | 'unit' | 'village' | 'plots';

interface GeorgiaGlobalMapViewProps {
  currentUid: string;
  userProfile: UserProfileDoc | null;
  mySectorId: string | null;
  activeSectorId: string;
  globalSectors: Record<string, GlobalSectorRecord>;
  villageRegistries: Record<string, VillageRegistryDoc>;
  raidAlert: { sectorId: string; attackerName: string } | null;
  busy: boolean;
  activeExpeditions: ExpeditionRecord[];
  homeUnitCounts: Record<string, number>;
  homeResources: ExpeditionSupplyBundle;
  unitDefinitions: Record<string, UnitParam>;
  resourceDefinitions?: Record<ResourceId, ResourceParam>;
  onRefreshSectors: () => void;
  onOpenIdentityModal: () => void;
  onRandomStart: () => void;
  onUpgradeVillageRoad: (villageId: string, nextTier: RoadTier) => void;
  onClaimSector: (sector: GlobalSectorDef) => void;
  onEnterMySector: (sector: GlobalSectorDef) => void;
  onLaunchRaid: (
    sector: GlobalSectorDef,
    raidForce: { moduleId: string; count: number }[],
    supplies: ExpeditionSupplyBundle,
    enterAfterDispatch: boolean,
  ) => void;
  onViewExpedition: (expedition: ExpeditionRecord) => void;
  onRetreatExpedition: (expeditionId: string) => void;
  onReturnToActiveEstate: () => void;
}

const ROAD_TIER_LABELS: Record<RoadTier, string> = {
  1: 'გრუნტის ვიწრო გზა',
  2: 'ქვაფენილის გზა',
  3: 'სამეფო შარაგზა',
};

const FALLBACK_RESOURCE_LABELS: Record<ResourceId, string> = {
  food: 'საჭმელი',
  wood: 'ხე',
  stone: 'ქვა',
  iron: 'რკინა',
  gold: 'ოქრო',
  coal: 'ნახშირი',
};

const FALLBACK_RESOURCE_COLORS: Record<ResourceId, string> = {
  food: '#86EFAC',
  wood: '#B47B44',
  stone: '#94A3B8',
  iron: '#CBD5E1',
  gold: '#FACC15',
  coal: '#64748B',
};

function buildSectorDefFromSlot(
  village: GeorgiaHierarchyVillage,
  slotIndex: number,
): GlobalSectorDef {
  return {
    id: makeVillagePlotId(village.id, slotIndex),
    regionId: village.regionId,
    name: `${village.name} · ნაკვეთი #${slotIndex + 1}`,
    x: village.x,
    y: village.y,
    defaultSeed: village.defaultSeed + slotIndex * 17,
  };
}

function drawMosaicFromBlueprint(
  ctx: CanvasRenderingContext2D,
  size: number,
  bp: VillageBlueprintEntry,
) {
  const gSize = bp.gridSize || 160;
  const cells = decodeRleTerrainGrid(bp.terrainRle, gSize * gSize);
  const img = ctx.createImageData(size, size);
  const data = img.data;

  for (let py = 0; py < size; py++) {
    const gy = Math.min(gSize - 1, Math.floor((py / size) * gSize));
    const rowOff = gy * gSize;
    for (let px = 0; px < size; px++) {
      const gx = Math.min(gSize - 1, Math.floor((px / size) * gSize));
      const code = cells[rowOff + gx] ?? 0;
      const idx = (py * size + px) * 4;
      const fine = (((px * 73856093) ^ (py * 19349663)) >>> 0) % 7 - 3;

      let r = 58 + fine;
      let g = 89 + fine;
      let b = 46 + fine;

      if (code === 4) {
        r = 36 + Math.round(fine * 0.5);
        g = 104 + Math.round(fine * 0.5);
        b = 148 + Math.round(fine * 0.5);
      } else if (code === 5) {
        r = 76;
        g = 94;
        b = 62;
      } else if (code === 1) {
        r = 34 + fine;
        g = 62 + fine;
        b = 31 + fine;
      } else if (code === 2) {
        r = 81 + fine;
        g = 104 + fine;
        b = 53 + fine;
      } else if (code === 3) {
        r = 109 + fine;
        g = 100 + fine;
        b = 88 + fine;
      }

      data[idx] = Math.max(0, Math.min(255, r));
      data[idx + 1] = Math.max(0, Math.min(255, g));
      data[idx + 2] = Math.max(0, Math.min(255, b));
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const toPxX = (vx: number) => (vx / bp.totalW) * size;
  const toPxY = (vy: number) => (vy / bp.totalH) * size;

  if (bp.hasRiver && bp.riverPolyline.length >= 2) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let i = 0; i < bp.riverPolyline.length - 1; i++) {
      const [x0, y0, w0] = bp.riverPolyline[i];
      const [x1, y1, w1] = bp.riverPolyline[i + 1];
      ctx.strokeStyle = 'rgba(72, 152, 198, 0.35)';
      ctx.lineWidth = Math.max(1.2, (((w0 + w1) * 0.5) / bp.totalW) * size * 0.7);
      ctx.beginPath();
      ctx.moveTo(toPxX(x0), toPxY(y0));
      ctx.lineTo(toPxX(x1), toPxY(y1));
      ctx.stroke();
    }
    ctx.restore();
  }

  const sortedRoads = [...bp.roads].sort((a, b) => a.w - b.w);
  for (const road of sortedRoads) {
    if (road.pts.length < 2) continue;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = road.k === 'c' ? '#5A4D38' : '#57432E';
    ctx.lineWidth = road.w === 2 ? 4.2 : 2.5;
    ctx.beginPath();
    ctx.moveTo(toPxX(road.pts[0][0]), toPxY(road.pts[0][1]));
    for (let i = 1; i < road.pts.length; i++) {
      ctx.lineTo(toPxX(road.pts[i][0]), toPxY(road.pts[i][1]));
    }
    ctx.stroke();
    ctx.strokeStyle = road.k === 'c' ? '#D6C49E' : '#AA8964';
    ctx.lineWidth = road.w === 2 ? 2.4 : 1.3;
    ctx.stroke();
    ctx.restore();
  }
}

const VillageMosaicCanvas: React.FC<{ village: GeorgiaHierarchyVillage }> = ({
  village,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const size = 500;
    if (canvas.width !== size || canvas.height !== size) {
      canvas.width = size;
      canvas.height = size;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let cancelled = false;

    const drawProceduralFallback = () => {
      const layout = getContinuousVillageLayout(village.id, 256, 256);
      const region = getRegionById(village.regionId);
      const bias = region.biomeBias;
      const img = ctx.createImageData(size, size);
      const data = img.data;
      const scaleX = layout.totalW / size;
      const scaleY = layout.totalH / size;

      for (let py = 0; py < size; py++) {
        const vy = (py + 0.5) * scaleY;
        for (let px = 0; px < size; px++) {
          const vx = (px + 0.5) * scaleX;
          const idx = (py * size + px) * 4;

          let r = 56;
          let g = 86;
          let b = 45;

          const rHit = layout.hasRiver
            ? sampleVillageRiverDistance(layout, vx, vy)
            : null;
          if (rHit && rHit.dist <= rHit.halfWidth) {
            const depth = Math.max(0, 1 - rHit.dist / Math.max(0.5, rHit.halfWidth));
            r = Math.round(62 - depth * 34);
            g = Math.round(134 - depth * 42);
            b = Math.round(176 - depth * 36);
          } else if (rHit && rHit.dist <= rHit.halfWidth + 1.4) {
            r = 76;
            g = 94;
            b = 62;
          } else {
            const macro = sampleContinuousBiomeTile(vx, vy, village.defaultSeed, {
              forestBias: bias.forestBias,
              hillBias: bias.hillBias,
            });
            const fine = (((px * 73856093) ^ (py * 19349663)) >>> 0) % 7 - 3;
            if (macro === 'forest') {
              r = 34 + fine;
              g = 62 + fine;
              b = 31 + fine;
            } else if (macro === 'hill') {
              r = 81 + fine;
              g = 104 + fine;
              b = 53 + fine;
            } else if (macro === 'mountain') {
              r = 109 + fine;
              g = 100 + fine;
              b = 88 + fine;
            } else {
              r = 58 + fine;
              g = 89 + fine;
              b = 46 + fine;
            }
          }

          data[idx] = Math.max(0, Math.min(255, r));
          data[idx + 1] = Math.max(0, Math.min(255, g));
          data[idx + 2] = Math.max(0, Math.min(255, b));
          data[idx + 3] = 255;
        }
      }
      ctx.putImageData(img, 0, 0);

      const toPxX = (vx: number) => (vx / layout.totalW) * size;
      const toPxY = (vy: number) => (vy / layout.totalH) * size;

      const sortedRoads = [...layout.roads].sort((a, b) => a.width - b.width);
      for (const road of sortedRoads) {
        if (road.points.length < 2) continue;
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.strokeStyle = road.kind === 'central' ? '#5A4D38' : '#57432E';
        ctx.lineWidth = road.width === 2 ? 4.2 : 2.5;
        ctx.beginPath();
        ctx.moveTo(toPxX(road.points[0].vx), toPxY(road.points[0].vy));
        for (let i = 1; i < road.points.length; i++) {
          ctx.lineTo(toPxX(road.points[i].vx), toPxY(road.points[i].vy));
        }
        ctx.stroke();

        ctx.strokeStyle = road.kind === 'central' ? '#D6C49E' : '#AA8964';
        ctx.lineWidth = road.width === 2 ? 2.4 : 1.3;
        ctx.stroke();
        ctx.restore();

        if (layout.hasRiver) {
          for (let i = 0; i < road.points.length - 1; i++) {
            const a = road.points[i];
            const b = road.points[i + 1];
            const dist = Math.hypot(b.vx - a.vx, b.vy - a.vy);
            const steps = Math.max(1, Math.ceil(dist * 0.25));
            let inWater = false;
            let bx0 = 0;
            let by0 = 0;
            for (let k = 0; k <= steps; k++) {
              const t = k / steps;
              const vx = a.vx + (b.vx - a.vx) * t;
              const vy = a.vy + (b.vy - a.vy) * t;
              const hit = sampleVillageRiverDistance(layout, vx, vy);
              const wet = Boolean(hit && hit.dist <= hit.halfWidth + 2.2);
              if (wet && !inWater) {
                inWater = true;
                bx0 = vx;
                by0 = vy;
              } else if (!wet && inWater) {
                inWater = false;
                ctx.save();
                ctx.lineCap = 'butt';
                ctx.strokeStyle = '#3D240F';
                ctx.lineWidth = road.width === 2 ? 5.2 : 3.4;
                ctx.beginPath();
                ctx.moveTo(toPxX(bx0), toPxY(by0));
                ctx.lineTo(toPxX(vx), toPxY(vy));
                ctx.stroke();
                ctx.strokeStyle = '#9C6635';
                ctx.lineWidth = road.width === 2 ? 3.2 : 1.9;
                ctx.stroke();
                ctx.restore();
              }
            }
          }
        }
      }
    };

    void loadVillageBlueprint(village.regionId, village.id).then((bp) => {
      if (cancelled) return;
      if (bp) {
        drawMosaicFromBlueprint(ctx, size, bp);
      } else {
        drawProceduralFallback();
      }
    });

    return () => {
      cancelled = true;
    };
  }, [village]);

  return (
    <canvas
      ref={canvasRef}
      className="w-full h-full block"
      aria-label={`${village.name} — სოფლის 10x10 უწყვეტი რუკა (2560×2560)`}
    />
  );
};

export const GeorgiaGlobalMapView: React.FC<GeorgiaGlobalMapViewProps> = ({
  currentUid,
  userProfile,
  mySectorId,
  activeSectorId,
  globalSectors,
  villageRegistries,
  raidAlert,
  busy,
  activeExpeditions,
  homeUnitCounts,
  homeResources,
  unitDefinitions,
  resourceDefinitions,
  onRefreshSectors,
  onOpenIdentityModal,
  onRandomStart,
  onUpgradeVillageRoad,
  onClaimSector,
  onEnterMySector,
  onLaunchRaid,
  onViewExpedition,
  onRetreatExpedition,
  onReturnToActiveEstate,
}) => {
  const initialCtx = resolveHierarchyContextForSector(mySectorId || activeSectorId);

  const [level, setLevel] = useState<AtlasLevel>(mySectorId ? 'plots' : 'region');
  const [selectedRegionId, setSelectedRegionId] = useState<GlobalRegionId>(
    initialCtx.region.id,
  );
  const [selectedMunicipalityId, setSelectedMunicipalityId] = useState<string>(
    initialCtx.municipality.id,
  );
  const [selectedUnitId, setSelectedUnitId] = useState<string>(
    initialCtx.adminUnit.id,
  );
  const [selectedVillageId, setSelectedVillageId] = useState<string>(
    initialCtx.village.id,
  );
  const [selectedSlotIndex, setSelectedSlotIndex] = useState<number>(
    initialCtx.slotIndex,
  );
  const [searchTerm, setSearchTerm] = useState('');
  const [draftUnits, setDraftUnits] = useState<Record<string, number>>({});
  const [draftSupplies, setDraftSupplies] = useState<ExpeditionSupplyBundle>(() =>
    createEmptyResources(),
  );

  useEffect(() => {
    void loadGeorgiaCountryBlueprint();
  }, []);

  const availableUnitEntries = useMemo(() => {
    const entries = Object.entries(homeUnitCounts)
      .filter(([modId, count]) => count > 0 && Boolean(unitDefinitions[modId]))
      .map(([modId, count]) => ({
        moduleId: modId,
        available: Math.max(0, Math.floor(count)),
        def: unitDefinitions[modId],
      }));
    entries.sort((a, b) => {
      const aWorker = a.moduleId === 'worker' || a.def.branch === 'civilian' ? 1 : 0;
      const bWorker = b.moduleId === 'worker' || b.def.branch === 'civilian' ? 1 : 0;
      if (aWorker !== bWorker) return aWorker - bWorker;
      return a.def.name.localeCompare(b.def.name, 'ka');
    });
    return entries;
  }, [homeUnitCounts, unitDefinitions]);

  const clampedDraftUnits = useMemo(() => {
    const out: Record<string, number> = {};
    for (const entry of availableUnitEntries) {
      const raw = Math.max(0, Math.floor(draftUnits[entry.moduleId] ?? 0));
      const clamped = Math.min(entry.available, raw);
      if (clamped > 0) out[entry.moduleId] = clamped;
    }
    return out;
  }, [availableUnitEntries, draftUnits]);

  const clampedDraftSupplies = useMemo<ExpeditionSupplyBundle>(() => {
    const next = createEmptyResources();
    for (const rId of RESOURCE_IDS) {
      const avail = Math.max(0, Math.floor(homeResources[rId] ?? 0));
      const wanted = Math.max(0, Math.floor(draftSupplies[rId] ?? 0));
      next[rId] = Math.min(avail, wanted);
    }
    return next;
  }, [homeResources, draftSupplies]);

  const selectedRaidForce = useMemo(
    () =>
      Object.entries(clampedDraftUnits)
        .filter(([, count]) => count > 0)
        .map(([moduleId, count]) => ({ moduleId, count })),
    [clampedDraftUnits],
  );

  const totalSelectedUnits = useMemo(
    () => selectedRaidForce.reduce((sum, item) => sum + item.count, 0),
    [selectedRaidForce],
  );

  const totalHomeUnits = useMemo(
    () => availableUnitEntries.reduce((sum, entry) => sum + entry.available, 0),
    [availableUnitEntries],
  );

  const selectedRegion = REGION_MAP.get(selectedRegionId) ?? HIERARCHY_REGIONS[0];
  const selectedMunicipality =
    MUNICIPALITY_MAP.get(selectedMunicipalityId) ?? HIERARCHY_MUNICIPALITIES[0];
  const selectedUnit = ADMIN_UNIT_MAP.get(selectedUnitId) ?? HIERARCHY_ADMIN_UNITS[0];
  const selectedVillage = VILLAGE_MAP.get(selectedVillageId) ?? HIERARCHY_VILLAGES[0];
  const selectedVillageRegistry = villageRegistries[selectedVillage.id];

  const selectedSectorDef = buildSectorDefFromSlot(selectedVillage, selectedSlotIndex);
  const selectedSlotEntry =
    selectedVillageRegistry?.slots?.[String(selectedSlotIndex)] ?? null;
  const selectedSectorRecord = globalSectors[selectedSectorDef.id];

  const isSelectedMine =
    selectedSectorDef.id === mySectorId ||
    selectedSlotEntry?.ownerUid === currentUid ||
    selectedSectorRecord?.ownerUid === currentUid;

  const isSelectedOccupiedByOther = Boolean(
    (selectedSlotEntry?.ownerUid && selectedSlotEntry.ownerUid !== currentUid) ||
      (selectedSectorRecord?.ownerUid && selectedSectorRecord.ownerUid !== currentUid),
  );

  const myParsedPlot = resolveHierarchyContextForSector(mySectorId);
  const villageOccupiedCount = selectedVillageRegistry?.occupiedCount ?? 0;
  const isVillageFull = villageOccupiedCount >= VILLAGE_SLOT_CAPACITY;
  const villageRoadTier: RoadTier = selectedVillageRegistry?.roadTier ?? 1;

  // Determine if current player controls or belongs to the village's sovereign entity for global road upgrade
  const villageSovereignty = useMemo(
    () =>
      resolveCascadeSovereignty(
        selectedVillage.name,
        [selectedVillage.id],
        villageRegistries,
        false,
      ),
    [selectedVillage, villageRegistries],
  );
  const canUpgradeVillageRoad =
    isSelectedMine ||
    villageSovereignty.ownerUid === currentUid ||
    (Boolean(userProfile?.allianceId) &&
      villageSovereignty.allianceId === userProfile?.allianceId);

  const globalRoadEdges = useMemo(() => {
    const overrides: Record<string, RoadTier> = {};
    for (const m of HIERARCHY_MUNICIPALITIES) {
      let maxTier: RoadTier = 1;
      for (const vId of m.villageIds) {
        const t = villageRegistries[vId]?.roadTier ?? 1;
        if (t > maxTier) maxTier = t;
      }
      if (maxTier > 1) {
        overrides[m.id] = maxTier;
      }
    }
    const base = buildGlobalMunicipalityRoads();
    return base.map((edge) => {
      const t1 = overrides[edge.fromId] ?? 1;
      const t2 = overrides[edge.toId] ?? 1;
      const best = Math.max(edge.tier, t1, t2) as RoadTier;
      return { ...edge, tier: best };
    });
  }, [villageRegistries]);

  const stats = useMemo(() => {
    let occupiedPlots = 0;
    let activeVillages = 0;
    for (const vReg of Object.values(villageRegistries)) {
      if (vReg.occupiedCount > 0) {
        activeVillages++;
        occupiedPlots += vReg.occupiedCount;
      }
    }
    return {
      regions: HIERARCHY_REGIONS.length,
      municipalities: HIERARCHY_MUNICIPALITIES.length,
      villages: HIERARCHY_VILLAGES.length,
      totalSlots: HIERARCHY_VILLAGES.length * VILLAGE_SLOT_CAPACITY,
      occupiedPlots,
      activeVillages,
    };
  }, [villageRegistries]);

  const searchResults = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (q.length < 2) return null;
    const regions = HIERARCHY_REGIONS.filter((r) =>
      r.name.toLowerCase().includes(q),
    ).slice(0, 6);
    const municipalities = HIERARCHY_MUNICIPALITIES.filter((m) =>
      m.name.toLowerCase().includes(q),
    ).slice(0, 8);
    const villages = HIERARCHY_VILLAGES.filter(
      (v) =>
        v.name.toLowerCase().includes(q) ||
        v.unitName.toLowerCase().includes(q),
    ).slice(0, 20);
    return { regions, municipalities, villages };
  }, [searchTerm]);

  const handleSelectRegion = (regionId: GlobalRegionId) => {
    const r = REGION_MAP.get(regionId);
    if (!r) return;
    setSelectedRegionId(regionId);
    setLevel('municipality');
    const firstMuni = r.municipalityIds[0];
    if (firstMuni) {
      setSelectedMunicipalityId(firstMuni);
      const m = MUNICIPALITY_MAP.get(firstMuni);
      if (m?.adminUnitIds[0]) {
        setSelectedUnitId(m.adminUnitIds[0]);
        const u = ADMIN_UNIT_MAP.get(m.adminUnitIds[0]);
        if (u?.villageIds[0]) setSelectedVillageId(u.villageIds[0]);
      }
    }
  };

  const handleSelectMunicipality = (muniId: string) => {
    const m = MUNICIPALITY_MAP.get(muniId);
    if (!m) return;
    setSelectedRegionId(m.regionId);
    setSelectedMunicipalityId(m.id);
    setLevel('unit');
    if (m.adminUnitIds[0]) {
      setSelectedUnitId(m.adminUnitIds[0]);
      const u = ADMIN_UNIT_MAP.get(m.adminUnitIds[0]);
      if (u?.villageIds[0]) setSelectedVillageId(u.villageIds[0]);
    }
  };

  const handleSelectUnit = (unitId: string) => {
    const u = ADMIN_UNIT_MAP.get(unitId);
    if (!u) return;
    setSelectedRegionId(u.regionId);
    setSelectedMunicipalityId(u.municipalityId);
    setSelectedUnitId(u.id);
    setLevel('village');
    if (u.villageIds[0]) setSelectedVillageId(u.villageIds[0]);
  };

  const handleSelectVillage = (villageId: string, openPlots = true) => {
    const v = VILLAGE_MAP.get(villageId);
    if (!v) return;
    setSelectedRegionId(v.regionId);
    setSelectedMunicipalityId(v.municipalityId);
    setSelectedUnitId(v.unitId);
    setSelectedVillageId(v.id);
    const reg = villageRegistries[v.id];
    if (mySectorId && myParsedPlot.village.id === v.id) {
      setSelectedSlotIndex(myParsedPlot.slotIndex);
    } else {
      let firstFree = 0;
      for (let i = 0; i < VILLAGE_SLOT_CAPACITY; i++) {
        if (!reg?.slots?.[String(i)]) {
          firstFree = i;
          break;
        }
      }
      setSelectedSlotIndex(firstFree);
    }
    if (openPlots) setLevel('plots');
  };

  const municipalitiesInRegion = useMemo(
    () =>
      selectedRegion.municipalityIds
        .map((id) => MUNICIPALITY_MAP.get(id))
        .filter((x): x is NonNullable<typeof x> => Boolean(x)),
    [selectedRegion],
  );

  const unitsInMunicipality = useMemo(
    () =>
      selectedMunicipality.adminUnitIds
        .map((id) => ADMIN_UNIT_MAP.get(id))
        .filter((x): x is NonNullable<typeof x> => Boolean(x)),
    [selectedMunicipality],
  );

  const villagesInUnit = useMemo(
    () =>
      selectedUnit.villageIds
        .map((id) => VILLAGE_MAP.get(id))
        .filter((x): x is NonNullable<typeof x> => Boolean(x)),
    [selectedUnit],
  );

  const regionSovereignty = resolveCascadeSovereignty(
    selectedRegion.name,
    selectedRegion.villageIds,
    villageRegistries,
    true,
  );
  const muniSovereignty = resolveCascadeSovereignty(
    selectedMunicipality.name,
    selectedMunicipality.villageIds,
    villageRegistries,
    true,
  );
  const unitSovereignty = resolveCascadeSovereignty(
    selectedUnit.name,
    selectedUnit.villageIds,
    villageRegistries,
    true,
  );

  return (
    <div className="min-h-dvh w-screen flex flex-col bg-[#161310] text-[#F2E9D8] overflow-y-auto lg:h-dvh lg:overflow-hidden">
      {/* Top Atlas Bar */}
      <header className="w-full bg-[#24201B] border-b border-[#DAC8A8]/20 px-3 sm:px-5 py-2 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 sm:gap-3">
          <button
            type="button"
            onClick={onReturnToActiveEstate}
            className="min-h-[40px] px-2.5 py-1.5 rounded bg-[#2E2923] hover:bg-[#3A342C] border border-[#DAC8A8]/20 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-[#C89B3C]" />
            <span>ლოკალურ რუკაზე</span>
          </button>

          <div>
            <h1 className="font-display text-sm sm:text-lg font-bold text-[#F2E9D8] leading-tight">
              საქართველოს გლობალური ატლასი
            </h1>
            <p className="text-[11px] text-[#B8AA92] hidden md:block font-numeric tabular-nums">
              {stats.regions} მხარე · {stats.municipalities} მუნიციპალიტეტი · {stats.villages} სოფელი · 100 ნაკვეთი თითოში
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs flex-wrap">
          <button
            type="button"
            onClick={onOpenIdentityModal}
            className="min-h-[40px] px-2.5 py-1.5 rounded bg-[#1B1814] hover:bg-[#2E2923] border border-[#DAC8A8]/25 text-xs font-semibold text-[#F7E7B8] flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Crown className="w-3.5 h-3.5 text-[#C89B3C]" />
            <span>
              {userProfile?.displayName || 'ფეოდალი'} ·{' '}
              {userProfile?.allianceKingdomName || userProfile?.kingdomName || 'სამეფო'}
            </span>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={onRandomStart}
            className="min-h-[40px] px-3 py-1.5 rounded bg-[#4D7C0F] hover:bg-[#5E9415] text-[#F7FEE7] font-bold text-xs flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            <Dice5 className="w-4 h-4" />
            <span>შემთხვევითი დაწყება</span>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={onRefreshSectors}
            title="სოფლების სტატუსის განახლება"
            className="min-h-[40px] px-2.5 py-1.5 rounded bg-[#1B1814] hover:bg-[#2E2923] border border-[#DAC8A8]/20 text-xs text-[#E5D3A6] flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">განახლება</span>
          </button>
        </div>
      </header>

      {/* Breadcrumb Bar (5 Levels) */}
      <nav
        aria-label="რუკის დონეები"
        className="bg-[#1B1814] border-b border-[#DAC8A8]/15 px-3 sm:px-5 py-1.5 flex items-center gap-1 text-xs overflow-x-auto shrink-0"
      >
        <button
          type="button"
          onClick={() => setLevel('region')}
          className={`px-2 py-1 rounded whitespace-nowrap cursor-pointer ${
            level === 'region'
              ? 'bg-[#C89B3C] text-[#1A1612] font-bold'
              : 'text-[#CFC3AB] hover:text-[#F2E9D8]'
          }`}
        >
          საქართველო (12 მხარე)
        </button>

        {level !== 'region' && (
          <>
            <ChevronRight className="w-3.5 h-3.5 text-[#9C8F78] shrink-0" />
            <button
              type="button"
              onClick={() => setLevel('municipality')}
              className={`px-2 py-1 rounded whitespace-nowrap cursor-pointer ${
                level === 'municipality'
                  ? 'bg-[#C89B3C] text-[#1A1612] font-bold'
                  : 'text-[#CFC3AB] hover:text-[#F2E9D8]'
              }`}
            >
              {regionSovereignty.displayName}
              {regionSovereignty.isMasked ? ` (${selectedRegion.name})` : ''}
            </button>
          </>
        )}

        {(level === 'unit' || level === 'village' || level === 'plots') && (
          <>
            <ChevronRight className="w-3.5 h-3.5 text-[#9C8F78] shrink-0" />
            <button
              type="button"
              onClick={() => setLevel('unit')}
              className={`px-2 py-1 rounded whitespace-nowrap cursor-pointer ${
                level === 'unit'
                  ? 'bg-[#C89B3C] text-[#1A1612] font-bold'
                  : 'text-[#CFC3AB] hover:text-[#F2E9D8]'
              }`}
            >
              {muniSovereignty.displayName}
              {muniSovereignty.isMasked ? ` (${selectedMunicipality.name})` : ''}
            </button>
          </>
        )}

        {(level === 'village' || level === 'plots') && (
          <>
            <ChevronRight className="w-3.5 h-3.5 text-[#9C8F78] shrink-0" />
            <button
              type="button"
              onClick={() => setLevel('village')}
              className={`px-2 py-1 rounded whitespace-nowrap cursor-pointer ${
                level === 'village'
                  ? 'bg-[#C89B3C] text-[#1A1612] font-bold'
                  : 'text-[#CFC3AB] hover:text-[#F2E9D8]'
              }`}
            >
              {unitSovereignty.displayName}
              {unitSovereignty.isMasked ? ` (${selectedUnit.name})` : ''}
            </button>
          </>
        )}

        {level === 'plots' && (
          <>
            <ChevronRight className="w-3.5 h-3.5 text-[#9C8F78] shrink-0" />
            <span className="px-2 py-1 rounded bg-[#2E2923] border border-[#C89B3C]/50 text-[#F7E7B8] font-bold whitespace-nowrap">
              {villageSovereignty.displayName}
              {villageSovereignty.isMasked ? ` (${selectedVillage.name})` : ''} ·{' '}
              <span className="font-numeric tabular-nums">
                {villageOccupiedCount}/100
              </span>
            </span>
          </>
        )}
      </nav>

      {/* Incoming Raid Banner */}
      {raidAlert && (
        <div className="bg-[#5C1A1B] border-b border-[#EF4444]/60 px-4 py-2 flex items-center justify-between gap-3 text-xs shrink-0">
          <div className="flex items-center gap-2 font-semibold text-[#FEE2E2]">
            <ShieldAlert className="w-4 h-4 text-[#FCA5A5] shrink-0" />
            <span>
              თქვენს სამფლობელოზე თავდასხმაა! თავდამსხმელი: {raidAlert.attackerName}
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              const ctx = resolveHierarchyContextForSector(raidAlert.sectorId);
              onEnterMySector(buildSectorDefFromSlot(ctx.village, ctx.slotIndex));
            }}
            className="px-3 py-1 rounded bg-[#EF4444] hover:bg-[#DC2626] text-white font-semibold whitespace-nowrap cursor-pointer"
          >
            დაცვაზე გადასვლა
          </button>
        </div>
      )}

      {/* Main Split: Interactive Map / 100-Plot Grid + Drilldown Inspector */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-0 lg:overflow-hidden">
        {/* Left Viewport */}
        <div className="flex-1 relative min-h-[300px] bg-[#171A1C] flex flex-col items-center justify-center p-2 sm:p-4 overflow-hidden">
          {level === 'plots' ? (
            /* LEVEL 5: 100-Slot Village Plot Grid (10x10) */
            <div className="w-full h-full max-w-[960px] flex flex-col bg-[#1E1B16] border border-[#C89B3C]/35 rounded-lg p-3 sm:p-4 overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#DAC8A8]/15">
                <div>
                  <div className="text-[11px] text-[#B8AA92]">
                    {selectedRegion.name} · {selectedMunicipality.name} · {selectedUnit.name}
                  </div>
                  <h2 className="font-display text-base sm:text-lg font-bold text-[#F7E7B8] flex items-center gap-2">
                    <span>{villageSovereignty.displayName}</span>
                    {villageSovereignty.isMasked && (
                      <span className="text-xs font-normal text-[#B8AA92]">
                        ({selectedVillage.name})
                      </span>
                    )}
                  </h2>
                </div>

                <div className="flex items-center gap-3 text-xs">
                  {selectedVillage.hasMajorRiver && (
                    <span className="text-[#7DD3FC] flex items-center gap-1 font-semibold">
                      <Waves className="w-3.5 h-3.5" />
                      {selectedVillage.riverNames.join(', ')}
                    </span>
                  )}
                  <span
                    className={`font-numeric tabular-nums font-bold px-2.5 py-1 rounded border ${
                      isVillageFull
                        ? 'bg-[#5C1A1B] border-[#EF4444] text-[#FECACA]'
                        : 'bg-[#1B1814] border-[#DAC8A8]/25 text-[#E5D3A6]'
                    }`}
                  >
                    {isVillageFull ? 'სავსეა (100/100)' : `${villageOccupiedCount} / 100 სლოტი`}
                  </span>
                </div>
              </div>

              {isVillageFull && (
                <div className="mt-2 px-3 py-1.5 rounded bg-[#5C1A1B]/70 border border-[#EF4444]/40 text-xs text-[#FECACA]">
                  ეს სოფელი სავსეა (100/100) — ახალი მოთამაშე ვერ დაემატება. შეგიძლიათ აირჩიოთ სხვა სოფელი ან შეუტიოთ დაკავებულ ნაკვეთებს.
                </div>
              )}

              {/* Seamless 10x10 Pre-generated Village Terrain Mosaic + Interactive Slot Borders */}
              <div className="mt-3 flex-1 min-h-0 flex flex-col items-center justify-center gap-2">
                <div className="relative aspect-square w-full max-w-[min(60vh,560px)] rounded-lg overflow-hidden border border-[#C89B3C]/45 shadow-2xl bg-[#1A2419]">
                  <VillageMosaicCanvas village={selectedVillage} />

                  <div className="absolute inset-0 grid grid-cols-10 grid-rows-10">
                    {Array.from({ length: VILLAGE_SLOT_CAPACITY }, (_, slotIdx) => {
                      const slot = selectedVillageRegistry?.slots?.[String(slotIdx)];
                      const plotSectorId = makeVillagePlotId(selectedVillage.id, slotIdx);
                      const isMine =
                        plotSectorId === mySectorId || slot?.ownerUid === currentUid;
                      const isOccupied = Boolean(slot?.ownerUid);
                      const isSel = selectedSlotIndex === slotIdx;

                      let overlayClass =
                        'bg-transparent hover:bg-[#F5D36C]/18 border-[#F5D36C]/20 text-[#F2E9D8]';
                      if (isMine) {
                        overlayClass =
                          'bg-[#0C3547]/62 hover:bg-[#10465E]/72 border-[#38BDF8]/80 text-[#E0F2FE]';
                      } else if (isOccupied) {
                        overlayClass =
                          'bg-[#45270C]/62 hover:bg-[#5B3411]/72 border-[#F59E0B]/75 text-[#FDE68A]';
                      }

                      return (
                        <button
                          key={slotIdx}
                          type="button"
                          onClick={() => setSelectedSlotIndex(slotIdx)}
                          title={
                            isMine
                              ? `ნაკვეთი #${slotIdx + 1} · თქვენი სამფლობელო`
                              : isOccupied
                                ? `ნაკვეთი #${slotIdx + 1} · ${slot?.allianceKingdomName || slot?.kingdomName || slot?.ownerName}`
                                : `ნაკვეთი #${slotIdx + 1} · თავისუფალი`
                          }
                          className={`relative border-r border-b flex flex-col items-center justify-center p-0.5 transition-all cursor-pointer select-none ${overlayClass} ${
                            isSel
                              ? 'ring-2 ring-inset ring-[#F5D36C] bg-[#F5D36C]/22 z-10'
                              : ''
                          }`}
                        >
                          <span
                            className="font-numeric tabular-nums text-[9px] sm:text-[10px] font-bold leading-none drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]"
                          >
                            #{slotIdx + 1}
                          </span>
                          {(isMine || isOccupied) && (
                            <span className="text-[8px] sm:text-[9px] font-semibold truncate max-w-full text-center mt-0.5 drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
                              {isMine ? 'თქვენ' : slot?.ownerName?.slice(0, 5)}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Compact mosaic legend */}
                <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[11px] text-[#B8AA92]">
                  <span className="flex items-center gap-1.5">
                    <span className="w-3.5 h-1.5 rounded-sm bg-[#2471A3] inline-block" />
                    მდინარე
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="w-3.5 h-1.5 rounded-sm bg-[#D6C49E] inline-block" />
                    ცენტრალური გზა (2x)
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="w-3.5 h-1 rounded-sm bg-[#AA8964] inline-block" />
                    სოფლის გზა (1x)
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="w-3.5 h-1.5 rounded-sm bg-[#9C6635] inline-block" />
                    ხის ხიდი
                  </span>
                </div>
              </div>
            </div>
          ) : (
            /* LEVELS 1–4: Interactive Georgia SVG Map with Rivers, Bridges, Roads & Sovereignty */
            <div className="w-full h-full max-w-[1080px] flex flex-col items-center justify-center relative">
              <svg
                viewBox="0 0 1000 520"
                className="w-full h-full max-h-[73vh] drop-shadow-2xl select-none"
                role="img"
                aria-label="საქართველოს რუკა — მდინარეები, ხიდები და გზები"
              >
                <defs>
                  <radialGradient id="atlasBg" cx="50%" cy="48%" r="65%">
                    <stop offset="0%" stopColor="#26231D" />
                    <stop offset="100%" stopColor="#141310" />
                  </radialGradient>
                  <linearGradient id="blackSea" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stopColor="#152A36" stopOpacity="0.95" />
                    <stop offset="70%" stopColor="#1B3544" stopOpacity="0.72" />
                    <stop offset="100%" stopColor="#1B3544" stopOpacity="0" />
                  </linearGradient>
                </defs>

                <rect
                  x="10"
                  y="10"
                  width="980"
                  height="500"
                  rx="14"
                  fill="url(#atlasBg)"
                  stroke="#C89B3C"
                  strokeOpacity="0.28"
                  strokeWidth="1.5"
                />

                <path
                  d="M 12 100 Q 110 140 168 188 Q 220 250 225 320 Q 225 400 200 450 L 12 450 Z"
                  fill="url(#blackSea)"
                />
                <text
                  x="78"
                  y="310"
                  fill="#6EA2BE"
                  fillOpacity="0.58"
                  fontSize="14"
                  fontWeight="600"
                  letterSpacing="1.5"
                >
                  შავი ზღვა
                </text>

                {/* 12 Historical Regions */}
                {HIERARCHY_REGIONS.map((region) => {
                  const isSelected = region.id === selectedRegionId;
                  const regSov = resolveCascadeSovereignty(
                    region.name,
                    region.villageIds,
                    villageRegistries,
                    true,
                  );
                  const hasMine = region.id === myParsedPlot.region.id && Boolean(mySectorId);
                  return (
                    <g
                      key={region.id}
                      onClick={() => handleSelectRegion(region.id)}
                      className="cursor-pointer transition-opacity"
                    >
                      <path
                        d={region.path}
                        fill={regSov.isMasked && regSov.color ? regSov.color : region.fill}
                        fillOpacity={isSelected ? 0.94 : 0.74}
                        stroke={
                          isSelected
                            ? '#F0C952'
                            : hasMine
                              ? '#38BDF8'
                              : '#DAC8A8'
                        }
                        strokeOpacity={isSelected ? 1 : hasMine ? 0.85 : 0.35}
                        strokeWidth={isSelected ? 2.6 : 1.2}
                      />
                    </g>
                  );
                })}

                {/* Pre-Built Inter-Municipality Roads (3 Tiers) */}
                {globalRoadEdges.map((edge) => {
                  const strokeCol =
                    edge.tier === 3
                      ? '#F5D36C'
                      : edge.tier === 2
                        ? '#CBD5E1'
                        : '#8B6D4B';
                  const strokeW = edge.tier === 3 ? 2.3 : edge.tier === 2 ? 1.7 : 1.1;
                  return (
                    <line
                      key={edge.id}
                      x1={edge.fromX}
                      y1={edge.fromY}
                      x2={edge.toX}
                      y2={edge.toY}
                      stroke={strokeCol}
                      strokeOpacity={edge.tier === 1 ? 0.42 : 0.78}
                      strokeWidth={strokeW}
                      strokeDasharray={edge.tier === 1 ? '3 3' : undefined}
                      className="pointer-events-none"
                    />
                  );
                })}

                {/* 13 Major Georgian Rivers (Impassable without bridges) */}
                {GEORGIA_RIVERS.map((river) => {
                  const d = river.points
                    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`)
                    .join(' ');
                  return (
                    <g key={river.id} className="pointer-events-none">
                      <path
                        d={d}
                        fill="none"
                        stroke="#0EA5E9"
                        strokeOpacity="0.65"
                        strokeWidth="2.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      {river.bridges.map((b, bIdx) => (
                        <g key={`${river.id}_b_${bIdx}`}>
                          <rect
                            x={b.x - 4}
                            y={b.y - 3}
                            width={8}
                            height={6}
                            rx={1}
                            fill="#B45309"
                            stroke="#FDE68A"
                            strokeWidth={0.9}
                          />
                          <title>{river.name} · {b.name}</title>
                        </g>
                      ))}
                    </g>
                  );
                })}

                {/* Region Names (at level 1, show Cascade Sovereignty Name while preserving original in tooltip/subtitle) */}
                {HIERARCHY_REGIONS.map((region) => {
                  const isSelected = region.id === selectedRegionId;
                  const regSov = resolveCascadeSovereignty(
                    region.name,
                    region.villageIds,
                    villageRegistries,
                    true,
                  );
                  return (
                    <g key={`${region.id}_lbl`} className="pointer-events-none">
                      <text
                        x={region.labelX}
                        y={region.labelY}
                        textAnchor="middle"
                        fill={
                          regSov.isMasked
                            ? '#FEF08A'
                            : isSelected
                              ? '#F7E7B8'
                              : '#E2D6BE'
                        }
                        fontSize={isSelected || regSov.isMasked ? '12.5' : '10.5'}
                        fontWeight={isSelected || regSov.isMasked ? '700' : '600'}
                        style={{
                          paintOrder: 'stroke',
                          stroke: '#14110E',
                          strokeWidth: 3,
                          strokeLinejoin: 'round',
                        }}
                      >
                        {regSov.displayName}
                      </text>
                      {regSov.isMasked && (
                        <text
                          x={region.labelX}
                          y={region.labelY + 12}
                          textAnchor="middle"
                          fill="#B8AA92"
                          fontSize="8.5"
                        >
                          ({region.name})
                        </text>
                      )}
                    </g>
                  );
                })}

                {/* Level 2+: Municipalities (from JSON lat/lon) */}
                {municipalitiesInRegion.map((muni) => {
                  const isSelMuni = muni.id === selectedMunicipalityId;
                  const mSov = resolveCascadeSovereignty(
                    muni.name,
                    muni.villageIds,
                    villageRegistries,
                    true,
                  );
                  const isMyMuni = Boolean(mySectorId && myParsedPlot.municipality.id === muni.id);
                  return (
                    <g
                      key={muni.id}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleSelectMunicipality(muni.id);
                      }}
                      className="cursor-pointer"
                    >
                      <circle
                        cx={muni.x}
                        cy={muni.y}
                        r={isSelMuni ? 7 : isMyMuni ? 6 : 4.6}
                        fill={
                          isMyMuni
                            ? '#38BDF8'
                            : mSov.isMasked
                              ? mSov.color ?? '#F59E0B'
                              : '#E5D3A6'
                        }
                        stroke={isSelMuni ? '#F0C952' : '#161310'}
                        strokeWidth={isSelMuni ? 2.2 : 1.3}
                      />
                      <text
                        x={muni.x}
                        y={muni.y - 10}
                        textAnchor="middle"
                        fill="#F7E7B8"
                        fontSize="10"
                        fontWeight="700"
                        style={{
                          paintOrder: 'stroke',
                          stroke: '#14110E',
                          strokeWidth: 2.5,
                        }}
                      >
                        {mSov.displayName}
                      </text>
                      <title>
                        {muni.name}
                        {mSov.isMasked ? ` — ${mSov.displayName}` : ''}
                        {muni.hasMajorRiver ? ` · მდინარე: ${muni.riverNames.join(', ')}` : ''}
                      </title>
                    </g>
                  );
                })}

                {/* Level 4: Villages in selected Admin Unit */}
                {level === 'village' &&
                  villagesInUnit.map((v) => {
                    const reg = villageRegistries[v.id];
                    const occ = reg?.occupiedCount ?? 0;
                    const full = occ >= VILLAGE_SLOT_CAPACITY;
                    const isMine = Boolean(mySectorId && myParsedPlot.village.id === v.id);
                    const isSel = v.id === selectedVillageId;
                    return (
                      <g
                        key={v.id}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleSelectVillage(v.id, true);
                        }}
                        className="cursor-pointer"
                      >
                        <circle
                          cx={v.x}
                          cy={v.y}
                          r={isSel ? 7 : 5}
                          fill={
                            isMine
                              ? '#38BDF8'
                              : full
                                ? '#EF4444'
                                : occ > 0
                                  ? '#F59E0B'
                                  : '#86EFAC'
                          }
                          stroke="#14110E"
                          strokeWidth={1.6}
                        />
                        <title>
                          {v.name} · {occ}/100
                        </title>
                      </g>
                    );
                  })}
              </svg>

              {/* Map Legend */}
              <div className="mt-1 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[11px] text-[#CFC3AB] bg-[#24201B]/90 border border-[#DAC8A8]/18 rounded px-3.5 py-1.5">
                <span className="flex items-center gap-1.5">
                  <span className="w-3 h-0.5 bg-[#0EA5E9] inline-block" />
                  მდინარე (გადაუვალია)
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-2.5 h-1.5 bg-[#B45309] border border-[#FDE68A] inline-block" />
                  სტრატეგიული ხიდი
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-3 h-0.5 border-t border-dashed border-[#8B6D4B] inline-block" />
                  გრუნტი
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-3 h-0.5 bg-[#CBD5E1] inline-block" />
                  ქვაფენილი
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-3 h-0.5 bg-[#F5D36C] inline-block" />
                  სამეფო გზა
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Right: Hierarchy Navigator, Search, Sovereignty & Selected Plot Actions */}
        <aside className="w-full lg:w-[390px] xl:w-[420px] bg-[#211D18] border-t lg:border-t-0 lg:border-l border-[#DAC8A8]/20 flex flex-col h-auto lg:h-full lg:min-h-0 shrink-0">
          {/* Search Bar */}
          <div className="p-2.5 border-b border-[#DAC8A8]/15 bg-[#1B1814]">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#9C8F78] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="ძებნა: მხარე, მუნიციპალიტეტი, სოფელი..."
                className="w-full min-h-[38px] pl-8 pr-3 py-1.5 rounded bg-[#161310] border border-[#DAC8A8]/20 text-xs text-[#F2E9D8] focus:outline-none focus:border-[#C89B3C]"
              />
            </div>
          </div>

          {searchResults ? (
            /* Search Results */
            <div className="flex-1 overflow-y-auto p-3 space-y-3">
              <div className="flex items-center justify-between text-xs text-[#B8AA92]">
                <span>ძებნის შედეგები</span>
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className="text-[#C89B3C] hover:underline cursor-pointer"
                >
                  გასუფთავება
                </button>
              </div>
              {searchResults.regions.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => {
                    handleSelectRegion(r.id);
                    setSearchTerm('');
                  }}
                  className="w-full text-left px-3 py-2 rounded bg-[#1B1814] hover:bg-[#2A241E] border border-[#DAC8A8]/15 text-xs cursor-pointer"
                >
                  <strong className="text-[#F7E7B8]">{r.name}</strong>
                  <span className="text-[#9C8F78] ml-2">მხარე</span>
                </button>
              ))}
              {searchResults.municipalities.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    handleSelectMunicipality(m.id);
                    setSearchTerm('');
                  }}
                  className="w-full text-left px-3 py-2 rounded bg-[#1B1814] hover:bg-[#2A241E] border border-[#DAC8A8]/15 text-xs cursor-pointer"
                >
                  <strong className="text-[#E5D3A6]">{m.name}</strong>
                  <span className="text-[#9C8F78] ml-2">მუნიციპალიტეტი</span>
                </button>
              ))}
              {searchResults.villages.map((v) => {
                const occ = villageRegistries[v.id]?.occupiedCount ?? 0;
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => {
                      handleSelectVillage(v.id, true);
                      setSearchTerm('');
                    }}
                    className="w-full text-left px-3 py-2 rounded bg-[#1B1814] hover:bg-[#2A241E] border border-[#DAC8A8]/15 flex items-center justify-between gap-2 text-xs cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-[#F2E9D8] truncate">
                        {v.name}
                      </div>
                      <div className="text-[10px] text-[#9C8F78] truncate">
                        {v.municipalityName} · {v.unitName}
                      </div>
                    </div>
                    <span className="font-numeric tabular-nums text-[11px] text-[#86EFAC] shrink-0">
                      {occ}/100
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <>
              <div className="flex-1 min-h-0 overflow-y-auto">
                {/* Selected Plot Action Card & Expedition Composer (Priority on mobile when in Level 5) */}
                {level === 'plots' && (
                  <div className="p-3 border-b border-[#DAC8A8]/15 bg-[#1B1814] space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[11px] text-[#B8AA92]">
                          {selectedVillage.name} · ნაკვეთი #{selectedSlotIndex + 1}
                        </div>
                        <div className="text-sm font-bold text-[#F7E7B8] flex items-center gap-1.5 truncate">
                          <Castle className="w-4 h-4 text-[#C89B3C] shrink-0" />
                          <span className="truncate">
                            {isSelectedMine
                              ? 'თქვენი სამფლობელო'
                              : isSelectedOccupiedByOther
                                ? selectedSlotEntry?.allianceKingdomName ||
                                  selectedSlotEntry?.kingdomName ||
                                  selectedSlotEntry?.ownerName ||
                                  selectedSectorRecord?.ownerName
                                : 'თავისუფალი ნაკვეთი (256×256)'}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Global Village Road Tier */}
                    <div className="p-2 rounded bg-[#161310] border border-[#DAC8A8]/15 flex items-center justify-between gap-2 text-[11px]">
                      <div>
                        <div className="text-[#9C8F78]">სოფლებს შორის გზა:</div>
                        <div className="font-semibold text-[#E5D3A6]">
                          დონე {villageRoadTier} · {ROAD_TIER_LABELS[villageRoadTier]}
                        </div>
                      </div>
                      {canUpgradeVillageRoad && villageRoadTier < 3 && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            onUpgradeVillageRoad(
                              selectedVillage.id,
                              (villageRoadTier + 1) as RoadTier,
                            )
                          }
                          className="px-2.5 py-1.5 rounded bg-[#2E2923] hover:bg-[#3B342C] border border-[#C89B3C]/45 text-[#F7E7B8] font-bold cursor-pointer"
                        >
                          გაუმჯობესება
                        </button>
                      )}
                    </div>

                    {/* Action Buttons for Plot */}
                    {isSelectedMine ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onEnterMySector(selectedSectorDef)}
                        className="w-full min-h-[44px] py-2 px-3 rounded bg-[#C89B3C] hover:bg-[#D9AC4A] text-[#1A1612] font-bold text-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                      >
                        <Castle className="w-4 h-4" />
                        <span>ჩემს სამფლობელოში შესვლა</span>
                      </button>
                    ) : (
                      <div className="space-y-2.5">
                        {!isSelectedOccupiedByOther && (
                          <button
                            type="button"
                            disabled={busy || isVillageFull}
                            onClick={() => onClaimSector(selectedSectorDef)}
                            className="w-full min-h-[44px] py-2 px-3 rounded bg-[#4D7C0F] hover:bg-[#5E9415] text-[#F7FEE7] font-bold text-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                          >
                            <Crown className="w-4 h-4" />
                            <span>
                              {isVillageFull
                                ? 'სოფელი სავსეა (100/100)'
                                : mySectorId
                                  ? 'ამ ნაკვეთზე გადასახლება'
                                  : 'ნაკვეთის დაკავება და შესვლა'}
                            </span>
                          </button>
                        )}

                        {/* Expedition Composer (Both Occupied & Free Sectors) */}
                        {mySectorId && (
                          <div className="p-2.5 rounded bg-[#161310] border border-[#C89B3C]/35 space-y-2.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-bold text-[#F5D36C] flex items-center gap-1.5">
                                <Swords className="w-3.5 h-3.5 shrink-0" />
                                <span>ლაშქრის ჩამოყალიბება</span>
                              </span>
                              <div className="flex items-center gap-2 text-[11px]">
                                {totalHomeUnits > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const nextAll: Record<string, number> = {};
                                      for (const e of availableUnitEntries) {
                                        nextAll[e.moduleId] = e.available;
                                      }
                                      setDraftUnits(nextAll);
                                    }}
                                    className="text-[#C89B3C] hover:underline cursor-pointer"
                                  >
                                    ყველა
                                  </button>
                                )}
                                {totalSelectedUnits > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => setDraftUnits({})}
                                    className="text-[#B8AA92] hover:underline cursor-pointer"
                                  >
                                    გასუფთავება
                                  </button>
                                )}
                              </div>
                            </div>

                            {activeExpeditions.filter(
                              (e) => e.targetSectorId === selectedSectorDef.id,
                            ).length > 0 && (
                              <div className="text-[11px] text-[#86EFAC] font-semibold font-numeric tabular-nums">
                                ამ სექტორში უკვე გყავთ{' '}
                                {
                                  activeExpeditions.filter(
                                    (e) => e.targetSectorId === selectedSectorDef.id,
                                  ).length
                                }{' '}
                                ლაშქარი
                              </div>
                            )}

                            {/* Live Home Units (Military + Workers) */}
                            {availableUnitEntries.length === 0 ? (
                              <div className="text-[11px] text-[#B8AA92] py-1">
                                საშინაო ბაზაზე გასაგზავნი ცოცხალი იუნიტი არ არის.
                              </div>
                            ) : (
                              <div className="space-y-1.5 max-h-[175px] overflow-y-auto pr-0.5">
                                {availableUnitEntries.map((entry) => {
                                  const picked = clampedDraftUnits[entry.moduleId] ?? 0;
                                  const isWorker =
                                    entry.moduleId === 'worker' ||
                                    entry.def.branch === 'civilian';
                                  return (
                                    <div
                                      key={entry.moduleId}
                                      className="flex items-center justify-between gap-2 text-xs bg-[#1E1A15] border border-[#DAC8A8]/12 rounded px-2 py-1"
                                    >
                                      <div className="min-w-0">
                                        <div className="font-semibold text-[#F2E9D8] truncate">
                                          {entry.def.name}
                                          {isWorker ? ' (სამუშაო)' : ''}
                                        </div>
                                        <div className="text-[10px] text-[#9C8F78] font-numeric tabular-nums">
                                          ბაზაზე: {entry.available}
                                        </div>
                                      </div>

                                      <div className="flex items-center gap-1 shrink-0 font-numeric tabular-nums">
                                        <button
                                          type="button"
                                          disabled={picked <= 0}
                                          onClick={() =>
                                            setDraftUnits((prev) => ({
                                              ...prev,
                                              [entry.moduleId]: Math.max(0, picked - 1),
                                            }))
                                          }
                                          className="w-7 h-7 rounded bg-[#2B251E] hover:bg-[#3A3229] border border-[#DAC8A8]/20 text-[#F2E9D8] font-bold disabled:opacity-40 cursor-pointer"
                                        >
                                          -
                                        </button>
                                        <input
                                          type="number"
                                          min={0}
                                          max={entry.available}
                                          value={picked}
                                          onChange={(e) => {
                                            const n = Math.max(
                                              0,
                                              Math.min(
                                                entry.available,
                                                Math.floor(Number(e.target.value) || 0),
                                              ),
                                            );
                                            setDraftUnits((prev) => ({
                                              ...prev,
                                              [entry.moduleId]: n,
                                            }));
                                          }}
                                          className="w-11 h-7 text-center rounded bg-[#14110D] border border-[#DAC8A8]/20 text-xs text-[#F7E7B8] font-bold"
                                        />
                                        <button
                                          type="button"
                                          disabled={picked >= entry.available}
                                          onClick={() =>
                                            setDraftUnits((prev) => ({
                                              ...prev,
                                              [entry.moduleId]: Math.min(
                                                entry.available,
                                                picked + 1,
                                              ),
                                            }))
                                          }
                                          className="w-7 h-7 rounded bg-[#2B251E] hover:bg-[#3A3229] border border-[#DAC8A8]/20 text-[#F2E9D8] font-bold disabled:opacity-40 cursor-pointer"
                                        >
                                          +
                                        </button>
                                        <button
                                          type="button"
                                          disabled={picked >= entry.available}
                                          onClick={() =>
                                            setDraftUnits((prev) => ({
                                              ...prev,
                                              [entry.moduleId]: entry.available,
                                            }))
                                          }
                                          className="px-1.5 h-7 rounded bg-[#2B251E] hover:bg-[#3A3229] border border-[#C89B3C]/35 text-[10px] text-[#E5D3A6] font-semibold disabled:opacity-40 cursor-pointer"
                                        >
                                          მაქს
                                        </button>
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            )}

                            {/* Attached Supplies (All 6 Resources) */}
                            <div className="pt-1 border-t border-[#DAC8A8]/12 space-y-1.5">
                              <div className="text-[11px] font-semibold text-[#D7CCB6]">
                                მარაგის მიბმა ლაშქარზე
                              </div>
                              {RESOURCE_IDS.map((rId) => {
                                const val = clampedDraftSupplies[rId];
                                const maxVal = Math.max(0, Math.floor(homeResources[rId] ?? 0));
                                const label =
                                  resourceDefinitions?.[rId]?.name ??
                                  FALLBACK_RESOURCE_LABELS[rId];
                                const dotColor =
                                  resourceDefinitions?.[rId]?.color ??
                                  FALLBACK_RESOURCE_COLORS[rId];
                                return (
                                  <div
                                    key={rId}
                                    className="flex items-center justify-between gap-2 text-[11px] font-numeric tabular-nums"
                                  >
                                    <span className="text-[#CFC3AB] min-w-0 truncate flex items-center gap-1.5">
                                      <span
                                        className="w-2 h-2 rounded-full shrink-0"
                                        style={{ backgroundColor: dotColor }}
                                      />
                                      <span className="truncate">{label}</span>
                                      <span className="text-[#9C8F78] shrink-0">({maxVal})</span>
                                    </span>
                                    <div className="flex items-center gap-1 shrink-0">
                                      <button
                                        type="button"
                                        disabled={val >= maxVal}
                                        onClick={() =>
                                          setDraftSupplies((prev) => ({
                                            ...prev,
                                            [rId]: Math.min(maxVal, val + 1000),
                                          }))
                                        }
                                        className="px-1.5 h-7 rounded bg-[#2B251E] hover:bg-[#3A3229] border border-[#DAC8A8]/20 text-[10px] text-[#E5D3A6] disabled:opacity-40 cursor-pointer whitespace-nowrap"
                                      >
                                        +1000
                                      </button>
                                      <input
                                        type="number"
                                        min={0}
                                        max={maxVal}
                                        value={val}
                                        onChange={(e) => {
                                          const n = Math.max(
                                            0,
                                            Math.min(
                                              maxVal,
                                              Math.floor(Number(e.target.value) || 0),
                                            ),
                                          );
                                          setDraftSupplies((prev) => ({
                                            ...prev,
                                            [rId]: n,
                                          }));
                                        }}
                                        className="w-16 h-7 text-center rounded bg-[#14110D] border border-[#DAC8A8]/20 text-xs text-[#F7E7B8] font-bold"
                                      />
                                      <button
                                        type="button"
                                        disabled={val >= maxVal}
                                        onClick={() =>
                                          setDraftSupplies((prev) => ({
                                            ...prev,
                                            [rId]: maxVal,
                                          }))
                                        }
                                        className="px-1.5 h-7 rounded bg-[#2B251E] hover:bg-[#3A3229] border border-[#C89B3C]/35 text-[10px] text-[#E5D3A6] disabled:opacity-40 cursor-pointer whitespace-nowrap"
                                      >
                                        მაქს
                                      </button>
                                    </div>
                                  </div>
                                );
                              })}
                              <div className="text-[10px] text-[#9C8F78]">
                                არჩეული იუნიტები და მარაგი გამოაკლდება ბაზას და დაბრუნდება უკან გაწვევისას; ბრძოლაში სრულად დამარცხებისას დაუხარჯავი მარაგი იკარგება.
                              </div>
                            </div>

                            <div className="space-y-1.5 pt-0.5">
                              <button
                                type="button"
                                disabled={busy || totalSelectedUnits <= 0}
                                onClick={() => {
                                  if (totalSelectedUnits <= 0) return;
                                  onLaunchRaid(
                                    selectedSectorDef,
                                    selectedRaidForce,
                                    clampedDraftSupplies,
                                    true,
                                  );
                                  setDraftUnits({});
                                  setDraftSupplies(createEmptyResources());
                                }}
                                className="w-full min-h-[44px] py-2 px-3 rounded bg-[#9E2A2B] hover:bg-[#B83234] text-[#F2E9D8] font-bold text-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45 font-numeric tabular-nums"
                              >
                                <Swords className="w-4 h-4 shrink-0" />
                                <span>
                                  ლაშქრის გაგზავნა და შესვლა ({totalSelectedUnits})
                                </span>
                              </button>
                              <button
                                type="button"
                                disabled={busy || totalSelectedUnits <= 0}
                                onClick={() => {
                                  if (totalSelectedUnits <= 0) return;
                                  onLaunchRaid(
                                    selectedSectorDef,
                                    selectedRaidForce,
                                    clampedDraftSupplies,
                                    false,
                                  );
                                  setDraftUnits({});
                                  setDraftSupplies(createEmptyResources());
                                }}
                                className="w-full min-h-[40px] py-1.5 px-3 rounded bg-[#2E2923] hover:bg-[#3C352D] border border-[#C89B3C]/45 text-[#F7E7B8] font-semibold text-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45 font-numeric tabular-nums"
                              >
                                <span>გაგზავნა რუკაზე დარჩენით</span>
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Active Expeditions Manager */}
                {activeExpeditions.length > 0 && (
                  <div className="p-3 border-b border-[#DAC8A8]/15 bg-[#191511] space-y-2">
                    <div className="flex items-center justify-between text-xs font-bold text-[#F5D36C]">
                      <span className="flex items-center gap-1.5">
                        <Swords className="w-3.5 h-3.5 shrink-0" />
                        <span>აქტიური ლაშქრები</span>
                      </span>
                      <span className="font-numeric tabular-nums text-[#E5D3A6]">
                        {activeExpeditions.length}
                      </span>
                    </div>
                    <div className="space-y-1.5">
                      {activeExpeditions.map((exp) => {
                        const supplyParts: string[] = [];
                        for (const rId of RESOURCE_IDS) {
                          const amt = Math.floor(exp.supplies?.[rId] ?? 0);
                          if (amt > 0) {
                            const label =
                              resourceDefinitions?.[rId]?.name ??
                              FALLBACK_RESOURCE_LABELS[rId];
                            supplyParts.push(`${label} ${amt}`);
                          }
                        }
                        return (
                          <div
                            key={exp.id}
                            className="p-2 rounded bg-[#231E18] border border-[#C89B3C]/35 text-xs space-y-1.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-bold text-[#F7E7B8] truncate">
                                {exp.targetSectorName}
                              </span>
                              <span className="font-numeric tabular-nums font-semibold text-[#86EFAC] shrink-0">
                                {exp.unitCount} იუნიტი
                              </span>
                            </div>
                            <div className="text-[11px] text-[#B8AA92] truncate font-numeric tabular-nums">
                              {exp.targetOwnerName || 'თავისუფალი სექტორი'}
                              {supplyParts.length > 0 ? ` · ${supplyParts.join(' · ')}` : ''}
                            </div>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => onViewExpedition(exp)}
                                className="flex-1 min-h-[36px] px-2.5 py-1 rounded bg-[#2E2923] hover:bg-[#3C352D] border border-[#C89B3C]/45 text-[#F7E7B8] font-semibold cursor-pointer disabled:opacity-50"
                              >
                                შესვლა
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => onRetreatExpedition(exp.id)}
                                className="flex-1 min-h-[36px] px-2.5 py-1 rounded bg-[#5C1A1B] hover:bg-[#7A2324] border border-[#EF4444]/60 text-[#FEE2E2] font-semibold cursor-pointer disabled:opacity-50"
                              >
                                დაბრუნება
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Current Context Summary + Selected Plot Action Card (when in Level 5) */}
                <div className="p-3 border-b border-[#DAC8A8]/15 bg-[#27221C]">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Compass className="w-4 h-4 text-[#C89B3C] shrink-0" />
                      <h2 className="font-display text-sm sm:text-base font-bold text-[#F2E9D8] truncate">
                        {regionSovereignty.displayName}
                      </h2>
                    </div>
                    <span className="text-[11px] text-[#C89B3C] font-semibold shrink-0">
                      {selectedRegion.name}
                    </span>
                  </div>
                  <div className="mt-2 grid grid-cols-3 gap-1.5 text-[11px] text-[#D7CCB6]">
                    <div className="bg-[#1B1814] border border-[#DAC8A8]/12 rounded px-2 py-1 flex items-center gap-1">
                      <Trees className="w-3 h-3 text-[#65A30D] shrink-0" />
                      <span>ტყე ×{selectedRegion.biomeBias.forestBias.toFixed(1)}</span>
                    </div>
                    <div className="bg-[#1B1814] border border-[#DAC8A8]/12 rounded px-2 py-1 flex items-center gap-1">
                      <Mountain className="w-3 h-3 text-[#A8A29E] shrink-0" />
                      <span>ქვა ×{selectedRegion.biomeBias.quarryBias.toFixed(1)}</span>
                    </div>
                    <div className="bg-[#1B1814] border border-[#DAC8A8]/12 rounded px-2 py-1 flex items-center gap-1">
                      <Crown className="w-3 h-3 text-[#EAB308] shrink-0" />
                      <span>მადანი ×{selectedRegion.biomeBias.oreBias.toFixed(1)}</span>
                    </div>
                  </div>
                </div>

                {level === 'plots' && (
                  <div className="p-3 border-b border-[#DAC8A8]/15 bg-[#1B1814] space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[11px] text-[#B8AA92]">
                          {selectedVillage.name} · ნაკვეთი #{selectedSlotIndex + 1}
                        </div>
                        <div className="text-sm font-bold text-[#F7E7B8] flex items-center gap-1.5 truncate">
                          <Castle className="w-4 h-4 text-[#C89B3C] shrink-0" />
                          <span className="truncate">
                            {isSelectedMine
                              ? 'თქვენი სამფლობელო'
                              : isSelectedOccupiedByOther
                                ? selectedSlotEntry?.allianceKingdomName ||
                                  selectedSlotEntry?.kingdomName ||
                                  selectedSlotEntry?.ownerName ||
                                  selectedSectorRecord?.ownerName
                                : 'თავისუფალი ნაკვეთი (256×256)'}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Global Village Road Tier */}
                    <div className="p-2 rounded bg-[#161310] border border-[#DAC8A8]/15 flex items-center justify-between gap-2 text-[11px]">
                      <div>
                        <div className="text-[#9C8F78]">სოფლებს შორის გზა:</div>
                        <div className="font-semibold text-[#E5D3A6]">
                          დონე {villageRoadTier} · {ROAD_TIER_LABELS[villageRoadTier]}
                        </div>
                      </div>
                      {canUpgradeVillageRoad && villageRoadTier < 3 && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            onUpgradeVillageRoad(
                              selectedVillage.id,
                              (villageRoadTier + 1) as RoadTier,
                            )
                          }
                          className="px-2.5 py-1.5 rounded bg-[#2E2923] hover:bg-[#3B342C] border border-[#C89B3C]/45 text-[#F7E7B8] font-bold cursor-pointer"
                        >
                          გაუმჯობესება
                        </button>
                      )}
                    </div>

                    {/* Action Buttons for Plot */}
                    {isSelectedMine ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onEnterMySector(selectedSectorDef)}
                        className="w-full min-h-[44px] py-2 px-3 rounded bg-[#C89B3C] hover:bg-[#D9AC4A] text-[#1A1612] font-bold text-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                      >
                        <Castle className="w-4 h-4" />
                        <span>ჩემს სამფლობელოში შესვლა</span>
                      </button>
                    ) : (
                      <div className="space-y-2.5">
                        {!isSelectedOccupiedByOther && (
                          <button
                            type="button"
                            disabled={busy || isVillageFull}
                            onClick={() => onClaimSector(selectedSectorDef)}
                            className="w-full min-h-[44px] py-2 px-3 rounded bg-[#4D7C0F] hover:bg-[#5E9415] text-[#F7FEE7] font-bold text-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                          >
                            <Crown className="w-4 h-4" />
                            <span>
                              {isVillageFull
                                ? 'სოფელი სავსეა (100/100)'
                                : mySectorId
                                  ? 'ამ ნაკვეთზე გადასახლება'
                                  : 'ნაკვეთის დაკავება და შესვლა'}
                            </span>
                          </button>
                        )}

                        {/* Expedition Composer (Both Occupied & Free Sectors) */}
                        {mySectorId && (
                          <div className="p-2.5 rounded bg-[#161310] border border-[#C89B3C]/35 space-y-2.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-bold text-[#F5D36C] flex items-center gap-1.5">
                                <Swords className="w-3.5 h-3.5 shrink-0" />
                                <span>ლაშქრის ჩამოყალიბება</span>
                              </span>
                              <div className="flex items-center gap-2 text-[11px]">
                                {totalHomeUnits > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const nextAll: Record<string, number> = {};
                                      for (const e of availableUnitEntries) {
                                        nextAll[e.moduleId] = e.available;
                                      }
                                      setDraftUnits(nextAll);
                                    }}
                                    className="text-[#C89B3C] hover:underline cursor-pointer"
                                  >
                                    ყველა
                                  </button>
                                )}
                                {totalSelectedUnits > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => setDraftUnits({})}
                                    className="text-[#B8AA92] hover:underline cursor-pointer"
                                  >
                                    გასუფთავება
                                  </button>
                                )}
                              </div>
                            </div>

                            {activeExpeditions.filter(
                              (e) => e.targetSectorId === selectedSectorDef.id,
                            ).length > 0 && (
                              <div className="text-[11px] text-[#86EFAC] font-semibold font-numeric tabular-nums">
                                ამ სექტორში უკვე გყავთ{' '}
                                {
                                  activeExpeditions.filter(
                                    (e) => e.targetSectorId === selectedSectorDef.id,
                                  ).length
                                }{' '}
                                ლაშქარი
                              </div>
                            )}

                            {/* Live Home Units (Military + Workers) */}
                            {availableUnitEntries.length === 0 ? (
                              <div className="text-[11px] text-[#B8AA92] py-1">
                                საშინაო ბაზაზე გასაგზავნი ცოცხალი იუნიტი არ არის.
                              </div>
                            ) : (
                              <div className="space-y-1.5 max-h-[175px] overflow-y-auto pr-0.5">
                                {availableUnitEntries.map((entry) => {
                                  const picked = clampedDraftUnits[entry.moduleId] ?? 0;
                                  const isWorker =
                                    entry.moduleId === 'worker' ||
                                    entry.def.branch === 'civilian';
                                  return (
                                    <div
                                      key={entry.moduleId}
                                      className="flex items-center justify-between gap-2 text-xs bg-[#1E1A15] border border-[#DAC8A8]/12 rounded px-2 py-1"
                                    >
                                      <div className="min-w-0">
                                        <div className="font-semibold text-[#F2E9D8] truncate">
                                          {entry.def.name}
                                          {isWorker ? ' (სამუშაო)' : ''}
                                        </div>
                                        <div className="text-[10px] text-[#9C8F78] font-numeric tabular-nums">
                                          ბაზაზე: {entry.available}
                                        </div>
                                      </div>

                                      <div className="flex items-center gap-1 shrink-0 font-numeric tabular-nums">
                                        <button
                                          type="button"
                                          disabled={picked <= 0}
                                          onClick={() =>
                                            setDraftUnits((prev) => ({
                                              ...prev,
                                              [entry.moduleId]: Math.max(0, picked - 1),
                                            }))
                                          }
                                          className="w-7 h-7 rounded bg-[#2B251E] hover:bg-[#3A3229] border border-[#DAC8A8]/20 text-[#F2E9D8] font-bold disabled:opacity-40 cursor-pointer"
                                        >
                                          -
                                        </button>
                                        <input
                                          type="number"
                                          min={0}
                                          max={entry.available}
                                          value={picked}
                                          onChange={(e) => {
                                            const n = Math.max(
                                              0,
                                              Math.min(
                                                entry.available,
                                                Math.floor(Number(e.target.value) || 0),
                                              ),
                                            );
                                            setDraftUnits((prev) => ({
                                              ...prev,
                                              [entry.moduleId]: n,
                                            }));
                                          }}
                                          className="w-11 h-7 text-center rounded bg-[#14110D] border border-[#DAC8A8]/20 text-xs text-[#F7E7B8] font-bold"
                                        />
                                        <button
                                          type="button"
                                          disabled={picked >= entry.available}
                                          onClick={() =>
                                            setDraftUnits((prev) => ({
                                              ...prev,
                                              [entry.moduleId]: Math.min(
                                                entry.available,
                                                picked + 1,
                                              ),
                                            }))
                                          }
                                          className="w-7 h-7 rounded bg-[#2B251E] hover:bg-[#3A3229] border border-[#DAC8A8]/20 text-[#F2E9D8] font-bold disabled:opacity-40 cursor-pointer"
                                        >
                                          +
                                        </button>
                                        <button
                                          type="button"
                                          disabled={picked >= entry.available}
                                          onClick={() =>
                                            setDraftUnits((prev) => ({
                                              ...prev,
                                              [entry.moduleId]: entry.available,
                                            }))
                                          }
                                          className="px-1.5 h-7 rounded bg-[#2B251E] hover:bg-[#3A3229] border border-[#C89B3C]/35 text-[10px] text-[#E5D3A6] font-semibold disabled:opacity-40 cursor-pointer"
                                        >
                                          მაქს
                                        </button>
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            )}

                            {/* Attached Supplies (All 6 Resources) */}
                            <div className="pt-1 border-t border-[#DAC8A8]/12 space-y-1.5">
                              <div className="text-[11px] font-semibold text-[#D7CCB6]">
                                მარაგის მიბმა ლაშქარზე
                              </div>
                              {RESOURCE_IDS.map((rId) => {
                                const val = clampedDraftSupplies[rId];
                                const maxVal = Math.max(0, Math.floor(homeResources[rId] ?? 0));
                                const label =
                                  resourceDefinitions?.[rId]?.name ??
                                  FALLBACK_RESOURCE_LABELS[rId];
                                const dotColor =
                                  resourceDefinitions?.[rId]?.color ??
                                  FALLBACK_RESOURCE_COLORS[rId];
                                return (
                                  <div
                                    key={rId}
                                    className="flex items-center justify-between gap-2 text-[11px] font-numeric tabular-nums"
                                  >
                                    <span className="text-[#CFC3AB] min-w-0 truncate flex items-center gap-1.5">
                                      <span
                                        className="w-2 h-2 rounded-full shrink-0"
                                        style={{ backgroundColor: dotColor }}
                                      />
                                      <span className="truncate">{label}</span>
                                      <span className="text-[#9C8F78] shrink-0">({maxVal})</span>
                                    </span>
                                    <div className="flex items-center gap-1 shrink-0">
                                      <button
                                        type="button"
                                        disabled={val >= maxVal}
                                        onClick={() =>
                                          setDraftSupplies((prev) => ({
                                            ...prev,
                                            [rId]: Math.min(maxVal, val + 1000),
                                          }))
                                        }
                                        className="px-1.5 h-7 rounded bg-[#2B251E] hover:bg-[#3A3229] border border-[#DAC8A8]/20 text-[10px] text-[#E5D3A6] disabled:opacity-40 cursor-pointer whitespace-nowrap"
                                      >
                                        +1000
                                      </button>
                                      <input
                                        type="number"
                                        min={0}
                                        max={maxVal}
                                        value={val}
                                        onChange={(e) => {
                                          const n = Math.max(
                                            0,
                                            Math.min(
                                              maxVal,
                                              Math.floor(Number(e.target.value) || 0),
                                            ),
                                          );
                                          setDraftSupplies((prev) => ({
                                            ...prev,
                                            [rId]: n,
                                          }));
                                        }}
                                        className="w-16 h-7 text-center rounded bg-[#14110D] border border-[#DAC8A8]/20 text-xs text-[#F7E7B8] font-bold"
                                      />
                                      <button
                                        type="button"
                                        disabled={val >= maxVal}
                                        onClick={() =>
                                          setDraftSupplies((prev) => ({
                                            ...prev,
                                            [rId]: maxVal,
                                          }))
                                        }
                                        className="px-1.5 h-7 rounded bg-[#2B251E] hover:bg-[#3A3229] border border-[#C89B3C]/35 text-[10px] text-[#E5D3A6] disabled:opacity-40 cursor-pointer whitespace-nowrap"
                                      >
                                        მაქს
                                      </button>
                                    </div>
                                  </div>
                                );
                              })}
                              <div className="text-[10px] text-[#9C8F78]">
                                არჩეული იუნიტები და მარაგი გამოაკლდება ბაზას და დაბრუნდება უკან გაწვევისას; ბრძოლაში სრულად დამარცხებისას დაუხარჯავი მარაგი იკარგება.
                              </div>
                            </div>

                            <div className="space-y-1.5 pt-0.5">
                              <button
                                type="button"
                                disabled={busy || totalSelectedUnits <= 0}
                                onClick={() => {
                                  if (totalSelectedUnits <= 0) return;
                                  onLaunchRaid(
                                    selectedSectorDef,
                                    selectedRaidForce,
                                    clampedDraftSupplies,
                                    true,
                                  );
                                  setDraftUnits({});
                                  setDraftSupplies(createEmptyResources());
                                }}
                                className="w-full min-h-[44px] py-2 px-3 rounded bg-[#9E2A2B] hover:bg-[#B83234] text-[#F2E9D8] font-bold text-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45 font-numeric tabular-nums"
                              >
                                <Swords className="w-4 h-4 shrink-0" />
                                <span>
                                  ლაშქრის გაგზავნა და შესვლა ({totalSelectedUnits})
                                </span>
                              </button>
                              <button
                                type="button"
                                disabled={busy || totalSelectedUnits <= 0}
                                onClick={() => {
                                  if (totalSelectedUnits <= 0) return;
                                  onLaunchRaid(
                                    selectedSectorDef,
                                    selectedRaidForce,
                                    clampedDraftSupplies,
                                    false,
                                  );
                                  setDraftUnits({});
                                  setDraftSupplies(createEmptyResources());
                                }}
                                className="w-full min-h-[40px] py-1.5 px-3 rounded bg-[#2E2923] hover:bg-[#3C352D] border border-[#C89B3C]/45 text-[#F7E7B8] font-semibold text-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45 font-numeric tabular-nums"
                              >
                                <span>გაგზავნა რუკაზე დარჩენით</span>
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Drilldown List for Current Level */}
                <div className="p-2.5 space-y-1.5">
                {level === 'region' &&
                  HIERARCHY_REGIONS.map((reg) => {
                    const sov = resolveCascadeSovereignty(
                      reg.name,
                      reg.villageIds,
                      villageRegistries,
                      true,
                    );
                    const isSel = reg.id === selectedRegionId;
                    return (
                      <button
                        key={reg.id}
                        type="button"
                        onClick={() => handleSelectRegion(reg.id)}
                        className={`w-full min-h-[44px] text-left px-3 py-2 rounded border flex items-center justify-between gap-2 cursor-pointer ${
                          isSel
                            ? 'bg-[#2E2820] border-[#C89B3C]'
                            : 'bg-[#1B1814] border-[#DAC8A8]/12 hover:border-[#DAC8A8]/30'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-[#F2E9D8] truncate">
                            {sov.displayName}
                          </div>
                          <div className="text-[10px] text-[#9C8F78] truncate">
                            {sov.isMasked ? `${reg.name} · ` : ''}
                            {reg.municipalityIds.length} მუნიციპალიტეტი · {reg.villageIds.length} სოფელი
                          </div>
                        </div>
                        <ChevronRight className="w-4 h-4 text-[#C89B3C] shrink-0" />
                      </button>
                    );
                  })}

                {level === 'municipality' &&
                  municipalitiesInRegion.map((muni) => {
                    const sov = resolveCascadeSovereignty(
                      muni.name,
                      muni.villageIds,
                      villageRegistries,
                      true,
                    );
                    const isSel = muni.id === selectedMunicipalityId;
                    return (
                      <button
                        key={muni.id}
                        type="button"
                        onClick={() => handleSelectMunicipality(muni.id)}
                        className={`w-full min-h-[44px] text-left px-3 py-2 rounded border flex items-center justify-between gap-2 cursor-pointer ${
                          isSel
                            ? 'bg-[#2E2820] border-[#C89B3C]'
                            : 'bg-[#1B1814] border-[#DAC8A8]/12 hover:border-[#DAC8A8]/30'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-[#F2E9D8] truncate">
                            {sov.displayName}
                          </div>
                          <div className="text-[10px] text-[#9C8F78] truncate">
                            {sov.isMasked ? `${muni.name} · ` : ''}
                            {muni.adminUnitIds.length} თემი · {muni.villageIds.length} სოფელი
                            {muni.hasMajorRiver ? ` · მდ. ${muni.riverNames[0]}` : ''}
                          </div>
                        </div>
                        <ChevronRight className="w-4 h-4 text-[#C89B3C] shrink-0" />
                      </button>
                    );
                  })}

                {level === 'unit' &&
                  unitsInMunicipality.map((unit) => {
                    const sov = resolveCascadeSovereignty(
                      unit.name,
                      unit.villageIds,
                      villageRegistries,
                      true,
                    );
                    const isSel = unit.id === selectedUnitId;
                    return (
                      <button
                        key={unit.id}
                        type="button"
                        onClick={() => handleSelectUnit(unit.id)}
                        className={`w-full min-h-[44px] text-left px-3 py-2 rounded border flex items-center justify-between gap-2 cursor-pointer ${
                          isSel
                            ? 'bg-[#2E2820] border-[#C89B3C]'
                            : 'bg-[#1B1814] border-[#DAC8A8]/12 hover:border-[#DAC8A8]/30'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-[#F2E9D8] truncate">
                            {sov.displayName}
                          </div>
                          <div className="text-[10px] text-[#9C8F78] truncate">
                            {sov.isMasked ? `${unit.name} · ` : ''}
                            {unit.villageIds.length} დასახლება
                          </div>
                        </div>
                        <ChevronRight className="w-4 h-4 text-[#C89B3C] shrink-0" />
                      </button>
                    );
                  })}

                {(level === 'village' || level === 'plots') &&
                  villagesInUnit.map((v) => {
                    const reg = villageRegistries[v.id];
                    const occ = reg?.occupiedCount ?? 0;
                    const full = occ >= VILLAGE_SLOT_CAPACITY;
                    const sov = resolveCascadeSovereignty(
                      v.name,
                      [v.id],
                      villageRegistries,
                      false,
                    );
                    const isSel = v.id === selectedVillageId;
                    return (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => handleSelectVillage(v.id, true)}
                        className={`w-full min-h-[44px] text-left px-3 py-2 rounded border flex items-center justify-between gap-2 cursor-pointer ${
                          isSel
                            ? 'bg-[#2E2820] border-[#C89B3C]'
                            : 'bg-[#1B1814] border-[#DAC8A8]/12 hover:border-[#DAC8A8]/30'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-[#F2E9D8] truncate">
                            {sov.displayName}
                          </div>
                          <div className="text-[10px] text-[#9C8F78] truncate">
                            {sov.isMasked ? `${v.name} · ` : ''}
                            გზა დონე {reg?.roadTier ?? 1}
                            {v.hasMajorRiver ? ` · მდ. ${v.riverNames[0]}` : ''}
                          </div>
                        </div>
                        <span
                          className={`font-numeric tabular-nums text-[11px] font-bold shrink-0 ${
                            full
                              ? 'text-[#FCA5A5]'
                              : occ > 0
                                ? 'text-[#FDE68A]'
                                : 'text-[#86EFAC]'
                          }`}
                        >
                          {full ? 'სავსეა (100/100)' : `${occ}/100`}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Footer Stats */}
              <div className="p-2.5 border-t border-[#DAC8A8]/15 bg-[#1B1814] flex items-center justify-between text-[11px] text-[#B8AA92]">
                <span className="flex items-center gap-1">
                  <Users className="w-3.5 h-3.5 text-[#C89B3C]" />
                  დასახლებული სოფელი: <strong className="font-numeric tabular-nums text-[#F2E9D8]">{stats.activeVillages}</strong>
                </span>
                <span className="font-numeric tabular-nums">
                  {stats.occupiedPlots} / {stats.totalSlots} ნაკვეთი
                </span>
              </div>
            </>
          )}
        </aside>
      </div>
    </div>
  );
};

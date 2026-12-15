import type {
  BridgeGridPoint,
  BridgeMaterial,
  BridgeOrientation,
  BridgeStructure,
  BridgeWidthTier,
  GameParameters,
  ResourceBundle,
  TerrainType,
} from '../types.ts';
import {
  createEmptyResources,
  DEFAULT_BRIDGE_CONSTRUCTION,
  getBridgeTierConfig,
} from '../parameters.ts';
import { isRiverTerrain, isRoadTerrain, tileKey } from './defaultTerrain.ts';

export const STONE_BRIDGE_TECH_ID = 'tech_stone_bridges';
export const MIN_BRIDGE_SECTIONS = 2;
export const MAX_BRIDGE_SECTIONS = 14;

export interface BridgeAxisSpec {
  orientation: BridgeOrientation;
  stepX: number;
  stepY: number;
  perpX: number;
  perpY: number;
}

export const BRIDGE_DIRECTION_SPECS: BridgeAxisSpec[] = [
  { orientation: 'NW_SE', stepX: 1, stepY: 0, perpX: 0, perpY: 1 },
  { orientation: 'NW_SE', stepX: -1, stepY: 0, perpX: 0, perpY: 1 },
  { orientation: 'NE_SW', stepX: 0, stepY: 1, perpX: 1, perpY: 0 },
  { orientation: 'NE_SW', stepX: 0, stepY: -1, perpX: 1, perpY: 0 },
  { orientation: 'E_W', stepX: 1, stepY: -1, perpX: 1, perpY: 1 },
  { orientation: 'E_W', stepX: -1, stepY: 1, perpX: 1, perpY: 1 },
  { orientation: 'N_S', stepX: 1, stepY: 1, perpX: -1, perpY: 1 },
  { orientation: 'N_S', stepX: -1, stepY: -1, perpX: -1, perpY: 1 },
];

export function isValidBridgeBankTerrain(t: TerrainType): boolean {
  return (
    t === 'plain' ||
    t === 'hill' ||
    t === 'road_dirt' ||
    t === 'road_cobble' ||
    t === 'road_royal'
  );
}

export function isTileAdjacentToRiver(
  x: number,
  y: number,
  mapW: number,
  mapH: number,
  getTerrainAt: (gx: number, gy: number) => TerrainType,
): boolean {
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue;
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= mapW || ny >= mapH) continue;
      if (isRiverTerrain(getTerrainAt(nx, ny))) return true;
    }
  }
  return false;
}

export function hasStoneBridgeTech(researchedTechs?: string[]): boolean {
  if (!researchedTechs || researchedTechs.length === 0) return false;
  return researchedTechs.includes(STONE_BRIDGE_TECH_ID);
}

export function computeBridgeBuildCost(
  sectionCount: number,
  material: BridgeMaterial,
  widthTier: BridgeWidthTier = 1,
  params?: Pick<GameParameters, 'bridgeConstruction'>,
): ResourceBundle {
  const secs = Math.max(MIN_BRIDGE_SECTIONS, Math.round(sectionCount));
  const tierCfg = params
    ? getBridgeTierConfig(params, material)
    : DEFAULT_BRIDGE_CONSTRUCTION[material];
  const c = createEmptyResources();
  for (const [rid, amt] of Object.entries(tierCfg.costPerTile)) {
    const val = Math.max(0, Math.round(amt ?? 0));
    if (val > 0) {
      c[rid as keyof ResourceBundle] = val * secs * widthTier;
    }
  }
  return c;
}

export function computeBridgeWidenCost(
  sectionCount: number,
  material: BridgeMaterial,
  params?: Pick<GameParameters, 'bridgeConstruction'>,
): ResourceBundle {
  return computeBridgeBuildCost(sectionCount, material, 1, params);
}

export function computeBridgeStoneUpgradeCost(
  sectionCount: number,
  widthTier: BridgeWidthTier,
  params?: Pick<GameParameters, 'bridgeConstruction'>,
): ResourceBundle {
  return computeBridgeBuildCost(sectionCount, 'stone', widthTier, params);
}

export function computeBridgeMaxHp(
  sectionCount: number,
  material: BridgeMaterial,
  widthTier: BridgeWidthTier,
  params?: Pick<GameParameters, 'bridgeConstruction'>,
): number {
  const secs = Math.max(MIN_BRIDGE_SECTIONS, Math.round(sectionCount));
  const tierCfg = params
    ? getBridgeTierConfig(params, material)
    : DEFAULT_BRIDGE_CONSTRUCTION[material];
  const hpPerTile = tierCfg.hpPerTile || (material === 'stone' ? 1400 : 400);
  const widthFactor = material === 'stone' ? 0.4 : 0.35;
  return Math.round(hpPerTile * secs * (1 + (widthTier - 1) * widthFactor));
}

export function computeBridgeBuildTimeSec(
  sectionCount: number,
  material: BridgeMaterial,
  params?: Pick<GameParameters, 'bridgeConstruction'>,
): number {
  const secs = Math.max(MIN_BRIDGE_SECTIONS, Math.round(sectionCount));
  const tierCfg = params
    ? getBridgeTierConfig(params, material)
    : DEFAULT_BRIDGE_CONSTRUCTION[material];
  const perTile = tierCfg.buildTimePerTileSec || (material === 'stone' ? 105 : 75);
  return Math.round(perTile * secs);
}

/** Lane offsets around the primary centerline for 1, 2, or 3 parallel bridge lanes */
export function getLaneOffsetsForWidthTier(widthTier: BridgeWidthTier): number[] {
  if (widthTier === 1) return [0];
  if (widthTier === 2) return [0, 1];
  return [-1, 0, 1];
}

export function buildBridgeGeometryTiles(
  bankA: BridgeGridPoint,
  stepX: number,
  stepY: number,
  perpX: number,
  perpY: number,
  sectionCount: number,
  widthTier: BridgeWidthTier,
  laneOffsetsOverride?: number[],
): {
  deckTiles: BridgeGridPoint[];
  portalTilesA: BridgeGridPoint[];
  portalTilesB: BridgeGridPoint[];
  bankB: BridgeGridPoint;
} {
  const laneOffsets = laneOffsetsOverride ?? getLaneOffsetsForWidthTier(widthTier);
  const deckTiles: BridgeGridPoint[] = [];
  const portalTilesA: BridgeGridPoint[] = [];
  const portalTilesB: BridgeGridPoint[] = [];
  const seenDeck = new Set<string>();
  const seenA = new Set<string>();
  const seenB = new Set<string>();

  const bankB: BridgeGridPoint = {
    x: bankA.x + stepX * (sectionCount + 1),
    y: bankA.y + stepY * (sectionCount + 1),
  };

  for (const lane of laneOffsets) {
    const ox = perpX * lane;
    const oy = perpY * lane;
    const pa = { x: bankA.x + ox, y: bankA.y + oy };
    const pb = { x: bankB.x + ox, y: bankB.y + oy };
    const ka = tileKey(pa.x, pa.y);
    const kb = tileKey(pb.x, pb.y);
    if (!seenA.has(ka)) {
      seenA.add(ka);
      portalTilesA.push(pa);
    }
    if (!seenB.has(kb)) {
      seenB.add(kb);
      portalTilesB.push(pb);
    }
    for (let s = 1; s <= sectionCount; s++) {
      const dx = bankA.x + stepX * s + ox;
      const dy = bankA.y + stepY * s + oy;
      const kd = tileKey(dx, dy);
      if (!seenDeck.has(kd)) {
        seenDeck.add(kd);
        deckTiles.push({ x: dx, y: dy });
      }
    }
  }

  return { deckTiles, portalTilesA, portalTilesB, bankB };
}

export interface BridgeBlueprintResult {
  valid: boolean;
  reason: string | null;
  cost: ResourceBundle;
  sectionCount: number;
  preview: BridgeStructure | null;
}

/**
 * Deterministic bank-to-bank bridge planner used both for live red/green client blueprint
 * and authoritative server validation. Never allows bridge crossroads or narrowing riverbanks.
 */
export function planBridgeBlueprint(opts: {
  bankAX: number;
  bankAY: number;
  targetX: number;
  targetY: number;
  material: BridgeMaterial;
  ownerUid: string;
  mapW: number;
  mapH: number;
  getTerrainAt: (gx: number, gy: number) => TerrainType;
  existingBridges: BridgeStructure[];
  isBlockedByBuilding?: (gx: number, gy: number) => boolean;
  params?: Pick<GameParameters, 'bridgeConstruction'>;
}): BridgeBlueprintResult {
  const {
    bankAX,
    bankAY,
    targetX,
    targetY,
    material,
    ownerUid,
    mapW,
    mapH,
    getTerrainAt,
    existingBridges,
    isBlockedByBuilding,
    params,
  } = opts;

  const emptyCost = computeBridgeBuildCost(MIN_BRIDGE_SECTIONS, material, 1, params);

  if (bankAX < 1 || bankAY < 1 || bankAX >= mapW - 1 || bankAY >= mapH - 1) {
    return {
      valid: false,
      reason: 'ნაპირი რუკის საზღვართან ძალიან ახლოსაა.',
      cost: emptyCost,
      sectionCount: MIN_BRIDGE_SECTIONS,
      preview: null,
    };
  }

  const startTerrain = getTerrainAt(bankAX, bankAY);
  if (!isValidBridgeBankTerrain(startTerrain)) {
    return {
      valid: false,
      reason: 'საწყისი წერტილი მდინარის მშრალ ნაპირზე უნდა იყოს.',
      cost: emptyCost,
      sectionCount: MIN_BRIDGE_SECTIONS,
      preview: null,
    };
  }
  if (isBlockedByBuilding?.(bankAX, bankAY)) {
    return {
      valid: false,
      reason: 'საწყისი ნაპირი დაკავებულია შენობით.',
      cost: emptyCost,
      sectionCount: MIN_BRIDGE_SECTIONS,
      preview: null,
    };
  }

  const rawDx = targetX - bankAX;
  const rawDy = targetY - bankAY;
  const rawLen = Math.hypot(rawDx, rawDy);

  // Pick the closest of the 8 directed steps (covering all 4 orientations: NW_SE, NE_SW, E_W, N_S)
  let bestSpec = BRIDGE_DIRECTION_SPECS[0];
  let bestDot = -Infinity;
  if (rawLen > 0.25) {
    const ux = rawDx / rawLen;
    const uy = rawDy / rawLen;
    for (const spec of BRIDGE_DIRECTION_SPECS) {
      const sl = Math.hypot(spec.stepX, spec.stepY);
      const dot = (spec.stepX / sl) * ux + (spec.stepY / sl) * uy;
      if (dot > bestDot) {
        bestDot = dot;
        bestSpec = spec;
      }
    }
  } else {
    // If cursor is still on bankA, aim toward the nearest adjacent river tile
    for (const spec of BRIDGE_DIRECTION_SPECS) {
      const nx = bankAX + spec.stepX;
      const ny = bankAY + spec.stepY;
      if (nx >= 0 && ny >= 0 && nx < mapW && ny < mapH && isRiverTerrain(getTerrainAt(nx, ny))) {
        bestSpec = spec;
        break;
      }
    }
  }

  // Build occupied bridge proximity set to forbid crossroads or touching bridges
  const existingDeckSet = new Set<string>();
  const existingBridgeNearSet = new Set<string>();
  for (const b of existingBridges) {
    for (const d of b.deckTiles) {
      existingDeckSet.add(tileKey(d.x, d.y));
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          existingBridgeNearSet.add(tileKey(d.x + ox, d.y + oy));
        }
      }
    }
  }

  // Trace from bankA along (stepX, stepY) across the FULL natural river width until hitting opposite land
  const waterTiles: BridgeGridPoint[] = [];
  let foundBankB: BridgeGridPoint | null = null;
  let failureReason: string | null = null;

  for (let step = 1; step <= MAX_BRIDGE_SECTIONS + 1; step++) {
    const cx = bankAX + bestSpec.stepX * step;
    const cy = bankAY + bestSpec.stepY * step;
    if (cx < 1 || cy < 1 || cx >= mapW - 1 || cy >= mapH - 1) {
      failureReason = 'მეორე ნაპირამდე ვერ აღწევს.';
      break;
    }

    const t = getTerrainAt(cx, cy);
    const ck = tileKey(cx, cy);

    if (t === 'bridge' || existingDeckSet.has(ck)) {
      failureReason = 'ხიდზე გზაჯვარედინი დაუშვებელია.';
      break;
    }

    if (isRiverTerrain(t)) {
      if (existingBridgeNearSet.has(ck)) {
        failureReason = 'სხვა ხიდთან გადაკვეთა ან მიბჯენა დაუშვებელია.';
        break;
      }
      waterTiles.push({ x: cx, y: cy });
      if (waterTiles.length > MAX_BRIDGE_SECTIONS) {
        failureReason = `მდინარე ამ მიმართულებით ძალიან ფართოა (მაქს. ${MAX_BRIDGE_SECTIONS} სექცია).`;
        break;
      }
      continue;
    }

    // Reached non-water tile!
    if (waterTiles.length === 0) {
      failureReason = 'მიმართე კურსორი მდინარის გავლით მოპირდაპირე ნაპირისკენ.';
      break;
    }

    if (!isValidBridgeBankTerrain(t)) {
      failureReason = 'მეორე ნაპირი დაბრკოლებულია (მთა, ტყე ან საბადო).';
      break;
    }
    if (isBlockedByBuilding?.(cx, cy)) {
      failureReason = 'მეორე ნაპირი დაკავებულია შენობით.';
      break;
    }

    foundBankB = { x: cx, y: cy };
    break;
  }

  // Also check if user dragged far enough toward bankB (so dragging into mid-river stays RED until reaching opposite bank!)
  const sectionCount = Math.max(
    MIN_BRIDGE_SECTIONS,
    waterTiles.length > 0 ? waterTiles.length : Math.min(4, Math.max(2, Math.round(rawLen))),
  );
  const cost = computeBridgeBuildCost(sectionCount, material, 1, params);

  const previewSections = foundBankB
    ? waterTiles.length
    : Math.max(
        MIN_BRIDGE_SECTIONS,
        Math.min(MAX_BRIDGE_SECTIONS, Math.max(waterTiles.length, Math.round(rawLen))),
      );

  const geom = buildBridgeGeometryTiles(
    { x: bankAX, y: bankAY },
    bestSpec.stepX,
    bestSpec.stepY,
    bestSpec.perpX,
    bestSpec.perpY,
    previewSections,
    1,
  );

  const preview: BridgeStructure = {
    id: `blueprint_${bankAX}_${bankAY}_${geom.bankB.x}_${geom.bankB.y}`,
    ownerUid,
    bankA: { x: bankAX, y: bankAY },
    bankB: geom.bankB,
    orientation: bestSpec.orientation,
    stepX: bestSpec.stepX,
    stepY: bestSpec.stepY,
    perpX: bestSpec.perpX,
    perpY: bestSpec.perpY,
    sectionCount: previewSections,
    widthTier: 1,
    material,
    completed: false,
    buildProgress: 0,
    hp: computeBridgeMaxHp(previewSections, material, 1, params),
    maxHp: computeBridgeMaxHp(previewSections, material, 1, params),
    deckTiles: geom.deckTiles,
    portalTilesA: geom.portalTilesA,
    portalTilesB: geom.portalTilesB,
  };

  if (failureReason) {
    return {
      valid: false,
      reason: failureReason,
      cost,
      sectionCount: previewSections,
      preview,
    };
  }

  if (!foundBankB) {
    return {
      valid: false,
      reason: 'მეორე ნაპირს სწორად უნდა მიებას.',
      cost,
      sectionCount: previewSections,
      preview,
    };
  }

  if (waterTiles.length < MIN_BRIDGE_SECTIONS) {
    return {
      valid: false,
      reason: `ხიდს სჭირდება მინიმუმ ${MIN_BRIDGE_SECTIONS} წყლის სექცია.`,
      cost,
      sectionCount: previewSections,
      preview,
    };
  }

  // Ensure cursor actually reached close to or across the river onto Bank B
  const bankDistFromA = Math.hypot(foundBankB.x - bankAX, foundBankB.y - bankAY);
  const cursorProjAlong =
    (rawDx * bestSpec.stepX + rawDy * bestSpec.stepY) /
    Math.hypot(bestSpec.stepX, bestSpec.stepY);
  const cursorPerpDist =
    Math.abs(rawDx * bestSpec.perpX + rawDy * bestSpec.perpY) /
    Math.hypot(bestSpec.perpX, bestSpec.perpY);

  if (cursorProjAlong < bankDistFromA - 1.15 || cursorPerpDist > Math.max(2.4, bankDistFromA * 0.45)) {
    return {
      valid: false,
      reason: 'მიიყვანე კურსორი მოპირდაპირე ნაპირამდე.',
      cost,
      sectionCount: waterTiles.length,
      preview,
    };
  }

  return {
    valid: true,
    reason: null,
    cost: computeBridgeBuildCost(waterTiles.length, material, 1, params),
    sectionCount: waterTiles.length,
    preview,
  };
}

/**
 * Validate widening a bridge from widthTier 1->2 or 2->3.
 * Returns the expanded deck & portal tiles or a Georgian error message.
 */
export function planBridgeWiden(opts: {
  bridge: BridgeStructure;
  mapW: number;
  mapH: number;
  getTerrainAt: (gx: number, gy: number) => TerrainType;
  existingBridges: BridgeStructure[];
  isBlockedByBuilding?: (gx: number, gy: number) => boolean;
}): {
  ok: boolean;
  error?: string;
  nextWidthTier?: BridgeWidthTier;
  deckTiles?: BridgeGridPoint[];
  portalTilesA?: BridgeGridPoint[];
  portalTilesB?: BridgeGridPoint[];
} {
  const { bridge, mapW, mapH, getTerrainAt, existingBridges, isBlockedByBuilding } = opts;
  if (bridge.widthTier >= 3) {
    return { ok: false, error: 'ხიდი უკვე მაქსიმალურ სიგანეზეა (3 ზოლი).' };
  }

  const nextWidthTier: BridgeWidthTier = bridge.widthTier === 1 ? 2 : 3;
  const ownDeckSet = new Set(bridge.deckTiles.map((p) => tileKey(p.x, p.y)));
  const otherBridgeNearSet = new Set<string>();
  for (const ob of existingBridges) {
    if (ob.id === bridge.id) continue;
    for (const d of ob.deckTiles) {
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          otherBridgeNearSet.add(tileKey(d.x + ox, d.y + oy));
        }
      }
    }
  }

  // Try candidate lane offset configurations (for 1->2 try +1 then -1; for 2->3 use [-1, 0, +1])
  const candidateOffsets: number[][] =
    nextWidthTier === 2
      ? [
          [0, 1],
          [0, -1],
        ]
      : [[-1, 0, 1]];

  for (const lanes of candidateOffsets) {
    const geom = buildBridgeGeometryTiles(
      bridge.bankA,
      bridge.stepX,
      bridge.stepY,
      bridge.perpX,
      bridge.perpY,
      bridge.sectionCount,
      nextWidthTier,
      lanes,
    );

    let allClear = true;
    for (const d of geom.deckTiles) {
      if (d.x < 1 || d.y < 1 || d.x >= mapW - 1 || d.y >= mapH - 1) {
        allClear = false;
        break;
      }
      const dk = tileKey(d.x, d.y);
      if (ownDeckSet.has(dk)) continue;
      if (otherBridgeNearSet.has(dk)) {
        allClear = false;
        break;
      }
      const t = getTerrainAt(d.x, d.y);
      if (t !== 'river' && !isValidBridgeBankTerrain(t)) {
        allClear = false;
        break;
      }
      if (isBlockedByBuilding?.(d.x, d.y)) {
        allClear = false;
        break;
      }
    }

    if (allClear) {
      for (const p of [...geom.portalTilesA, ...geom.portalTilesB]) {
        if (p.x < 1 || p.y < 1 || p.x >= mapW - 1 || p.y >= mapH - 1) {
          allClear = false;
          break;
        }
        const t = getTerrainAt(p.x, p.y);
        if (!isValidBridgeBankTerrain(t) || isBlockedByBuilding?.(p.x, p.y)) {
          allClear = false;
          break;
        }
      }
    }

    if (allClear) {
      return {
        ok: true,
        nextWidthTier,
        deckTiles: geom.deckTiles,
        portalTilesA: geom.portalTilesA,
        portalTilesB: geom.portalTilesB,
      };
    }
  }

  return {
    ok: false,
    error: 'გასაფართოებელი გვერდითი ზოლი დაკავებულია (კლდე, ტყე, შენობა ან სხვა ხიდი).',
  };
}

/**
 * Extract initial pre-built narrow wooden bridges (widthTier = 1, material = 'wood')
 * directly from the base terrain grid's contiguous 'bridge' spans.
 */
export function extractInitialBridgesFromGrid(
  mapW: number,
  mapH: number,
  getTerrainAt: (gx: number, gy: number) => TerrainType,
  ownerUid = 'neutral',
): BridgeStructure[] {
  const visited = new Uint8Array(mapW * mapH);
  const bridges: BridgeStructure[] = [];

  for (let y = 0; y < mapH; y++) {
    for (let x = 0; x < mapW; x++) {
      const idx = y * mapW + x;
      if (visited[idx]) continue;
      if (getTerrainAt(x, y) !== 'bridge') continue;

      const cells: BridgeGridPoint[] = [];
      const q: BridgeGridPoint[] = [{ x, y }];
      visited[idx] = 1;
      let minX = x;
      let maxX = x;
      let minY = y;
      let maxY = y;

      while (q.length > 0) {
        const cur = q.shift()!;
        cells.push(cur);
        if (cur.x < minX) minX = cur.x;
        if (cur.x > maxX) maxX = cur.x;
        if (cur.y < minY) minY = cur.y;
        if (cur.y > maxY) maxY = cur.y;

        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]) {
          const nx = cur.x + dx;
          const ny = cur.y + dy;
          if (nx < 0 || ny < 0 || nx >= mapW || ny >= mapH) continue;
          const nIdx = ny * mapW + nx;
          if (visited[nIdx]) continue;
          if (getTerrainAt(nx, ny) === 'bridge') {
            visited[nIdx] = 1;
            q.push({ x: nx, y: ny });
          }
        }
      }

      // Determine whether this pre-built span runs along Grid-X (NW_SE) or Grid-Y (NE_SW)
      const spanX = maxX - minX + 1;
      const spanY = maxY - minY + 1;

      // Count road neighbors on X-ends vs Y-ends
      let roadOnXEnds = 0;
      let roadOnYEnds = 0;
      for (const c of cells) {
        if (c.x === minX && isRoadTerrain(getTerrainAt(c.x - 1, c.y))) roadOnXEnds++;
        if (c.x === maxX && isRoadTerrain(getTerrainAt(c.x + 1, c.y))) roadOnXEnds++;
        if (c.y === minY && isRoadTerrain(getTerrainAt(c.x, c.y - 1))) roadOnYEnds++;
        if (c.y === maxY && isRoadTerrain(getTerrainAt(c.x, c.y + 1))) roadOnYEnds++;
      }

      const isGridX = roadOnXEnds > roadOnYEnds || (roadOnXEnds === roadOnYEnds && spanX >= spanY);
      const stepX = isGridX ? 1 : 0;
      const stepY = isGridX ? 0 : 1;
      const perpX = isGridX ? 0 : 1;
      const perpY = isGridX ? 1 : 0;
      const orientation: BridgeOrientation = isGridX ? 'NW_SE' : 'NE_SW';

      const sectionCount = Math.max(MIN_BRIDGE_SECTIONS, isGridX ? spanX : spanY);
      const widthCount = isGridX ? spanY : spanX;
      const widthTier: BridgeWidthTier = widthCount >= 3 ? 3 : widthCount === 2 ? 2 : 1;

      const bankA: BridgeGridPoint = isGridX
        ? { x: minX - 1, y: minY }
        : { x: minX, y: minY - 1 };

      const geom = buildBridgeGeometryTiles(
        bankA,
        stepX,
        stepY,
        perpX,
        perpY,
        sectionCount,
        widthTier,
      );

      // Always start initial map bridges as narrow wooden bridges (wood, completed)
      const maxHp = computeBridgeMaxHp(sectionCount, 'wood', widthTier);
      bridges.push({
        id: `bridge_init_${bankA.x}_${bankA.y}_${orientation}`,
        ownerUid,
        bankA,
        bankB: geom.bankB,
        orientation,
        stepX,
        stepY,
        perpX,
        perpY,
        sectionCount,
        widthTier,
        material: 'wood',
        completed: true,
        buildProgress: 1,
        hp: maxHp,
        maxHp,
        isPreBuilt: true,
        deckTiles: cells.length > 0 ? cells : geom.deckTiles,
        portalTilesA: geom.portalTilesA,
        portalTilesB: geom.portalTilesB,
      });
    }
  }

  return bridges;
}

/**
 * Fast spatial lookup index for strict lateral bridge collision enforcement.
 * Units may ONLY enter or leave a bridge deck via its bankA/bankB end portals,
 * never sideways or diagonally over bridge railings!
 */
export interface BridgeCollisionIndex {
  deckMap: Map<string, BridgeStructure>;
  portalMapA: Map<string, Set<string>>; // bridgeId -> Set<tileKey>
  portalMapB: Map<string, Set<string>>; // bridgeId -> Set<tileKey>
  endDeckMapA: Map<string, Set<string>>; // bridgeId -> deck tiles directly touching bankA
  endDeckMapB: Map<string, Set<string>>; // bridgeId -> deck tiles directly touching bankB
}

export function buildBridgeCollisionIndex(bridges: BridgeStructure[]): BridgeCollisionIndex {
  const deckMap = new Map<string, BridgeStructure>();
  const portalMapA = new Map<string, Set<string>>();
  const portalMapB = new Map<string, Set<string>>();
  const endDeckMapA = new Map<string, Set<string>>();
  const endDeckMapB = new Map<string, Set<string>>();

  for (const b of bridges) {
    const pA = new Set(b.portalTilesA.map((p) => tileKey(p.x, p.y)));
    const pB = new Set(b.portalTilesB.map((p) => tileKey(p.x, p.y)));
    const eA = new Set<string>();
    const eB = new Set<string>();

    for (const p of b.portalTilesA) {
      eA.add(tileKey(p.x + b.stepX, p.y + b.stepY));
    }
    for (const p of b.portalTilesB) {
      eB.add(tileKey(p.x - b.stepX, p.y - b.stepY));
    }

    for (const d of b.deckTiles) {
      deckMap.set(tileKey(d.x, d.y), b);
    }

    portalMapA.set(b.id, pA);
    portalMapB.set(b.id, pB);
    endDeckMapA.set(b.id, eA);
    endDeckMapB.set(b.id, eB);
  }

  return { deckMap, portalMapA, portalMapB, endDeckMapA, endDeckMapB };
}

/**
 * Strictly validates a tile-to-tile step against all bridge side railings and portals.
 * Prevents units from jumping off mid-bridge onto land/water OR stepping diagonally past bridge corners.
 */
export function isBridgeStepAllowed(
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  index: BridgeCollisionIndex,
  options?: { isHeavyArtillery?: boolean; woodenBlocksHeavyArtillery?: boolean },
): boolean {
  const fk = tileKey(fromX, fromY);
  const tk = tileKey(toX, toY);
  const fromBridge = index.deckMap.get(fk);
  const toBridge = index.deckMap.get(tk);

  // Unfinished bridge decks are strictly impassable
  if (toBridge && !toBridge.completed) return false;

  // Heavy artillery cannot cross wooden bridges (JSON: blocks_heavy_artillery: true)
  const blockWooden = options?.woodenBlocksHeavyArtillery ?? true;
  if (
    options?.isHeavyArtillery &&
    blockWooden &&
    toBridge &&
    toBridge.material === 'wood'
  ) {
    return false;
  }

  if (!fromBridge && !toBridge) {
    // Prevent diagonal corner-cutting across an adjacent bridge's railing
    if (fromX !== toX && fromY !== toY) {
      const b1 = index.deckMap.get(tileKey(toX, fromY));
      const b2 = index.deckMap.get(tileKey(fromX, toY));
      if (b1 || b2) return false;
    }
    return true;
  }

  if (fromBridge && toBridge) {
    // Both tiles on the SAME completed bridge: allow movement along deck/lanes
    if (fromBridge.id === toBridge.id) {
      if (!toBridge.completed) return false;
      // On cardinal bridges, prevent diagonal steps from clipping across an off-deck corner
      if (
        fromBridge.stepX * fromBridge.stepY === 0 &&
        fromX !== toX &&
        fromY !== toY
      ) {
        const c1 = index.deckMap.get(tileKey(toX, fromY));
        const c2 = index.deckMap.get(tileKey(fromX, toY));
        if (c1?.id !== fromBridge.id || c2?.id !== fromBridge.id) {
          return false;
        }
      }
      return true;
    }
    return false;
  }

  if (fromBridge && !toBridge) {
    // Exiting a bridge deck onto land: STRICTLY allowed ONLY from end-section deck to matching bank portal!
    const inPortA = index.portalMapA.get(fromBridge.id)?.has(tk) ?? false;
    const inEndA = index.endDeckMapA.get(fromBridge.id)?.has(fk) ?? false;
    if (inPortA && inEndA) {
      // Must exit along the bridge axis (not sideways)
      return fromX - fromBridge.stepX === toX && fromY - fromBridge.stepY === toY;
    }

    const inPortB = index.portalMapB.get(fromBridge.id)?.has(tk) ?? false;
    const inEndB = index.endDeckMapB.get(fromBridge.id)?.has(fk) ?? false;
    if (inPortB && inEndB) {
      return fromX + fromBridge.stepX === toX && fromY + fromBridge.stepY === toY;
    }

    return false;
  }

  // Entering a bridge deck from land (!fromBridge && toBridge): STRICTLY via matching bank portal only!
  if (toBridge) {
    const inPortA = index.portalMapA.get(toBridge.id)?.has(fk) ?? false;
    const inEndA = index.endDeckMapA.get(toBridge.id)?.has(tk) ?? false;
    if (inPortA && inEndA) {
      return fromX + toBridge.stepX === toX && fromY + toBridge.stepY === toY;
    }

    const inPortB = index.portalMapB.get(toBridge.id)?.has(fk) ?? false;
    const inEndB = index.endDeckMapB.get(toBridge.id)?.has(tk) ?? false;
    if (inPortB && inEndB) {
      return fromX - toBridge.stepX === toX && fromY - toBridge.stepY === toY;
    }

    return false;
  }

  return true;
}

/**
 * Clamps a continuous unit position (x, y) strictly inside the visual lateral railings
 * of a bridge (matching bridgeRenderer.ts deck half-widths for 1/2/3-lane cardinal & diagonal spans).
 */
export function clampPositionInsideBridgeRailing(
  x: number,
  y: number,
  bridge: BridgeStructure,
): { x: number; y: number } {
  let sumX = 0;
  let sumY = 0;
  for (const d of bridge.deckTiles) {
    sumX += d.x;
    sumY += d.y;
  }
  const cx = sumX / Math.max(1, bridge.deckTiles.length);
  const cy = sumY / Math.max(1, bridge.deckTiles.length);

  const uLen = Math.hypot(bridge.stepX, bridge.stepY) || 1;
  const vLen = Math.hypot(bridge.perpX, bridge.perpY) || 1;
  const ux = bridge.stepX / uLen;
  const uy = bridge.stepY / uLen;
  const vx = bridge.perpX / vLen;
  const vy = bridge.perpY / vLen;

  const rx = x - cx;
  const ry = y - cy;
  const projU = rx * ux + ry * uy;
  const projV = rx * vx + ry * vy;

  // Match bridgeRenderer.ts visual deck half-widths minus timber/stone railing parapet width
  let minV = Infinity;
  let maxV = -Infinity;
  for (const d of bridge.deckTiles) {
    const pv = (d.x - cx) * vx + (d.y - cy) * vy;
    if (pv < minV) minV = pv;
    if (pv > maxV) maxV = pv;
  }

  const visualHalfW =
    bridge.widthTier === 3 ? 1.42 : bridge.widthTier === 2 ? 0.95 : 0.46;
  const railingMargin = bridge.material === 'stone' ? 0.25 : 0.22;
  const maxVisualWalkHalfW = Math.max(0.16, visualHalfW - railingMargin);
  const tileWalkHalfW = (maxV - minV) * 0.5 + 0.22;
  const effectiveHalfW = Math.min(maxVisualWalkHalfW, tileWalkHalfW);
  const clampedV = Math.max(-effectiveHalfW, Math.min(effectiveHalfW, projV));

  return {
    x: cx + ux * projU + vx * clampedV,
    y: cy + uy * projU + vy * clampedV,
  };
}

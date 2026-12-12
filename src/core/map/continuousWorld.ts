import {
  GEORGIA_RIVERS,
  MUNICIPALITY_MAP,
  VILLAGE_GRID_SIZE,
  VILLAGE_MAP,
} from './georgiaHierarchy.ts';

type GeorgiaRiverDef = (typeof GEORGIA_RIVERS)[number];

export interface ContinuousRiverSample {
  vx: number;
  vy: number;
  halfWidth: number;
  tx: number;
  ty: number;
}

export interface ContinuousRoadPolyline {
  kind: 'central' | 'village';
  /** Central = 2 tiles wide; Village = 1 tile wide */
  width: 1 | 2;
  /** Polyline vertices in continuous village coordinates [0 .. totalW-1] */
  points: Array<{ vx: number; vy: number }>;
}

export interface ContinuousVillageLayout {
  villageId: string;
  slotW: number;
  slotH: number;
  gridCols: number;
  gridRows: number;
  totalW: number;
  totalH: number;
  hasRiver: boolean;
  riverName: string | null;
  /** Dense continuous samples of river centerline in [0..totalW] x [0..totalH] */
  riverSamples: ContinuousRiverSample[];
  /** Coarse polyline for fast atlas rendering */
  riverPolyline: Array<{ vx: number; vy: number; width: number }>;
  /** Spatial grid index for O(1) slot river rasterization */
  roads: ContinuousRoadPolyline[];
}

const layoutCache = new Map<string, ContinuousVillageLayout>();
const MAX_LAYOUT_CACHE = 48;

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function evalCatmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

function closestPointOnSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): { dist: number; t: number; cx: number; cy: number; tx: number; ty: number } {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  const t = lenSq > 1e-6 ? clamp(((px - ax) * dx + (py - ay) * dy) / lenSq, 0, 1) : 0;
  const cx = ax + dx * t;
  const cy = ay + dy * t;
  const len = Math.sqrt(lenSq) || 1;
  return {
    dist: Math.hypot(px - cx, py - cy),
    t,
    cx,
    cy,
    tx: dx / len,
    ty: dy / len,
  };
}

interface MatchedRiverTrajectory {
  river: GeorgiaRiverDef;
  distSvg: number;
  tx: number;
  ty: number;
  signedSide: number;
}

function findRealRiverForVillage(villageId: string): MatchedRiverTrajectory | null {
  const v = VILLAGE_MAP.get(villageId);
  if (!v) return null;

  const riverByName = new Map<string, GeorgiaRiverDef>();
  for (const r of GEORGIA_RIVERS) {
    riverByName.set(r.name, r);
  }

  let best: MatchedRiverTrajectory | null = null;

  const inspectRiver = (river: GeorgiaRiverDef) => {
    const pts = river.points;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const seg = closestPointOnSegment(v.x, v.y, a.x, a.y, b.x, b.y);
      // Cross product sign indicates which side of river valley this village sits on
      const cross = (v.x - seg.cx) * seg.ty - (v.y - seg.cy) * seg.tx;
      if (!best || seg.dist < best.distSvg) {
        best = {
          river,
          distSvg: seg.dist,
          tx: seg.tx,
          ty: seg.ty,
          signedSide: cross >= 0 ? 1 : -1,
        };
      }
    }
  };

  // First prefer explicitly named municipality rivers when present
  if (v.riverNames.length > 0) {
    for (const rName of v.riverNames) {
      const r = riverByName.get(rName);
      if (r) inspectRiver(r);
    }
    if (best) return best;
  }

  // Otherwise check proximity to all 14 real Georgian river trajectories
  for (const r of GEORGIA_RIVERS) {
    inspectRiver(r);
  }

  if (best && (best as MatchedRiverTrajectory).distSvg <= 22) {
    return best;
  }

  return null;
}

function getMajorRiverWidthRange(riverId: string): { minW: number; maxW: number } {
  switch (riverId) {
    case 'mtkvari':
    case 'rioni':
      return { minW: 4.0, maxW: 9.8 };
    case 'enguri':
    case 'alazani':
    case 'chorokhi':
      return { minW: 3.2, maxW: 8.6 };
    case 'aragvi':
    case 'iori':
    case 'tskhenistskali':
    case 'khrami':
      return { minW: 2.5, maxW: 7.0 };
    default:
      return { minW: 2.0, maxW: 5.8 };
  }
}

/**
 * Computes the continuous 10x10 village mosaic layout (2560x2560 for 256x256 sectors)
 * with Georgia's real rivers (2..10 tiles wide, smooth transitions) FIRST,
 * and hierarchical central (2-tile) + village (1-tile) road networks.
 */
export function getContinuousVillageLayout(
  villageId: string,
  slotW = 256,
  slotH = 256,
): ContinuousVillageLayout {
  const key = `${villageId}|${slotW}x${slotH}`;
  const cached = layoutCache.get(key);
  if (cached) return cached;

  const gridCols = VILLAGE_GRID_SIZE;
  const gridRows = VILLAGE_GRID_SIZE;
  const totalW = slotW * gridCols;
  const totalH = slotH * gridRows;
  const seed = hashString(villageId || 'default_village');
  const phase = ((seed % 6283) / 1000);
  const vMeta = VILLAGE_MAP.get(villageId);

  const riverMatch = findRealRiverForVillage(villageId);
  const hasRiver = Boolean(riverMatch || vMeta?.hasMajorRiver);
  const riverSamples: ContinuousRiverSample[] = [];
  const riverPolyline: Array<{ vx: number; vy: number; width: number }> = [];

  if (hasRiver) {
    // Tangent along real Georgian river bearing
    let dirX = riverMatch?.tx ?? 0.65;
    let dirY = riverMatch?.ty ?? 0.76;
    const dLen = Math.hypot(dirX, dirY) || 1;
    dirX /= dLen;
    dirY /= dLen;
    const perpX = -dirY;
    const perpY = dirX;

    // Position the river sweep smoothly across the 10x10 mosaic so ~25-40% of slots have river reaches
    // while adjacent terrain remains rich open meadow, hills, and forests.
    const shiftFrac = (((seed >> 4) % 31) - 15) * 0.012;
    const centerVx = totalW * (0.5 + perpX * shiftFrac);
    const centerVy = totalH * (0.5 + perpY * shiftFrac);

    const span = Math.max(totalW, totalH) * 0.85;
    const ctrlPts: Array<[number, number]> = [];
    const ctrlCount = 7;
    for (let i = 0; i < ctrlCount; i++) {
      const u = i / (ctrlCount - 1); // 0..1
      const s = (u - 0.5) * 2 * span;
      // Smooth serpentine meanders proportional to village scale
      const meanderAmp = totalW * (0.11 + ((seed >> 9) % 7) * 0.012);
      const lat =
        Math.sin(u * Math.PI * 2.1 + phase) * meanderAmp +
        Math.cos(u * Math.PI * 3.6 - phase * 0.6) * (meanderAmp * 0.36);
      ctrlPts.push([
        centerVx + dirX * s + perpX * lat,
        centerVy + dirY * s + perpY * lat,
      ]);
    }

    const riverId = riverMatch?.river.id ?? 'aragvi';
    const { minW, maxW } = getMajorRiverWidthRange(riverId);
    const segs = ctrlPts.length - 1;
    // Scale sample density proportionally with total village size so consecutive points are <= 1 tile apart
    const stepsPerSeg = Math.max(180, Math.ceil((span * 2.2) / segs));
    const polyStride = Math.max(6, Math.round(stepsPerSeg / 24));
    const totalSamples = segs * stepsPerSeg;

    for (let s = 0; s < segs; s++) {
      const p0 = ctrlPts[Math.max(0, s - 1)];
      const p1 = ctrlPts[s];
      const p2 = ctrlPts[s + 1];
      const p3 = ctrlPts[Math.min(segs, s + 2)];
      const startI = s === 0 ? 0 : 1;
      for (let i = startI; i <= stepsPerSeg; i++) {
        const localT = i / stepsPerSeg;
        const u = (s * stepsPerSeg + i) / totalSamples;
        const vx = evalCatmullRom(p0[0], p1[0], p2[0], p3[0], localT);
        const vy = evalCatmullRom(p0[1], p1[1], p2[1], p3[1], localT);

        // Smooth ("პლავნი") width transition clamped strictly within [2.0, 10.0] tiles
        const wNorm =
          0.5 +
          0.32 * Math.sin(u * Math.PI * 3.0 + phase * 1.1) +
          0.18 * Math.cos(u * Math.PI * 5.2 - phase * 0.5);
        const fullWidthTiles = clamp(minW + clamp(wNorm, 0, 1) * (maxW - minW), 2.0, 10.0);
        const halfWidth = fullWidthTiles * 0.5;

        const prev = riverSamples[riverSamples.length - 1];
        let tx = dirX;
        let ty = dirY;
        if (prev) {
          const dx = vx - prev.vx;
          const dy = vy - prev.vy;
          const len = Math.hypot(dx, dy);
          if (len > 1e-4) {
            tx = dx / len;
            ty = dy / len;
          }
        }

        riverSamples.push({ vx, vy, halfWidth, tx, ty });
        if ((riverSamples.length - 1) % polyStride === 0) {
          riverPolyline.push({ vx, vy, width: fullWidthTiles });
        }
      }
    }
    const lastSample = riverSamples[riverSamples.length - 1];
    const lastPoly = riverPolyline[riverPolyline.length - 1];
    if (
      lastSample &&
      (!lastPoly || Math.hypot(lastSample.vx - lastPoly.vx, lastSample.vy - lastPoly.vy) > 1)
    ) {
      riverPolyline.push({
        vx: lastSample.vx,
        vy: lastSample.vy,
        width: lastSample.halfWidth * 2,
      });
    }
  }

  // ---------------------------------------------------------------------------
  // Continuous Road Network:
  //   1) Central Trunk Highway (width = 2 tiles) connecting Regions -> Municipalities -> Villages
  //   2) Village Internal Lanes (width = 1 tile) branching across 10x10 slots
  // Both snap cleanly orthogonal when crossing river channels so wooden bridges match width (1 or 2).
  // ---------------------------------------------------------------------------
  const roads: ContinuousRoadPolyline[] = [];

  // Determine real geographic bearing from neighboring municipality / center
  const muni = vMeta ? MUNICIPALITY_MAP.get(vMeta.municipalityId) : undefined;
  let trunkDx = 1;
  let trunkDy = 0.28;
  if (vMeta && muni) {
    const dx = muni.x - vMeta.x;
    const dy = muni.y - vMeta.y;
    const len = Math.hypot(dx, dy);
    if (len > 1) {
      trunkDx = dx / len;
      trunkDy = dy / len;
    } else {
      const ang = ((seed % 180) * Math.PI) / 180;
      trunkDx = Math.cos(ang);
      trunkDy = Math.sin(ang);
    }
  }

  const horizontalDominant = Math.abs(trunkDx) >= Math.abs(trunkDy);

  // Primary Central Trunk Highway (2 tiles wide) flowing continuously across the entire 10x10 village
  const centralMidA = clamp(
    Math.round(totalH * (0.28 + ((seed % 19) * 0.01))),
    Math.round(slotH * 1.4),
    totalH - Math.round(slotH * 1.4),
  );
  const centralMidB = clamp(
    Math.round(totalW * (0.64 - (((seed >> 5) % 17) * 0.01))),
    Math.round(slotW * 1.6),
    totalW - Math.round(slotW * 1.6),
  );

  if (horizontalDominant) {
    // Runs West <-> East across all 10 slot columns through varied rows
    const yLeft = clamp(Math.round(slotH * (2.45 + ((seed % 3) * 0.9))), slotH, totalH - slotH);
    const yMid1 = clamp(Math.round(slotH * (3.55 + ((seed >> 3) % 3) * 0.7)), slotH, totalH - slotH);
    const yMid2 = clamp(Math.round(slotH * (5.45 - ((seed >> 6) % 2) * 0.8)), slotH, totalH - slotH);
    const yRight = clamp(Math.round(slotH * (4.45 + ((seed >> 8) % 3) * 0.8)), slotH, totalH - slotH);

    roads.push({
      kind: 'central',
      width: 2,
      points: [
        { vx: 0, vy: yLeft },
        { vx: Math.round(totalW * 0.24), vy: yMid1 },
        { vx: Math.round(totalW * 0.56), vy: yMid2 },
        { vx: Math.round(totalW * 0.82), vy: yRight },
        { vx: totalW - 1, vy: yRight },
      ],
    });

    // Secondary Central Spur (North <-> South inter-village connector, width = 2)
    roads.push({
      kind: 'central',
      width: 2,
      points: [
        { vx: centralMidB, vy: 0 },
        { vx: centralMidB, vy: yMid2 },
        { vx: clamp(centralMidB - Math.round(slotW * 1.15), slotW, totalW - slotW), vy: totalH - 1 },
      ],
    });
  } else {
    // Runs North <-> South across all 10 slot rows
    const xTop = clamp(Math.round(slotW * (3.45 + ((seed % 3) * 0.8))), slotW, totalW - slotW);
    const xMid1 = clamp(Math.round(slotW * (4.55 + ((seed >> 3) % 3) * 0.6)), slotW, totalW - slotW);
    const xMid2 = clamp(Math.round(slotW * (6.35 - ((seed >> 6) % 2) * 0.7)), slotW, totalW - slotW);
    const xBot = clamp(Math.round(slotW * (5.45 + ((seed >> 8) % 3) * 0.7)), slotW, totalW - slotW);

    roads.push({
      kind: 'central',
      width: 2,
      points: [
        { vx: xTop, vy: 0 },
        { vx: xMid1, vy: Math.round(totalH * 0.28) },
        { vx: xMid2, vy: Math.round(totalH * 0.62) },
        { vx: xBot, vy: totalH - 1 },
      ],
    });

    // Secondary Central Spur (West <-> East inter-village connector, width = 2)
    roads.push({
      kind: 'central',
      width: 2,
      points: [
        { vx: 0, vy: centralMidA },
        { vx: xMid1, vy: centralMidA },
        { vx: totalW - 1, vy: clamp(centralMidA + Math.round(slotH * 0.9), slotH, totalH - slotH) },
      ],
    });
  }

  // Village Roads (width = 1 tile): continuous grid & curved country lanes linking slots smoothly
  const rowLanes = [1.48, 3.48, 6.52, 8.52];
  const colLanes = [1.52, 4.48, 7.52];

  for (let i = 0; i < rowLanes.length; i++) {
    const baseY = Math.round(rowLanes[i] * slotH + (((seed >> (i * 2)) % 9) - 4) * 3);
    const midY = clamp(
      baseY + ((i % 2 === 0 ? 1 : -1) * Math.round(slotH * 0.28)),
      12,
      totalH - 13,
    );
    roads.push({
      kind: 'village',
      width: 1,
      points: [
        { vx: 0, vy: clamp(baseY, 12, totalH - 13) },
        { vx: Math.round(totalW * 0.35), vy: midY },
        { vx: Math.round(totalW * 0.72), vy: clamp(baseY, 12, totalH - 13) },
        { vx: totalW - 1, vy: midY },
      ],
    });
  }

  for (let j = 0; j < colLanes.length; j++) {
    const baseX = Math.round(colLanes[j] * slotW + (((seed >> (j * 3 + 1)) % 9) - 4) * 3);
    const midX = clamp(
      baseX + ((j % 2 === 0 ? -1 : 1) * Math.round(slotW * 0.26)),
      12,
      totalW - 13,
    );
    roads.push({
      kind: 'village',
      width: 1,
      points: [
        { vx: clamp(baseX, 12, totalW - 13), vy: 0 },
        { vx: midX, vy: Math.round(totalH * 0.42) },
        { vx: clamp(baseX, 12, totalW - 13), vy: Math.round(totalH * 0.78) },
        { vx: midX, vy: totalH - 1 },
      ],
    });
  }

  const layout: ContinuousVillageLayout = {
    villageId,
    slotW,
    slotH,
    gridCols,
    gridRows,
    totalW,
    totalH,
    hasRiver,
    riverName: riverMatch?.river.name ?? (vMeta?.riverNames[0] || null),
    riverSamples,
    riverPolyline,
    roads,
  };

  if (layoutCache.size >= MAX_LAYOUT_CACHE) {
    const oldest = layoutCache.keys().next().value;
    if (oldest) layoutCache.delete(oldest);
  }
  layoutCache.set(key, layout);
  return layout;
}

/**
 * Evaluates exact distance from continuous village coord (vx, vy) to the village river centerline.
 * Returns null if this village has no river or is far outside any reach.
 */
export function sampleVillageRiverDistance(
  layout: ContinuousVillageLayout,
  vx: number,
  vy: number,
): { dist: number; halfWidth: number; tx: number; ty: number } | null {
  if (!layout.hasRiver || layout.riverSamples.length === 0) return null;
  const samples = layout.riverSamples;
  if (samples.length === 1) {
    const s = samples[0];
    return {
      dist: Math.hypot(vx - s.vx, vy - s.vy),
      halfWidth: s.halfWidth,
      tx: s.tx,
      ty: s.ty,
    };
  }
  // Coarse point scan every 8th sample, then refine along consecutive capsule segments
  let bestIdx = 0;
  let bestDistSq = Infinity;
  for (let i = 0; i < samples.length; i += 8) {
    const s = samples[i];
    const dx = vx - s.vx;
    const dy = vy - s.vy;
    const dSq = dx * dx + dy * dy;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestIdx = i;
    }
  }
  const loSeg = Math.max(0, bestIdx - 12);
  const hiSeg = Math.min(samples.length - 2, bestIdx + 12);
  let bestSegDist = Infinity;
  let bestHalfWidth = samples[bestIdx].halfWidth;
  let bestTx = samples[bestIdx].tx;
  let bestTy = samples[bestIdx].ty;

  for (let i = loSeg; i <= hiSeg; i++) {
    const a = samples[i];
    const b = samples[i + 1];
    const hit = closestPointOnSegment(vx, vy, a.vx, a.vy, b.vx, b.vy);
    if (hit.dist < bestSegDist) {
      bestSegDist = hit.dist;
      bestHalfWidth = a.halfWidth + (b.halfWidth - a.halfWidth) * hit.t;
      bestTx = hit.tx;
      bestTy = hit.ty;
    }
  }
  return {
    dist: bestSegDist,
    halfWidth: bestHalfWidth,
    tx: bestTx,
    ty: bestTy,
  };
}

/**
 * Rasterizes the continuous river and road channels ONLY into a single slot [slotCol, slotRow]
 * of dimensions (slotW x slotH).
 * Guarantee:
 * - Adjacent slots (slotCol+1 or slotRow+1) match pixel-for-pixel along shared edges.
 * - Crossings across river channels snap cleanly onto an orthogonal straight bridge axis (1 or 2 tiles wide).
 */
export function rasterizeSlotContinuousBase(params: {
  villageId: string;
  slotIndex: number;
  slotW: number;
  slotH: number;
}): {
  riverMask: Uint8Array;
  centralRoadMask: Uint8Array;
  villageRoadMask: Uint8Array;
} {
  const { villageId, slotIndex, slotW, slotH } = params;
  const layout = getContinuousVillageLayout(villageId, slotW, slotH);
  const col = ((slotIndex % layout.gridCols) + layout.gridCols) % layout.gridCols;
  const row = Math.floor(slotIndex / layout.gridCols) % layout.gridRows;
  const ox = col * slotW;
  const oy = row * slotH;

  const size = slotW * slotH;
  const riverMask = new Uint8Array(size);
  const centralRoadMask = new Uint8Array(size);
  const villageRoadMask = new Uint8Array(size);

  // Step A: Continuous capsule-segment river channel mask (2..10 tiles wide, zero discrete puddle gaps)
  if (layout.hasRiver && layout.riverSamples.length > 0) {
    const samples = layout.riverSamples;
    const margin = 8;
    const minVx = ox - margin;
    const maxVx = ox + slotW + margin;
    const minVy = oy - margin;
    const maxVy = oy + slotH + margin;

    if (samples.length === 1) {
      const s = samples[0];
      const r = s.halfWidth;
      const x0 = Math.max(0, Math.floor(s.vx - ox - r - 1));
      const x1 = Math.min(slotW - 1, Math.ceil(s.vx - ox + r + 1));
      const y0 = Math.max(0, Math.floor(s.vy - oy - r - 1));
      const y1 = Math.min(slotH - 1, Math.ceil(s.vy - oy + r + 1));
      for (let ly = y0; ly <= y1; ly++) {
        const dy = oy + ly - s.vy;
        for (let lx = x0; lx <= x1; lx++) {
          const dx = ox + lx - s.vx;
          if (dx * dx + dy * dy <= r * r) {
            riverMask[ly * slotW + lx] = 1;
          }
        }
      }
    } else {
      for (let i = 0; i < samples.length - 1; i++) {
        const a = samples[i];
        const b = samples[i + 1];
        const segMinX = Math.min(a.vx, b.vx);
        const segMaxX = Math.max(a.vx, b.vx);
        const segMinY = Math.min(a.vy, b.vy);
        const segMaxY = Math.max(a.vy, b.vy);
        if (segMaxX < minVx || segMinX > maxVx || segMaxY < minVy || segMinY > maxVy) {
          continue;
        }
        const maxR = Math.max(a.halfWidth, b.halfWidth);
        const x0 = Math.max(0, Math.floor(segMinX - ox - maxR - 1));
        const x1 = Math.min(slotW - 1, Math.ceil(segMaxX - ox + maxR + 1));
        const y0 = Math.max(0, Math.floor(segMinY - oy - maxR - 1));
        const y1 = Math.min(slotH - 1, Math.ceil(segMaxY - oy + maxR + 1));

        const segDx = b.vx - a.vx;
        const segDy = b.vy - a.vy;
        const lenSq = segDx * segDx + segDy * segDy;

        for (let ly = y0; ly <= y1; ly++) {
          const py = oy + ly;
          const apy = py - a.vy;
          for (let lx = x0; lx <= x1; lx++) {
            const px = ox + lx;
            const apx = px - a.vx;
            const t =
              lenSq > 1e-6
                ? Math.max(0, Math.min(1, (apx * segDx + apy * segDy) / lenSq))
                : 0;
            const cx = a.vx + segDx * t;
            const cy = a.vy + segDy * t;
            const r = a.halfWidth + (b.halfWidth - a.halfWidth) * t;
            const dx = px - cx;
            const dy = py - cy;
            if (dx * dx + dy * dy <= r * r) {
              riverMask[ly * slotW + lx] = 1;
            }
          }
        }
      }
    }
  }

  // Helper to paint an orthogonal bridge/road span or smooth polyline into the local slot
  const paintTile = (vx: number, vy: number, kind: 'central' | 'village') => {
    const lx = Math.round(vx) - ox;
    const ly = Math.round(vy) - oy;
    if (lx < 0 || ly < 0 || lx >= slotW || ly >= slotH) return;
    const idx = ly * slotW + lx;
    if (kind === 'central') {
      centralRoadMask[idx] = 1;
    } else {
      villageRoadMask[idx] = 1;
    }
  };

  // Paint 4-connected line segment so 1-tile village roads never have diagonal corner gaps
  const paintConnectedSegment = (
    x0Raw: number,
    y0Raw: number,
    x1Raw: number,
    y1Raw: number,
    kind: 'central' | 'village',
    width: 1 | 2,
  ) => {
    let x0 = Math.round(x0Raw);
    let y0 = Math.round(y0Raw);
    const x1 = Math.round(x1Raw);
    const y1 = Math.round(y1Raw);
    const dx = Math.abs(x1 - x0);
    const dy = Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx - dy;

    const stamp = (px: number, py: number) => {
      paintTile(px, py, kind);
      if (width === 2) {
        if (dx >= dy) {
          paintTile(px, py + 1, kind);
        } else {
          paintTile(px + 1, py, kind);
        }
      }
    };

    stamp(x0, y0);
    let safety = (dx + dy + 2) * 2;
    while ((x0 !== x1 || y0 !== y1) && safety-- > 0) {
      const e2 = 2 * err;
      const moveX = e2 > -dy;
      const moveY = e2 < dx;
      if (moveX && moveY) {
        // 4-connected corner bridge pixel before diagonal step
        err -= dy;
        x0 += sx;
        stamp(x0, y0);
        err += dx;
        y0 += sy;
        stamp(x0, y0);
      } else if (moveX) {
        err -= dy;
        x0 += sx;
        stamp(x0, y0);
      } else if (moveY) {
        err += dx;
        y0 += sy;
        stamp(x0, y0);
      }
    }
  };

  // Track painted river bridge midpoints so village crossings stay cleanly apart from other bridges
  const placedBridgeCenters: Array<{ vx: number; vy: number }> = [];

  // Paint Central roads first (width = 2), then Village roads (width = 1).
  const orderedRoads = [...layout.roads].sort((a, b) => b.width - a.width);

  for (const road of orderedRoads) {
    const pts = road.points;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const dist = Math.hypot(b.vx - a.vx, b.vy - a.vy);
      // Sub-tile stepping ensures roads never jump over narrow 2-tile rivers without spawning a bridge
      const steps = Math.max(1, Math.ceil(dist * 1.5));

      let prevDryVx = a.vx;
      let prevDryVy = a.vy;
      let k = 0;

      while (k <= steps) {
        const t = k / steps;
        const vx = a.vx + (b.vx - a.vx) * t;
        const vy = a.vy + (b.vy - a.vy) * t;

        const rHit = layout.hasRiver ? sampleVillageRiverDistance(layout, vx, vy) : null;
        const nearWater = Boolean(rHit && rHit.dist <= rHit.halfWidth + 2.6);

        if (!nearWater) {
          paintConnectedSegment(prevDryVx, prevDryVy, vx, vy, road.kind, road.width);
          prevDryVx = vx;
          prevDryVy = vy;
          k++;
          continue;
        }

        // Collect entire water crossing span and build clean orthogonal straight bridge
        const entryK = k;
        let exitK = k;
        while (exitK < steps) {
          const nt = (exitK + 1) / steps;
          const nvx = a.vx + (b.vx - a.vx) * nt;
          const nvy = a.vy + (b.vy - a.vy) * nt;
          const nr = sampleVillageRiverDistance(layout, nvx, nvy);
          if (!nr || nr.dist > nr.halfWidth + 2.6) break;
          exitK++;
        }

        const t0 = Math.max(0, (entryK - 1) / steps);
        const t1 = Math.min(1, (exitK + 1) / steps);
        const startVx = Math.round(a.vx + (b.vx - a.vx) * t0);
        const startVy = Math.round(a.vy + (b.vy - a.vy) * t0);
        const endVx = Math.round(a.vx + (b.vx - a.vx) * t1);
        const endVy = Math.round(a.vy + (b.vy - a.vy) * t1);

        const midVx = (startVx + endVx) * 0.5;
        const midVy = (startVy + endVy) * 0.5;
        const tooCloseToExistingBridge =
          road.kind === 'village' &&
          placedBridgeCenters.some((bc) => Math.hypot(bc.vx - midVx, bc.vy - midVy) < 9);

        if (tooCloseToExistingBridge) {
          // Stop cleanly at bank instead of overlapping another bridge in the middle of water
          paintConnectedSegment(prevDryVx, prevDryVy, startVx, startVy, road.kind, road.width);
          prevDryVx = endVx;
          prevDryVy = endVy;
          k = exitK + 1;
          continue;
        }

        placedBridgeCenters.push({ vx: midVx, vy: midVy });

        const midSample = sampleVillageRiverDistance(layout, midVx, midVy);
        const useGridX = midSample ? Math.abs(midSample.ty) >= Math.abs(midSample.tx) : true;
        const widthOffsets = road.width === 2 ? [0, 1] : [0];

        paintConnectedSegment(prevDryVx, prevDryVy, startVx, startVy, road.kind, road.width);

        if (useGridX) {
          const bridgeY = Math.round(midVy);
          const minX = Math.min(startVx, endVx);
          const maxX = Math.max(startVx, endVx);
          for (const w of widthOffsets) {
            paintConnectedSegment(startVx, startVy, startVx, bridgeY + w, road.kind, 1);
            for (let xx = minX - 1; xx <= maxX + 1; xx++) {
              paintTile(xx, bridgeY + w, road.kind);
            }
            paintConnectedSegment(endVx, bridgeY + w, endVx, endVy, road.kind, 1);
          }
        } else {
          const bridgeX = Math.round(midVx);
          const minY = Math.min(startVy, endVy);
          const maxY = Math.max(startVy, endVy);
          for (const w of widthOffsets) {
            paintConnectedSegment(startVx, startVy, bridgeX + w, startVy, road.kind, 1);
            for (let yy = minY - 1; yy <= maxY + 1; yy++) {
              paintTile(bridgeX + w, yy, road.kind);
            }
            paintConnectedSegment(bridgeX + w, endVy, endVx, endVy, road.kind, 1);
          }
        }

        prevDryVx = endVx;
        prevDryVy = endVy;
        k = exitK + 1;
      }
    }
  }

  return { riverMask, centralRoadMask, villageRoadMask };
}

function hash2DBiome(ix: number, iy: number, seed: number): number {
  let n =
    Math.imul(ix, 374761393) +
    Math.imul(iy, 668265263) +
    Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function valueNoiseBiome(x: number, y: number, scale: number, seed: number): number {
  const fx = x / scale;
  const fy = y / scale;
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const ux = fx - ix;
  const uy = fy - iy;
  const tx = ux * ux * (3 - 2 * ux);
  const ty = uy * uy * (3 - 2 * uy);
  const v00 = hash2DBiome(ix, iy, seed);
  const v10 = hash2DBiome(ix + 1, iy, seed);
  const v01 = hash2DBiome(ix, iy + 1, seed);
  const v11 = hash2DBiome(ix + 1, iy + 1, seed);
  return (v00 + (v10 - v00) * tx) * (1 - ty) + (v01 + (v11 - v01) * tx) * ty;
}

/**
 * Deterministic continuous 2560x2560 macro landscape biome field shared between
 * each playable 256x256 sector and the 10x10 village terrain mosaic so forests, hills,
 * and mountain ridges continue cleanly across slot borders.
 */
export function sampleContinuousBiomeTile(
  vx: number,
  vy: number,
  villageSeed: number,
  bias: { forestBias: number; hillBias: number },
): 'plain' | 'hill' | 'forest' | 'mountain' {
  const s = (villageSeed >>> 0) || 1011;
  const elev =
    valueNoiseBiome(vx, vy, 62, s ^ 0x9e3779b9) * 0.65 +
    valueNoiseBiome(vx, vy, 26, s ^ 0x517cc1b7) * 0.35;
  const forestField =
    valueNoiseBiome(vx + 71, vy - 43, 44, s ^ 0x85ebca6b) * 0.68 +
    valueNoiseBiome(vx, vy, 18, s ^ 0xc2b2ae35) * 0.32;

  const hillThreshold = Math.max(0.58, Math.min(0.76, 0.72 - (bias.hillBias - 1) * 0.08));
  const mtnThreshold = Math.max(0.76, Math.min(0.89, 0.85 - (bias.hillBias - 1) * 0.05));
  const forestThreshold = Math.max(0.56, Math.min(0.75, 0.68 - (bias.forestBias - 1) * 0.09));

  if (elev >= mtnThreshold) return 'mountain';
  if (forestField >= forestThreshold && elev < hillThreshold + 0.04) return 'forest';
  if (elev >= hillThreshold) return 'hill';
  return 'plain';
}


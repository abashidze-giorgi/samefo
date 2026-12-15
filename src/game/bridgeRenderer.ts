import type {
  BridgeGridPoint,
  BridgeMaterial,
  BridgeStructure,
  GlobalRegionId,
  MapGenerationConfig,
  TerrainType,
} from '../core/types.ts';
import { getEffectiveTerrainAt } from '../core/map/defaultTerrain.ts';
import {
  type BridgeBlueprintResult,
  extractInitialBridgesFromGrid,
} from '../core/map/bridges.ts';
import { type CameraState, gridToScreen } from './isometricRenderer.ts';

interface Vec2 {
  x: number;
  y: number;
}

interface RenderBridgeSpan {
  bridge: BridgeStructure;
  centerGx: number;
  centerGy: number;
  ux: number;
  uy: number;
  vx: number;
  vy: number;
  halfLen: number;
  halfWidth: number;
  sectionCount: number;
}

function hash2D(a: number, b: number): number {
  const n = Math.sin(a * 127.1 + b * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function drawPoly(
  ctx: CanvasRenderingContext2D,
  pts: Vec2[],
  fill: string | CanvasGradient,
  stroke?: string,
  lineWidth = 1,
) {
  if (pts.length < 3) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i].x, pts[i].y);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
}

function bridgeStructureToSpan(bridge: BridgeStructure): RenderBridgeSpan {
  const stepLen = Math.hypot(bridge.stepX, bridge.stepY) || 1;
  const perpLen = Math.hypot(bridge.perpX, bridge.perpY) || 1;
  const ux = bridge.stepX / stepLen;
  const uy = bridge.stepY / stepLen;
  const vx = bridge.perpX / perpLen;
  const vy = bridge.perpY / perpLen;

  let sumX = 0;
  let sumY = 0;
  const tiles = bridge.deckTiles.length > 0 ? bridge.deckTiles : [bridge.bankA, bridge.bankB];
  for (const d of tiles) {
    sumX += d.x;
    sumY += d.y;
  }
  const centerGx = sumX / tiles.length;
  const centerGy = sumY / tiles.length;

  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  for (const d of tiles) {
    const dx = d.x - centerGx;
    const dy = d.y - centerGy;
    const pu = dx * ux + dy * uy;
    const pv = dx * vx + dy * vy;
    if (pu < minU) minU = pu;
    if (pu > maxU) maxU = pu;
    if (pv < minV) minV = pv;
    if (pv > maxV) maxV = pv;
  }

  // Exact full-river length anchored cleanly onto dry Bank A and Bank B (never narrows the river!)
  const halfLen = Math.max(1.15, (maxU - minU) * 0.5 + 0.66 * stepLen);
  // True modular width: 1-lane narrow (~0.46), 2-lane (~0.94), 3-lane grand (~1.42)
  const tierHalfW =
    bridge.widthTier === 3 ? 1.42 : bridge.widthTier === 2 ? 0.95 : 0.46;
  const geomHalfW = (maxV - minV) * 0.5 + 0.46 * Math.min(1, perpLen);
  const halfWidth = Math.max(tierHalfW, Math.min(1.58, geomHalfW));

  return {
    bridge,
    centerGx,
    centerGy,
    ux,
    uy,
    vx,
    vy,
    halfLen,
    halfWidth,
    sectionCount: Math.max(2, bridge.sectionCount || 2),
  };
}

/** Hit-test grid coordinate against all bridges on the map */
export function pickBridgeAtGrid(
  gx: number,
  gy: number,
  bridges?: BridgeStructure[],
): BridgeStructure | null {
  if (!bridges || bridges.length === 0) return null;
  let best: BridgeStructure | null = null;
  let bestDist = 0.78;
  for (const b of bridges) {
    for (const d of b.deckTiles) {
      const dist = Math.hypot(gx - d.x, gy - d.y);
      if (dist < bestDist) {
        bestDist = dist;
        best = b;
      }
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// END SECTIONS: Organic bank approaches, stepping stones, and masonry wings
// ---------------------------------------------------------------------------
function drawRoadApproachApron(
  ctx: CanvasRenderingContext2D,
  pt: (s: number, t: number, elev?: number) => Vec2,
  endSign: number,
  style: BridgeMaterial,
  z: number,
  seed: number,
  widthTier: number,
) {
  const sInner = endSign * 0.88;
  const sMid = endSign * 1.12;
  const sOuter = endSign * 1.38;

  const apron = [
    pt(sInner, -1.04, 0.25),
    pt(sMid, -1.24, 0),
    pt(sOuter, -1.12, 0),
    pt(sOuter, 1.12, 0),
    pt(sMid, 1.24, 0),
    pt(sInner, 1.04, 0.25),
  ];
  const gA = pt(sInner, 0, 0);
  const gB = pt(sOuter, 0, 0);
  const grad = ctx.createLinearGradient(gA.x, gA.y, gB.x, gB.y);
  if (style === 'stone') {
    grad.addColorStop(0, 'rgba(202, 186, 152, 0.78)');
    grad.addColorStop(0.55, 'rgba(196, 168, 124, 0.44)');
    grad.addColorStop(1, 'rgba(192, 162, 118, 0)');
  } else {
    grad.addColorStop(0, 'rgba(188, 154, 108, 0.74)');
    grad.addColorStop(0.55, 'rgba(194, 162, 118, 0.40)');
    grad.addColorStop(1, 'rgba(190, 158, 114, 0)');
  }
  drawPoly(ctx, apron, grad);

  const stoneCount = (style === 'stone' ? 6 : 4) + widthTier * 2;
  for (let i = 0; i < stoneCount; i++) {
    const h1 = hash2D(seed + i * 3.1, endSign * 17.3);
    const h2 = hash2D(seed + i * 7.7, endSign * 29.1);
    const h3 = hash2D(seed + i * 11.3, endSign * 41.9);
    const sPos = endSign * (0.94 + h1 * 0.34);
    const tPos = (h2 - 0.5) * 1.55;
    const sw = (0.065 + h3 * 0.045) * (style === 'stone' ? 1.15 : 0.92);
    const tw = (0.14 + (1 - h3) * 0.09) * (style === 'stone' ? 1.12 : 0.92);
    const quad = [
      pt(sPos - sw, tPos - tw, 0.2),
      pt(sPos + sw, tPos - tw * 0.85, 0.2),
      pt(sPos + sw * 0.9, tPos + tw, 0.2),
      pt(sPos - sw * 0.85, tPos + tw * 0.9, 0.2),
    ];
    const lit = Math.round(196 + h3 * 28);
    drawPoly(
      ctx,
      quad,
      `rgba(${lit}, ${lit - 10}, ${lit - 24}, 0.88)`,
      'rgba(104, 86, 62, 0.45)',
      Math.max(0.6, 0.8 * z),
    );
  }
}

function drawCobbleAbutmentWing(
  ctx: CanvasRenderingContext2D,
  pt: (s: number, t: number, elev?: number) => Vec2,
  endSign: number,
  sideSign: number,
  z: number,
  seed: number,
) {
  const sNear = endSign * 0.88;
  const sMid = endSign * 1.08;
  const sFar = endSign * 1.28;
  const tInner = sideSign * 0.94;
  const tOutMid = sideSign * 1.24;
  const tOutFar = sideSign * 1.46;

  drawPoly(
    ctx,
    [
      pt(sNear, tInner, 0),
      pt(sFar, tOutFar, 0),
      pt(sFar + endSign * 0.06, tOutFar + sideSign * 0.16, -0.5),
      pt(sNear + endSign * 0.05, tInner + sideSign * 0.22, -0.5),
    ],
    'rgba(32, 34, 24, 0.26)',
  );

  drawPoly(
    ctx,
    [
      pt(sNear, tInner + sideSign * 0.12, 5.8),
      pt(sMid, tOutMid + sideSign * 0.10, 3.6),
      pt(sFar, tOutFar, 0.8),
      pt(sFar, tOutFar, -1.0),
      pt(sMid, tOutMid + sideSign * 0.10, -2.0),
      pt(sNear, tInner + sideSign * 0.12, -3.2),
    ],
    '#8E8778',
    'rgba(52, 46, 38, 0.72)',
    Math.max(0.75, 0.95 * z),
  );

  drawPoly(
    ctx,
    [
      pt(sNear, tInner - sideSign * 0.08, 6.1),
      pt(sMid, tOutMid - sideSign * 0.08, 3.8),
      pt(sFar, tOutFar - sideSign * 0.06, 1.0),
      pt(sFar, tOutFar, 0.8),
      pt(sMid, tOutMid + sideSign * 0.10, 3.6),
      pt(sNear, tInner + sideSign * 0.12, 5.8),
    ],
    '#BEB6A4',
    'rgba(66, 58, 48, 0.65)',
    Math.max(0.65, 0.85 * z),
  );

  for (let i = 0; i < 4; i++) {
    const f = (i + 0.5) / 4;
    const s = sNear + (sFar - sNear) * f;
    const t = tInner + (tOutFar - tInner) * f + sideSign * 0.05;
    const h = 4.2 * (1 - f) + 0.4;
    const c = pt(s, t, h - 1.2);
    const shade = 148 + Math.round(hash2D(seed + i * 5.3, sideSign * 9.1) * 44);
    ctx.fillStyle = `rgb(${shade}, ${shade - 6}, ${shade - 16})`;
    ctx.strokeStyle = 'rgba(54, 48, 40, 0.62)';
    ctx.lineWidth = Math.max(0.55, 0.75 * z);
    ctx.beginPath();
    ctx.ellipse(c.x, c.y, 2.7 * z, 1.7 * z, 0.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
}

// ---------------------------------------------------------------------------
// MODULAR WOODEN BRIDGE (End Sections + N Interlocking Middle Timber Bays)
// ---------------------------------------------------------------------------
function drawWoodenRailingSectional(
  ctx: CanvasRenderingContext2D,
  pt: (s: number, t: number, elev?: number) => Vec2,
  archElev: (s: number) => number,
  sideSign: number,
  z: number,
  sectionCount: number,
  maxS = 0.94,
) {
  const tRail = sideSign * 0.95;
  const railTopH = 8.2;
  const railMidH = 4.4;
  const sMin = -0.94;
  const sMax = Math.max(sMin + 0.08, maxS);

  const drawRailBar = (hBase: number, thickness: number, topCol: string, faceCol: string) => {
    const segs = Math.max(4, sectionCount * 2);
    for (let i = 0; i < segs; i++) {
      const s0 = sMin + ((sMax - sMin) * i) / segs;
      const s1 = sMin + ((sMax - sMin) * (i + 1)) / segs;
      const e0 = archElev(s0) + hBase;
      const e1 = archElev(s1) + hBase;
      drawPoly(
        ctx,
        [
          pt(s0, tRail, e0),
          pt(s1, tRail, e1),
          pt(s1, tRail, e1 - thickness),
          pt(s0, tRail, e0 - thickness),
        ],
        faceCol,
        'rgba(52, 33, 18, 0.72)',
        Math.max(0.6, 0.8 * z),
      );
      drawPoly(
        ctx,
        [
          pt(s0, tRail - sideSign * 0.06, e0 + 0.55),
          pt(s1, tRail - sideSign * 0.06, e1 + 0.55),
          pt(s1, tRail + sideSign * 0.04, e1),
          pt(s0, tRail + sideSign * 0.04, e0),
        ],
        topCol,
      );
    }
  };

  drawRailBar(railMidH, 1.4, '#A97A4C', '#6E492A');
  drawRailBar(railTopH, 1.7, '#C89864', '#855A34');

  // Exact posts placed at every modular section boundary (0..sectionCount)
  const postCount = sectionCount + 1;
  for (let i = 0; i < postCount; i++) {
    const s = -0.94 + (1.88 * i) / Math.max(1, sectionCount);
    if (s > sMax + 0.03) break;
    const isCorner = i === 0 || i === postCount - 1;
    const baseE = archElev(s);
    const postH = isCorner ? 11.0 : 9.2;
    const pw = (isCorner ? 2.5 : 1.85) * z;

    const pBot = pt(s, tRail, baseE - 0.5);
    const pTop = pt(s, tRail, baseE + postH);

    ctx.fillStyle = '#9D6E42';
    ctx.fillRect(pTop.x - pw, pTop.y, pw, pBot.y - pTop.y);
    ctx.fillStyle = '#6B4626';
    ctx.fillRect(pTop.x, pTop.y, pw, pBot.y - pTop.y);

    ctx.fillStyle = '#D4A773';
    ctx.beginPath();
    ctx.moveTo(pTop.x, pTop.y - pw * 0.55);
    ctx.lineTo(pTop.x + pw, pTop.y);
    ctx.lineTo(pTop.x, pTop.y + pw * 0.45);
    ctx.lineTo(pTop.x - pw, pTop.y);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = 'rgba(46, 28, 15, 0.78)';
    ctx.lineWidth = Math.max(0.65, 0.85 * z);
    ctx.strokeRect(pTop.x - pw, pTop.y, pw * 2, pBot.y - pTop.y);
  }
}

function drawWoodenBridgeModular(
  ctx: CanvasRenderingContext2D,
  span: RenderBridgeSpan,
  pt: (s: number, t: number, elev?: number) => Vec2,
  frontSign: number,
  backSign: number,
  z: number,
  progress = 1,
) {
  const { bridge, sectionCount } = span;
  const seed = span.centerGx * 13.7 + span.centerGy * 29.3;
  const crownRise = Math.min(6.4, 3.6 + sectionCount * 0.45);
  const archElev = (s: number) =>
    Math.max(0, Math.cos(Math.min(1, Math.abs(s)) * Math.PI * 0.5)) * crownRise;

  // 1. End Sections A & B bank approach aprons
  drawRoadApproachApron(ctx, pt, -1, 'wood', z, seed, bridge.widthTier);
  drawRoadApproachApron(ctx, pt, 1, 'wood', z, seed + 51, bridge.widthTier);

  // 2. Water drop shadow projected SE beneath the full modular span
  const shadowPoly: Vec2[] = [];
  const shSteps = Math.max(6, sectionCount * 2);
  for (let i = 0; i <= shSteps; i++) {
    const s = -0.92 + (1.84 * i) / shSteps;
    const p = pt(s, frontSign * 0.96, -3.5);
    shadowPoly.push({ x: p.x + 8 * z, y: p.y + 6 * z });
  }
  for (let i = shSteps; i >= 0; i--) {
    const s = -0.92 + (1.84 * i) / shSteps;
    const p = pt(s, backSign * 0.92, -3.5);
    shadowPoly.push({ x: p.x + 5 * z, y: p.y + 4 * z });
  }
  drawPoly(ctx, shadowPoly, `rgba(12, 34, 48, ${0.14 + 0.14 * progress})`);

  // 3. Modular River Pilings & Interlocking Truss Struts at EVERY section seam (0..sectionCount)
  const sMin = -0.94;
  const sMax = 0.94;
  const secLenS = (sMax - sMin) / sectionCount;
  for (let sIdx = 0; sIdx <= sectionCount; sIdx++) {
    const sPier = sMin + sIdx * secLenS;
    const pTop = pt(sPier, frontSign * 0.90, archElev(sPier) - 1.4);
    const pBot = pt(sPier, frontSign * 0.90, -7.4);
    ctx.strokeStyle = '#3F2715';
    ctx.lineWidth = Math.max(2.2, 3.8 * z);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(pTop.x, pTop.y);
    ctx.lineTo(pBot.x, pBot.y);
    ctx.stroke();

    // Diagonal bracing struts inside each middle bay
    if (sIdx < sectionCount) {
      const sMid = sPier + secLenS * 0.5;
      const sNext = sPier + secLenS;
      const bLeft = pt(sPier, frontSign * 0.88, -5.8);
      const bRight = pt(sNext, frontSign * 0.88, -5.8);
      const bCrown = pt(sMid, frontSign * 0.88, archElev(sMid) - 2.4);
      ctx.strokeStyle = '#5B3A20';
      ctx.lineWidth = Math.max(1.4, 2.2 * z);
      ctx.beginPath();
      ctx.moveTo(bLeft.x, bLeft.y);
      ctx.lineTo(bCrown.x, bCrown.y);
      ctx.lineTo(bRight.x, bRight.y);
      ctx.stroke();
    }
  }

  // 4. Back river-stone abutment wings & back wooden railing
  drawCobbleAbutmentWing(ctx, pt, -1, backSign, z, seed + 11);
  drawCobbleAbutmentWing(ctx, pt, 1, backSign, z, seed + 23);

  const builtLimitS = sMin + (sMax - sMin) * Math.max(0.08, Math.min(1, progress));

  // If still under construction, draw full-span bare timber stringer scaffolding first!
  if (progress < 0.999) {
    for (const tBeam of [-0.72, 0, 0.72]) {
      ctx.strokeStyle = '#6A4424';
      ctx.lineWidth = Math.max(2.0, 3.1 * z);
      ctx.beginPath();
      for (let i = 0; i <= sectionCount * 2; i++) {
        const s = sMin + ((sMax - sMin) * i) / (sectionCount * 2);
        const p = pt(s, tBeam, archElev(s) - 0.6);
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();
    }
  }

  if (progress > 0.25) {
    drawWoodenRailingSectional(ctx, pt, archElev, backSign, z, sectionCount, builtLimitS);
  }

  // 5. Modular Interlocking Oak Plank Sections (uniform 4 planks per section regardless of river width!)
  const planksPerSection = 4;
  const totalPlanks = sectionCount * planksPerSection;
  const stepS = (sMax - sMin) / totalPlanks;
  const plankPalette = ['#B28354', '#A27347', '#BD8E5E', '#97693F', '#AB7C4E'];

  for (let i = 0; i < totalPlanks; i++) {
    const s0 = sMin + i * stepS;
    if (s0 > builtLimitS) break;
    const s1 = Math.min(builtLimitS, s0 + stepS * 0.94);
    const e0 = archElev(s0);
    const e1 = archElev(s1);
    const h = hash2D(seed + i * 2.3, i * 4.7);
    const col = plankPalette[Math.floor(h * plankPalette.length) % plankPalette.length];

    drawPoly(
      ctx,
      [
        pt(s0, backSign * 0.94, e0),
        pt(s1, backSign * 0.94, e1),
        pt(s1, frontSign * 0.94, e1),
        pt(s0, frontSign * 0.94, e0),
      ],
      col,
      'rgba(62, 39, 22, 0.72)',
      Math.max(0.6, 0.85 * z),
    );

    // Highlight subtle section seam joist every 4th plank
    if (i > 0 && i % planksPerSection === 0) {
      const j0 = pt(s0, backSign * 0.94, e0 + 0.15);
      const j1 = pt(s0, frontSign * 0.94, e0 + 0.15);
      ctx.strokeStyle = 'rgba(54, 34, 17, 0.72)';
      ctx.lineWidth = Math.max(0.9, 1.3 * z);
      ctx.beginPath();
      ctx.moveTo(j0.x, j0.y);
      ctx.lineTo(j1.x, j1.y);
      ctx.stroke();
    }

    // Center wear path
    drawPoly(
      ctx,
      [
        pt(s0, -0.32, e0 + 0.05),
        pt(s1, -0.32, e1 + 0.05),
        pt(s1, 0.32, e1 + 0.05),
        pt(s0, 0.32, e0 + 0.05),
      ],
      'rgba(216, 186, 138, 0.13)',
    );
  }

  // Subtle longitudinal timber lane dividers for expanded 2-lane & 3-lane bridges
  if (bridge.widthTier >= 2 && progress > 0.35) {
    const dividerTs = bridge.widthTier === 2 ? [0] : [-0.33, 0.33];
    for (const tDiv of dividerTs) {
      ctx.strokeStyle = 'rgba(72, 46, 24, 0.52)';
      ctx.lineWidth = Math.max(1.0, 1.6 * z);
      ctx.beginPath();
      const segs = Math.max(4, sectionCount * 2);
      for (let i = 0; i <= segs; i++) {
        const s = sMin + ((builtLimitS - sMin) * i) / segs;
        const p = pt(s, tDiv, archElev(s) + 0.12);
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();
    }
  }

  // 6. Front 3D timber fascia beam (runs continuously across every section)
  for (let sIdx = 0; sIdx < sectionCount; sIdx++) {
    const s0 = sMin + sIdx * secLenS;
    if (s0 > builtLimitS) break;
    const s1 = Math.min(builtLimitS, s0 + secLenS);
    const e0 = archElev(s0);
    const e1 = archElev(s1);
    drawPoly(
      ctx,
      [
        pt(s0, frontSign * 0.95, e0),
        pt(s1, frontSign * 0.95, e1),
        pt(s1, frontSign * 0.95, e1 - 3.6),
        pt(s0, frontSign * 0.95, e0 - 3.6),
      ],
      '#613E22',
      'rgba(38, 22, 11, 0.8)',
      Math.max(0.7, 0.9 * z),
    );
  }

  // 7. Front wooden railing & front cobble abutment wings
  if (progress > 0.35) {
    drawWoodenRailingSectional(ctx, pt, archElev, frontSign, z, sectionCount, builtLimitS);
  }
  drawCobbleAbutmentWing(ctx, pt, -1, frontSign, z, seed + 37);
  drawCobbleAbutmentWing(ctx, pt, 1, frontSign, z, seed + 49);
}

// ---------------------------------------------------------------------------
// MODULAR STONE ARCHED BRIDGE (End Pillars + N Multi-Arch Vaulted Sections)
// ---------------------------------------------------------------------------
function drawStoneParapetSectional(
  ctx: CanvasRenderingContext2D,
  pt: (s: number, t: number, elev?: number) => Vec2,
  archElev: (s: number) => number,
  sideSign: number,
  z: number,
  isFront: boolean,
  sectionCount: number,
  builtLimitS = 0.98,
) {
  const tInner = sideSign * 0.86;
  const tOuter = sideSign * 1.05;
  const sMin = -0.98;
  const sMax = Math.max(sMin + 0.08, builtLimitS);
  const segs = Math.max(6, sectionCount * 3);
  const wallH = 6.2;

  for (let i = 0; i < segs; i++) {
    const s0 = sMin + ((sMax - sMin) * i) / segs;
    const s1 = sMin + ((sMax - sMin) * (i + 1)) / segs;
    const e0 = archElev(s0);
    const e1 = archElev(s1);

    drawPoly(
      ctx,
      [
        pt(s0, tOuter, e0 + wallH),
        pt(s1, tOuter, e1 + wallH),
        pt(s1, tOuter, e1),
        pt(s0, tOuter, e0),
      ],
      isFront ? '#B8B09E' : '#A9A18F',
      'rgba(68, 63, 54, 0.72)',
      Math.max(0.65, 0.85 * z),
    );

    if (!isFront) {
      drawPoly(
        ctx,
        [
          pt(s0, tInner, e0 + wallH),
          pt(s1, tInner, e1 + wallH),
          pt(s1, tInner, e1),
          pt(s0, tInner, e0),
        ],
        '#9A9280',
        'rgba(64, 58, 48, 0.55)',
        Math.max(0.6, 0.78 * z),
      );
    }

    drawPoly(
      ctx,
      [
        pt(s0, tInner, e0 + wallH + 0.5),
        pt(s1, tInner, e1 + wallH + 0.5),
        pt(s1, tOuter, e1 + wallH),
        pt(s0, tOuter, e0 + wallH),
      ],
      '#EFE8D7',
      'rgba(92, 85, 72, 0.62)',
      Math.max(0.6, 0.82 * z),
    );
  }

  // End Section corner bollards + intermediate pier bollards on multi-arch stone bridges
  const archCount = Math.max(1, Math.round(sectionCount / 2.2));
  for (let pIdx = 0; pIdx <= archCount; pIdx++) {
    const sP = -1.0 + (2.0 * pIdx) / archCount;
    if (sP > sMax + 0.05) break;
    const isEnd = pIdx === 0 || pIdx === archCount;
    const eBase = archElev(Math.max(-0.98, Math.min(0.98, sP)));
    const pH = isEnd ? 8.4 : 7.4;
    const tMid = sideSign * 0.96;
    const pw = (isEnd ? 3.1 : 2.3) * z;

    const bot = pt(sP, tMid, eBase - 1.0);
    const top = pt(sP, tMid, eBase + pH);

    ctx.fillStyle = '#DDD5C3';
    ctx.fillRect(top.x - pw, top.y, pw, bot.y - top.y);
    ctx.fillStyle = '#ACA390';
    ctx.fillRect(top.x, top.y, pw, bot.y - top.y);

    ctx.fillStyle = '#F5EFE0';
    ctx.beginPath();
    ctx.moveTo(top.x, top.y - pw * 0.55);
    ctx.lineTo(top.x + pw * 1.12, top.y);
    ctx.lineTo(top.x, top.y + pw * 0.5);
    ctx.lineTo(top.x - pw * 1.12, top.y);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(66, 60, 50, 0.78)';
    ctx.lineWidth = Math.max(0.7, 0.9 * z);
    ctx.stroke();
    ctx.strokeRect(top.x - pw, top.y, pw * 2, bot.y - top.y);
  }
}

function drawStoneArchedBridgeModular(
  ctx: CanvasRenderingContext2D,
  span: RenderBridgeSpan,
  pt: (s: number, t: number, elev?: number) => Vec2,
  frontSign: number,
  backSign: number,
  z: number,
  progress = 1,
) {
  const { bridge, sectionCount } = span;
  const seed = span.centerGx * 19.1 + span.centerGy * 37.7;
  const crownRise = Math.min(10.6, 6.8 + sectionCount * 0.55);
  const archElev = (s: number) =>
    Math.max(0, Math.cos(Math.min(1, Math.abs(s)) * Math.PI * 0.5)) * crownRise;

  // Multi-arch count scales naturally with river width!
  const archCount = Math.max(1, Math.round(sectionCount / 2.2));
  const sMin = -0.98;
  const sMax = 0.98;
  const builtLimitS = sMin + (sMax - sMin) * Math.max(0.1, Math.min(1, progress));

  // 1. End Section bank approach aprons & flagstones
  drawRoadApproachApron(ctx, pt, -1, 'stone', z, seed, bridge.widthTier);
  drawRoadApproachApron(ctx, pt, 1, 'stone', z, seed + 67, bridge.widthTier);

  // 2. Water drop shadow
  const shadowPoly: Vec2[] = [];
  const shSteps = Math.max(8, sectionCount * 2);
  for (let i = 0; i <= shSteps; i++) {
    const s = -0.94 + (1.88 * i) / shSteps;
    const p = pt(s, frontSign * 1.05, -5.0);
    shadowPoly.push({ x: p.x + 10 * z, y: p.y + 7 * z });
  }
  for (let i = shSteps; i >= 0; i--) {
    const s = -0.94 + (1.88 * i) / shSteps;
    const p = pt(s, backSign * 0.95, -5.0);
    shadowPoly.push({ x: p.x + 5 * z, y: p.y + 4 * z });
  }
  drawPoly(ctx, shadowPoly, `rgba(10, 32, 46, ${0.15 + 0.15 * progress})`);

  // Scaffolding timbers when under construction
  if (progress < 0.999) {
    for (const tBeam of [-0.78, 0, 0.78]) {
      ctx.strokeStyle = '#735030';
      ctx.lineWidth = Math.max(2.0, 3.0 * z);
      ctx.beginPath();
      for (let i = 0; i <= sectionCount * 2; i++) {
        const s = sMin + ((sMax - sMin) * i) / (sectionCount * 2);
        const p = pt(s, tBeam, archElev(s) - 0.8);
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();
    }
  }

  // 3. Back dressed limestone parapet
  if (progress > 0.25) {
    drawStoneParapetSectional(ctx, pt, archElev, backSign, z, false, sectionCount, builtLimitS);
  }

  // 4. Modular Flagstone Roadway (3 courses per section, lanes scale with widthTier)
  const courseCount = sectionCount * 3;
  const dS = (sMax - sMin) / courseCount;
  const stonePalette = ['#E0D7C4', '#D2C8B3', '#E7DFCD', '#C9BFA8', '#D8CEBA'];
  const laneSplitsEven =
    bridge.widthTier === 1
      ? [-0.88, 0.04, 0.88]
      : bridge.widthTier === 2
        ? [-0.88, -0.32, 0.30, 0.88]
        : [-0.88, -0.44, -0.02, 0.42, 0.88];
  const laneSplitsOdd =
    bridge.widthTier === 1
      ? [-0.88, -0.08, 0.88]
      : bridge.widthTier === 2
        ? [-0.88, -0.40, 0.22, 0.88]
        : [-0.88, -0.52, -0.10, 0.34, 0.88];

  for (let i = 0; i < courseCount; i++) {
    const s0 = sMin + i * dS;
    if (s0 > builtLimitS) break;
    const s1 = Math.min(builtLimitS, s0 + dS);
    const e0 = archElev(s0);
    const e1 = archElev(s1);
    const tSplits = i % 2 === 0 ? laneSplitsEven : laneSplitsOdd;

    for (let j = 0; j < tSplits.length - 1; j++) {
      const t0 = tSplits[j];
      const t1 = tSplits[j + 1];
      const h = hash2D(seed + i * 5.1, j * 13.7);
      const col = stonePalette[Math.floor(h * stonePalette.length) % stonePalette.length];
      drawPoly(
        ctx,
        [pt(s0, t0, e0), pt(s1, t0, e1), pt(s1, t1, e1), pt(s0, t1, e0)],
        col,
        'rgba(96, 87, 72, 0.56)',
        Math.max(0.55, 0.8 * z),
      );
    }
  }

  // Dressed stone lane curb strips on 2-lane & 3-lane stone bridges
  if (bridge.widthTier >= 2 && progress > 0.35) {
    const dividerTs = bridge.widthTier === 2 ? [0] : [-0.33, 0.33];
    for (const tDiv of dividerTs) {
      ctx.strokeStyle = 'rgba(116, 108, 92, 0.62)';
      ctx.lineWidth = Math.max(1.1, 1.8 * z);
      ctx.beginPath();
      const segs = Math.max(6, sectionCount * 2);
      for (let i = 0; i <= segs; i++) {
        const s = sMin + ((builtLimitS - sMin) * i) / segs;
        const p = pt(s, tDiv, archElev(s) + 0.14);
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();
    }
  }

  // 5. Front Multi-Arch Vaulted Stone Elevation & Cutwater River Piers
  const tFace = frontSign * 1.05;
  const waterElev = -7.8;
  const bayLenS = (sMax - sMin) / archCount;

  const archUndersideElev = (s: number): number => {
    const rel = (s - sMin) / bayLenS;
    const bayIdx = Math.max(0, Math.min(archCount - 1, Math.floor(rel)));
    const bayCenter = sMin + (bayIdx + 0.5) * bayLenS;
    const archHalf = bayLenS * 0.36;
    const u = (s - bayCenter) / archHalf;
    if (Math.abs(u) >= 1) return waterElev;
    const localCrown = Math.max(3.4, archElev(bayCenter) - 1.4);
    return waterElev + Math.sqrt(Math.max(0, 1 - u * u)) * (localCrown - waterElev);
  };

  // Draw recessed barrel vaults per bay
  for (let bIdx = 0; bIdx < archCount; bIdx++) {
    const bayCenter = sMin + (bIdx + 0.5) * bayLenS;
    const archHalf = bayLenS * 0.36;
    if (bayCenter - archHalf > builtLimitS) break;
    const vaultPts: Vec2[] = [];
    for (let i = 0; i <= 10; i++) {
      const s = bayCenter - archHalf + (2 * archHalf * i) / 10;
      if (s > builtLimitS) break;
      vaultPts.push(pt(s, tFace, archUndersideElev(s)));
    }
    if (vaultPts.length >= 2) {
      const sEnd = Math.min(builtLimitS, bayCenter + archHalf);
      vaultPts.push(pt(sEnd, tFace, waterElev));
      vaultPts.push(pt(bayCenter - archHalf, tFace, waterElev));
      drawPoly(ctx, vaultPts, 'rgba(20, 44, 58, 0.82)');
    }
  }

  // Continuous spandrel masonry facade interlocking all bays & piers
  const fSegs = Math.max(16, archCount * 12);
  const facadeTop: Vec2[] = [];
  const facadeBot: Vec2[] = [];
  for (let i = 0; i <= fSegs; i++) {
    const s = sMin + ((builtLimitS - sMin) * i) / fSegs;
    facadeTop.push(pt(s, tFace, archElev(s)));
    facadeBot.push(pt(s, tFace, archUndersideElev(s)));
  }
  drawPoly(
    ctx,
    [...facadeTop, ...facadeBot.reverse()],
    '#C4BCAA',
    'rgba(64, 58, 48, 0.82)',
    Math.max(0.8, 1.05 * z),
  );

  // Radiating wedge-shaped voussoir arch stones for each arch bay
  for (let bIdx = 0; bIdx < archCount; bIdx++) {
    const bayCenter = sMin + (bIdx + 0.5) * bayLenS;
    const archHalf = bayLenS * 0.36;
    if (bayCenter - archHalf > builtLimitS) break;
    const voussoirs = 9;
    for (let i = 0; i < voussoirs; i++) {
      const s0 = bayCenter - archHalf + (2 * archHalf * i) / voussoirs;
      const s1 = bayCenter - archHalf + (2 * archHalf * (i + 1)) / voussoirs;
      if (s0 > builtLimitS) break;
      const clampedS1 = Math.min(builtLimitS, s1);
      const b0 = archUndersideElev(s0);
      const b1 = archUndersideElev(clampedS1);
      const thickness = 2.4;
      const vCol = i % 2 === 0 ? '#DDD5C2' : '#CCC3AF';
      drawPoly(
        ctx,
        [
          pt(s0, tFace, Math.min(archElev(s0), b0 + thickness)),
          pt(clampedS1, tFace, Math.min(archElev(clampedS1), b1 + thickness)),
          pt(clampedS1, tFace, b1),
          pt(s0, tFace, b0),
        ],
        vCol,
        'rgba(66, 60, 50, 0.7)',
        Math.max(0.6, 0.8 * z),
      );
    }
  }

  // Moss accents on river piers between arches
  for (let pIdx = 0; pIdx <= archCount; pIdx++) {
    const sPier = sMin + pIdx * bayLenS;
    if (sPier > builtLimitS) break;
    const mPt = pt(sPier, tFace, waterElev + 1.4);
    ctx.fillStyle = 'rgba(92, 124, 52, 0.52)';
    ctx.beginPath();
    ctx.ellipse(mPt.x, mPt.y, 4.0 * z, 1.9 * z, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // 6. Front dressed limestone parapet wall & corner/pier bollards
  if (progress > 0.35) {
    drawStoneParapetSectional(ctx, pt, archElev, frontSign, z, true, sectionCount, builtLimitS);
  }
}

function drawBridgeSelectionOutline(
  ctx: CanvasRenderingContext2D,
  pt: (s: number, t: number, elev?: number) => Vec2,
  z: number,
  color = '#F5C451',
) {
  const outline = [
    pt(-1.02, -1.08, 1.5),
    pt(1.02, -1.08, 1.5),
    pt(1.02, 1.08, 1.5),
    pt(-1.02, 1.08, 1.5),
  ];
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(outline[0].x, outline[0].y);
  for (let i = 1; i < outline.length; i++) {
    ctx.lineTo(outline[i].x, outline[i].y);
  }
  ctx.closePath();
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(2.0, 2.8 * z);
  ctx.shadowColor = 'rgba(245, 196, 81, 0.65)';
  ctx.shadowBlur = 8 * z;
  ctx.stroke();
  ctx.restore();
}

function drawBridgeProgressOverlay(
  ctx: CanvasRenderingContext2D,
  center: Vec2,
  progress: number,
  z: number,
  labelPrefix = 'მშენებლობა',
) {
  const barW = Math.max(46, 58 * z);
  const barH = Math.max(6, 7 * z);
  const x = center.x - barW / 2;
  const y = center.y - 28 * z;
  const pct = Math.round(Math.max(0, Math.min(1, progress)) * 100);

  ctx.save();
  ctx.fillStyle = 'rgba(18, 22, 20, 0.84)';
  ctx.strokeStyle = 'rgba(235, 198, 122, 0.72)';
  ctx.lineWidth = 1;
  ctx.fillRect(x - 2, y - 2, barW + 4, barH + 4);
  ctx.strokeRect(x - 2, y - 2, barW + 4, barH + 4);

  ctx.fillStyle = '#EAB308';
  ctx.fillRect(x, y, barW * Math.max(0.04, Math.min(1, progress)), barH);

  ctx.font = `700 ${Math.max(10, Math.round(11 * z))}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillStyle = '#FFF7DF';
  ctx.fillText(`${labelPrefix} ${pct}%`, center.x, y - 4);
  ctx.restore();
}

export function renderMapBridges(
  ctx: CanvasRenderingContext2D,
  camera: CameraState,
  viewportW: number,
  viewportH: number,
  mapW: number,
  mapH: number,
  terrainOverrides: Record<string, TerrainType>,
  mapSeed: number,
  genConfig?: MapGenerationConfig,
  regionId?: GlobalRegionId,
  sectorId?: string,
  bridges?: BridgeStructure[],
  selectedBridgeId?: string | null,
) {
  const bridgeList: BridgeStructure[] =
    bridges !== undefined
      ? bridges
      : extractInitialBridgesFromGrid(mapW, mapH, (gx, gy) =>
          getEffectiveTerrainAt(
            gx,
            gy,
            mapW,
            mapH,
            terrainOverrides,
            mapSeed,
            genConfig,
            regionId,
            sectorId,
          ),
        );

  if (bridgeList.length === 0) return;

  const z = camera.zoom;
  const cullPad = 360 * z;

  for (const bridge of bridgeList) {
    const span = bridgeStructureToSpan(bridge);
    const center = gridToScreen(span.centerGx, span.centerGy, camera, viewportW, viewportH);
    if (
      center.sx < -cullPad ||
      center.sx > viewportW + cullPad ||
      center.sy < -cullPad ||
      center.sy > viewportH + cullPad
    ) {
      continue;
    }

    const pt = (s: number, t: number, elevPx = 0): Vec2 => {
      const gx =
        span.centerGx +
        span.ux * (s * span.halfLen) +
        span.vx * (t * span.halfWidth);
      const gy =
        span.centerGy +
        span.uy * (s * span.halfLen) +
        span.vy * (t * span.halfWidth);
      const p = gridToScreen(gx, gy, camera, viewportW, viewportH);
      return { x: p.sx, y: p.sy - elevPx * z };
    };

    const pPos = pt(0, 1, 0);
    const pNeg = pt(0, -1, 0);
    const frontSign = pPos.y >= pNeg.y ? 1 : -1;
    const backSign = -frontSign;

    ctx.save();
    const prog = bridge.completed ? 1 : Math.max(0.05, bridge.buildProgress || 0);
    if (bridge.material === 'stone') {
      drawStoneArchedBridgeModular(ctx, span, pt, frontSign, backSign, z, prog);
    } else {
      drawWoodenBridgeModular(ctx, span, pt, frontSign, backSign, z, prog);
    }

    if (selectedBridgeId && selectedBridgeId === bridge.id) {
      drawBridgeSelectionOutline(ctx, pt, z);
    }

    if (!bridge.completed) {
      drawBridgeProgressOverlay(ctx, { x: center.sx, y: center.sy }, bridge.buildProgress, z, 'მშენებლობა');
    } else if (bridge.widening) {
      drawBridgeProgressOverlay(
        ctx,
        { x: center.sx, y: center.sy },
        bridge.widening.buildProgress,
        z,
        'გაფართოება',
      );
    }
    ctx.restore();
  }
}

/**
 * Renders the live red/green sectional bridge blueprint when placing a new bridge bank-to-bank.
 */
export function renderBridgeBlueprint(
  ctx: CanvasRenderingContext2D,
  camera: CameraState,
  viewportW: number,
  viewportH: number,
  opts: {
    bankA: BridgeGridPoint | null;
    hoverTile: BridgeGridPoint | null;
    bankAValid?: boolean;
    blueprint: BridgeBlueprintResult | null;
    material: BridgeMaterial;
  },
) {
  const z = camera.zoom;
  const drawBankDiamond = (gx: number, gy: number, fill: string, stroke: string) => {
    const top = gridToScreen(gx, gy - 0.45, camera, viewportW, viewportH);
    const right = gridToScreen(gx + 0.45, gy, camera, viewportW, viewportH);
    const bot = gridToScreen(gx, gy + 0.45, camera, viewportW, viewportH);
    const left = gridToScreen(gx - 0.45, gy, camera, viewportW, viewportH);
    drawPoly(
      ctx,
      [
        { x: top.sx, y: top.sy },
        { x: right.sx, y: right.sy },
        { x: bot.sx, y: bot.sy },
        { x: left.sx, y: left.sy },
      ],
      fill,
      stroke,
      Math.max(1.5, 2.0 * z),
    );
  };

  // Phase 1: Picking Bank A (before first click)
  if (!opts.bankA) {
    if (!opts.hoverTile) return;
    const valid = Boolean(opts.bankAValid);
    drawBankDiamond(
      opts.hoverTile.x,
      opts.hoverTile.y,
      valid ? 'rgba(34, 197, 94, 0.36)' : 'rgba(239, 68, 68, 0.36)',
      valid ? '#4ADE80' : '#F87171',
    );
    const c = gridToScreen(opts.hoverTile.x, opts.hoverTile.y, camera, viewportW, viewportH);
    ctx.save();
    ctx.font = `700 ${Math.max(11, Math.round(12 * z))}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    const label = valid
      ? 'დააჭირე პირველ ნაპირზე'
      : 'აირჩიე მდინარის მშრალი ნაპირი';
    const tw = ctx.measureText(label).width;
    ctx.fillStyle = 'rgba(14, 18, 16, 0.86)';
    ctx.fillRect(c.sx - tw / 2 - 8, c.sy - 34 * z, tw + 16, 22);
    ctx.strokeStyle = valid ? '#4ADE80' : '#F87171';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(c.sx - tw / 2 - 8, c.sy - 34 * z, tw + 16, 22);
    ctx.fillStyle = valid ? '#BBF7D0' : '#FECACA';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, c.sx, c.sy - 34 * z + 11);
    ctx.restore();
    return;
  }

  // Bank A anchor pin
  drawBankDiamond(opts.bankA.x, opts.bankA.y, 'rgba(34, 197, 94, 0.42)', '#86EFAC');

  const bp = opts.blueprint;
  if (!bp || !bp.preview) return;

  const span = bridgeStructureToSpan(bp.preview);
  const pt = (s: number, t: number, elevPx = 0): Vec2 => {
    const gx =
      span.centerGx +
      span.ux * (s * span.halfLen) +
      span.vx * (t * span.halfWidth);
    const gy =
      span.centerGy +
      span.uy * (s * span.halfLen) +
      span.vy * (t * span.halfWidth);
    const p = gridToScreen(gx, gy, camera, viewportW, viewportH);
    return { x: p.sx, y: p.sy - elevPx * z };
  };

  const pPos = pt(0, 1, 0);
  const pNeg = pt(0, -1, 0);
  const frontSign = pPos.y >= pNeg.y ? 1 : -1;
  const backSign = -frontSign;

  // Render full architectural preview in translucent blueprint pass
  ctx.save();
  ctx.globalAlpha = bp.valid ? 0.78 : 0.46;
  if (opts.material === 'stone') {
    drawStoneArchedBridgeModular(ctx, span, pt, frontSign, backSign, z, 1);
  } else {
    drawWoodenBridgeModular(ctx, span, pt, frontSign, backSign, z, 1);
  }
  ctx.restore();

  // Color-coded + dashed blueprint envelope (emerald green when valid, crimson red when invalid)
  const tintFill = bp.valid ? 'rgba(34, 197, 94, 0.24)' : 'rgba(239, 68, 68, 0.30)';
  const tintStroke = bp.valid ? '#4ADE80' : '#F87171';
  const outline = [
    pt(-1.02, -1.06, 2),
    pt(1.02, -1.06, 2),
    pt(1.02, 1.06, 2),
    pt(-1.02, 1.06, 2),
  ];

  ctx.save();
  drawPoly(ctx, outline, tintFill);
  ctx.setLineDash([6 * z, 4 * z]);
  ctx.beginPath();
  ctx.moveTo(outline[0].x, outline[0].y);
  for (let i = 1; i < outline.length; i++) ctx.lineTo(outline[i].x, outline[i].y);
  ctx.closePath();
  ctx.strokeStyle = tintStroke;
  ctx.lineWidth = Math.max(2.0, 2.6 * z);
  ctx.stroke();
  ctx.setLineDash([]);

  // Bank B pin
  drawBankDiamond(
    bp.preview.bankB.x,
    bp.preview.bankB.y,
    bp.valid ? 'rgba(34, 197, 94, 0.45)' : 'rgba(239, 68, 68, 0.45)',
    tintStroke,
  );

  // Floating status badge (accessible text + icon, not color-only!)
  const mid = gridToScreen(span.centerGx, span.centerGy, camera, viewportW, viewportH);
  const badgeText = bp.valid
    ? `✓ ${bp.sectionCount} სექცია · ${opts.material === 'stone' ? 'ქვის ხიდი' : 'ხის ხიდი'}`
    : `✕ ${bp.reason || 'მეორე ნაპირს ვერ ებმება'}`;

  ctx.font = `700 ${Math.max(11, Math.round(12 * z))}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  const tw = ctx.measureText(badgeText).width;
  const bx = mid.sx - tw / 2 - 10;
  const by = mid.sy - 44 * z;
  ctx.fillStyle = 'rgba(14, 18, 16, 0.90)';
  ctx.fillRect(bx, by, tw + 20, 24);
  ctx.strokeStyle = tintStroke;
  ctx.lineWidth = 1.4;
  ctx.strokeRect(bx, by, tw + 20, 24);
  ctx.fillStyle = bp.valid ? '#BBF7D0' : '#FECACA';
  ctx.textBaseline = 'middle';
  ctx.fillText(badgeText, mid.sx, by + 12);
  ctx.restore();
}

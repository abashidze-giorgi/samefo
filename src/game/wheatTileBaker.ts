import type { FarmWheatPhase } from './farmWheatField.ts';

/**
 * 3x supersampled isometric wheat tile dimensions.
 * Matches ISO_TILE_W=64, ISO_TILE_H=32 at 1x zoom while giving extra headroom for wheat blades.
 */
export const WHEAT_BAKER_SCALE = 3;
const ISO_W = 64 * WHEAT_BAKER_SCALE; // 192
const ISO_H = 32 * WHEAT_BAKER_SCALE; // 96
const PAD_X = 18;
const PAD_TOP = 30;
const PAD_BOT = 12;

export const WHEAT_STAMP_W = ISO_W + PAD_X * 2; // 228
export const WHEAT_STAMP_H = ISO_H + PAD_TOP + PAD_BOT; // 138
export const WHEAT_STAMP_ORIGIN_X = WHEAT_STAMP_W / 2; // 114
export const WHEAT_STAMP_ORIGIN_Y = PAD_TOP + ISO_H / 2; // 78

const stampCache = new Map<string, HTMLCanvasElement>();

function hash2d(a: number, b: number, salt: number): number {
  let h = (a * 374761393 + b * 668265263 + salt * 2147483647) | 0;
  h = ((h ^ (h >>> 13)) * 1274126177) | 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function lerpRgb(
  a: [number, number, number],
  b: [number, number, number],
  t: number,
  alpha = 1,
): string {
  const k = Math.max(0, Math.min(1, t));
  const r = Math.round(a[0] + (b[0] - a[0]) * k);
  const g = Math.round(a[1] + (b[1] - a[1]) * k);
  const bl = Math.round(a[2] + (b[2] - a[2]) * k);
  return alpha >= 0.999
    ? `rgb(${r},${g},${bl})`
    : `rgba(${r},${g},${bl},${alpha.toFixed(2)})`;
}

function isoLocalToStamp(u: number, v: number): { sx: number; sy: number } {
  const lx = u - 0.5;
  const ly = v - 0.5;
  const halfW = ISO_W / 2;
  const halfH = ISO_H / 2;
  return {
    sx: WHEAT_STAMP_ORIGIN_X + (lx - ly) * halfW,
    sy: WHEAT_STAMP_ORIGIN_Y + (lx + ly) * halfH,
  };
}

/**
 * Returns a cached 3x-supersampled painterly isometric wheat tile canvas matching the
 * dense, feathery golden wheat carpet inside the Adjarian farm courtyard sprite.
 */
export function getBakedWheatStamp(
  phase: FarmWheatPhase,
  ratio: number,
  variant: number,
): HTMLCanvasElement {
  const v = ((variant % 2) + 2) % 2;
  let bucketKey = '';
  let stageValue = ratio;

  if (phase === 'depleted') {
    bucketKey = `dep_${v}`;
    stageValue = 0;
  } else if (phase === 'sowing') {
    const step = ratio < 0.35 ? 1 : ratio < 0.7 ? 2 : 3;
    bucketKey = `sow_${step}_${v}`;
    stageValue = step / 3;
  } else if (phase === 'growing') {
    const step =
      ratio < 0.22
        ? 1
        : ratio < 0.44
          ? 2
          : ratio < 0.66
            ? 3
            : ratio < 0.86
              ? 4
              : 5;
    bucketKey = `grow_${step}_${v}`;
    stageValue = [0.16, 0.36, 0.56, 0.78, 0.94][step - 1];
  } else {
    const step =
      ratio > 0.86
        ? 4
        : ratio > 0.6
          ? 3
          : ratio > 0.34
            ? 2
            : ratio > 0.12
              ? 1
              : 0;
    if (step === 0) {
      bucketKey = `dep_${v}`;
      stageValue = 0;
    } else {
      bucketKey = `mat_${step}_${v}`;
      stageValue = [0, 0.26, 0.52, 0.76, 1.0][step];
    }
  }

  const cached = stampCache.get(bucketKey);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  canvas.width = WHEAT_STAMP_W;
  canvas.height = WHEAT_STAMP_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    stampCache.set(bucketKey, canvas);
    return canvas;
  }

  const effectivePhase: FarmWheatPhase = bucketKey.startsWith('dep_') ? 'depleted' : phase;
  paintWheatTileStamp(ctx, effectivePhase, stageValue, v);
  stampCache.set(bucketKey, canvas);
  return canvas;
}

function paintWheatTileStamp(
  ctx: CanvasRenderingContext2D,
  phase: FarmWheatPhase,
  stage: number,
  variant: number,
): void {
  const seedBase = variant * 1009 + 41;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // 1. Dense golden-ochre straw under-carpet for mature / late-growing wheat so no dark soil grid gaps appear
  const isDenseGolden =
    (phase === 'mature' && stage >= 0.99) || (phase === 'growing' && stage >= 0.72);
  if (isDenseGolden) {
    const p0 = isoLocalToStamp(-0.02, -0.02);
    const p1 = isoLocalToStamp(1.02, -0.02);
    const p2 = isoLocalToStamp(1.02, 1.02);
    const p3 = isoLocalToStamp(-0.02, 1.02);
    ctx.beginPath();
    ctx.moveTo(p0.sx, p0.sy);
    ctx.lineTo(p1.sx, p1.sy);
    ctx.lineTo(p2.sx, p2.sy);
    ctx.lineTo(p3.sx, p3.sy);
    ctx.closePath();

    const grad = ctx.createLinearGradient(p0.sx, p0.sy, p2.sx, p2.sy);
    if (phase === 'growing') {
      const goldMix = Math.max(0, Math.min(1, (stage - 0.72) / 0.28));
      grad.addColorStop(0, lerpRgb([74, 114, 34], [122, 86, 22], goldMix, 0.88));
      grad.addColorStop(1, lerpRgb([60, 96, 28], [98, 66, 16], goldMix, 0.9));
    } else {
      grad.addColorStop(0, 'rgba(132, 92, 24, 0.92)');
      grad.addColorStop(0.5, 'rgba(114, 78, 19, 0.94)');
      grad.addColorStop(1, 'rgba(92, 62, 14, 0.94)');
    }
    ctx.fillStyle = grad;
    ctx.fill();
  }

  // Color ramps matching the exact warm golden-straw wheat inside the farm courtyard sprite
  const stemYoung: [number, number, number] = [56, 110, 32];
  const stemMid: [number, number, number] = [132, 128, 36];
  const stemRipe: [number, number, number] = [126, 84, 20];

  const bladeYoung: [number, number, number] = [94, 158, 48];
  const bladeMid: [number, number, number] = [174, 162, 46];
  const bladeRipe: [number, number, number] = [194, 146, 38];

  const tipYoung: [number, number, number] = [132, 204, 68];
  const tipMid: [number, number, number] = [214, 196, 62];
  const tipRipe: [number, number, number] = [238, 198, 72];

  const glintRipe: [number, number, number] = [255, 240, 168];

  let darkStem = 'rgb(126,84,20)';
  let midBlade = 'rgb(194,146,38)';
  let grainColor = 'rgb(238,198,72)';
  let awnColor = 'rgba(255,240,168,0.85)';

  if (phase === 'growing') {
    if (stage < 0.55) {
      const k = stage / 0.55;
      darkStem = lerpRgb(stemYoung, stemMid, k);
      midBlade = lerpRgb(bladeYoung, bladeMid, k);
      grainColor = lerpRgb(tipYoung, tipMid, k);
      awnColor = lerpRgb([166, 224, 102], [234, 218, 98], k, 0.78);
    } else {
      const k = (stage - 0.55) / 0.45;
      darkStem = lerpRgb(stemMid, stemRipe, k);
      midBlade = lerpRgb(bladeMid, bladeRipe, k);
      grainColor = lerpRgb(tipMid, tipRipe, k);
      awnColor = lerpRgb([234, 218, 98], glintRipe, k, 0.85);
    }
  }

  // 2. Dense 24x24 staggered painterly micro-tufts rendered strictly back-to-front
  const gridN = 24;
  const span = 0.96 / gridN;
  const start = 0.02 + span * 0.5;

  for (let diag = 0; diag <= (gridN - 1) * 2; diag++) {
    const rMin = Math.max(0, diag - (gridN - 1));
    const rMax = Math.min(gridN - 1, diag);
    for (let r = rMin; r <= rMax; r++) {
      const c = diag - r;
      const salt = seedBase + r * 31 + c * 59;
      const jx = (hash2d(r, c, salt + 1) - 0.5) * span * 1.15;
      const jy = (hash2d(r, c, salt + 2) - 0.5) * span * 1.15;
      const u = Math.max(0.01, Math.min(0.99, start + c * span + jx));
      const v = Math.max(0.01, Math.min(0.99, start + r * span + jy));

      const pt = isoLocalToStamp(u, v);
      const hRand = hash2d(r, c, salt + 3);
      const leanRand = (hash2d(r, c, salt + 4) - 0.5) * 3.4;

      // Coarse patch clustering so harvesting thins organic islands rather than uniform noise
      const patch = hash2d(Math.floor(c / 4), Math.floor(r / 4), seedBase + 503);
      const patchThreshold = patch * 0.65 + hRand * 0.35;

      if (phase === 'depleted') {
        if (hRand < 0.35) continue;
        const stubH = 2.6 + hRand * 3.2;
        ctx.strokeStyle =
          hRand > 0.62 ? 'rgba(184, 138, 60, 0.82)' : 'rgba(134, 96, 38, 0.74)';
        ctx.lineWidth = 1.45;
        ctx.beginPath();
        ctx.moveTo(pt.sx - 0.8, pt.sy);
        ctx.lineTo(pt.sx - 0.8 + leanRand * 0.45, pt.sy - stubH);
        ctx.moveTo(pt.sx + 0.9, pt.sy + 0.4);
        ctx.lineTo(pt.sx + 0.9 + leanRand * 0.35, pt.sy - stubH * 0.8);
        ctx.stroke();
        continue;
      }

      if (phase === 'sowing') {
        const appearAt = hash2d(r, c, salt + 9);
        if (stage < appearAt) continue;

        // Golden wheat seeds nestled in the dark furrow + tiny emerging green blades
        ctx.fillStyle = 'rgba(232, 200, 96, 0.86)';
        ctx.beginPath();
        ctx.arc(pt.sx, pt.sy, 1.15, 0, Math.PI * 2);
        ctx.fill();

        if (stage > appearAt + 0.14) {
          const sproutH = 3.2 + (stage - appearAt) * 5.2;
          ctx.strokeStyle = hRand > 0.4 ? '#72BC46' : '#589C34';
          ctx.lineWidth = 1.45;
          ctx.beginPath();
          ctx.moveTo(pt.sx, pt.sy);
          ctx.lineTo(pt.sx + leanRand * 0.55, pt.sy - sproutH);
          ctx.stroke();
        }
        continue;
      }

      if (phase === 'mature' && stage < patchThreshold) {
        // Harvested island shows short cut golden stubble over the dark plowed furrows
        if (hRand < 0.25) continue;
        const stubH = 3.0 + hRand * 3.4;
        ctx.strokeStyle =
          hRand > 0.55 ? 'rgba(192, 144, 52, 0.86)' : 'rgba(142, 102, 34, 0.78)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(pt.sx - 0.9, pt.sy);
        ctx.lineTo(pt.sx - 0.9 + leanRand * 0.4, pt.sy - stubH);
        ctx.moveTo(pt.sx + 0.9, pt.sy + 0.4);
        ctx.lineTo(pt.sx + 0.9 + leanRand * 0.35, pt.sy - stubH * 0.82);
        ctx.stroke();
        continue;
      }

      // If partially harvested mature patch is still standing, paint a small warm straw shadow under it
      if (phase === 'mature' && stage < 0.99 && hRand > 0.35) {
        ctx.fillStyle = 'rgba(104, 72, 16, 0.42)';
        ctx.beginPath();
        ctx.ellipse(pt.sx, pt.sy, 5.2, 2.6, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      // Growth scale from young shoot (28%) up to full yard-wheat height (~4.2-6.1px at 1x)
      const growthScale = phase === 'growing' ? 0.28 + stage * 0.72 : 1.0;
      const stalkH = (12.2 + hRand * 5.6) * growthScale;
      const sway = (hash2d(Math.floor(c / 3), Math.floor(r / 3), 77) - 0.42) * 2.4;

      // Left & right fine straw blades in each micro-tuft
      const b1X = pt.sx - 1.4 + leanRand * 0.5 + sway;
      const b1Y = pt.sy - stalkH * 0.86;
      const b2X = pt.sx + 1.5 + leanRand * 0.45 + sway;
      const b2Y = pt.sy - stalkH * 0.82;

      ctx.strokeStyle = darkStem;
      ctx.lineWidth = 1.65;
      ctx.beginPath();
      ctx.moveTo(pt.sx - 1.1, pt.sy + 0.6);
      ctx.quadraticCurveTo(pt.sx - 1.4, pt.sy - stalkH * 0.45, b1X, b1Y);
      ctx.moveTo(pt.sx + 1.1, pt.sy + 0.6);
      ctx.quadraticCurveTo(pt.sx + 1.3, pt.sy - stalkH * 0.42, b2X, b2Y);
      ctx.stroke();

      // Primary golden stalk
      const tipX = pt.sx + leanRand * 0.65 + sway;
      const tipY = pt.sy - stalkH;
      const ctrlX = pt.sx + (tipX - pt.sx) * 0.45;
      const ctrlY = pt.sy - stalkH * 0.56;

      ctx.strokeStyle = midBlade;
      ctx.lineWidth = 1.55;
      ctx.beginPath();
      ctx.moveTo(pt.sx, pt.sy + 0.4);
      ctx.quadraticCurveTo(ctrlX, ctrlY, tipX, tipY);
      ctx.stroke();

      // Feathery multi-kernel zigzag wheat ear & hair-thin awns (replaces bulky capsule blobs)
      const earFactor =
        phase === 'mature' ? 1.0 : Math.max(0, (stage - 0.42) / 0.58);
      if (earFactor > 0.08) {
        const earSteps = 3;
        const earSpan = stalkH * 0.34 * earFactor;
        const dxStem = (tipX - ctrlX) * 0.28;
        ctx.fillStyle = grainColor;
        for (let k = 0; k < earSteps; k++) {
          const frac = k / earSteps;
          const kx = tipX - dxStem * frac + (k % 2 === 0 ? -0.75 : 0.75);
          const ky = tipY + earSpan * frac;
          ctx.beginPath();
          ctx.arc(kx, ky, 1.05 * earFactor + 0.25, 0, Math.PI * 2);
          ctx.fill();
        }

        // Hair-thin sunlit awns/whiskers giving the exact fuzzy golden carpet top edge
        if (hRand > 0.22) {
          ctx.strokeStyle = awnColor;
          ctx.lineWidth = 0.9;
          ctx.beginPath();
          ctx.moveTo(tipX, tipY);
          ctx.lineTo(tipX + leanRand * 0.35 + sway * 0.4, tipY - (2.4 + hRand * 1.8) * earFactor);
          if (hRand > 0.55) {
            ctx.moveTo(b1X, b1Y);
            ctx.lineTo(b1X + sway * 0.3, b1Y - 2.2 * earFactor);
          }
          ctx.stroke();
        }
      }
    }
  }

  ctx.restore();
}

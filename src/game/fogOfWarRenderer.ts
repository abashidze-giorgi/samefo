import type { FogOfWarManager } from './fogOfWar.ts';

export interface FogCameraView {
  offsetX: number;
  offsetY: number;
  zoom: number;
}

const ISO_TILE_W = 64;
const ISO_TILE_H = 32;

/**
 * 2-tile outer padding around the fog mask canvas so unexplored map edges
 * bleed cleanly into the pure-black outer void without cutting off tall terrain.
 */
const FOG_MASK_PAD = 2;

/** Explored-but-unseen black filter opacity (~45% black darkening veil) */
const EXPLORED_FOG_OPACITY = 0.45;

/**
 * Offscreen reusable pure-black RGBA Fog of War mask cache.
 * Converts the flat FogOfWarManager grid (0 = unexplored, 1 = explored fog, 2 = visible)
 * into a single smoothly feathered pure-black (#000000) alpha texture whenever gridVersion changes:
 *   - state 0 (unexplored): alpha = 255 (100% solid pure black)
 *   - state 1 (explored fog): alpha = ~115 (~45% black darkening filter)
 *   - state 2 (live vision): alpha = 0 (100% clear)
 */
class FogMaskCache {
  public key = '';
  public version = -1;
  public fogCanvas: HTMLCanvasElement | null = null;

  public sync(fog: FogOfWarManager): void {
    if (
      this.key === fog.storageKey &&
      this.version === fog.gridVersion &&
      this.fogCanvas
    ) {
      return;
    }

    const w = fog.mapW;
    const h = fog.mapH;
    if (w <= 0 || h <= 0) return;

    const fw = w + FOG_MASK_PAD * 2;
    const fh = h + FOG_MASK_PAD * 2;
    if (!this.fogCanvas || this.fogCanvas.width !== fw || this.fogCanvas.height !== fh) {
      this.fogCanvas = document.createElement('canvas');
      this.fogCanvas.width = fw;
      this.fogCanvas.height = fh;
    }

    const grid = fog.grid;
    const total = fw * fh;
    const raw = new Float32Array(total);

    // Populate padded opacity field (0.0 visible, 0.45 explored fog, 1.0 unexplored black)
    for (let fy = 0; fy < fh; fy++) {
      const my = fy - FOG_MASK_PAD;
      const cy = my < 0 ? 0 : my >= h ? h - 1 : my;
      const inY = my >= 0 && my < h;
      for (let fx = 0; fx < fw; fx++) {
        const mx = fx - FOG_MASK_PAD;
        const cx = mx < 0 ? 0 : mx >= w ? w - 1 : mx;
        const inMap = inY && mx >= 0 && mx < w;
        const s = grid[cy * w + cx];
        if (inMap) {
          raw[fy * fw + fx] = s === 0 ? 1.0 : s === 1 ? EXPLORED_FOG_OPACITY : 0.0;
        } else {
          // Outer padding ring stays pure black next to unexplored rim tiles, clear next to explored rim tiles
          raw[fy * fw + fx] = s === 0 ? 1.0 : 0.0;
        }
      }
    }

    // Two-pass 3x3 Gaussian blur (1-2-1 separable-equivalent kernel, sum = 16)
    // for soft organic transitions between visible -> 45% black filter -> 100% pure black
    const blur3x3 = (src: Float32Array, out: Float32Array) => {
      for (let y = 0; y < fh; y++) {
        const y0 = y > 0 ? y - 1 : 0;
        const y2 = y < fh - 1 ? y + 1 : fh - 1;
        const row0 = y0 * fw;
        const row1 = y * fw;
        const row2 = y2 * fw;
        for (let x = 0; x < fw; x++) {
          const x0 = x > 0 ? x - 1 : 0;
          const x2 = x < fw - 1 ? x + 1 : fw - 1;
          out[row1 + x] =
            (src[row0 + x0] +
              src[row0 + x] * 2 +
              src[row0 + x2] +
              src[row1 + x0] * 2 +
              src[row1 + x] * 4 +
              src[row1 + x2] * 2 +
              src[row2 + x0] +
              src[row2 + x] * 2 +
              src[row2 + x2]) /
            16;
        }
      }
    };

    const pass1 = new Float32Array(total);
    const pass2 = new Float32Array(total);
    blur3x3(raw, pass1);
    blur3x3(pass1, pass2);

    const fctx = this.fogCanvas.getContext('2d')!;
    const img = fctx.createImageData(fw, fh);
    const data = img.data;
    for (let i = 0; i < total; i++) {
      let v = pass2[i];
      // Lock near-solid unexplored interiors to 100% pure black so zero terrain bleeds through
      if (v >= 0.95) v = 1.0;
      else if (v <= 0.01) v = 0.0;
      const p = i * 4;
      data[p] = 0;
      data[p + 1] = 0;
      data[p + 2] = 0;
      data[p + 3] = Math.round(Math.max(0, Math.min(1, v)) * 255);
    }
    fctx.putImageData(img, 0, 0);

    this.key = fog.storageKey;
    this.version = fog.gridVersion;
  }
}

const fogMaskCache = new FogMaskCache();

/**
 * Renders the unified pure-black Fog of War overlay over the main isometric canvas
 * in a single DPR-safe affine GPU drawImage pass:
 *   - Unexplored tiles (state 0): 100% solid pure black (#000000)
 *   - Explored-but-unseen tiles (state 1): ~45% pure black darkening filter
 *   - Live vision tiles (state 2): 100% clear
 */
export function renderFogAndCloudsOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  camera: FogCameraView,
  fog: FogOfWarManager,
  _nowSec?: number,
): void {
  if (fog.mapW <= 0 || fog.mapH <= 0 || width <= 0 || height <= 0) return;

  fogMaskCache.sync(fog);
  const fogCanvas = fogMaskCache.fogCanvas;
  if (!fogCanvas) return;

  const z = camera.zoom;
  const halfW = (ISO_TILE_W * z) / 2;
  const halfH = (ISO_TILE_H * z) / 2;
  // Screen position of grid corner (-0.5, -0.5) so tile center (tx + 0.5, ty + 0.5) hits gridToScreen(tx, ty) exactly
  const p0x = width / 2 + camera.offsetX;
  const p0y = height * 0.14 + camera.offsetY - halfH;

  // IMPORTANT: use ctx.transform (NOT setTransform) so HiDPI devicePixelRatio scaling on ctx is preserved!
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.transform(halfW, halfH, -halfW, halfH, p0x, p0y);
  ctx.drawImage(
    fogCanvas,
    -FOG_MASK_PAD,
    -FOG_MASK_PAD,
    fog.mapW + FOG_MASK_PAD * 2,
    fog.mapH + FOG_MASK_PAD * 2,
  );
  ctx.restore();
}

/**
 * Renders the exact same unified pure-black Fog of War overlay onto the isometric minimap
 * at any minimap resolution (1x, 2x, 4x) with exact diamond geometric alignment.
 */
export function renderMinimapFogOverlay(
  mctx: CanvasRenderingContext2D,
  mmW: number,
  mmH: number,
  fog: FogOfWarManager,
): void {
  if (fog.mapW <= 0 || fog.mapH <= 0) return;
  fogMaskCache.sync(fog);
  const fogCanvas = fogMaskCache.fogCanvas;
  if (!fogCanvas) return;

  const mapW = fog.mapW;
  const mapH = fog.mapH;
  const pad = Math.max(6, Math.round(Math.min(mmW, mmH) * 0.045));
  const halfW = (mmW - pad * 2) / (mapW + mapH);
  const halfH = (mmH - pad * 2) / (mapW + mapH);
  const ox = mmW * 0.5;
  const oy = pad;

  mctx.save();
  mctx.imageSmoothingEnabled = true;
  mctx.transform(halfW, halfH, -halfW, halfH, ox, oy);
  // Clip strictly to the interior [0..mapW, 0..mapH] sub-rect of fogCanvas so minimap edges align precisely
  mctx.drawImage(
    fogCanvas,
    FOG_MASK_PAD,
    FOG_MASK_PAD,
    mapW,
    mapH,
    0,
    0,
    mapW,
    mapH,
  );
  mctx.restore();
}

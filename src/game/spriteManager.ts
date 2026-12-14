import type { RegionalStyleId, WorkerGender } from '../core/types.ts';
import {
  type BuildingSpriteSpec,
  type UnitSpriteSpec,
  getBuildingSpriteSpec,
  getUnitSpriteSpec,
} from './regionalStyleRegistry.ts';
import {
  resolveElementSpritePath,
  resolveUnitElementId,
  type BuildingSpriteState,
  type SpriteDirection8,
  type UnitActionSubState,
  type UnitSpriteState,
} from './spritePathResolver.ts';
import {
  readLocalAssetUrl,
  toGitHubRawAssetUrl,
} from './assetDownloader.ts';

export interface ProcessedSprite {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  spec: BuildingSpriteSpec;
}

export interface ProcessedUnitSprite {
  canvas: HTMLCanvasElement;
  /** Animation frame canvases (length 1 for static sprites, 4+ for walk/action strips) */
  frames: HTMLCanvasElement[];
  frameCount: number;
  width: number;
  height: number;
  /** Fraction of frame height actually occupied by opaque character pixels (1.0 when tightly cropped) */
  contentHeightRatio: number;
  /** Normalized bottom-of-feet Y anchor (0..1) inside each uniform frame */
  contentAnchorY: number;
  spec: UnitSpriteSpec;
}

export type PalisadeSpritePart = 'iso' | 'horiz' | 'vert' | 'post';
export type StoneWallSpritePart = 'iso' | 'horiz' | 'vert' | 'post';

export interface ProcessedPalisadePart {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
}

export interface GrassTexturePixels {
  data: Uint8ClampedArray;
  size: number;
}

export interface LoadedGrassTextures {
  version: number;
  meadow: GrassTexturePixels | null;
  pasture: GrassTexturePixels | null;
}

export type ForestTreeSpecies = 'oak' | 'beech' | 'spruce' | 'grove';

export interface LoadedForestTreeSprites {
  version: number;
  oak: ProcessedPalisadePart | null;
  beech: ProcessedPalisadePart | null;
  spruce: ProcessedPalisadePart | null;
  grove: ProcessedPalisadePart | null;
}

const spriteCache = new Map<string, ProcessedSprite>();
const palisadePartCache = new Map<string, ProcessedPalisadePart>();
const stoneWallPartCache = new Map<string, ProcessedPalisadePart>();
const unitSpriteCache = new Map<string, ProcessedUnitSprite>();
const loadingUrls = new Set<string>();

const GRASS_TEX_SIZE = 64;
const grassTexturesState: LoadedGrassTextures = {
  version: 0,
  meadow: null,
  pasture: null,
};

const forestTreeSpritesState: LoadedForestTreeSprites = {
  version: 0,
  oak: null,
  beech: null,
  spruce: null,
  grove: null,
};

/**
 * Loads a principality's building sprite for the requested state asynchronously,
 * performs clean border flood-fill white-background keying + anti-alias fringe softening,
 * trims transparent margins, and caches the resulting offscreen canvas for crisp 60fps isometric blitting.
 * While a state-specific sprite is loading, transparently returns the active state sprite if already cached.
 */
export function getBuildingSprite(
  styleId: RegionalStyleId | string | undefined,
  buildingModuleId: string,
  state: BuildingSpriteState = 'active',
  subState?: string | null,
  direction?: SpriteDirection8 | null,
): ProcessedSprite | null {
  const spec = getBuildingSpriteSpec(
    styleId,
    buildingModuleId,
    state,
    subState,
    direction,
  );
  if (!spec) return null;

  const cacheKey = `bld|${spec.url}|${spec.keyInteriorWhite ? 'yard' : 'std'}`;
  const cached = spriteCache.get(cacheKey);
  if (cached) return cached;

  if (!loadingUrls.has(cacheKey)) {
    loadingUrls.add(cacheKey);
    const fallbackUrl = resolveElementSpritePath({
      principality: 'adjara',
      category: 'buildings',
      elementId: buildingModuleId,
      state: 'active',
    });
    loadAndProcessBuildingSprite(cacheKey, spec, fallbackUrl);
  }

  // Smooth transition: if state sprite is still decoding, show cached 'active' sprite (preserving subState/direction first) so building never flickers
  if (state !== 'active' || subState || direction) {
    if (state !== 'active' && (subState || direction)) {
      const orientedActiveSpec = getBuildingSpriteSpec(
        styleId,
        buildingModuleId,
        'active',
        subState,
        direction,
      );
      if (orientedActiveSpec) {
        const orientedKey = `bld|${orientedActiveSpec.url}|${orientedActiveSpec.keyInteriorWhite ? 'yard' : 'std'}`;
        const orientedCached = spriteCache.get(orientedKey);
        if (orientedCached) return orientedCached;
      }
    }
    const baseSpec = getBuildingSpriteSpec(styleId, buildingModuleId, 'active');
    if (baseSpec) {
      const baseKey = `bld|${baseSpec.url}|${baseSpec.keyInteriorWhite ? 'yard' : 'std'}`;
      const baseCached = spriteCache.get(baseKey);
      if (baseCached) return baseCached;
    }
  }

  return null;
}

const PALISADE_SPRITE_PARTS: PalisadeSpritePart[] = ['iso', 'horiz', 'vert', 'post'];
const STONE_WALL_SPRITE_PARTS: StoneWallSpritePart[] = ['iso', 'horiz', 'vert', 'post'];

function triggerWallPartLoad(
  folder: 'palisade' | 'stone_wall',
  part: PalisadeSpritePart,
  versionTag: string,
  cache: Map<string, ProcessedPalisadePart>,
): void {
  const url = `/assets/sprites/adjara/buildings/${folder}/${part}/sprite.jpg?v=${versionTag}`;
  const cacheKey = `${folder}|v${versionTag}|${part}`;
  if (cache.has(cacheKey) || loadingUrls.has(cacheKey)) return;
  loadingUrls.add(cacheKey);

  void (async () => {
    const cleanUrl = url.split('?')[0];
    const localUrl = await readLocalAssetUrl(cleanUrl, 'image').catch(() => null);
    const candidates = [localUrl ?? url, toGitHubRawAssetUrl(cleanUrl)].filter(
      (u, idx, arr) => Boolean(u) && arr.indexOf(u) === idx,
    );
    try {
      let decoded: DecodableSpriteSource | null = null;
      for (const candidate of candidates) {
        decoded = await decodeSpriteSourceOffThread(candidate);
        if (decoded) break;
      }
      if (!decoded) return;
      try {
        const processed = keyWhiteBackgroundAndTrim(decoded, 380, true);
        cache.set(cacheKey, processed);
      } catch {
        const fallback = drawFallbackCanvas(decoded);
        cache.set(cacheKey, {
          canvas: fallback,
          width: fallback.width,
          height: fallback.height,
        });
      } finally {
        closeIfBitmap(decoded);
      }
    } finally {
      if (localUrl && localUrl.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(localUrl);
        } catch {
          // ignore
        }
      }
      loadingUrls.delete(cacheKey);
    }
  })();
}

/**
 * Returns a cached, alpha-keyed painterly wooden palisade modular sprite part
 * ('iso', 'horiz', 'vert', 'post') matching the Adjarian wooden gatehouse.
 */
export function getPalisadePartSprite(
  part: PalisadeSpritePart,
): ProcessedPalisadePart | null {
  const cacheKey = `palisade|v28|${part}`;
  const cached = palisadePartCache.get(cacheKey);
  if (cached) return cached;
  for (const p of PALISADE_SPRITE_PARTS) {
    triggerWallPartLoad('palisade', p, '28', palisadePartCache);
  }
  return null;
}

/**
 * Returns a cached, alpha-keyed photorealistic Adjarian stone wall modular sprite part
 * ('iso', 'horiz', 'vert', 'post') matching the Adjarian stone gatehouse.
 */
export function getStoneWallPartSprite(
  part: StoneWallSpritePart,
): ProcessedPalisadePart | null {
  const cacheKey = `stone_wall|v28|${part}`;
  const cached = stoneWallPartCache.get(cacheKey);
  if (cached) return cached;
  for (const p of STONE_WALL_SPRITE_PARTS) {
    triggerWallPartLoad('stone_wall', p, '28', stoneWallPartCache);
  }
  return null;
}

function triggerGrassTextureLoad(slot: 'meadow' | 'pasture', elementId: string): void {
  const cacheKey = `grass_tex|v2|${slot}`;
  if (grassTexturesState[slot] || loadingUrls.has(cacheKey)) return;
  loadingUrls.add(cacheKey);

  const cleanUrl = `/assets/sprites/adjara/resources/${elementId}/active/sprite.jpg`;
  const versionedUrl = `${cleanUrl}?v=2`;

  void (async () => {
    const localUrl = await readLocalAssetUrl(cleanUrl, 'image').catch(() => null);
    const candidates = [localUrl ?? versionedUrl, toGitHubRawAssetUrl(cleanUrl)].filter(
      (u, idx, arr) => Boolean(u) && arr.indexOf(u) === idx,
    );
    try {
      let decoded: DecodableSpriteSource | null = null;
      for (const candidate of candidates) {
        decoded = await decodeSpriteSourceOffThread(candidate);
        if (decoded) break;
      }
      if (!decoded) return;
      try {
        // Progressive power-of-two halving mip-chain (e.g. 1024 -> 512 -> 256 -> 128 -> 64)
        // produces velvety anti-aliased grass texels without high-frequency pixel noise
        const srcW =
          'naturalWidth' in decoded && decoded.naturalWidth ? decoded.naturalWidth : decoded.width;
        let stepSize = 512;
        while (stepSize > srcW && stepSize > GRASS_TEX_SIZE) {
          stepSize >>= 1;
        }
        let curSource: CanvasImageSource = decoded;
        let finalCtx: CanvasRenderingContext2D | null = null;
        while (stepSize >= GRASS_TEX_SIZE) {
          const stepCanvas = document.createElement('canvas');
          stepCanvas.width = stepSize;
          stepCanvas.height = stepSize;
          const stepCtx = stepCanvas.getContext('2d', {
            willReadFrequently: stepSize === GRASS_TEX_SIZE,
          });
          if (!stepCtx) return;
          stepCtx.imageSmoothingEnabled = true;
          stepCtx.imageSmoothingQuality = 'high';
          stepCtx.drawImage(curSource, 0, 0, stepSize, stepSize);
          curSource = stepCanvas;
          if (stepSize === GRASS_TEX_SIZE) {
            finalCtx = stepCtx;
            break;
          }
          stepSize = Math.max(GRASS_TEX_SIZE, stepSize >> 1);
        }
        if (!finalCtx) return;
        const imgData = finalCtx.getImageData(0, 0, GRASS_TEX_SIZE, GRASS_TEX_SIZE);
        grassTexturesState[slot] = {
          data: imgData.data,
          size: GRASS_TEX_SIZE,
        };
        grassTexturesState.version++;
      } finally {
        closeIfBitmap(decoded);
      }
    } finally {
      if (localUrl && localUrl.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(localUrl);
        } catch {
          // ignore
        }
      }
      loadingUrls.delete(cacheKey);
    }
  })();
}

/**
 * Returns cached photorealistic summer meadow & clover pasture ground textures (256x256 pixel arrays)
 * loaded via local cache + GitHub Raw CDN. Increments `version` whenever a texture finishes decoding.
 */
export function getPhotorealisticGrassTextures(): LoadedGrassTextures {
  if (!grassTexturesState.meadow) {
    triggerGrassTextureLoad('meadow', 'grass_meadow');
  }
  if (!grassTexturesState.pasture) {
    triggerGrassTextureLoad('pasture', 'grass_pasture');
  }
  return grassTexturesState;
}

function triggerForestTreeLoad(species: ForestTreeSpecies, elementId: string): void {
  const cacheKey = `forest_tree|v1|${species}`;
  if (forestTreeSpritesState[species] || loadingUrls.has(cacheKey)) return;
  loadingUrls.add(cacheKey);

  const cleanUrl = `/assets/sprites/adjara/resources/${elementId}/active/sprite.jpg`;
  const versionedUrl = `${cleanUrl}?v=1`;

  void (async () => {
    const localUrl = await readLocalAssetUrl(cleanUrl, 'image').catch(() => null);
    const candidates = [localUrl ?? versionedUrl, toGitHubRawAssetUrl(cleanUrl)].filter(
      (u, idx, arr) => Boolean(u) && arr.indexOf(u) === idx,
    );
    try {
      let decoded: DecodableSpriteSource | null = null;
      for (const candidate of candidates) {
        decoded = await decodeSpriteSourceOffThread(candidate);
        if (decoded) break;
      }
      if (!decoded) return;
      try {
        const processed = keyWhiteBackgroundAndTrim(decoded, 320, true, true);
        forestTreeSpritesState[species] = processed;
        forestTreeSpritesState.version++;
      } catch {
        const fallback = drawFallbackCanvas(decoded);
        forestTreeSpritesState[species] = {
          canvas: fallback,
          width: fallback.width,
          height: fallback.height,
        };
        forestTreeSpritesState.version++;
      } finally {
        closeIfBitmap(decoded);
      }
    } finally {
      if (localUrl && localUrl.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(localUrl);
        } catch {
          // ignore
        }
      }
      loadingUrls.delete(cacheKey);
    }
  })();
}

/**
 * Returns cached alpha-keyed photorealistic Georgian forest tree sprites (oak, beech, spruce, grove)
 * loaded via local cache + GitHub Raw CDN. Increments `version` as sprites become ready.
 */
export function getForestTreeSprites(): LoadedForestTreeSprites {
  if (!forestTreeSpritesState.oak) triggerForestTreeLoad('oak', 'tree_oak');
  if (!forestTreeSpritesState.beech) triggerForestTreeLoad('beech', 'tree_beech');
  if (!forestTreeSpritesState.spruce) triggerForestTreeLoad('spruce', 'tree_spruce');
  if (!forestTreeSpritesState.grove) triggerForestTreeLoad('grove', 'tree_grove');
  return forestTreeSpritesState;
}

/**
 * Loads a principality's unit sprite for the requested state, sub-state, and 8-direction asynchronously
 * with transparent background keying.
 * While a state/direction-specific sprite is loading, transparently returns the cached 'idle' sprite.
 */
export function getUnitSprite(
  unitModuleId: string,
  gender?: WorkerGender,
  styleId: RegionalStyleId | string | undefined = 'adjara',
  state: UnitSpriteState = 'idle',
  subState?: UnitActionSubState | string | null,
  direction?: SpriteDirection8 | null,
): ProcessedUnitSprite | null {
  const spec = getUnitSpriteSpec(
    unitModuleId,
    gender,
    styleId,
    state,
    subState,
    direction,
  );
  if (!spec) return null;

  const cacheKey = `unt|${spec.url}|${spec.tier2Overlay ?? 'base'}`;
  const cached = unitSpriteCache.get(cacheKey);
  if (cached) return cached;

  if (!loadingUrls.has(cacheKey)) {
    loadingUrls.add(cacheKey);
    const elId = resolveUnitElementId(unitModuleId, gender);
    const fallbackUrl = resolveElementSpritePath({
      principality: 'adjara',
      category: 'units',
      elementId: elId,
      state: 'idle',
    });
    loadAndProcessUnitSprite(cacheKey, spec, fallbackUrl);
  }

  if (state === 'walk' && direction) {
    const fallbackWalkDirs: SpriteDirection8[] = ['s', 'e', 'se', 'sw', 'w', 'n', 'ne', 'nw'];
    for (const dir of fallbackWalkDirs) {
      if (dir === direction) continue;
      const altSpec = getUnitSpriteSpec(unitModuleId, gender, styleId, 'walk', null, dir);
      if (altSpec) {
        const altKey = `unt|${altSpec.url}|${altSpec.tier2Overlay ?? 'base'}`;
        const altCached = unitSpriteCache.get(altKey);
        if (altCached) return altCached;
      }
    }
  }

  if (state !== 'idle' || subState || direction) {
    const idleSpec = getUnitSpriteSpec(unitModuleId, gender, styleId, 'idle');
    if (idleSpec) {
      const idleKey = `unt|${idleSpec.url}|${idleSpec.tier2Overlay ?? 'base'}`;
      const idleCached = unitSpriteCache.get(idleKey);
      if (idleCached) return idleCached;
    }
  }

  return null;
}

type DecodableSpriteSource = HTMLImageElement | ImageBitmap;

function getSpriteSourceDimensions(src: DecodableSpriteSource): { w: number; h: number } {
  if (typeof ImageBitmap !== 'undefined' && src instanceof ImageBitmap) {
    return { w: src.width || 256, h: src.height || 256 };
  }
  const img = src as HTMLImageElement;
  return { w: img.naturalWidth || 256, h: img.naturalHeight || 256 };
}

function closeIfBitmap(src: DecodableSpriteSource): void {
  if (typeof ImageBitmap !== 'undefined' && src instanceof ImageBitmap) {
    try {
      src.close();
    } catch {
      // ignore
    }
  }
}

async function decodeSpriteSourceOffThread(
  url: string,
): Promise<DecodableSpriteSource | null> {
  if (!url) return null;
  // Prefer off-thread createImageBitmap when available to eliminate main-thread decode stalls
  if (typeof createImageBitmap === 'function' && typeof fetch === 'function') {
    try {
      const res = await fetch(url, { mode: 'cors' });
      if (res.ok) {
        const blob = await res.blob();
        if (blob.size > 0) {
          return await createImageBitmap(blob);
        }
      }
    } catch {
      // Fall back to standard Image element
    }
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

function loadAndProcessBuildingSprite(
  cacheKey: string,
  spec: BuildingSpriteSpec,
  fallbackUrl: string,
): void {
  void (async () => {
    const cleanUrl = spec.url.split('?')[0];
    const localUrl = await readLocalAssetUrl(cleanUrl, 'image').catch(() => null);
    const primarySrc = localUrl ?? spec.url;
    const secondarySrc = toGitHubRawAssetUrl(cleanUrl);
    const fallbackLocal = fallbackUrl || '';
    const fallbackRemote = fallbackUrl ? toGitHubRawAssetUrl(fallbackUrl.split('?')[0]) : '';

    const cleanupObjectUrl = () => {
      if (localUrl && localUrl.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(localUrl);
        } catch {
          // ignore
        }
      }
    };

    try {
      const candidates = [primarySrc, secondarySrc, fallbackLocal, fallbackRemote].filter(
        (u, idx, arr) => Boolean(u) && arr.indexOf(u) === idx,
      );
      let decoded: DecodableSpriteSource | null = null;
      for (const candidate of candidates) {
        decoded = await decodeSpriteSourceOffThread(candidate);
        if (decoded) break;
      }
      if (!decoded) return;
      try {
        const processed = keyWhiteBackgroundAndTrim(
          decoded,
          640,
          Boolean(spec.keyInteriorWhite),
        );
        spriteCache.set(cacheKey, { ...processed, spec });
      } catch {
        const fallback = drawFallbackCanvas(decoded);
        spriteCache.set(cacheKey, {
          canvas: fallback,
          width: fallback.width,
          height: fallback.height,
          spec,
        });
      } finally {
        closeIfBitmap(decoded);
      }
    } finally {
      cleanupObjectUrl();
      loadingUrls.delete(cacheKey);
    }
  })();
}

function loadAndProcessUnitSprite(
  cacheKey: string,
  spec: UnitSpriteSpec,
  fallbackUrl: string,
): void {
  void (async () => {
    const localUrl = await readLocalAssetUrl(spec.url, 'image').catch(() => null);
    const isDev = Boolean(import.meta.env?.DEV);
    const primarySrc = localUrl ?? (isDev ? spec.url : toGitHubRawAssetUrl(spec.url));
    const secondarySrc = isDev ? toGitHubRawAssetUrl(spec.url) : spec.url;
    const fallbackSrc = fallbackUrl
      ? isDev
        ? fallbackUrl
        : toGitHubRawAssetUrl(fallbackUrl)
      : '';

    const cleanupObjectUrl = () => {
      if (localUrl && localUrl.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(localUrl);
        } catch {
          // ignore
        }
      }
    };

    try {
      const candidates = [primarySrc, secondarySrc, fallbackSrc].filter(
        (u, idx, arr) => Boolean(u) && arr.indexOf(u) === idx,
      );
      let decoded: DecodableSpriteSource | null = null;
      for (const candidate of candidates) {
        decoded = await decodeSpriteSourceOffThread(candidate);
        if (decoded) break;
      }
      if (!decoded) return;

      try {
        const processed = processLoadedUnitImage(decoded, spec);
        unitSpriteCache.set(cacheKey, { ...processed, spec });
      } catch {
        const fallback = drawFallbackCanvas(decoded);
        unitSpriteCache.set(cacheKey, {
          canvas: fallback,
          frames: [fallback],
          frameCount: 1,
          width: fallback.width,
          height: fallback.height,
          contentHeightRatio: 1,
          contentAnchorY: spec.groundAnchorY,
          spec,
        });
      } finally {
        closeIfBitmap(decoded);
      }
    } finally {
      cleanupObjectUrl();
      loadingUrls.delete(cacheKey);
    }
  })();
}

function hasTransparentCorners(ctx: CanvasRenderingContext2D, w: number, h: number): boolean {
  const samplePoints: Array<[number, number]> = [
    [0, 0],
    [Math.max(0, w - 1), 0],
    [0, Math.max(0, h - 1)],
    [Math.max(0, w - 1), Math.max(0, h - 1)],
  ];
  let transparentCount = 0;
  for (const [sx, sy] of samplePoints) {
    const px = ctx.getImageData(sx, sy, 1, 1).data;
    if (px[3] < 128) transparentCount++;
  }
  return transparentCount >= 3;
}

function processLoadedUnitImage(
  img: DecodableSpriteSource,
  spec: UnitSpriteSpec,
): {
  canvas: HTMLCanvasElement;
  frames: HTMLCanvasElement[];
  frameCount: number;
  width: number;
  height: number;
  contentHeightRatio: number;
  contentAnchorY: number;
} {
  const dims = getSpriteSourceDimensions(img);
  const natW = dims.w;
  const natH = dims.h;
  const aspectFrames =
    natW >= natH * 1.8
      ? Math.max(2, Math.round(natW / Math.max(1, natH)))
      : 1;
  const detectedFrameCount =
    aspectFrames > 1
      ? aspectFrames
      : spec.frameCount && spec.frameCount > 1 && natW > natH * 1.5
        ? spec.frameCount
        : 1;

  if (detectedFrameCount > 1) {
    const srcCellW = Math.floor(natW / detectedFrameCount);
    const srcCellH = natH;
    const scale = Math.min(1, 240 / Math.max(srcCellW, srcCellH));
    const dstW = Math.max(32, Math.round(srcCellW * scale));
    const dstH = Math.max(32, Math.round(srcCellH * scale));
    const frames: HTMLCanvasElement[] = [];

    for (let i = 0; i < detectedFrameCount; i++) {
      const cellCanvas = document.createElement('canvas');
      cellCanvas.width = dstW;
      cellCanvas.height = dstH;
      const cellCtx = cellCanvas.getContext('2d', { willReadFrequently: true })!;
      cellCtx.drawImage(
        img,
        i * srcCellW,
        0,
        srcCellW,
        srcCellH,
        0,
        0,
        dstW,
        dstH,
      );

      if (!hasTransparentCorners(cellCtx, dstW, dstH)) {
        // Fallback keying for opaque white sprite sheets without altering uniform cell bounds
        const imgData = cellCtx.getImageData(0, 0, dstW, dstH);
        const data = imgData.data;
        const total = dstW * dstH;
        const visited = new Uint8Array(total);
        const queue = new Int32Array(total);
        let head = 0;
        let tail = 0;
        const enqueue = (idx: number) => {
          if (visited[idx]) return;
          visited[idx] = 1;
          const p = idx * 4;
          const lum = (data[p] + data[p + 1] + data[p + 2]) / 3;
          const sat = Math.max(data[p], data[p + 1], data[p + 2]) - Math.min(data[p], data[p + 1], data[p + 2]);
          if (lum >= 224 && sat <= 28) {
            data[p + 3] = 0;
            queue[tail++] = idx;
          }
        };
        for (let x = 0; x < dstW; x++) {
          enqueue(x);
          enqueue((dstH - 1) * dstW + x);
        }
        for (let y = 0; y < dstH; y++) {
          enqueue(y * dstW);
          enqueue(y * dstW + (dstW - 1));
        }
        while (head < tail) {
          const cur = queue[head++];
          const cx = cur % dstW;
          const cy = (cur - cx) / dstW;
          if (cx > 0) enqueue(cur - 1);
          if (cx < dstW - 1) enqueue(cur + 1);
          if (cy > 0) enqueue(cur - dstW);
          if (cy < dstH - 1) enqueue(cur + dstW);
        }
        cellCtx.putImageData(imgData, 0, 0);
      }

      frames.push(cellCanvas);
    }

    // Measure opaque vertical bounds across all frames so walk sprites render at exact 1:1 idle character height
    let unionMinY = dstH;
    let unionMaxY = 0;
    for (const fc of frames) {
      const fCtx = fc.getContext('2d', { willReadFrequently: true });
      if (!fCtx) continue;
      const fData = fCtx.getImageData(0, 0, dstW, dstH).data;
      for (let y = 0; y < dstH; y++) {
        for (let x = 0; x < dstW; x++) {
          if (fData[(y * dstW + x) * 4 + 3] > 28) {
            if (y < unionMinY) unionMinY = y;
            if (y > unionMaxY) unionMaxY = y;
          }
        }
      }
    }
    const hasValidBounds = unionMaxY > unionMinY;
    const contentHeightRatio = hasValidBounds
      ? Math.max(0.4, Math.min(1, (unionMaxY - unionMinY + 1) / dstH))
      : 1;
    const contentAnchorY = hasValidBounds
      ? Math.max(0.5, Math.min(1, (unionMaxY + 1) / dstH))
      : spec.groundAnchorY;

    return {
      canvas: frames[0],
      frames,
      frameCount: frames.length,
      width: dstW,
      height: dstH,
      contentHeightRatio,
      contentAnchorY,
    };
  }

  const processed = keyWhiteBackgroundAndTrim(
    img,
    240,
    Boolean(spec.keyInteriorWhite),
  );
  return {
    ...processed,
    frames: [processed.canvas],
    frameCount: 1,
    contentHeightRatio: 1,
    contentAnchorY: spec.groundAnchorY,
  };
}

function drawFallbackCanvas(img: DecodableSpriteSource): HTMLCanvasElement {
  const dims = getSpriteSourceDimensions(img);
  const fallback = document.createElement('canvas');
  fallback.width = dims.w;
  fallback.height = dims.h;
  const fCtx = fallback.getContext('2d');
  if (fCtx) fCtx.drawImage(img, 0, 0);
  return fallback;
}

function keyWhiteBackgroundAndTrim(
  img: DecodableSpriteSource,
  maxDim: number,
  keyInteriorWhite: boolean,
  foliageDefringe = false,
): { canvas: HTMLCanvasElement; width: number; height: number } {
  const dims = getSpriteSourceDimensions(img);
  const srcW = dims.w || 512;
  const srcH = dims.h || 512;
  const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
  const w = Math.max(32, Math.round(srcW * scale));
  const h = Math.max(32, Math.round(srcH * scale));

  const work = document.createElement('canvas');
  work.width = w;
  work.height = h;
  const ctx = work.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, w, h);

  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;
  const total = w * h;
  const visited = new Uint8Array(total);
  const isBg = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const isNearWhite = (idx: number, minLum: number, maxSat: number): boolean => {
    const p = idx * 4;
    const r = data[p];
    const g = data[p + 1];
    const b = data[p + 2];
    const mx = Math.max(r, g, b);
    const mn = Math.min(r, g, b);
    const lum = (r + g + b) / 3;
    return lum >= minLum && mx - mn <= maxSat;
  };

  const enqueue = (idx: number) => {
    if (visited[idx]) return;
    visited[idx] = 1;
    if (isNearWhite(idx, 224, 28)) {
      isBg[idx] = 1;
      queue[tail++] = idx;
    }
  };

  // Seed flood-fill from all 4 borders
  for (let x = 0; x < w; x++) {
    enqueue(x);
    enqueue((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    enqueue(y * w);
    enqueue(y * w + (w - 1));
  }

  while (head < tail) {
    const cur = queue[head++];
    const cx = cur % w;
    const cy = (cur - cx) / w;
    if (cx > 0) enqueue(cur - 1);
    if (cx < w - 1) enqueue(cur + 1);
    if (cy > 0) enqueue(cur - w);
    if (cy < h - 1) enqueue(cur + w);
  }

  // Optional seeded flood-fill pass for enclosed pure-white gaps (palisade between-log slits, gate archways, courtyard)
  // Expands from bright neutral seeds (>=240 lum, <=14 sat) through compressed near-white fringes (>=216 lum, <=24 sat)
  // so 1-3px enclosed JPEG slits clear completely without touching warm brown bark or stone highlights.
  if (keyInteriorWhite) {
    const iQueue = new Int32Array(total);
    let iHead = 0;
    let iTail = 0;
    for (let i = 0; i < total; i++) {
      if (!isBg[i] && isNearWhite(i, 240, 14)) {
        isBg[i] = 1;
        iQueue[iTail++] = i;
      }
    }
    while (iHead < iTail) {
      const cur = iQueue[iHead++];
      const cx = cur % w;
      const cy = (cur - cx) / w;
      const checkNeighbor = (nIdx: number) => {
        if (isBg[nIdx]) return;
        if (isNearWhite(nIdx, 216, 24)) {
          isBg[nIdx] = 1;
          iQueue[iTail++] = nIdx;
        }
      };
      if (cx > 0) checkNeighbor(cur - 1);
      if (cx < w - 1) checkNeighbor(cur + 1);
      if (cy > 0) checkNeighbor(cur - w);
      if (cy < h - 1) checkNeighbor(cur + w);
    }

    // Dissolve opaque neutral-gray studio floor cast shadows connected to the white exterior (e.g. behind farm gable)
    // into a subtle translucent drop-shadow so ground tiles & wheat show cleanly underneath.
    const isShadow = new Uint8Array(total);
    const sVisited = new Uint8Array(total);
    const sQueue = new Int32Array(total);
    let sHead = 0;
    let sTail = 0;

    const tryEnqueueShadow = (idx: number) => {
      if (sVisited[idx] || isBg[idx]) return;
      sVisited[idx] = 1;
      const p = idx * 4;
      const r = data[p];
      const g = data[p + 1];
      const b = data[p + 2];
      const mx = Math.max(r, g, b);
      const mn = Math.min(r, g, b);
      const lum = (r + g + b) / 3;
      if (lum >= 186 && lum < 226 && mx - mn <= 11) {
        isShadow[idx] = 1;
        sQueue[sTail++] = idx;
      }
    };

    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const idx = y * w + x;
        if (isBg[idx]) continue;
        if (isBg[idx - 1] || isBg[idx + 1] || isBg[idx - w] || isBg[idx + w]) {
          tryEnqueueShadow(idx);
        }
      }
    }

    while (sHead < sTail) {
      const cur = sQueue[sHead++];
      const cx = cur % w;
      const cy = (cur - cx) / w;
      if (cx > 0) tryEnqueueShadow(cur - 1);
      if (cx < w - 1) tryEnqueueShadow(cur + 1);
      if (cy > 0) tryEnqueueShadow(cur - w);
      if (cy < h - 1) tryEnqueueShadow(cur + w);
    }

    for (let i = 0; i < total; i++) {
      if (isShadow[i]) {
        const p = i * 4;
        const lum = (data[p] + data[p + 1] + data[p + 2]) / 3;
        const alpha = Math.max(8, Math.min(44, Math.round((224 - lum) * 1.05)));
        data[p] = 22;
        data[p + 1] = 24;
        data[p + 2] = 14;
        data[p + 3] = alpha;
      }
    }
  }

  // Apply transparency to background pixels
  for (let i = 0; i < total; i++) {
    if (isBg[i]) {
      data[i * 4 + 3] = 0;
    }
  }

  // Soft 1-pixel anti-alias edge feathering & white-fringe removal around building silhouette
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = y * w + x;
      if (isBg[idx]) continue;
      let bgNeighbors = 0;
      if (isBg[idx - 1]) bgNeighbors++;
      if (isBg[idx + 1]) bgNeighbors++;
      if (isBg[idx - w]) bgNeighbors++;
      if (isBg[idx + w]) bgNeighbors++;

      if (bgNeighbors > 0) {
        const p = idx * 4;
        const r = data[p];
        const g = data[p + 1];
        const b = data[p + 2];
        const lum = (r + g + b) / 3;
        const sat = Math.max(r, g, b) - Math.min(r, g, b);
        if (foliageDefringe) {
          // Foliage anti-alias defringe: strip white-sky halos around fine oak/beech/spruce leaves & needles
          if (lum > 188 && sat < 48) {
            const fade = Math.max(0, Math.min(1, (226 - lum) / 42));
            data[p + 3] = Math.round(data[p + 3] * fade * 0.48);
            data[p] = Math.round(r * 0.52);
            data[p + 1] = Math.round(g * 0.62);
            data[p + 2] = Math.round(b * 0.44);
          } else if (lum > 152 && sat < 42) {
            data[p + 3] = Math.round(data[p + 3] * 0.72);
            data[p] = Math.round(r * 0.68);
            data[p + 1] = Math.round(g * 0.76);
            data[p + 2] = Math.round(b * 0.58);
          } else if (bgNeighbors >= 2 && lum > 135) {
            data[p + 3] = Math.round(data[p + 3] * 0.80);
            data[p] = Math.round(r * 0.82);
            data[p + 1] = Math.round(g * 0.86);
            data[p + 2] = Math.round(b * 0.74);
          }
        } else if (lum > 195 && sat < 36) {
          const fade = Math.max(0, Math.min(1, (242 - lum) / 48));
          data[p + 3] = Math.round(data[p + 3] * fade * 0.65);
          data[p] = Math.round(r * 0.72);
          data[p + 1] = Math.round(g * 0.72);
          data[p + 2] = Math.round(b * 0.68);
        } else if (bgNeighbors >= 2 && lum > 175) {
          data[p + 3] = Math.round(data[p + 3] * 0.78);
        }
      }
    }
  }

  // Extra 1-pass interior bright-sky speck cleanup for dense tree canopies
  if (foliageDefringe) {
    for (let i = 0; i < total; i++) {
      if (isBg[i]) continue;
      const p = i * 4;
      const r = data[p];
      const g = data[p + 1];
      const b = data[p + 2];
      const lum = (r + g + b) / 3;
      const sat = Math.max(r, g, b) - Math.min(r, g, b);
      if (lum >= 208 && sat <= 28) {
        data[p + 3] = 0;
      } else if (lum >= 186 && sat <= 24) {
        data[p + 3] = Math.round(data[p + 3] * 0.35);
        data[p] = Math.round(r * 0.55);
        data[p + 1] = Math.round(g * 0.65);
        data[p + 2] = Math.round(b * 0.45);
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);

  // Tightly crop non-transparent bounding box so visualScale math is exact
  let minX = w;
  let minY = h;
  let maxX = 0;
  let maxY = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] > 28) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX <= minX || maxY <= minY) {
    return { canvas: work, width: w, height: h };
  }

  const pad = 2;
  const cx0 = Math.max(0, minX - pad);
  const cy0 = Math.max(0, minY - pad);
  const cw = Math.min(w - cx0, maxX - minX + 1 + pad * 2);
  const ch = Math.min(h - cy0, maxY - minY + 1 + pad * 2);

  const cropped = document.createElement('canvas');
  cropped.width = cw;
  cropped.height = ch;
  const cCtx = cropped.getContext('2d')!;
  cCtx.drawImage(work, cx0, cy0, cw, ch, 0, 0, cw, ch);

  return {
    canvas: cropped,
    width: cw,
    height: ch,
  };
}

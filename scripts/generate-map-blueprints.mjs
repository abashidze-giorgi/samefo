#!/usr/bin/env node
/**
 * Deterministic Georgia Country + 713x (10x10) Village Blueprint Generator (256x256 sectors).
 * Outputs compact, lossless blueprint JSON packs under public/assets/maps/ for Git-only CDN distribution.
 * Excluded from dist/ and Google Cloud / Docker deploys; downloaded on client & desktop updates.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  GEORGIA_RIVERS,
  HIERARCHY_ADMIN_UNITS,
  HIERARCHY_MUNICIPALITIES,
  HIERARCHY_REGIONS,
  HIERARCHY_VILLAGES,
  VILLAGE_GRID_SIZE,
  buildGlobalMunicipalityRoads,
} from '../src/core/map/georgiaHierarchy.ts';
import {
  getContinuousVillageLayout,
  sampleContinuousBiomeTile,
  sampleVillageRiverDistance,
} from '../src/core/map/continuousWorld.ts';

const SLOT_W = 256;
const SLOT_H = 256;
const PREVIEW_GRID_SIZE = 160; // 16x16 blocks per 256x256 slot (10x10 slots = 160x160 grid)

const CODE_CHARS = {
  plain: 'p',
  forest: 'f',
  hill: 'h',
  mountain: 'm',
  river: 'r',
  bank: 'b',
};

function encodeRleTerrain(gridChars) {
  if (gridChars.length === 0) return '';
  let out = '';
  let cur = gridChars[0];
  let run = 1;
  for (let i = 1; i < gridChars.length; i++) {
    if (gridChars[i] === cur) {
      run++;
    } else {
      out += run > 1 ? `${cur}${run}` : cur;
      cur = gridChars[i];
      run = 1;
    }
  }
  out += run > 1 ? `${cur}${run}` : cur;
  return out;
}

function round1(n) {
  return Math.round(n * 10) / 10;
}

function main() {
  const rootDir = path.resolve(import.meta.dirname, '..');
  const mapsDir = path.join(rootDir, 'public', 'assets', 'maps');
  const villagesDir = path.join(mapsDir, 'villages');

  fs.mkdirSync(villagesDir, { recursive: true });

  const regionById = new Map(HIERARCHY_REGIONS.map((r) => [r.id, r]));
  const regionalPacks = new Map();
  for (const r of HIERARCHY_REGIONS) {
    regionalPacks.set(r.id, {});
  }

  let totalRiverVillages = 0;
  let totalVillageBytes = 0;

  for (const village of HIERARCHY_VILLAGES) {
    const region = regionById.get(village.regionId) ?? HIERARCHY_REGIONS[0];
    const bias = region.biomeBias;
    const layout = getContinuousVillageLayout(village.id, SLOT_W, SLOT_H);

    if (layout.hasRiver) totalRiverVillages++;

    const scaleX = layout.totalW / PREVIEW_GRID_SIZE;
    const scaleY = layout.totalH / PREVIEW_GRID_SIZE;
    const chars = new Array(PREVIEW_GRID_SIZE * PREVIEW_GRID_SIZE);
    const riverSlotsSet = new Set();

    for (let py = 0; py < PREVIEW_GRID_SIZE; py++) {
      const vy = (py + 0.5) * scaleY;
      const slotRow = Math.min(VILLAGE_GRID_SIZE - 1, Math.floor(vy / SLOT_H));
      for (let px = 0; px < PREVIEW_GRID_SIZE; px++) {
        const vx = (px + 0.5) * scaleX;
        const slotCol = Math.min(VILLAGE_GRID_SIZE - 1, Math.floor(vx / SLOT_W));
        const idx = py * PREVIEW_GRID_SIZE + px;

        const rHit = layout.hasRiver
          ? sampleVillageRiverDistance(layout, vx, vy)
          : null;

        if (rHit && rHit.dist <= rHit.halfWidth) {
          chars[idx] = CODE_CHARS.river;
          riverSlotsSet.add(slotRow * VILLAGE_GRID_SIZE + slotCol);
        } else if (rHit && rHit.dist <= rHit.halfWidth + 1.4) {
          chars[idx] = CODE_CHARS.bank;
          riverSlotsSet.add(slotRow * VILLAGE_GRID_SIZE + slotCol);
        } else {
          const macro = sampleContinuousBiomeTile(vx, vy, village.defaultSeed, {
            forestBias: bias.forestBias,
            hillBias: bias.hillBias,
          });
          chars[idx] = CODE_CHARS[macro] ?? CODE_CHARS.plain;
        }
      }
    }

    const blueprintEntry = {
      id: village.id,
      slotW: SLOT_W,
      slotH: SLOT_H,
      totalW: layout.totalW,
      totalH: layout.totalH,
      hasRiver: layout.hasRiver,
      riverName: layout.riverName,
      riverSlots: Array.from(riverSlotsSet).sort((a, b) => a - b),
      riverPolyline: layout.riverPolyline.map((pt) => [
        round1(pt.vx),
        round1(pt.vy),
        round1(pt.width),
      ]),
      roads: layout.roads.map((road) => ({
        k: road.kind === 'central' ? 'c' : 'v',
        w: road.width,
        pts: road.points.map((pt) => [Math.round(pt.vx), Math.round(pt.vy)]),
      })),
      gridSize: PREVIEW_GRID_SIZE,
      terrainRle: encodeRleTerrain(chars),
    };

    const regionBucket = regionalPacks.get(village.regionId);
    if (regionBucket) {
      regionBucket[village.id] = blueprintEntry;
    }
  }

  const regionManifestSummary = [];
  for (const r of HIERARCHY_REGIONS) {
    const packObj = {
      version: 2,
      regionId: r.id,
      slotW: SLOT_W,
      slotH: SLOT_H,
      gridCols: VILLAGE_GRID_SIZE,
      gridRows: VILLAGE_GRID_SIZE,
      villageCount: r.villageIds.length,
      villages: regionalPacks.get(r.id) ?? {},
    };
    const jsonStr = JSON.stringify(packObj);
    const outFile = path.join(villagesDir, `${r.id}.json`);
    fs.writeFileSync(outFile, jsonStr, 'utf-8');
    const bytes = Buffer.byteLength(jsonStr, 'utf-8');
    totalVillageBytes += bytes;
    const hash = crypto.createHash('sha256').update(jsonStr).digest('hex').slice(0, 16);
    regionManifestSummary.push({
      id: r.id,
      name: r.name,
      styleId: r.styleId,
      municipalityCount: r.municipalityIds.length,
      villageCount: r.villageIds.length,
      slotCount: r.villageIds.length * 100,
      biomeBias: r.biomeBias,
      packUrl: `/assets/maps/villages/${r.id}.json`,
      packBytes: bytes,
      packHash: hash,
    });
  }

  const countryBlueprint = {
    version: 2,
    slotWidth: SLOT_W,
    slotHeight: SLOT_H,
    gridCols: VILLAGE_GRID_SIZE,
    gridRows: VILLAGE_GRID_SIZE,
    villageWidth: SLOT_W * VILLAGE_GRID_SIZE,
    villageHeight: SLOT_H * VILLAGE_GRID_SIZE,
    totals: {
      regions: HIERARCHY_REGIONS.length,
      municipalities: HIERARCHY_MUNICIPALITIES.length,
      adminUnits: HIERARCHY_ADMIN_UNITS.length,
      villages: HIERARCHY_VILLAGES.length,
      riverVillages: totalRiverVillages,
      totalSectors: HIERARCHY_VILLAGES.length * 100,
      tilesPerSector: SLOT_W * SLOT_H,
      totalTilesAcrossGeorgia: HIERARCHY_VILLAGES.length * 100 * SLOT_W * SLOT_H,
    },
    regions: regionManifestSummary,
    rivers: GEORGIA_RIVERS,
    municipalityRoads: buildGlobalMunicipalityRoads(),
    villages: HIERARCHY_VILLAGES.map((v) => ({
      id: v.id,
      name: v.name,
      regionId: v.regionId,
      municipalityId: v.municipalityId,
      unitId: v.unitId,
      x: v.x,
      y: v.y,
      defaultSeed: v.defaultSeed,
      hasMajorRiver: v.hasMajorRiver,
      riverNames: v.riverNames,
    })),
  };

  const countryJson = JSON.stringify(countryBlueprint);
  const countryFile = path.join(mapsDir, 'georgia-country-blueprint.json');
  fs.writeFileSync(countryFile, countryJson, 'utf-8');
  const countryBytes = Buffer.byteLength(countryJson, 'utf-8');

  console.log(
    JSON.stringify(
      {
        ok: true,
        slotSize: `${SLOT_W}x${SLOT_H}`,
        villageMosaicSize: `${SLOT_W * VILLAGE_GRID_SIZE}x${SLOT_H * VILLAGE_GRID_SIZE}`,
        villagesCount: HIERARCHY_VILLAGES.length,
        riverVillages: totalRiverVillages,
        countryBlueprintKB: Math.round(countryBytes / 1024),
        villagePacksKB: Math.round(totalVillageBytes / 1024),
        totalBlueprintMB: Number(((countryBytes + totalVillageBytes) / (1024 * 1024)).toFixed(2)),
      },
      null,
      2,
    ),
  );
}

main();

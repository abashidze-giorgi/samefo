import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { WebSocketServer, WebSocket } from 'ws';
import {
  RESOURCE_IDS,
  type ClientCommand,
  type ExpeditionRecord,
  type ExpeditionSupplyBundle,
  type ExpeditionUnitSnapshot,
  type GameParameters,
  type GlobalRegionId,
  type SavedEstateSnapshot,
  type ServerMessage,
  type WorldDeltaSnapshot,
  type WorldSnapshot,
} from './src/core/types.ts';
import {
  createEmptyResources,
  getDefaultParameters,
  hasNonZeroResources,
  sanitizeParameters,
} from './src/core/parameters.ts';
import {
  DEFAULT_REGION_ID,
  DEFAULT_SECTOR_ID,
  getSectorById,
} from './src/core/map/georgiaGlobalMap.ts';
import { resolveHierarchyContextForSector } from './src/core/map/georgiaHierarchy.ts';
import { WorldSimulationEngine } from './src/server/worldSimulation.ts';
import {
  evaluateEstateWithDecisionsApi,
  type EvaluateEstatePayload,
} from './src/server/decisionsModule.ts';
import {
  buildSignedSavedEstateFromSnapshot,
  isPersistentSigningSecretConfigured,
  isValidSectorId,
  verifyFirebaseIdToken,
  verifyOrRecoverOwnerEstate,
} from './src/server/estateSecurity.ts';
import {
  GITHUB_RELEASES_API_LATEST,
  GITHUB_RELEASES_API_LIST,
  parseGitHubReleaseToDesktopInfo,
  type GitHubReleaseRaw,
} from './src/desktop/releaseInfo.ts';

const PORT = Number(process.env.PORT) || 3000;
const SERVER_BASE_SEMVER: string = (() => {
  try {
    const pkg = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf-8'),
    ) as { version?: string };
    return typeof pkg.version === 'string' && pkg.version.trim()
      ? pkg.version.trim()
      : '2.3.0';
  } catch {
    return '2.3.0';
  }
})();
const app = express();
app.use(express.json({ limit: '1mb' }));

if (!isPersistentSigningSecretConfigured()) {
  console.info(
    '[Feodalebi] ESTATE_SIGNING_SECRET is not set; using deterministic project signing key (set ESTATE_SIGNING_SECRET to enforce a custom secret).',
  );
}

let sharedParameters: GameParameters = sanitizeParameters(getDefaultParameters());
const rooms = new Map<string, WorldSimulationEngine>();
const highestSaveSeqBySector = new Map<string, number>();

function allocateSaveSeq(sectorId: string, existingSeq = 0): number {
  const prev = highestSaveSeqBySector.get(sectorId) ?? 0;
  const next = Math.max(prev, Math.round(existingSeq || 0)) + 1;
  highestSaveSeqBySector.set(sectorId, next);
  return next;
}

function recordVerifiedSaveSeq(sectorId: string, saveSeq: number | undefined): void {
  if (!saveSeq || !Number.isFinite(saveSeq)) return;
  const prev = highestSaveSeqBySector.get(sectorId) ?? 0;
  if (saveSeq > prev) {
    highestSaveSeqBySector.set(sectorId, Math.round(saveSeq));
  }
}

function getOrCreateRoom(
  sectorId: string,
  regionId?: GlobalRegionId,
): WorldSimulationEngine {
  const safeId = sectorId || DEFAULT_SECTOR_ID;
  let room = rooms.get(safeId);
  if (!room) {
    const def = getSectorById(safeId);
    const hCtx = resolveHierarchyContextForSector(safeId);
    room = new WorldSimulationEngine(
      sharedParameters,
      safeId,
      regionId ?? hCtx.region.id ?? def.regionId ?? DEFAULT_REGION_ID,
    );
    rooms.set(safeId, room);
  }
  return room;
}

const PARAM_FILE_PATH = path.resolve(process.cwd(), 'config/game-parameters.json');

function persistParametersToLocalFile(params: unknown): void {
  try {
    fs.writeFileSync(PARAM_FILE_PATH, JSON.stringify(params, null, 2) + '\n', 'utf-8');
  } catch (err) {
    console.warn('Could not sync config/game-parameters.json locally:', err);
  }
}

let activeDesktopDataDir: string | null =
  process.env.FEODALEBI_DESKTOP_DATA_DIR?.trim() || null;
let activeAppRootDir: string = process.cwd();
let activeStaticDistDir: string | null = null;

export function setDesktopDataDir(nextDir: string | null): void {
  activeDesktopDataDir = nextDir && nextDir.trim() ? path.resolve(nextDir.trim()) : null;
}

// REST API: Live centralized game parameters
app.get('/api/config', (_req, res) => {
  res.json(sharedParameters);
});

// REST API: Current deployed build & asset manifest version (always uncached)
app.get('/api/version', (_req, res) => {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  const distVer = path.resolve(activeStaticDistDir ?? path.resolve(activeAppRootDir, 'dist'), 'version.json');
  const publicVer = path.resolve(activeAppRootDir, 'public/version.json');
  const target = fs.existsSync(distVer) ? distVer : publicVer;
  if (fs.existsSync(target)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(target, 'utf-8')) as {
        buildId?: string;
        version?: string;
        buildTimestamp?: number;
      };
      res.json({
        buildId: parsed.buildId ?? parsed.version ?? `${SERVER_BASE_SEMVER}-unknown`,
        version: parsed.version ?? `${SERVER_BASE_SEMVER}-unknown`,
        buildTimestamp: parsed.buildTimestamp ?? 0,
      });
      return;
    } catch {
      // Fall through to fallback
    }
  }
  res.json({
    buildId: `${SERVER_BASE_SEMVER}-unknown`,
    version: `${SERVER_BASE_SEMVER}-unknown`,
    buildTimestamp: 0,
  });
});

// REST API: Cached latest Windows Desktop .exe release metadata from GitHub Releases
let desktopReleaseCache: {
  fetchedAt: number;
  data: ReturnType<typeof parseGitHubReleaseToDesktopInfo>;
} | null = null;
const DESKTOP_RELEASE_CACHE_TTL_MS = 5 * 60 * 1000;

async function resolveLatestDesktopReleaseFromGitHub() {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'feodalebi-rts-server',
  };
  const ghToken = process.env.GITHUB_TOKEN?.trim();
  if (ghToken) {
    headers.Authorization = `Bearer ${ghToken}`;
  }

  try {
    const latestRes = await fetch(GITHUB_RELEASES_API_LATEST, {
      headers,
      signal: AbortSignal.timeout(8000),
    });
    if (latestRes.ok) {
      const parsed = parseGitHubReleaseToDesktopInfo(
        (await latestRes.json()) as GitHubReleaseRaw,
      );
      if (parsed.available) {
        return parsed;
      }
    }
  } catch {
    // Fall back to release list check below
  }

  try {
    const listRes = await fetch(GITHUB_RELEASES_API_LIST, {
      headers,
      signal: AbortSignal.timeout(8000),
    });
    if (listRes.ok) {
      const releases = (await listRes.json()) as GitHubReleaseRaw[];
      if (Array.isArray(releases)) {
        for (const rel of releases) {
          const parsed = parseGitHubReleaseToDesktopInfo(rel);
          if (parsed.available) {
            return parsed;
          }
        }
      }
    }
  } catch {
    // Offline or GitHub API unreachable
  }

  return parseGitHubReleaseToDesktopInfo(null);
}

app.get('/api/desktop-release', async (req, res) => {
  res.setHeader('Cache-Control', 'public, max-age=120');
  const force = req.query.force === '1';
  const now = Date.now();
  if (
    !force &&
    desktopReleaseCache &&
    now - desktopReleaseCache.fetchedAt < DESKTOP_RELEASE_CACHE_TTL_MS
  ) {
    res.json(desktopReleaseCache.data);
    return;
  }

  const data = await resolveLatestDesktopReleaseFromGitHub();
  desktopReleaseCache = { fetchedAt: now, data };
  res.json(data);
});

// REST API: Active rooms summary (online/raid indicators)
app.get('/api/sectors/live', (_req, res) => {
  const summary: Array<{
    sectorId: string;
    ownerUid: string | null;
    ownerName: string | null;
    underRaid: boolean;
  }> = [];
  for (const [sectorId, room] of rooms.entries()) {
    const snap = room.getSnapshot();
    summary.push({
      sectorId,
      ownerUid: snap.estateOwnerUid,
      ownerName: snap.estateOwnerName,
      underRaid: Boolean(snap.activeRaid),
    });
  }
  res.json({ sectors: summary });
});

// REST API: Gemini Decision 1 Strategic Council Evaluator (requires verified Firebase ID token)
app.post('/api/decisions/evaluate', async (req, res) => {
  try {
    const authHeader = req.headers.authorization;
    const token =
      typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
        ? authHeader.slice('Bearer '.length).trim()
        : '';
    if (!token) {
      res.status(401).json({ error: 'ავტორიზაცია საჭიროა.' });
      return;
    }
    try {
      await verifyFirebaseIdToken(token);
    } catch {
      res.status(401).json({ error: 'ავტორიზაციის ტოკენი არასწორია ან ვადაგასულია.' });
      return;
    }

    const body = req.body as Partial<EvaluateEstatePayload>;
    if (!body || typeof body !== 'object' || !body.resources || !body.buildings || !body.units) {
      res.status(400).json({ error: 'არასწორი ან არასრული სამფლობელოს მონაცემები.' });
      return;
    }

    const evaluation = await evaluateEstateWithDecisionsApi({
      mode: body.mode === 'editor' ? 'editor' : 'play',
      playerName: String(body.playerName ?? 'ფეოდალი').slice(0, 80),
      resources: body.resources,
      buildings: body.buildings,
      units: body.units,
      enemyUnitsCount: Math.max(0, Math.min(2000, Number(body.enemyUnitsCount ?? 0) || 0)),
      enemyBuildingsCount: Math.max(0, Math.min(2000, Number(body.enemyBuildingsCount ?? 0) || 0)),
      onlinePlayersCount: Math.max(1, Math.min(1000, Number(body.onlinePlayersCount ?? 1) || 1)),
      mapPermanentElementsCount: Math.max(0, Math.min(2000, Number(body.mapPermanentElementsCount ?? 0) || 0)),
    });

    res.json(evaluation);
  } catch (error) {
    const rawMsg = error instanceof Error ? error.message : String(error);
    let message = rawMsg;
    const lower = rawMsg.toLowerCase();
    if (lower.includes('rate exceeded') || lower.includes('resource_exhausted') || lower.includes('quota') || lower.includes('429')) {
      message = 'სავაზირეო შეფასების ლიმიტი (Rate exceeded / Quota) ამოწურულია. გთხოვთ სცადოთ რამდენიმე წუთში.';
    } else if (message.includes('GEMINI_API_KEY')) {
      message = 'GEMINI_API_KEY არ არის კონფიგურირებული სერვერზე.';
    }
    const status = message.includes('GEMINI_API_KEY') ? 503 : 500;
    console.error('Decisions API error:', error);
    res.status(status).json({ error: message });
  }
});

interface ClientSocketMeta {
  uid: string | null;
  displayName: string;
  kingdomName?: string;
  allianceId?: string | null;
  allianceName?: string | null;
  allianceKingdomName?: string | null;
  email: string;
  emailVerified: boolean;
  roomId: string | null;
  homeSectorId: string | null;
}

// Serve raw game-parameters.json for hybrid local disk sync (Cache Storage / IndexedDB),
// while letting Vite transform ES module imports (?import / Sec-Fetch-Dest: script) in dev.
app.get('/config/game-parameters.json', (req, res, next) => {
  if (
    'import' in req.query ||
    'direct' in req.query ||
    req.headers['sec-fetch-dest'] === 'script'
  ) {
    next();
    return;
  }
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (fs.existsSync(PARAM_FILE_PATH)) {
    res.sendFile(PARAM_FILE_PATH);
    return;
  }
  res.json(sharedParameters);
});

// Serve game assets directly from user's hard disk in Electron Desktop mode (0ms local disk, zero browser cache)
app.get('/desktop-assets/*', (req, res) => {
  if (!activeDesktopDataDir) {
    res.status(404).end();
    return;
  }
  const rawRel = decodeURIComponent(req.path.slice('/desktop-assets/'.length));
  const cleaned = rawRel.replace(/\0/g, '').replace(/\\/g, '/').replace(/^\/+/, '');
  if (!cleaned || cleaned.includes('..')) {
    res.status(400).end();
    return;
  }
  const assetsRoot = path.resolve(activeDesktopDataDir, 'assets');
  const targetFile = path.resolve(assetsRoot, cleaned);
  if (targetFile !== assetsRoot && !targetFile.startsWith(assetsRoot + path.sep)) {
    res.status(403).end();
    return;
  }
  if (!fs.existsSync(targetFile) || !fs.statSync(targetFile).isFile()) {
    res.status(404).end();
    return;
  }
  res.setHeader('Cache-Control', 'no-store');
  res.sendFile(targetFile);
});

// Health check endpoint for Cloud Run / container liveness probes
app.get('/healthz', (_req, res) => {
  res.status(200).send('ok');
});

export interface StartServerOptions {
  port?: number;
  host?: string;
  desktopDataDir?: string | null;
  staticDistDir?: string | null;
  appRoot?: string | null;
  isDesktop?: boolean;
}

export interface StartedServerHandle {
  port: number;
  url: string;
  close: () => Promise<void>;
}

// Mount Vite middleware in dev or static dist in production
export async function startFeodalebiServer(
  options: StartServerOptions = {},
): Promise<StartedServerHandle> {
  if (options.appRoot) {
    activeAppRootDir = path.resolve(options.appRoot);
  }
  if (options.desktopDataDir !== undefined) {
    setDesktopDataDir(options.desktopDataDir);
  }
  const distPath = options.staticDistDir
    ? path.resolve(options.staticDistDir)
    : path.resolve(activeAppRootDir, 'dist');
  activeStaticDistDir = distPath;

  const distIndexPath = path.join(distPath, 'index.html');
  const distExists = fs.existsSync(distIndexPath);
  const isProd =
    Boolean(options.isDesktop) ||
    (process.env.NODE_ENV !== 'development' && distExists);
  const listenPort = options.port ?? PORT;
  const listenHost = options.host ?? (options.isDesktop ? '127.0.0.1' : '0.0.0.0');

  console.log(
    `[Feodalebi] Booting server (NODE_ENV=${process.env.NODE_ENV ?? 'unset'}, isProd=${isProd}, isDesktop=${Boolean(options.isDesktop)}, distExists=${distExists}, port=${listenPort})`,
  );
  let vite: { middlewares: express.RequestHandler; close: () => Promise<void> } | null = null;

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : undefined,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const GITHUB_MEDIA_RAW_BASE =
      'https://raw.githubusercontent.com/abashidze-giorgi/samefo/main';
    const redirectToGitHubMedia = (
      reqPath: string,
      githubPrefix: string,
      res: express.Response,
    ) => {
      const normalized = path.posix
        .normalize(reqPath)
        .replace(/^\/+/, '');
      if (
        !normalized ||
        normalized.includes('..') ||
        normalized.includes('\0')
      ) {
        res.status(400).end();
        return;
      }
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.redirect(302, `${GITHUB_MEDIA_RAW_BASE}/${githubPrefix}/${normalized}`);
    };

    app.get('/assets/sprites/*', (req, res) => {
      redirectToGitHubMedia(
        req.path.slice('/assets/sprites/'.length),
        'public/assets/sprites',
        res,
      );
    });
    app.get('/assets/maps/*', (req, res) => {
      redirectToGitHubMedia(
        req.path.slice('/assets/maps/'.length),
        'public/assets/maps',
        res,
      );
    });
    app.get('/src/assets/*', (req, res) => {
      redirectToGitHubMedia(
        req.path.slice('/src/assets/'.length),
        'src/assets',
        res,
      );
    });
    app.get('/audio/*', (req, res) => {
      redirectToGitHubMedia(
        req.path.slice('/audio/'.length),
        'public/audio',
        res,
      );
    });
    app.get('/video/*', (req, res) => {
      redirectToGitHubMedia(
        req.path.slice('/video/'.length),
        'public/video',
        res,
      );
    });

    app.use(
      express.static(distPath, {
        setHeaders(res, filePath) {
          const base = path.basename(filePath);
          if (base === 'manifest.webmanifest') {
            res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
          } else if (
            base === 'sw.js' ||
            base === 'registerSW.js' ||
            base === 'version.json' ||
            base === 'index.html'
          ) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
          } else if (base.startsWith('workbox-')) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      }),
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.sendFile(distIndexPath);
    });
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({
    server,
    path: '/ws',
    perMessageDeflate: {
      zlibDeflateOptions: { level: 6 },
      threshold: 512,
    },
  });

  const clientSockets = new Map<WebSocket, ClientSocketMeta>();
  const roomBroadcastMeta = new Map<
    string,
    { terrainSig: string; reservesSig: string }
  >();

  function buildCompactDelta(
    roomId: string,
    fullSnap: WorldSnapshot | WorldDeltaSnapshot,
  ): WorldDeltaSnapshot {
    const prev = roomBroadcastMeta.get(roomId);
    const terrainSig = fullSnap.terrainOverrides
      ? JSON.stringify(fullSnap.terrainOverrides)
      : '';
    const reservesSig = fullSnap.tileReserves
      ? JSON.stringify(fullSnap.tileReserves)
      : '';

    const includeTerrain = !prev || prev.terrainSig !== terrainSig;
    const includeReserves = !prev || prev.reservesSig !== reservesSig;

    roomBroadcastMeta.set(roomId, { terrainSig, reservesSig });

    const {
      parameters: _omitParams,
      terrainOverrides,
      tileReserves,
      ...rest
    } = fullSnap;

    const compact: WorldDeltaSnapshot = { ...rest };
    if (includeTerrain && terrainOverrides !== undefined) {
      compact.terrainOverrides = terrainOverrides;
    }
    if (includeReserves && tileReserves !== undefined) {
      compact.tileReserves = tileReserves;
    }
    return compact;
  }

  function sendTo(ws: WebSocket, msg: ServerMessage): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }

  function broadcastToRoom(roomId: string, msg: ServerMessage): void {
    const outMsg: ServerMessage =
      msg.type === 'world:delta'
        ? { type: 'world:delta', snapshot: buildCompactDelta(roomId, msg.snapshot) }
        : msg;
    const serialized = JSON.stringify(outMsg);
    for (const [ws, meta] of clientSockets.entries()) {
      if (meta.roomId === roomId && ws.readyState === WebSocket.OPEN) {
        ws.send(serialized);
      }
    }
  }

  function broadcastAll(msg: ServerMessage): void {
    const serialized = JSON.stringify(msg);
    for (const ws of clientSockets.keys()) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(serialized);
      }
    }
  }

  function sendToUser(uid: string, msg: ServerMessage): void {
    const serialized = JSON.stringify(msg);
    for (const [ws, meta] of clientSockets.entries()) {
      if (meta.uid === uid && ws.readyState === WebSocket.OPEN) {
        ws.send(serialized);
      }
    }
  }

  function countSocketsInRoomForUser(roomId: string, uid: string): number {
    let n = 0;
    for (const meta of clientSockets.values()) {
      if (meta.roomId === roomId && meta.uid === uid) n += 1;
    }
    return n;
  }

  const expeditionsById = new Map<string, ExpeditionRecord>();
  const pendingHomeReturnsByUid = new Map<
    string,
    Array<{
      homeSectorId: string;
      units: ExpeditionUnitSnapshot[];
      supplies: ExpeditionSupplyBundle;
    }>
  >();
  let expeditionSeq = 0;
  const nextExpeditionId = (): string => `exp_${Date.now()}_${++expeditionSeq}`;

  function findHomeSectorIdForUser(uid: string, preferred?: string | null): string | null {
    if (preferred && isValidSectorId(preferred)) {
      const r = rooms.get(preferred);
      if (!r || !r.getEstateOwnerUid() || r.getEstateOwnerUid() === uid) {
        return preferred;
      }
    }
    for (const meta of clientSockets.values()) {
      if (meta.uid === uid && meta.homeSectorId) return meta.homeSectorId;
    }
    for (const exp of expeditionsById.values()) {
      if (exp.ownerUid === uid && exp.homeSectorId) return exp.homeSectorId;
    }
    for (const [secId, r] of rooms.entries()) {
      if (r.getEstateOwnerUid() === uid) return secId;
    }
    return null;
  }

  function findHomeRoomForUser(uid: string, preferredSectorId?: string | null): WorldSimulationEngine | null {
    const secId = findHomeSectorIdForUser(uid, preferredSectorId);
    if (secId) {
      const r = rooms.get(secId);
      if (r && (!r.getEstateOwnerUid() || r.getEstateOwnerUid() === uid)) {
        return r;
      }
    }
    for (const r of rooms.values()) {
      if (r.getEstateOwnerUid() === uid) return r;
    }
    return null;
  }

  function sendSignedHomeSnapshotForExpedition(
    uid: string,
    homeRoom: WorldSimulationEngine,
    displayNameFallback = 'ფეოდალი',
  ): void {
    const ownerUid = homeRoom.getEstateOwnerUid();
    if (ownerUid && ownerUid !== uid) return;
    const snap = homeRoom.getSnapshot();
    const saveSeq = allocateSaveSeq(homeRoom.getSectorId());
    const playerName = snap.players[uid]?.displayName || displayNameFallback || 'ფეოდალი';
    const savedEstate = buildSignedSavedEstateFromSnapshot(snap, uid, playerName, saveSeq);
    sendToUser(uid, {
      type: 'estate:signed_snapshot',
      requestId: 'expedition_home_sync',
      savedEstate,
    });
  }

  function flushPendingHomeReturns(
    uid: string,
    homeRoom: WorldSimulationEngine,
    displayNameFallback = 'ფეოდალი',
  ): boolean {
    const list = pendingHomeReturnsByUid.get(uid);
    if (!list || list.length === 0) return false;
    const homeSecId = homeRoom.getSectorId();
    const remaining: typeof list = [];
    let delivered = false;
    for (const item of list) {
      if (
        item.homeSectorId === homeSecId ||
        !homeRoom.getEstateOwnerUid() ||
        homeRoom.getEstateOwnerUid() === uid
      ) {
        if (homeRoom.getSnapshot().players[uid]) {
          homeRoom.receiveReturningExpedition(uid, item.units, item.supplies);
          delivered = true;
        } else {
          remaining.push(item);
        }
      } else {
        remaining.push(item);
      }
    }
    if (remaining.length > 0) {
      pendingHomeReturnsByUid.set(uid, remaining);
    } else {
      pendingHomeReturnsByUid.delete(uid);
    }
    if (delivered) {
      broadcastToRoom(homeSecId, {
        type: 'world:delta',
        snapshot: homeRoom.getSnapshot(),
      });
      sendSignedHomeSnapshotForExpedition(uid, homeRoom, displayNameFallback);
    }
    return delivered;
  }

  function syncExpeditionSuppliesFromRoom(ownerUid: string, targetSectorId: string): boolean {
    const tRoom = rooms.get(targetSectorId);
    if (!tRoom) return false;
    const matching: ExpeditionRecord[] = [];
    for (const exp of expeditionsById.values()) {
      if (exp.ownerUid === ownerUid && exp.targetSectorId === targetSectorId && exp.status === 'deployed') {
        matching.push(exp);
      }
    }
    if (matching.length === 0) return false;
    const live = tRoom.getExpeditionSupplyResourcesForPlayer(ownerUid);
    if (matching.length === 1) {
      const exp = matching[0];
      const changed = RESOURCE_IDS.some(
        (resKey) => (exp.supplies[resKey] ?? 0) !== live[resKey],
      );
      if (changed) {
        exp.supplies = { ...live };
      }
      return changed;
    }

    let anyChanged = false;
    for (const resKey of RESOURCE_IDS) {
      const totalLive = live[resKey];
      const prevSum = matching.reduce((s, e) => s + Math.max(0, e.supplies[resKey] ?? 0), 0);
      const weights = matching.map((e) =>
        prevSum > 0 ? Math.max(0, e.supplies[resKey] ?? 0) : Math.max(1, e.unitCount || 1),
      );
      const weightSum = weights.reduce((s, w) => s + w, 0) || matching.length;
      let assigned = 0;
      for (let i = 0; i < matching.length; i++) {
        const share =
          i === matching.length - 1
            ? Math.max(0, totalLive - assigned)
            : Math.min(totalLive - assigned, Math.floor((totalLive * weights[i]) / weightSum));
        assigned += share;
        if (matching[i].supplies[resKey] !== share) {
          matching[i].supplies = { ...matching[i].supplies, [resKey]: share };
          anyChanged = true;
        }
      }
    }
    return anyChanged;
  }

  function sendExpeditionsSyncToUser(uid: string): void {
    const syncedPairs = new Set<string>();
    for (const exp of expeditionsById.values()) {
      if (exp.ownerUid !== uid) continue;
      if (!syncedPairs.has(exp.targetSectorId)) {
        syncedPairs.add(exp.targetSectorId);
        syncExpeditionSuppliesFromRoom(uid, exp.targetSectorId);
      }
    }
    const userExps: ExpeditionRecord[] = [];
    for (const exp of expeditionsById.values()) {
      if (exp.ownerUid !== uid) continue;
      const tRoom = rooms.get(exp.targetSectorId);
      if (tRoom) {
        const stats = tRoom.getExpeditionLiveStats(uid, exp.id);
        exp.unitCount = stats.unitCount;
        exp.unitCountsByModule = stats.unitCountsByModule;
      }
      userExps.push({
        ...exp,
        supplies: { ...exp.supplies },
        unitCountsByModule: { ...exp.unitCountsByModule },
      });
    }
    userExps.sort((a, b) => b.createdAtMs - a.createdAtMs);
    const homeRoom = findHomeRoomForUser(uid);
    const homeSectorId = homeRoom?.getSectorId() ?? findHomeSectorIdForUser(uid);
    const homeUnitCounts = homeRoom ? homeRoom.getAllUnitCountsForPlayer(uid) : undefined;
    const homeResources = homeRoom
      ? homeRoom.getExpeditionSupplyResourcesForPlayer(uid)
      : undefined;
    sendToUser(uid, {
      type: 'expeditions:sync',
      expeditions: userExps,
      homeSectorId,
      homeUnitCounts,
      homeResources,
    });
  }

  wss.on('error', (err) => {
    if ((err as NodeJS.ErrnoException).code !== 'EADDRINUSE') {
      console.error('WebSocketServer error:', err);
    }
  });

  wss.on('connection', (ws) => {
    clientSockets.set(ws, {
      uid: null,
      displayName: 'ფეოდალი',
      email: '',
      emailVerified: false,
      roomId: null,
      homeSectorId: null,
    });

    ws.on('error', (err) => {
      console.warn('WebSocket client error:', err.message);
    });

    ws.on('message', async (raw) => {
      let cmd: ClientCommand;
      try {
        cmd = JSON.parse(String(raw)) as ClientCommand;
      } catch {
        sendTo(ws, { type: 'command:error', message: 'არასწორი ბრძანების ფორმატი.' });
        return;
      }

      const meta = clientSockets.get(ws);
      if (!meta) return;

      const tryHydrateVerifiedEstate = (
        targetRoom: WorldSimulationEngine,
        candidate: SavedEstateSnapshot | null | undefined,
        expectedSectorId: string,
        expectedOwnerUid?: string,
      ): {
        status: 'hydrated' | 'fresh' | 'rejected';
        message?: string;
        reason?:
          | 'bad_signature'
          | 'missing_proof'
          | 'identity_mismatch'
          | 'invalid_payload'
          | 'rollback'
          | 'resigned'
          | 'error';
        needsResign?: boolean;
      } => {
        if (targetRoom.isHydrated()) {
          return { status: 'hydrated' };
        }
        if (!candidate) {
          return { status: 'fresh' };
        }
        const check = verifyOrRecoverOwnerEstate(candidate, {
          expectedSectorId,
          expectedOwnerUid,
          minSaveSeq: highestSaveSeqBySector.get(expectedSectorId),
          allowOwnerSanitizedRecovery: Boolean(expectedOwnerUid),
          parameters: sharedParameters,
        });
        if (!check.ok) {
          sendTo(ws, {
            type: check.reason === 'bad_signature' || check.reason === 'rollback'
              ? 'command:error'
              : 'command:notice',
            message: check.message,
          });
          return { status: 'rejected', message: check.message, reason: check.reason };
        }
        if (check.recoveredViaSanitization) {
          console.info(
            `[Feodalebi] Recovered and sanitized cross-device/legacy estate for uid=${expectedOwnerUid} sector=${expectedSectorId}`,
          );
        }
        const hydrated = targetRoom.hydrateFromSavedEstate(check.estate);
        if (hydrated) {
          recordVerifiedSaveSeq(expectedSectorId, check.estate.proof?.saveSeq);
          return {
            status: 'hydrated',
            ...(check.needsResign ? { reason: 'resigned' as const, needsResign: true } : {}),
          };
        }
        return { status: targetRoom.isHydrated() ? 'hydrated' : 'fresh' };
      };

      const sendResignedSnapshotIfNeeded = (
        targetRoom: WorldSimulationEngine,
        forceSend: boolean | undefined,
      ): void => {
        if (!forceSend || !meta.uid) return;
        const ownerUid = targetRoom.getEstateOwnerUid();
        if (ownerUid && ownerUid !== meta.uid) return;
        const snap = targetRoom.getSnapshot();
        const saveSeq = allocateSaveSeq(targetRoom.getSectorId());
        const signedEstate = buildSignedSavedEstateFromSnapshot(
          snap,
          meta.uid,
          meta.displayName,
          saveSeq,
        );
        sendTo(ws, {
          type: 'estate:signed_snapshot',
          requestId: 'auto_resign',
          savedEstate: signedEstate,
        });
      };

      try {
        if (cmd.type === 'player:join') {
          let verifiedIdentity;
          try {
            verifiedIdentity = await verifyFirebaseIdToken(cmd.idToken);
          } catch (authErr) {
            if (ws.readyState === WebSocket.OPEN) {
              sendTo(ws, {
                type: 'command:error',
                message:
                  authErr instanceof Error
                    ? authErr.message
                    : 'ავტორიზაცია ვერ დადასტურდა.',
              });
            }
            return;
          }

          if (ws.readyState !== WebSocket.OPEN || !clientSockets.has(ws)) return;

          meta.uid = verifiedIdentity.uid;
          meta.displayName = String(cmd.displayName || verifiedIdentity.name || 'ფეოდალი').slice(0, 80);
          meta.kingdomName = cmd.kingdomName ? String(cmd.kingdomName).slice(0, 80) : undefined;
          meta.allianceId = cmd.allianceId ?? null;
          meta.allianceName = cmd.allianceName ? String(cmd.allianceName).slice(0, 80) : null;
          meta.allianceKingdomName = cmd.allianceKingdomName
            ? String(cmd.allianceKingdomName).slice(0, 80)
            : null;
          meta.email = verifiedIdentity.email;
          meta.emailVerified = verifiedIdentity.emailVerified;

          const sectorId = isValidSectorId(cmd.sectorId)
            ? cmd.sectorId
            : `estate_${meta.uid.slice(0, 12)}`;
          const hCtx = resolveHierarchyContextForSector(sectorId);
          const regionId = cmd.regionId ?? hCtx.region.id ?? DEFAULT_REGION_ID;
          const room = getOrCreateRoom(sectorId, regionId);

          if (
            room.getEstateOwnerUid() &&
            room.getEstateOwnerUid() !== meta.uid
          ) {
            sendTo(ws, {
              type: 'command:error',
              message: 'არჩეული სექტორი სხვა ფეოდალს ეკუთვნის.',
            });
            return;
          }

          const hydrationRes = tryHydrateVerifiedEstate(
            room,
            cmd.savedEstate,
            room.getSectorId(),
            meta.uid,
          );

          meta.roomId = room.getSectorId();
          meta.homeSectorId = room.getSectorId();
          room.handlePlayerJoin(
            meta.uid,
            meta.displayName,
            meta.email,
            meta.emailVerified,
            {
              kingdomName: meta.kingdomName,
              allianceId: meta.allianceId,
              allianceName: meta.allianceName,
              allianceKingdomName: meta.allianceKingdomName,
            },
          );
          sendTo(ws, {
            type: 'world:init',
            snapshot: room.getSnapshot(),
            hydrationStatus: hydrationRes.status,
            hydrationMessage: hydrationRes.message,
            hydrationReason: hydrationRes.reason,
          });
          flushPendingHomeReturns(meta.uid, room, meta.displayName);
          sendResignedSnapshotIfNeeded(room, hydrationRes.needsResign);
          broadcastToRoom(meta.roomId, {
            type: 'world:delta',
            snapshot: room.getSnapshot(),
          });
          sendExpeditionsSyncToUser(meta.uid);
          return;
        }

        if (!meta.uid) {
          sendTo(ws, { type: 'command:error', message: 'ჯერ შეუერთდით სამყაროს.' });
          return;
        }

        if (cmd.type === 'estate:request_save') {
          if (!meta.roomId) {
            sendTo(ws, { type: 'command:error', message: 'სამფლობელო არ არის არჩეული.' });
            return;
          }
          const activeRoom = rooms.get(meta.roomId);
          if (!activeRoom) {
            sendTo(ws, { type: 'command:error', message: 'სამფლობელოს სესია ვერ მოიძებნა.' });
            return;
          }
          const ownerUid = activeRoom.getEstateOwnerUid();
          if (ownerUid && ownerUid !== meta.uid) {
            sendTo(ws, {
              type: 'command:error',
              message: 'სხვისი სამფლობელოს შენახვა დაუშვებელია.',
            });
            return;
          }
          const snap = activeRoom.getSnapshot();
          const saveSeq = allocateSaveSeq(meta.roomId);
          const signedEstate = buildSignedSavedEstateFromSnapshot(
            snap,
            meta.uid,
            meta.displayName,
            saveSeq,
          );
          sendTo(ws, {
            type: 'estate:signed_snapshot',
            requestId: String(cmd.requestId ?? ''),
            savedEstate: signedEstate,
          });
          return;
        }

        if (cmd.type === 'estate:recover') {
          if (!isValidSectorId(cmd.sectorId)) {
            sendTo(ws, { type: 'command:error', message: 'არასწორი სექტორის იდენტიფიკატორი.' });
            return;
          }
          const existingTarget = rooms.get(cmd.sectorId);
          if (existingTarget) {
            const existingOwner = existingTarget.getEstateOwnerUid();
            if (existingOwner && existingOwner !== meta.uid) {
              sendTo(ws, {
                type: 'command:error',
                message: 'სხვისი სამფლობელოს აღდგენა დაუშვებელია.',
              });
              return;
            }
            if (existingTarget.getSnapshot().activeRaid) {
              sendTo(ws, {
                type: 'command:error',
                message: 'აქტიური ლაშქრობის დროს სარეზერვო ასლის აღდგენა შეუძლებელია.',
              });
              return;
            }
          }

          const check = verifyOrRecoverOwnerEstate(cmd.savedEstate, {
            expectedSectorId: cmd.sectorId,
            expectedOwnerUid: meta.uid,
            allowRollbackRecovery: true,
            allowOwnerSanitizedRecovery: true,
            parameters: sharedParameters,
          });
          if (!check.ok) {
            sendTo(ws, {
              type: 'command:error',
              message: check.message,
            });
            return;
          }

          if (check.recoveredViaSanitization) {
            console.info(
              `[Feodalebi] Recovered & re-signed cross-device/legacy backup via estate:recover for uid=${meta.uid} sector=${cmd.sectorId}`,
            );
          }

          const def = getSectorById(cmd.sectorId);
          const hCtx = resolveHierarchyContextForSector(cmd.sectorId);
          const targetRegionId =
            cmd.regionId ||
            hCtx.region.id ||
            def.regionId ||
            DEFAULT_REGION_ID;
          const recoveredRoom = new WorldSimulationEngine(
            sharedParameters,
            cmd.sectorId,
            targetRegionId,
          );
          const hydrated = recoveredRoom.hydrateFromSavedEstate(check.estate);
          if (!hydrated) {
            sendTo(ws, {
              type: 'command:error',
              message: 'სარეზერვო ასლის ჩატვირთვა ვერ მოხერხდა.',
            });
            return;
          }

          rooms.set(cmd.sectorId, recoveredRoom);
          roomBroadcastMeta.delete(cmd.sectorId);
          recordVerifiedSaveSeq(cmd.sectorId, check.estate.proof?.saveSeq);
          meta.roomId = recoveredRoom.getSectorId();
          meta.homeSectorId = recoveredRoom.getSectorId();
          recoveredRoom.handlePlayerJoin(
            meta.uid,
            meta.displayName,
            meta.email,
            meta.emailVerified,
            {
              kingdomName: meta.kingdomName,
              allianceId: meta.allianceId,
              allianceName: meta.allianceName,
              allianceKingdomName: meta.allianceKingdomName,
            },
          );
          flushPendingHomeReturns(meta.uid, recoveredRoom, meta.displayName);
          const snap = recoveredRoom.getSnapshot();
          sendTo(ws, {
            type: 'world:init',
            snapshot: snap,
            hydrationStatus: 'hydrated',
            ...(check.needsResign ? { hydrationReason: 'resigned' as const } : {}),
          });
          sendResignedSnapshotIfNeeded(recoveredRoom, true);
          broadcastToRoom(meta.roomId, {
            type: 'world:delta',
            snapshot: snap,
          });
          sendExpeditionsSyncToUser(meta.uid);
          return;
        }

        if (cmd.type === 'estate:enter') {
          if (!isValidSectorId(cmd.sectorId)) {
            sendTo(ws, { type: 'command:error', message: 'არასწორი სექტორის იდენტიფიკატორი.' });
            return;
          }
          const existingTarget = rooms.get(cmd.sectorId);
          if (
            existingTarget &&
            existingTarget.getEstateOwnerUid() &&
            existingTarget.getEstateOwnerUid() !== meta.uid
          ) {
            sendTo(ws, {
              type: 'command:error',
              message: 'ეს სამფლობელო სხვა ფეოდალს ეკუთვნის.',
            });
            return;
          }

          const prevRoomId = meta.roomId;
          if (prevRoomId && prevRoomId !== cmd.sectorId) {
            const prevRoom = rooms.get(prevRoomId);
            if (prevRoom && countSocketsInRoomForUser(prevRoomId, meta.uid) <= 1) {
              prevRoom.handlePlayerDisconnect(meta.uid);
              broadcastToRoom(prevRoomId, {
                type: 'world:delta',
                snapshot: prevRoom.getSnapshot(),
              });
            }
          }

          // Clean up relinquished rooms when relocating to a fresh location (not conquering)
          if (Array.isArray(cmd.releaseSectorIds)) {
            for (const oldId of cmd.releaseSectorIds) {
              if (!oldId || oldId === cmd.sectorId) continue;
              const oldRoom = rooms.get(oldId);
              if (oldRoom) {
                const oldOwner = oldRoom.getEstateOwnerUid();
                if (!oldOwner || oldOwner === meta.uid) {
                  rooms.delete(oldId);
                  roomBroadcastMeta.delete(oldId);
                }
              }
            }
          }

          if (cmd.freshStart && existingTarget) {
            const targetOwner = existingTarget.getEstateOwnerUid();
            if (!targetOwner || targetOwner === meta.uid) {
              rooms.delete(cmd.sectorId);
              roomBroadcastMeta.delete(cmd.sectorId);
            }
          }

          const room = getOrCreateRoom(cmd.sectorId, cmd.regionId);
          const hydrationRes = cmd.freshStart
            ? ({ status: 'fresh' as const } as ReturnType<typeof tryHydrateVerifiedEstate>)
            : tryHydrateVerifiedEstate(room, cmd.savedEstate, room.getSectorId(), meta.uid);
          meta.roomId = room.getSectorId();
          meta.homeSectorId = room.getSectorId();
          room.handlePlayerJoin(
            meta.uid,
            meta.displayName,
            meta.email,
            meta.emailVerified,
            {
              kingdomName: meta.kingdomName,
              allianceId: meta.allianceId,
              allianceName: meta.allianceName,
              allianceKingdomName: meta.allianceKingdomName,
            },
          );
          sendTo(ws, {
            type: 'world:init',
            snapshot: room.getSnapshot(),
            hydrationStatus: hydrationRes.status,
            hydrationMessage: hydrationRes.message,
            hydrationReason: hydrationRes.reason,
          });
          flushPendingHomeReturns(meta.uid, room, meta.displayName);
          sendResignedSnapshotIfNeeded(room, hydrationRes.needsResign);
          broadcastToRoom(meta.roomId, {
            type: 'world:delta',
            snapshot: room.getSnapshot(),
          });
          sendExpeditionsSyncToUser(meta.uid);
          return;
        }

        if (cmd.type === 'estate:raid') {
          if (!isValidSectorId(cmd.targetSectorId)) {
            sendTo(ws, { type: 'command:error', message: 'არასწორი სამიზნე სექტორი.' });
            return;
          }

          const resolvedHomeId =
            (cmd.homeSectorId && isValidSectorId(cmd.homeSectorId) ? cmd.homeSectorId : null) ??
            findHomeSectorIdForUser(meta.uid);
          if (resolvedHomeId && !meta.homeSectorId) {
            meta.homeSectorId = resolvedHomeId;
          }

          const targetRoom = getOrCreateRoom(cmd.targetSectorId, cmd.targetRegionId);
          if (cmd.targetEstate && !targetRoom.isHydrated()) {
            tryHydrateVerifiedEstate(targetRoom, cmd.targetEstate, targetRoom.getSectorId());
          }
          const targetOwner =
            targetRoom.getEstateOwnerUid() ?? cmd.targetEstate?.ownerUid ?? null;
          if (
            cmd.targetSectorId === meta.homeSectorId ||
            cmd.targetSectorId === resolvedHomeId ||
            (targetOwner && targetOwner === meta.uid)
          ) {
            sendTo(ws, {
              type: 'command:error',
              message: 'საკუთარ სამფლობელოზე ლაშქრის გაგზავნა შეუძლებელია.',
            });
            return;
          }

          let homeRoom = findHomeRoomForUser(meta.uid, resolvedHomeId);
          if (!homeRoom && resolvedHomeId) {
            const hCtxHome = resolveHierarchyContextForSector(resolvedHomeId);
            homeRoom = getOrCreateRoom(
              resolvedHomeId,
              cmd.homeRegionId ?? hCtxHome.region.id ?? DEFAULT_REGION_ID,
            );
          }
          if (homeRoom && cmd.homeEstate && !homeRoom.isHydrated()) {
            tryHydrateVerifiedEstate(
              homeRoom,
              cmd.homeEstate,
              homeRoom.getSectorId(),
              meta.uid,
            );
          }
          if (!homeRoom) {
            sendTo(ws, {
              type: 'command:error',
              message: 'საშინაო სამფლობელო ვერ მოიძებნა ლაშქრის შესაგროვებლად.',
            });
            return;
          }

          const extraction = homeRoom.extractExpeditionForce(
            meta.uid,
            cmd.raidForce ?? [],
            cmd.supplies,
          );
          if (!extraction.ok) {
            sendTo(ws, { type: 'command:error', message: extraction.error });
            return;
          }

          const expeditionId = nextExpeditionId();
          targetRoom.deployExpedition({
            expeditionId,
            attackerUid: meta.uid,
            attackerName: meta.displayName,
            email: meta.email,
            emailVerified: meta.emailVerified,
            units: extraction.units,
            supplies: extraction.supplies,
            researchedTechs: extraction.researchedTechs,
            unitUpgrades: extraction.unitUpgrades,
            color: extraction.color,
          });

          const targetSnap = targetRoom.getSnapshot();
          const targetDef = getSectorById(cmd.targetSectorId);
          const hCtxTarget = resolveHierarchyContextForSector(cmd.targetSectorId);
          const targetSectorName =
            targetSnap.sectorName ||
            targetDef.name ||
            `${hCtxTarget.village.name} · ნაკვეთი #${hCtxTarget.slotIndex + 1}`;

          const unitCountsByModule: Record<string, number> = {};
          for (const u of extraction.units) {
            unitCountsByModule[u.moduleId] = (unitCountsByModule[u.moduleId] ?? 0) + 1;
          }

          const nowMs = Date.now();
          expeditionsById.set(expeditionId, {
            id: expeditionId,
            ownerUid: meta.uid,
            ownerName: meta.displayName,
            homeSectorId: homeRoom.getSectorId(),
            homeRegionId: homeRoom.getSnapshot().regionId,
            targetSectorId: targetRoom.getSectorId(),
            targetRegionId: targetSnap.regionId,
            targetSectorName,
            targetOwnerUid: targetOwner,
            targetOwnerName: targetSnap.estateOwnerName ?? null,
            status: 'deployed',
            createdAtMs: nowMs,
            deployedAtMs: nowMs,
            supplies: extraction.supplies,
            unitCount: extraction.units.length,
            unitCountsByModule,
          });

          broadcastToRoom(homeRoom.getSectorId(), {
            type: 'world:delta',
            snapshot: homeRoom.getSnapshot(),
          });
          sendSignedHomeSnapshotForExpedition(meta.uid, homeRoom, meta.displayName);

          const enterAfterDispatch = cmd.enterAfterDispatch !== false;
          if (enterAfterDispatch) {
            const prevRoomId = meta.roomId;
            if (prevRoomId && prevRoomId !== targetRoom.getSectorId()) {
              const prevRoom = rooms.get(prevRoomId);
              if (prevRoom && countSocketsInRoomForUser(prevRoomId, meta.uid) <= 1) {
                prevRoom.handlePlayerDisconnect(meta.uid);
                broadcastToRoom(prevRoomId, {
                  type: 'world:delta',
                  snapshot: prevRoom.getSnapshot(),
                });
              }
            }
            meta.roomId = targetRoom.getSectorId();
            targetRoom.handlePlayerJoin(
              meta.uid,
              meta.displayName,
              meta.email,
              meta.emailVerified,
              {
                kingdomName: meta.kingdomName,
                allianceId: meta.allianceId,
                allianceName: meta.allianceName,
                allianceKingdomName: meta.allianceKingdomName,
                claimEstate: false,
              },
            );
            sendTo(ws, { type: 'world:init', snapshot: targetRoom.getSnapshot() });
          }

          broadcastToRoom(targetRoom.getSectorId(), {
            type: 'world:delta',
            snapshot: targetRoom.getSnapshot(),
          });

          sendTo(ws, {
            type: 'command:notice',
            message: targetSnap.estateOwnerName
              ? `ლაშქარი (${extraction.units.length} იუნიტი) შევიდა სამფლობელოში (${targetSnap.estateOwnerName}).`
              : `ლაშქარი (${extraction.units.length} იუნიტი) განთავსდა თავისუფალ სექტორში (${targetSectorName}).`,
          });

          const ownerUid = targetRoom.getEstateOwnerUid();
          if (ownerUid && ownerUid !== meta.uid) {
            sendToUser(ownerUid, {
              type: 'raid:alert',
              sectorId: targetRoom.getSectorId(),
              attackerName: meta.displayName,
            });
          }

          sendExpeditionsSyncToUser(meta.uid);
          return;
        }

        if (cmd.type === 'estate:view_expedition') {
          const exp = expeditionsById.get(cmd.expeditionId);
          if (!exp || exp.ownerUid !== meta.uid) {
            sendTo(ws, { type: 'command:error', message: 'არჩეული ლაშქარი ვერ მოიძებნა.' });
            return;
          }

          const targetRoom = getOrCreateRoom(exp.targetSectorId, exp.targetRegionId);
          if (cmd.targetEstate && !targetRoom.isHydrated()) {
            tryHydrateVerifiedEstate(targetRoom, cmd.targetEstate, targetRoom.getSectorId());
          }

          const prevRoomId = meta.roomId;
          if (prevRoomId && prevRoomId !== targetRoom.getSectorId()) {
            const prevRoom = rooms.get(prevRoomId);
            if (prevRoom && countSocketsInRoomForUser(prevRoomId, meta.uid) <= 1) {
              prevRoom.handlePlayerDisconnect(meta.uid);
              broadcastToRoom(prevRoomId, {
                type: 'world:delta',
                snapshot: prevRoom.getSnapshot(),
              });
            }
          }

          meta.roomId = targetRoom.getSectorId();
          targetRoom.handlePlayerJoin(
            meta.uid,
            meta.displayName,
            meta.email,
            meta.emailVerified,
            {
              kingdomName: meta.kingdomName,
              allianceId: meta.allianceId,
              allianceName: meta.allianceName,
              allianceKingdomName: meta.allianceKingdomName,
              claimEstate: false,
            },
          );
          const snap = targetRoom.getSnapshot();
          sendTo(ws, { type: 'world:init', snapshot: snap });
          broadcastToRoom(meta.roomId, { type: 'world:delta', snapshot: snap });
          sendExpeditionsSyncToUser(meta.uid);
          return;
        }

        if (cmd.type === 'estate:retreat') {
          if (!isValidSectorId(cmd.homeSectorId)) {
            sendTo(ws, { type: 'command:error', message: 'არასწორი საშინაო სექტორი.' });
            return;
          }

          const toRetreat: ExpeditionRecord[] = [];
          if (cmd.expeditionId) {
            const specific = expeditionsById.get(cmd.expeditionId);
            if (specific && specific.ownerUid === meta.uid) {
              toRetreat.push(specific);
            }
          } else {
            const targetRoomId = meta.roomId;
            for (const exp of expeditionsById.values()) {
              if (exp.ownerUid === meta.uid && (!targetRoomId || exp.targetSectorId === targetRoomId)) {
                toRetreat.push(exp);
              }
            }
          }

          const allSurvivors: ExpeditionUnitSnapshot[] = [];
          const returnedSupplies: ExpeditionSupplyBundle = createEmptyResources();

          if (toRetreat.length > 0) {
            const syncedTargets = new Set<string>();
            for (const exp of toRetreat) {
              if (!syncedTargets.has(exp.targetSectorId)) {
                syncedTargets.add(exp.targetSectorId);
                syncExpeditionSuppliesFromRoom(meta.uid, exp.targetSectorId);
              }
            }
            for (const exp of toRetreat) {
              const tRoom = rooms.get(exp.targetSectorId);
              if (tRoom) {
                const taken = tRoom.deductPlayerSupplies(meta.uid, exp.supplies);
                const surv = tRoom.collectExpeditionSurvivors(meta.uid, exp.id);
                if (surv.length > 0) {
                  for (const rId of RESOURCE_IDS) {
                    returnedSupplies[rId] += taken[rId];
                  }
                }
                allSurvivors.push(...surv);
                broadcastToRoom(exp.targetSectorId, {
                  type: 'world:delta',
                  snapshot: tRoom.getSnapshot(),
                });
              } else {
                for (const rId of RESOURCE_IDS) {
                  returnedSupplies[rId] += Math.max(0, Math.floor(exp.supplies[rId] ?? 0));
                }
              }
              expeditionsById.delete(exp.id);
            }
          } else if (meta.roomId && meta.roomId !== cmd.homeSectorId) {
            const raidedRoom = rooms.get(meta.roomId);
            if (raidedRoom) {
              const liveRem = raidedRoom.getExpeditionSupplyResourcesForPlayer(meta.uid);
              const taken = raidedRoom.deductPlayerSupplies(meta.uid, liveRem);
              const surv = raidedRoom.collectExpeditionSurvivors(meta.uid);
              if (surv.length > 0) {
                for (const rId of RESOURCE_IDS) {
                  returnedSupplies[rId] += taken[rId];
                }
              }
              allSurvivors.push(...surv);
              broadcastToRoom(meta.roomId, {
                type: 'world:delta',
                snapshot: raidedRoom.getSnapshot(),
              });
            }
          }

          const homeRoom = getOrCreateRoom(cmd.homeSectorId, cmd.homeRegionId);
          const hydrationRes = tryHydrateVerifiedEstate(
            homeRoom,
            cmd.homeEstate,
            homeRoom.getSectorId(),
            meta.uid,
          );

          const returnToHomeView = cmd.returnToHomeView !== false;
          if (returnToHomeView) {
            const prevRoomId = meta.roomId;
            if (prevRoomId && prevRoomId !== homeRoom.getSectorId()) {
              const prevRoom = rooms.get(prevRoomId);
              if (prevRoom && countSocketsInRoomForUser(prevRoomId, meta.uid) <= 1) {
                prevRoom.handlePlayerDisconnect(meta.uid);
                broadcastToRoom(prevRoomId, {
                  type: 'world:delta',
                  snapshot: prevRoom.getSnapshot(),
                });
              }
            }

            meta.roomId = homeRoom.getSectorId();
            meta.homeSectorId = homeRoom.getSectorId();
            homeRoom.handlePlayerJoin(
              meta.uid,
              meta.displayName,
              meta.email,
              meta.emailVerified,
              {
                kingdomName: meta.kingdomName,
                allianceId: meta.allianceId,
                allianceName: meta.allianceName,
                allianceKingdomName: meta.allianceKingdomName,
              },
            );
            homeRoom.receiveReturningExpedition(meta.uid, allSurvivors, returnedSupplies);
            flushPendingHomeReturns(meta.uid, homeRoom, meta.displayName);

            const homeSnap = homeRoom.getSnapshot();
            sendTo(ws, {
              type: 'world:init',
              snapshot: homeSnap,
              hydrationStatus: hydrationRes.status,
              hydrationMessage: hydrationRes.message,
              hydrationReason: hydrationRes.reason,
            });
            sendResignedSnapshotIfNeeded(homeRoom, hydrationRes.needsResign);
            sendSignedHomeSnapshotForExpedition(meta.uid, homeRoom, meta.displayName);
            broadcastToRoom(homeRoom.getSectorId(), {
              type: 'world:delta',
              snapshot: homeSnap,
            });
          } else {
            if (homeRoom.getSnapshot().players[meta.uid]) {
              homeRoom.receiveReturningExpedition(meta.uid, allSurvivors, returnedSupplies);
              broadcastToRoom(homeRoom.getSectorId(), {
                type: 'world:delta',
                snapshot: homeRoom.getSnapshot(),
              });
              sendSignedHomeSnapshotForExpedition(meta.uid, homeRoom, meta.displayName);
            } else if (
              allSurvivors.length > 0 ||
              hasNonZeroResources(returnedSupplies)
            ) {
              const q = pendingHomeReturnsByUid.get(meta.uid) ?? [];
              q.push({
                homeSectorId: homeRoom.getSectorId(),
                units: allSurvivors,
                supplies: returnedSupplies,
              });
              pendingHomeReturnsByUid.set(meta.uid, q);
            }
          }

          sendTo(ws, {
            type: 'command:notice',
            message: `ლაშქარი დაბრუნდა საკუთარ სამფლობელოში (${allSurvivors.length} იუნიტი).`,
          });
          sendExpeditionsSyncToUser(meta.uid);
          return;
        }

        if (cmd.type === 'player:update_identity') {
          if (cmd.displayName) meta.displayName = String(cmd.displayName).slice(0, 80);
          if (cmd.kingdomName) meta.kingdomName = String(cmd.kingdomName).slice(0, 80);
          if (cmd.allianceId !== undefined) meta.allianceId = cmd.allianceId;
          if (cmd.allianceName !== undefined) {
            meta.allianceName = cmd.allianceName ? String(cmd.allianceName).slice(0, 80) : null;
          }
          if (cmd.allianceKingdomName !== undefined) {
            meta.allianceKingdomName = cmd.allianceKingdomName
              ? String(cmd.allianceKingdomName).slice(0, 80)
              : null;
          }
          if (meta.roomId) {
            const currentRoom = rooms.get(meta.roomId);
            if (currentRoom) {
              currentRoom.updatePlayerIdentity(meta.uid, {
                displayName: meta.displayName,
                kingdomName: meta.kingdomName,
                allianceId: meta.allianceId,
                allianceName: meta.allianceName,
                allianceKingdomName: meta.allianceKingdomName,
              });
              broadcastToRoom(meta.roomId, {
                type: 'world:delta',
                snapshot: currentRoom.getSnapshot(),
              });
            }
          }
          return;
        }

        if (!meta.roomId) {
          sendTo(ws, { type: 'command:error', message: 'სამფლობელო არ არის არჩეული.' });
          return;
        }

        const room = rooms.get(meta.roomId);
        if (!room) {
          sendTo(ws, { type: 'command:error', message: 'სამფლობელოს სესია ვერ მოიძებნა.' });
          return;
        }

        const outcome = room.handleCommand(meta.uid, cmd);
        if (!outcome.ok && outcome.error) {
          sendTo(ws, { type: 'command:error', message: outcome.error });
          return;
        }
        if (outcome.notice) {
          sendTo(ws, { type: 'command:notice', message: outcome.notice });
        }
        if (outcome.configUpdated) {
          sharedParameters = room.getParameters();
          if (cmd.type === 'admin:update_config' || cmd.type === 'admin:regenerate_map') {
            persistParametersToLocalFile(sharedParameters);
          }
          // Sync updated config into all other active rooms
          for (const [rId, otherRoom] of rooms.entries()) {
            if (rId !== meta.roomId) {
              otherRoom.updateParameters(sharedParameters);
            }
          }
          broadcastAll({ type: 'config:updated', parameters: sharedParameters });
        }
        broadcastToRoom(meta.roomId, {
          type: 'world:delta',
          snapshot: room.getSnapshot(),
        });
      } catch (err) {
        console.error('Command processing error:', err);
        sendTo(ws, { type: 'command:error', message: 'ბრძანების დამუშავების შეცდომა.' });
      }
    });

    ws.on('close', () => {
      const meta = clientSockets.get(ws);
      clientSockets.delete(ws);
      if (meta?.uid && meta.roomId) {
        const stillOpen = countSocketsInRoomForUser(meta.roomId, meta.uid) > 0;
        if (!stillOpen) {
          const room = rooms.get(meta.roomId);
          if (room) {
            room.handlePlayerDisconnect(meta.uid);
            broadcastToRoom(meta.roomId, {
              type: 'world:delta',
              snapshot: room.getSnapshot(),
            });
          }
        }
      }
    });
  });

  // Authoritative RTS Simulation Loop across active rooms and deployed expedition sectors
  let lastTickTime = Date.now();
  let lastAwayHomeSyncMs = 0;
  const simTimer = setInterval(() => {
    const now = Date.now();
    const dtSec = Math.min(0.4, (now - lastTickTime) / 1000);
    lastTickTime = now;

    if (clientSockets.size === 0 && expeditionsById.size === 0) return;

    const activeRoomIds = new Set<string>();
    const connectedUids = new Set<string>();
    for (const meta of clientSockets.values()) {
      if (meta.roomId) activeRoomIds.add(meta.roomId);
      if (meta.homeSectorId) activeRoomIds.add(meta.homeSectorId);
      if (meta.uid) connectedUids.add(meta.uid);
    }
    for (const exp of expeditionsById.values()) {
      if (exp.status === 'deployed') {
        activeRoomIds.add(exp.targetSectorId);
      }
    }

    const changedRooms = new Set<string>();
    for (const roomId of activeRoomIds) {
      const room = rooms.get(roomId);
      if (!room) continue;
      try {
        const changed = room.step(dtSec);
        if (changed) {
          changedRooms.add(roomId);
          broadcastToRoom(roomId, {
            type: 'world:delta',
            snapshot: room.getSnapshot(),
          });
        }
      } catch (err) {
        console.error(`Simulation tick error (${roomId}):`, err);
      }
    }

    const uidsNeedingExpeditionSync = new Set<string>();
    const checkedSupplyPairs = new Set<string>();
    const shouldSyncSuppliesNow = now - lastAwayHomeSyncMs >= 1500;
    for (const [expId, exp] of Array.from(expeditionsById.entries())) {
      if (!changedRooms.has(exp.targetSectorId)) continue;
      const tRoom = rooms.get(exp.targetSectorId);
      if (!tRoom) continue;
      const live = tRoom.getExpeditionLiveStats(exp.ownerUid, expId);
      if (live.unitCount === 0) {
        expeditionsById.delete(expId);
        tRoom.deductPlayerSupplies(exp.ownerUid, exp.supplies);
        tRoom.collectExpeditionSurvivors(exp.ownerUid, expId);
        broadcastToRoom(exp.targetSectorId, {
          type: 'world:delta',
          snapshot: tRoom.getSnapshot(),
        });
        sendToUser(exp.ownerUid, {
          type: 'command:notice',
          message: `ლაშქარი (${exp.targetSectorName}) დაეცა ბრძოლაში.`,
        });
        uidsNeedingExpeditionSync.add(exp.ownerUid);
      } else {
        if (live.unitCount !== exp.unitCount) {
          exp.unitCount = live.unitCount;
          exp.unitCountsByModule = live.unitCountsByModule;
          uidsNeedingExpeditionSync.add(exp.ownerUid);
        }
        if (shouldSyncSuppliesNow) {
          const pairKey = `${exp.ownerUid}:${exp.targetSectorId}`;
          if (!checkedSupplyPairs.has(pairKey)) {
            checkedSupplyPairs.add(pairKey);
            if (syncExpeditionSuppliesFromRoom(exp.ownerUid, exp.targetSectorId)) {
              uidsNeedingExpeditionSync.add(exp.ownerUid);
            }
          }
        }
      }
    }

    if (shouldSyncSuppliesNow) {
      lastAwayHomeSyncMs = now;
      for (const uid of connectedUids) {
        const homeId = findHomeSectorIdForUser(uid);
        if (homeId && changedRooms.has(homeId)) {
          uidsNeedingExpeditionSync.add(uid);
        }
      }
    }

    for (const uid of uidsNeedingExpeditionSync) {
      sendExpeditionsSyncToUser(uid);
    }
  }, 200);

  // Graceful shutdown so port is released immediately on restart
  let shuttingDown = false;
  const shutdown = async (exitProcess = false) => {
    if (shuttingDown) return;
    shuttingDown = true;
    clearInterval(simTimer);
    for (const ws of clientSockets.keys()) {
      try {
        ws.terminate();
      } catch {
        // ignore
      }
    }
    clientSockets.clear();
    wss.close();
    await new Promise<void>((resolve) => {
      try {
        server.close(() => resolve());
      } catch {
        resolve();
      }
    });
    if (vite) {
      try {
        await vite.close();
      } catch {
        // ignore
      }
    }
    if (exitProcess) {
      process.exit(0);
    }
  };

  if (!options.isDesktop) {
    process.once('SIGTERM', () => void shutdown(true));
    process.once('SIGINT', () => void shutdown(true));
  }

  const boundPort = await new Promise<number>((resolve, reject) => {
    let listenAttempts = 0;
    const maxListenAttempts = 8;

    const onError = (err: NodeJS.ErrnoException) => {
      if (err.code === 'EADDRINUSE') {
        if (options.isDesktop) {
          // On desktop, immediately fall back to an OS-assigned free loopback port
          server.removeListener('error', onError);
          server.once('error', reject);
          server.listen(0, listenHost);
          return;
        }
        if (listenAttempts < maxListenAttempts) {
          listenAttempts += 1;
          setTimeout(() => {
            server.listen(listenPort, listenHost);
          }, 300);
          return;
        }
      }
      console.error('HTTP server error:', err);
      reject(err);
    };

    server.on('error', onError);
    server.once('listening', () => {
      server.removeListener('error', onError);
      const addr = server.address();
      const resolvedPort =
        typeof addr === 'object' && addr ? addr.port : listenPort;
      console.log(
        `Feodalebi multiplayer server listening on http://${listenHost}:${resolvedPort}`,
      );
      resolve(resolvedPort);
    });

    server.listen(listenPort, listenHost);
  });

  const urlHost = options.isDesktop ? 'localhost' : listenHost;
  return {
    port: boundPort,
    url: `http://${urlHost}:${boundPort}`,
    close: () => shutdown(false),
  };
}

if (process.env.FEODALEBI_EMBEDDED_WORKER !== '1') {
  startFeodalebiServer().catch((err) => {
    console.error('Failed to start Feodalebi server:', err);
    process.exit(1);
  });
}

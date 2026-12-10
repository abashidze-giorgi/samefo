import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { WebSocketServer, WebSocket } from 'ws';
import type {
  ClientCommand,
  GameParameters,
  GlobalRegionId,
  ServerMessage,
  WorldDeltaSnapshot,
  WorldSnapshot,
} from './src/core/types.ts';
import { getDefaultParameters, sanitizeParameters } from './src/core/parameters.ts';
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

const PORT = Number(process.env.PORT) || 3000;
const app = express();
app.use(express.json({ limit: '1mb' }));

let sharedParameters: GameParameters = sanitizeParameters(getDefaultParameters());
const rooms = new Map<string, WorldSimulationEngine>();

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

// REST API: Live centralized game parameters
app.get('/api/config', (_req, res) => {
  res.json(sharedParameters);
});

// REST API: Current deployed build & asset manifest version (always uncached)
app.get('/api/version', (_req, res) => {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  const distVer = path.resolve(process.cwd(), 'dist/version.json');
  const publicVer = path.resolve(process.cwd(), 'public/version.json');
  const target = fs.existsSync(distVer) ? distVer : publicVer;
  if (fs.existsSync(target)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(target, 'utf-8')) as {
        buildId?: string;
        version?: string;
        buildTimestamp?: number;
      };
      res.json({
        buildId: parsed.buildId ?? parsed.version ?? '2.1.0-unknown',
        version: parsed.version ?? '2.1.0-unknown',
        buildTimestamp: parsed.buildTimestamp ?? 0,
      });
      return;
    } catch {
      // Fall through to fallback
    }
  }
  res.json({
    buildId: '2.1.0-unknown',
    version: '2.1.0-unknown',
    buildTimestamp: 0,
  });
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

// REST API: Gemini Decision 1 Strategic Council Evaluator
app.post('/api/decisions/evaluate', async (req, res) => {
  try {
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
      enemyUnitsCount: Number(body.enemyUnitsCount ?? 0),
      enemyBuildingsCount: Number(body.enemyBuildingsCount ?? 0),
      onlinePlayersCount: Number(body.onlinePlayersCount ?? 1),
      mapPermanentElementsCount: Number(body.mapPermanentElementsCount ?? 0),
    });

    res.json(evaluation);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'სავაზირეო შეფასების შეცდომა.';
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

// Mount Vite middleware in dev or static dist in production
async function startServer() {
  const distPath = path.resolve(process.cwd(), 'dist');
  const distIndexPath = path.join(distPath, 'index.html');
  const isProd =
    process.env.NODE_ENV !== 'development' && fs.existsSync(distIndexPath);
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
    });

    ws.on('error', (err) => {
      console.warn('WebSocket client error:', err.message);
    });

    ws.on('message', (raw) => {
      let cmd: ClientCommand;
      try {
        cmd = JSON.parse(String(raw)) as ClientCommand;
      } catch {
        sendTo(ws, { type: 'command:error', message: 'არასწორი ბრძანების ფორმატი.' });
        return;
      }

      const meta = clientSockets.get(ws);
      if (!meta) return;

      try {
        if (cmd.type === 'player:join') {
          if (!cmd.uid || typeof cmd.uid !== 'string') {
            sendTo(ws, { type: 'command:error', message: 'ავტორიზაცია საჭიროა.' });
            return;
          }
          meta.uid = cmd.uid;
          meta.displayName = cmd.displayName || 'ფეოდალი';
          meta.kingdomName = cmd.kingdomName;
          meta.allianceId = cmd.allianceId;
          meta.allianceName = cmd.allianceName;
          meta.allianceKingdomName = cmd.allianceKingdomName;
          meta.email = cmd.email || '';
          meta.emailVerified = Boolean(cmd.emailVerified);

          const sectorId = cmd.sectorId || `estate_${cmd.uid.slice(0, 12)}`;
          const hCtx = resolveHierarchyContextForSector(sectorId);
          const regionId = cmd.regionId ?? hCtx.region.id ?? DEFAULT_REGION_ID;
          const room = getOrCreateRoom(sectorId, regionId);

          if (cmd.savedEstate) {
            room.hydrateFromSavedEstate(cmd.savedEstate);
          }

          meta.roomId = room.getSectorId();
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
          sendTo(ws, { type: 'world:init', snapshot: room.getSnapshot() });
          broadcastToRoom(meta.roomId, {
            type: 'world:delta',
            snapshot: room.getSnapshot(),
          });
          return;
        }

        if (!meta.uid) {
          sendTo(ws, { type: 'command:error', message: 'ჯერ შეუერთდით სამყაროს.' });
          return;
        }

        if (cmd.type === 'estate:enter') {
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

          if (cmd.freshStart) {
            const existingTarget = rooms.get(cmd.sectorId);
            if (existingTarget) {
              const targetOwner = existingTarget.getEstateOwnerUid();
              if (!targetOwner || targetOwner === meta.uid) {
                rooms.delete(cmd.sectorId);
                roomBroadcastMeta.delete(cmd.sectorId);
              }
            }
          }

          const room = getOrCreateRoom(cmd.sectorId, cmd.regionId);
          if (cmd.savedEstate && !cmd.freshStart) {
            room.hydrateFromSavedEstate(cmd.savedEstate);
          }
          meta.roomId = room.getSectorId();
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
          sendTo(ws, { type: 'world:init', snapshot: room.getSnapshot() });
          broadcastToRoom(meta.roomId, {
            type: 'world:delta',
            snapshot: room.getSnapshot(),
          });
          return;
        }

        if (cmd.type === 'estate:raid') {
          const prevRoomId = meta.roomId;
          if (prevRoomId && prevRoomId !== cmd.targetSectorId) {
            const prevRoom = rooms.get(prevRoomId);
            if (prevRoom && countSocketsInRoomForUser(prevRoomId, meta.uid) <= 1) {
              prevRoom.handlePlayerDisconnect(meta.uid);
              broadcastToRoom(prevRoomId, {
                type: 'world:delta',
                snapshot: prevRoom.getSnapshot(),
              });
            }
          }

          const targetRoom = getOrCreateRoom(cmd.targetSectorId, cmd.targetRegionId);
          if (cmd.targetEstate) {
            targetRoom.hydrateFromSavedEstate(cmd.targetEstate);
          }
          meta.roomId = targetRoom.getSectorId();
          targetRoom.enterAsRaider(
            meta.uid,
            meta.displayName,
            meta.email,
            meta.emailVerified,
            cmd.raidForce,
          );

          const snap = targetRoom.getSnapshot();
          sendTo(ws, { type: 'world:init', snapshot: snap });
          broadcastToRoom(meta.roomId, { type: 'world:delta', snapshot: snap });
          sendTo(ws, {
            type: 'command:notice',
            message: `ლაშქარი შევიდა სამფლობელოში (${snap.estateOwnerName ?? cmd.targetSectorId}).`,
          });

          const ownerUid = targetRoom.getEstateOwnerUid();
          if (ownerUid && ownerUid !== meta.uid) {
            sendToUser(ownerUid, {
              type: 'raid:alert',
              sectorId: meta.roomId,
              attackerName: meta.displayName,
            });
          }
          return;
        }

        if (cmd.type === 'estate:retreat') {
          const raidedRoomId = meta.roomId;
          if (raidedRoomId) {
            const raidedRoom = rooms.get(raidedRoomId);
            if (raidedRoom) {
              raidedRoom.retreatRaider(meta.uid);
              broadcastToRoom(raidedRoomId, {
                type: 'world:delta',
                snapshot: raidedRoom.getSnapshot(),
              });
            }
          }

          const homeRoom = getOrCreateRoom(cmd.homeSectorId, cmd.homeRegionId);
          if (cmd.homeEstate) {
            homeRoom.hydrateFromSavedEstate(cmd.homeEstate);
          }
          meta.roomId = homeRoom.getSectorId();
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
          sendTo(ws, { type: 'world:init', snapshot: homeRoom.getSnapshot() });
          sendTo(ws, {
            type: 'command:notice',
            message: 'ლაშქარი დაბრუნდა საკუთარ სამფლობელოში.',
          });
          return;
        }

        if (cmd.type === 'player:update_identity') {
          if (cmd.displayName) meta.displayName = cmd.displayName;
          if (cmd.kingdomName) meta.kingdomName = cmd.kingdomName;
          if (cmd.allianceId !== undefined) meta.allianceId = cmd.allianceId;
          if (cmd.allianceName !== undefined) meta.allianceName = cmd.allianceName;
          if (cmd.allianceKingdomName !== undefined) {
            meta.allianceKingdomName = cmd.allianceKingdomName;
          }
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

  // Authoritative RTS Simulation Loop across active rooms (only step rooms with connected sockets)
  let lastTickTime = Date.now();
  const simTimer = setInterval(() => {
    const now = Date.now();
    const dtSec = Math.min(0.4, (now - lastTickTime) / 1000);
    lastTickTime = now;

    if (clientSockets.size === 0) return;

    const activeRoomIds = new Set<string>();
    for (const meta of clientSockets.values()) {
      if (meta.roomId) activeRoomIds.add(meta.roomId);
    }

    for (const roomId of activeRoomIds) {
      const room = rooms.get(roomId);
      if (!room) continue;
      try {
        const changed = room.step(dtSec);
        if (changed) {
          broadcastToRoom(roomId, {
            type: 'world:delta',
            snapshot: room.getSnapshot(),
          });
        }
      } catch (err) {
        console.error(`Simulation tick error (${roomId}):`, err);
      }
    }
  }, 200);

  // Graceful shutdown so port 3000 is released immediately on restart
  let shuttingDown = false;
  const shutdown = async () => {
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
    server.close();
    if (vite) {
      try {
        await vite.close();
      } catch {
        // ignore
      }
    }
    process.exit(0);
  };
  process.once('SIGTERM', () => void shutdown());
  process.once('SIGINT', () => void shutdown());

  let listenAttempts = 0;
  const maxListenAttempts = 8;
  server.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE' && listenAttempts < maxListenAttempts) {
      listenAttempts += 1;
      setTimeout(() => {
        server.listen(PORT, '0.0.0.0');
      }, 300);
      return;
    }
    console.error('HTTP server error:', err);
    process.exit(1);
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Feodalebi multiplayer server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Feodalebi server:', err);
  process.exit(1);
});

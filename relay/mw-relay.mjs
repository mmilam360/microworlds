/**
 * mw-relay.mjs — Microworlds room relay: one TV peer + one sensor peer per room.
 *
 * Zero dependencies. Mountable on an existing http.Server:
 *
 *   import { attachRelay } from './mw-relay.mjs';
 *   const relay = attachRelay(server, { path: '/ws/relay' });
 *
 * Or run standalone:  node mw-relay.mjs   (HOST/PORT env, default 127.0.0.1:5174)
 *
 * Privacy contract: the relay only ever sees small JSON telemetry. Binary
 * frames are rejected at the WebSocket layer (1003), oversize frames at 1009,
 * and the validator below strips unknown keys and refuses media-bearing ones.
 */

import http from 'node:http';
import { pathToFileURL } from 'node:url';
import { attachWebSocketServer } from './ws-server.mjs';

export const ROOM_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const ROOM_LENGTH = 4;
const ROOM_RE = new RegExp(`^[${ROOM_ALPHABET}]{${ROOM_LENGTH}}$`);

const DEFAULT_WS_PATH = '/ws/relay';
const HEALTH_PATH = '/api/relay/health';
const DEFAULT_MAX_PAYLOAD = 2048;
const DEFAULT_RATE_PER_SEC = 80;
const DEFAULT_MAX_ROOMS = 200;
const DEFAULT_HEARTBEAT_MS = 25_000;
const EMPTY_ROOM_TTL_MS = 5 * 60_000;
const IDLE_ROOM_TTL_MS = 24 * 60 * 60_000;

const SENSOR_TYPES = new Set([
  'motion',
  'audio',
  'blow',
  'lights',
  'lightStep',
  'presence',
  'audience',
  'calibrate',
  'test',
  'tvCmd',
]);

const TV_TYPES = new Set(['status']);

/** Keys that would indicate a media blob. Never forwarded, never ignored: refused. */
const MEDIA_KEYS = new Set([
  'image',
  'images',
  'img',
  'imagedata',
  'frame',
  'frames',
  'framedata',
  'blob',
  'jpeg',
  'jpg',
  'png',
  'gif',
  'webp',
  'avif',
  'photo',
  'picture',
  'screenshot',
  'thumb',
  'thumbnail',
  'video',
  'clip',
  'media',
  'base64',
  'dataurl',
  'pixels',
  'canvas',
  'rgba',
  'arraybuffer',
]);

const MAX_EXTRA_STRING = 256;

// --------------------------------------------------------------------------
// helpers
// --------------------------------------------------------------------------

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function numIn(value, min, max) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

function intIn(value, min, max) {
  const n = numIn(value, min, max);
  return n === undefined ? undefined : Math.round(n);
}

function boolIn(value) {
  return typeof value === 'boolean' ? value : undefined;
}

function enumIn(value, allowed) {
  return typeof value === 'string' && allowed.includes(value) ? value : undefined;
}

function strIn(value, maxChars) {
  if (typeof value !== 'string') return undefined;
  // Bounded strings are part of the privacy contract: an over-long value is a
  // schema violation, not something to silently forward (truncated or not).
  return Array.from(value).length <= maxChars ? value : undefined;
}

function optNumber(object, key, min, max) {
  const raw = object[key];
  if (raw === undefined || raw === null) return { present: false };
  const value = numIn(raw, min, max);
  if (value === undefined) return { invalid: true };
  return { present: true, value };
}

function optBool(object, key) {
  const raw = object[key];
  if (raw === undefined || raw === null) return { present: false };
  const value = boolIn(raw);
  if (value === undefined) return { invalid: true };
  return { present: true, value };
}

function optStr(object, key, maxChars) {
  const raw = object[key];
  if (raw === undefined || raw === null) return { present: false };
  const value = strIn(raw, maxChars);
  if (value === undefined) return { invalid: true };
  return { present: true, value };
}

// --------------------------------------------------------------------------
// schema validation / sanitizing
// --------------------------------------------------------------------------

function sanitizeMotion(raw) {
  const energy = numIn(raw.energy, 0, 1);
  if (energy === undefined) return null;
  const cover = numIn(raw.cover, 0, 1);
  if (cover === undefined) return null;

  let cx = null;
  if (raw.cx !== undefined && raw.cx !== null) {
    cx = numIn(raw.cx, 0, 1);
    if (cx === undefined) return null;
  }
  let cy = null;
  if (raw.cy !== undefined && raw.cy !== null) {
    cy = numIn(raw.cy, 0, 1);
    if (cy === undefined) return null;
  }
  return { type: 'motion', energy, cx, cy, cover };
}

function sanitizeAudio(raw) {
  const level = numIn(raw.level, 0, 1);
  if (level === undefined) return null;
  const low = numIn(raw.low, 0, 1);
  if (low === undefined) return null;
  return { type: 'audio', level, low };
}

function sanitizeBlow(raw) {
  const level = numIn(raw.level, 0, 1);
  if (level === undefined) return null;
  return { type: 'blow', level };
}

function sanitizeLights(raw) {
  const on = boolIn(raw.on);
  if (on === undefined) return null;
  const brightness = numIn(raw.brightness, 0, 255);
  if (brightness === undefined) return null;
  return { type: 'lights', on, brightness };
}

function sanitizeLightStep(raw) {
  if (raw.dir !== -1 && raw.dir !== 1) return null;
  const mag = numIn(raw.mag, 0, 1);
  if (mag === undefined) return null;
  return { type: 'lightStep', dir: raw.dir, mag };
}

function sanitizePresence(raw) {
  const present = boolIn(raw.present);
  if (present === undefined) return null;
  const people = intIn(raw.people, 0, 20);
  if (people === undefined) return null;
  return { type: 'presence', present, people };
}

function sanitizeAudience(raw) {
  const value = enumIn(raw.value, ['auto', 'unknown', 'kid', 'adult']);
  if (value === undefined) return null;
  return { type: 'audience', value };
}

function sanitizeCalibrate(raw) {
  const floor = optNumber(raw, 'floorDb', -90, -10);
  if (floor.invalid) return null;
  const out = { type: 'calibrate' };
  if (floor.present) out.floorDb = floor.value;
  return out;
}

function sanitizeTest(raw) {
  const kind = enumIn(raw.kind, ['gust', 'greet', 'noise', 'tremor', 'lightOn', 'lightOff']);
  if (kind === undefined) return null;
  const out = { type: 'test', kind };

  const dir = raw.dir;
  if (dir !== undefined && dir !== null) {
    if (dir !== -1 && dir !== 1) return null;
    out.dir = dir;
  }
  const level = optNumber(raw, 'level', 0, 2);
  if (level.invalid) return null;
  if (level.present) out.level = level.value;
  return out;
}

function sanitizeTvCmd(raw) {
  const cmd = enumIn(raw.cmd, ['sound', 'reload', 'repair']);
  if (cmd === undefined) return null;
  const value = optBool(raw, 'value');
  if (value.invalid) return null;
  const out = { type: 'tvCmd', cmd };
  if (value.present) out.value = value.value;
  return out;
}

function sanitizeStatus(raw) {
  const night = optNumber(raw, 'night', 0, 1);
  if (night.invalid) return null;
  const weather = optStr(raw, 'weather', 24);
  if (weather.invalid) return null;
  const sound = optBool(raw, 'sound');
  if (sound.invalid) return null;
  const fps = optNumber(raw, 'fps', 0, 240);
  if (fps.invalid) return null;
  const tvTier = optStr(raw, 'tvTier', 16);
  if (tvTier.invalid) return null;

  const out = { type: 'status' };
  if (night.present) out.night = night.value;
  if (weather.present) out.weather = weather.value;
  if (sound.present) out.sound = sound.value;
  if (fps.present) out.fps = fps.value;
  if (tvTier.present) out.tvTier = tvTier.value;
  return out;
}

function sanitizePing(raw) {
  const t = optNumber(raw, 't', -Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER);
  if (t.invalid) return null;
  const out = { type: 'ping' };
  if (t.present) out.t = t.value;
  return out;
}

const SANITIZERS = {
  motion: sanitizeMotion,
  audio: sanitizeAudio,
  blow: sanitizeBlow,
  lights: sanitizeLights,
  lightStep: sanitizeLightStep,
  presence: sanitizePresence,
  audience: sanitizeAudience,
  calibrate: sanitizeCalibrate,
  test: sanitizeTest,
  tvCmd: sanitizeTvCmd,
  status: sanitizeStatus,
  ping: sanitizePing,
};

function directionFor(type) {
  if (SENSOR_TYPES.has(type)) return 'sensor';
  if (TV_TYPES.has(type)) return 'tv';
  if (type === 'ping') return 'both';
  return null;
}

const KNOWN_FIELDS = {
  motion: { energy: 1, cx: 1, cy: 1, cover: 1 },
  audio: { level: 1, low: 1 },
  blow: { level: 1 },
  lights: { on: 1, brightness: 1 },
  lightStep: { dir: 1, mag: 1 },
  presence: { present: 1, people: 1 },
  audience: { value: 1 },
  calibrate: { floorDb: 1 },
  test: { kind: 1, dir: 1, level: 1 },
  tvCmd: { cmd: 1, value: 1 },
  status: { night: 1, weather: 1, sound: 1, fps: 1, tvTier: 1 },
  ping: { t: 1 },
};

/**
 * Validate and sanitize one relay message.
 *
 * @param {unknown} raw parsed JSON value (plain object only)
 * @param {'sensor'|'tv'|'any'} [direction] sender role; default accepts either
 * @returns {object|null} fresh object containing only allowed keys, or null
 */
export function validateRelayMessage(raw, direction = 'any') {
  if (!isPlainObject(raw)) return null;

  const knownFields = Object.prototype.hasOwnProperty.call(KNOWN_FIELDS, raw.type) ? KNOWN_FIELDS[raw.type] : null;

  for (const key of Object.keys(raw)) {
    const lower = key.toLowerCase();
    const value = raw[key];

    if (MEDIA_KEYS.has(lower)) return null;
    if (value instanceof Uint8Array || Buffer.isBuffer(value)) return null;

    // Unknown keys are stripped, but an oversized unknown value is a red flag:
    // the wire protocol only carries tiny telemetry, never blobs.
    const known = key === 'type' || (knownFields !== null && Object.prototype.hasOwnProperty.call(knownFields, key));
    if (!known && typeof value === 'string' && value.length > MAX_EXTRA_STRING) return null;
  }

  const type = raw.type;
  if (typeof type !== 'string') return null;
  const dir = directionFor(type);
  if (dir === null) return null;
  if (direction === 'sensor' && dir === 'tv') return null;
  if (direction === 'tv' && dir === 'sensor') return null;

  const sanitizer = SANITIZERS[type];
  const message = sanitizer(raw);
  if (message === null) return null;

  // Belt and braces: the sanitizer builds a fresh object keyed by the schema.
  return message;
}

// --------------------------------------------------------------------------
// room codes
// --------------------------------------------------------------------------

export function normalizeRoomCode(value) {
  if (typeof value !== 'string') return null;
  const code = value.trim().toUpperCase();
  return ROOM_RE.test(code) ? code : null;
}

// --------------------------------------------------------------------------
// relay
// --------------------------------------------------------------------------

/**
 * Mount the relay (WebSocket endpoint + health endpoint) on an http.Server.
 *
 * @param {import('node:http').Server} httpServer
 * @param {{ path?: string, maxPayloadBytes?: number, maxRooms?: number, heartbeatMs?: number, rateLimitPerSec?: number, log?: Function }} [opts]
 */
export function attachRelay(httpServer, opts = {}) {
  if (!httpServer || typeof httpServer.on !== 'function') {
    throw new TypeError('attachRelay(httpServer): an http.Server is required');
  }

  const wsPath = typeof opts.path === 'string' && opts.path.length > 0 ? opts.path : DEFAULT_WS_PATH;
  const maxPayloadBytes = Number.isFinite(opts.maxPayloadBytes) && opts.maxPayloadBytes > 0 ? Math.floor(opts.maxPayloadBytes) : DEFAULT_MAX_PAYLOAD;
  const maxRooms = Number.isFinite(opts.maxRooms) && opts.maxRooms > 0 ? Math.floor(opts.maxRooms) : DEFAULT_MAX_ROOMS;
  const heartbeatMs = Number.isFinite(opts.heartbeatMs) && opts.heartbeatMs > 0 ? opts.heartbeatMs : DEFAULT_HEARTBEAT_MS;
  const ratePerSec = Number.isFinite(opts.rateLimitPerSec) && opts.rateLimitPerSec > 0 ? opts.rateLimitPerSec : DEFAULT_RATE_PER_SEC;
  const log = typeof opts.log === 'function' ? opts.log : () => {};

  const startedAt = Date.now();
  /** @type {Map<string, { tv: any, sensor: any, lastActivity: number, emptySince: number|null }>} */
  const rooms = new Map();
  /** @type {Map<any, { room: string, role: 'tv'|'sensor', bucket: { tokens: number, last: number }, missedPongs: number }>} */
  const peers = new Map();

  function makeBucket() {
    return { tokens: ratePerSec, last: performance.now() };
  }

  function takeToken(meta) {
    const now = performance.now();
    const elapsed = (now - meta.bucket.last) / 1000;
    if (elapsed > 0) {
      meta.bucket.tokens = Math.min(ratePerSec, meta.bucket.tokens + elapsed * ratePerSec);
      meta.bucket.last = now;
    }
    if (meta.bucket.tokens < 1) return false;
    meta.bucket.tokens -= 1;
    return true;
  }

  function stats() {
    let tvPeers = 0;
    let sensorPeers = 0;
    let activeRooms = 0;
    for (const st of rooms.values()) {
      let live = false;
      if (st.tv && st.tv.readyState === 1) {
        tvPeers += 1;
        live = true;
      }
      if (st.sensor && st.sensor.readyState === 1) {
        sensorPeers += 1;
        live = true;
      }
      if (live) activeRooms += 1;
    }
    return {
      ok: true,
      rooms: activeRooms,
      tvPeers,
      sensorPeers,
      uptimeSec: Math.floor((Date.now() - startedAt) / 1000),
    };
  }

  function pruneIdle(now = Date.now()) {
    for (const [code, st] of rooms) {
      const live = (st.tv && st.tv.readyState === 1) || (st.sensor && st.sensor.readyState === 1);
      if (!live) {
        if (!st.emptySince) st.emptySince = now;
        if (now - st.emptySince > EMPTY_ROOM_TTL_MS) rooms.delete(code);
        continue;
      }
      if (now - st.lastActivity > IDLE_ROOM_TTL_MS) {
        for (const role of ['tv', 'sensor']) {
          const sock = st[role];
          if (!sock) continue;
          peers.delete(sock);
          try {
            sock.close(4002, 'room idle');
          } catch {
            /* ignore */
          }
        }
        rooms.delete(code);
      }
    }
  }

  function handleDisconnect(ws) {
    const meta = peers.get(ws);
    if (!meta) return;
    peers.delete(ws);

    const st = rooms.get(meta.room);
    if (!st) return;
    if (st[meta.role] !== ws) return; // replaced socket: the slot already belongs to someone else

    st[meta.role] = null;
    const otherRole = meta.role === 'tv' ? 'sensor' : 'tv';
    const other = st[otherRole];
    if (other && other.readyState === 1) {
      other.sendJson({ type: 'peer', role: meta.role, connected: false });
    }
    if (!st.tv && !st.sensor) {
      st.emptySince = Date.now();
      rooms.delete(meta.room);
    }
  }

  function handleConnection(ws, req) {
    let url;
    try {
      url = new URL(req.url || '/', 'http://localhost');
    } catch {
      ws.close(4000, 'invalid room code');
      return;
    }

    const room = normalizeRoomCode(url.searchParams.get('room'));
    if (!room) {
      ws.close(4000, 'invalid room code');
      return;
    }
    const role = url.searchParams.get('role');
    if (role !== 'tv' && role !== 'sensor') {
      ws.close(4000, 'invalid role');
      return;
    }

    let st = rooms.get(room);
    if (!st) {
      pruneIdle();
      if (rooms.size >= maxRooms) {
        ws.close(4005, 'relay full');
        return;
      }
      st = { tv: null, sensor: null, lastActivity: Date.now(), emptySince: null };
      rooms.set(room, st);
    }

    const previous = st[role];
    if (previous && previous !== ws) {
      peers.delete(previous);
      if (previous.readyState === 1) previous.close(4001, 'replaced');
      else previous.terminate();
    }

    st[role] = ws;
    st.lastActivity = Date.now();
    st.emptySince = null;

    const meta = { room, role, bucket: makeBucket(), missedPongs: 0 };
    peers.set(ws, meta);

    const otherRole = role === 'tv' ? 'sensor' : 'tv';
    const other = st[otherRole];
    const peerConnected = !!(other && other.readyState === 1);

    ws.sendJson({ type: 'welcome', room, role, peerConnected });
    if (peerConnected) other.sendJson({ type: 'peer', role, connected: true });

    ws.on('message', (text) => {
      const live = peers.get(ws);
      if (!live) return;
      if (ws.readyState !== 1) return;
      const state = rooms.get(live.room);
      if (!state || state[live.role] !== ws) return;
      if (!takeToken(live)) return; // quiet drop

      let parsed;
      try {
        parsed = JSON.parse(text);
      } catch {
        return;
      }

      const message = validateRelayMessage(parsed, live.role);
      if (!message) return;

      state.lastActivity = Date.now();

      if (message.type === 'ping') {
        ws.sendJson({ type: 'pong', t: message.t });
        return;
      }

      const targetRole = live.role === 'tv' ? 'sensor' : 'tv';
      const target = state[targetRole];
      if (target && target.readyState === 1) target.sendJson(message);
    });

    ws.on('pong', () => {
      meta.missedPongs = 0;
    });

    ws.on('close', () => handleDisconnect(ws));
    ws.on('error', () => {});
  }

  function handleHttp(req, res) {
    let url;
    try {
      url = new URL(req.url || '/', 'http://localhost');
    } catch {
      return;
    }
    if (url.pathname !== HEALTH_PATH) return;

    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'access-control-allow-origin': '*',
        'access-control-allow-methods': 'GET, HEAD, OPTIONS',
        'access-control-allow-headers': 'content-type',
        'content-length': 0,
      });
      res.end();
      return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      const body = JSON.stringify({ ok: false, error: 'method_not_allowed' });
      res.writeHead(405, {
        'content-type': 'application/json; charset=utf-8',
        'access-control-allow-origin': '*',
        'content-length': Buffer.byteLength(body),
      });
      res.end(body);
      return;
    }

    const body = JSON.stringify(stats());
    res.writeHead(200, {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'access-control-allow-origin': '*',
      'content-length': Buffer.byteLength(body),
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  }

  const wsServer = attachWebSocketServer(httpServer, {
    path: wsPath,
    maxPayloadBytes,
    onConnection: handleConnection,
  });

  // Prepended so the health route wins even when the host server registered a
  // catch-all request handler before attachRelay() was called.
  httpServer.prependListener('request', handleHttp);

  const heartbeat = setInterval(() => {
    for (const [ws, meta] of peers) {
      if (ws.readyState !== 1) continue;
      if (meta.missedPongs >= 2) {
        peers.delete(ws);
        try {
          ws.terminate();
        } catch {
          /* ignore */
        }
        continue;
      }
      meta.missedPongs += 1;
      ws.ping();
    }
    pruneIdle();
  }, heartbeatMs);
  if (heartbeat.unref) heartbeat.unref();

  log(`[mw-relay] mounted on ${wsPath}`);

  return {
    wsServer,
    rooms,
    stats,
    health: stats,
    close() {
      clearInterval(heartbeat);
      httpServer.off('request', handleHttp);
      wsServer.close();
      rooms.clear();
      peers.clear();
    },
  };
}

// --------------------------------------------------------------------------
// standalone server
// --------------------------------------------------------------------------

async function main() {
  const host = process.env.HOST || '127.0.0.1';
  const port = Number(process.env.PORT || 5174);
  const server = http.createServer();
  const relay = attachRelay(server, { log: (line) => console.log(line) });

  server.on('request', (req, res) => {
    if (res.writableEnded) return;
    const body = JSON.stringify({ ok: false, error: 'not_found' });
    res.writeHead(404, {
      'content-type': 'application/json; charset=utf-8',
      'content-length': Buffer.byteLength(body),
    });
    res.end(body);
  });

  server.listen(port, host, () => {
    console.log(`[mw-relay] listening on http://${host}:${port} (ws ${DEFAULT_WS_PATH})`);
  });

  const shutdown = () => {
    relay.close();
    server.close(() => process.exit(0));
    const t = setTimeout(() => process.exit(0), 1500);
    if (t.unref) t.unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  main().catch((err) => {
    console.error('[mw-relay] fatal:', err);
    process.exit(1);
  });
}

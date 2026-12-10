/**
 * relay.test.js — node:test suite for the Microworlds zero-dependency relay.
 *
 * Run with: node --test /home/mm/.cache/mw-work/w1-relay/relay.test.js
 *
 * Uses Node's built-in global WebSocket (undici) for realistic clients, plus a
 * tiny raw net.Socket WebSocket client to exercise frame fragmentation, TCP
 * chunk splitting, concatenated frames, and handshake details.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { once } from 'node:events';
import { createHash, randomBytes } from 'node:crypto';
import { attachRelay, normalizeRoomCode, validateRelayMessage } from '../relay/mw-relay.mjs';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ---------------------------------------------------------------------------
// generic helpers
// ---------------------------------------------------------------------------

async function waitFor(fn, { timeout = 2000, interval = 25, label = 'condition' } = {}) {
  const deadline = Date.now() + timeout;
  let last;
  while (Date.now() < deadline) {
    last = await fn();
    if (last) return last;
    await sleep(interval);
  }
  throw new Error(`timed out waiting for ${label}; last=${JSON.stringify(last)}`);
}

/**
 * Start an isolated HTTP server with the relay mounted. Returns helpers and
 * registers cleanup. Global WebSocket clients created through `connect` are
 * closed automatically.
 */
async function startRelay(t, opts = {}) {
  const server = http.createServer();
  const relay = attachRelay(server, opts);

  // Track every TCP socket (including upgraded ones) so cleanup can always
  // tear the host down. Node's http.Server stops accounting for a socket once
  // it is upgraded, which makes server.close(cb) never call back.
  const sockets = new Set();
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });

  await new Promise((resolve, reject) => {
    const onError = (err) => reject(err);
    server.once('error', onError);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', onError);
      resolve();
    });
  });

  // Stand-in for serve.mjs's request handling: the relay only answers its own
  // health path, everything else 404s.
  server.on('request', (req, res) => {
    if (res.writableEnded || res.headersSent) return;
    const body = JSON.stringify({ ok: false, error: 'not_found' });
    res.writeHead(404, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) });
    res.end(body);
  });

  const { port } = server.address();
  const clients = [];

  t.after(async () => {
    for (const client of clients) {
      try {
        client.close();
      } catch {
        /* ignore */
      }
    }
    relay.close();
    for (const socket of sockets) {
      try {
        socket.destroy();
      } catch {
        /* ignore */
      }
    }
    sockets.clear();
    // Do not await the close callback: Node does not fire it once a socket has
    // been upgraded (the connection counter is never decremented).
    server.close();
    server.closeAllConnections?.();
    await sleep(10);
  });

  const wsBase = `ws://127.0.0.1:${port}`;
  const healthUrl = `http://127.0.0.1:${port}/api/relay/health`;

  return {
    server,
    relay,
    port,
    wsBase,
    healthUrl,
    wsUrl: (query) => `${wsBase}/ws/relay?${query}`,
    connect: async (query) => {
      const client = await connectWebSocket(`${wsBase}/ws/relay?${query}`);
      clients.push(client);
      return client;
    },
    fetchHealth: async () => {
      const res = await fetch(healthUrl);
      assert.equal(res.status, 200);
      assert.match(res.headers.get('content-type') || '', /^application\/json/);
      return res.json();
    },
  };
}

/**
 * Thin wrapper over Node's built-in WebSocket with an inbox + awaitable
 * message/close predicates.
 */
function connectWebSocket(url, openTimeoutMs = 3000) {
  if (typeof globalThis.WebSocket === 'undefined') {
    return connectViaRawSocket(url, openTimeoutMs);
  }
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const inbox = [];
    const messageWaiters = [];
    const closeWaiters = [];
    let closed = null;

    const client = {
      ws,
      inbox,
      get closed() {
        return closed;
      },
      get readyState() {
        return ws.readyState;
      },
      send(payload) {
        ws.send(typeof payload === 'string' ? payload : JSON.stringify(payload));
      },
      sendRaw(data) {
        ws.send(data);
      },
      next(pred = () => true, timeoutMs = 2500) {
        const index = inbox.findIndex(pred);
        if (index !== -1) return Promise.resolve(inbox.splice(index, 1)[0]);
        return new Promise((resolveMessage, rejectMessage) => {
          const timer = setTimeout(() => {
            const i = messageWaiters.indexOf(entry);
            if (i !== -1) messageWaiters.splice(i, 1);
            rejectMessage(new Error(`timeout waiting for message (${timeoutMs}ms); inbox=${JSON.stringify(inbox)}`));
          }, timeoutMs);
          if (timer.unref) timer.unref();
          const entry = {
            pred,
            resolve: (message) => {
              clearTimeout(timer);
              resolveMessage(message);
            },
            reject: (err) => {
              clearTimeout(timer);
              rejectMessage(err);
            },
          };
          messageWaiters.push(entry);
        });
      },
      nextClose(timeoutMs = 3000) {
        if (closed) return Promise.resolve(closed);
        return new Promise((resolveClose, rejectClose) => {
          const timer = setTimeout(() => rejectClose(new Error('timeout waiting for close')), timeoutMs);
          if (timer.unref) timer.unref();
          closeWaiters.push({
            resolve: (info) => {
              clearTimeout(timer);
              resolveClose(info);
            },
          });
        });
      },
      close() {
        try {
          if (ws.readyState === 0 || ws.readyState === 1) ws.close();
        } catch {
          /* ignore */
        }
      },
    };

    ws.addEventListener('message', (event) => {
      let message;
      try {
        message = JSON.parse(event.data);
      } catch {
        message = { raw: event.data };
      }
      const index = messageWaiters.findIndex((waiter) => waiter.pred(message));
      if (index !== -1) {
        const [waiter] = messageWaiters.splice(index, 1);
        waiter.resolve(message);
      } else {
        inbox.push(message);
      }
    });

    ws.addEventListener('close', (event) => {
      closed = { code: event.code, reason: event.reason };
      for (const waiter of closeWaiters.splice(0)) waiter.resolve(closed);
      for (const waiter of messageWaiters.splice(0)) waiter.reject(new Error('socket closed before a matching message arrived'));
    });

    ws.addEventListener('error', () => {
      /* close event carries the useful information */
    });

    ws.addEventListener('open', () => resolve(client));

    const timer = setTimeout(() => {
      if (ws.readyState !== 1) {
        try {
          ws.close();
        } catch {
          /* ignore */
        }
        reject(new Error(`WebSocket failed to open within ${openTimeoutMs}ms: ${url}`));
      }
    }, openTimeoutMs);
    if (timer.unref) timer.unref();
  });
}

/** Pure-Node fallback WebSocket client for Node < 22 where global WebSocket is absent. */
async function connectViaRawSocket(url, openTimeoutMs = 3000) {
  const u = new URL(url);
  const port = Number(u.port || (u.protocol === 'wss:' ? 443 : 80));
  const rawPath = u.pathname + u.search;
  const raw = await Promise.race([
    RawWsClient.connect(port, rawPath),
    new Promise((_, rej) => { const t = setTimeout(() => rej(new Error(`raw WS timeout: ${url}`)), openTimeoutMs); if (t.unref) t.unref(); }),
  ]);
  const inbox = [];
  const messageWaiters = [];
  const closeWaiters = [];
  let closed = null;
  let readyState = 1;

  const finishClose = (code, reason) => {
    if (closed) return;
    readyState = 3;
    closed = { code, reason };
    for (const waiter of closeWaiters.splice(0)) waiter.resolve(closed);
    for (const waiter of messageWaiters.splice(0)) waiter.reject(new Error('socket closed before a matching message arrived'));
  };

  const pump = async () => {
    try {
      for (;;) {
        const frame = await raw.readFrame(60_000);
        if (frame.opcode === 0x1) {
          const text = frame.payload.toString('utf8');
          let message;
          try { message = JSON.parse(text); } catch { message = { raw: text }; }
          const index = messageWaiters.findIndex((waiter) => waiter.pred(message));
          if (index !== -1) {
            const [waiter] = messageWaiters.splice(index, 1);
            waiter.resolve(message);
          } else {
            inbox.push(message);
          }
        } else if (frame.opcode === 0x9) {
          raw.sendFrame(0xA, frame.payload);
        } else if (frame.opcode === 0x8) {
          const code = frame.payload.length >= 2 ? frame.payload.readUInt16BE(0) : 1005;
          const reason = frame.payload.length > 2 ? frame.payload.subarray(2).toString('utf8') : '';
          try { raw.sendFrame(0x8, frame.payload.subarray(0, 2)); } catch {}
          try { raw.socket.destroy(); } catch {}
          finishClose(code, reason);
          return;
        }
      }
    } catch {
      finishClose(1006, '');
    }
  };
  pump();

  return {
    ws: raw,
    inbox,
    get closed() { return closed; },
    get readyState() { return readyState; },
    send(payload) {
      if (readyState !== 1) return;
      raw.sendFrame(0x1, typeof payload === 'string' ? payload : JSON.stringify(payload));
    },
    sendRaw(data) {
      if (readyState !== 1) return;
      if (typeof data === 'string') raw.sendFrame(0x1, data);
      else raw.sendFrame(0x2, Buffer.from(data));
    },
    next(pred = () => true, timeoutMs = 2500) {
      const index = inbox.findIndex(pred);
      if (index !== -1) return Promise.resolve(inbox.splice(index, 1)[0]);
      if (closed) return Promise.reject(new Error('socket already closed'));
      return new Promise((resolveMessage, rejectMessage) => {
        const timer = setTimeout(() => {
          const i = messageWaiters.indexOf(entry);
          if (i !== -1) messageWaiters.splice(i, 1);
          rejectMessage(new Error(`timeout waiting for message (${timeoutMs}ms); inbox=${JSON.stringify(inbox)}`));
        }, timeoutMs);
        if (timer.unref) timer.unref();
        const entry = {
          pred,
          resolve: (message) => { clearTimeout(timer); resolveMessage(message); },
          reject: (err) => { clearTimeout(timer); rejectMessage(err); },
        };
        messageWaiters.push(entry);
      });
    },
    nextClose(timeoutMs = 3000) {
      if (closed) return Promise.resolve(closed);
      return new Promise((resolveClose, rejectClose) => {
        const timer = setTimeout(() => rejectClose(new Error('timeout waiting for close')), timeoutMs);
        if (timer.unref) timer.unref();
        closeWaiters.push({ resolve: (info) => { clearTimeout(timer); resolveClose(info); } });
      });
    },
    close() {
      if (readyState === 3) return;
      readyState = 2;
      try { raw.sendFrame(0x8, Buffer.from([0x03, 0xe8])); } catch {}
      try { raw.socket.destroy(); } catch {}
      finishClose(1000, '');
    },
  };
}

// ---------------------------------------------------------------------------
// raw RFC 6455 client (for framing edge cases Node's WebSocket cannot produce)
// ---------------------------------------------------------------------------

function encodeClientFrame(opcode, payload, { fin = true, mask = true } = {}) {
  const data = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload));
  const length = data.length;
  let header;

  if (length < 126) {
    header = Buffer.from([(fin ? 0x80 : 0) | opcode, (mask ? 0x80 : 0) | length]);
  } else if (length < 65536) {
    header = Buffer.alloc(4);
    header[0] = (fin ? 0x80 : 0) | opcode;
    header[1] = (mask ? 0x80 : 0) | 126;
    header.writeUInt16BE(length, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = (fin ? 0x80 : 0) | opcode;
    header[1] = (mask ? 0x80 : 0) | 127;
    header.writeBigUInt64BE(BigInt(length), 2);
  }

  if (!mask) return Buffer.concat([header, data]);

  const key = randomBytes(4);
  const body = Buffer.allocUnsafe(length);
  for (let i = 0; i < length; i += 1) body[i] = data[i] ^ key[i & 3];
  return Buffer.concat([header, key, body]);
}

function decodeServerFrame(buffer) {
  if (buffer.length < 2) return null;
  const b0 = buffer[0];
  const b1 = buffer[1];
  const fin = (b0 & 0x80) !== 0;
  const opcode = b0 & 0x0f;
  const masked = (b1 & 0x80) !== 0;
  let length = b1 & 0x7f;
  let offset = 2;

  if (length === 126) {
    if (buffer.length < 4) return null;
    length = buffer.readUInt16BE(2);
    offset = 4;
  } else if (length === 127) {
    if (buffer.length < 10) return null;
    length = Number(buffer.readBigUInt64BE(2));
    offset = 10;
  }

  if (masked) {
    if (buffer.length < offset + 4) return null;
    offset += 4;
  }
  if (buffer.length < offset + length) return null;

  return {
    frame: { fin, opcode, payload: Buffer.from(buffer.subarray(offset, offset + length)) },
    bytes: offset + length,
  };
}

class RawWsClient {
  static async connect(port, path) {
    const key = randomBytes(16).toString('base64');
    const socket = net.connect({ host: '127.0.0.1', port });
    await once(socket, 'connect');
    const client = new RawWsClient(socket, key);
    const handshake = client.waitForHandshake();
    socket.write(
      `GET ${path} HTTP/1.1\r\n` +
        `Host: 127.0.0.1:${port}\r\n` +
        'Upgrade: websocket\r\n' +
        'Connection: Upgrade\r\n' +
        `Sec-WebSocket-Key: ${key}\r\n` +
        'Sec-WebSocket-Version: 13\r\n' +
        '\r\n',
    );
    await handshake;
    return client;
  }

  constructor(socket, key) {
    this.socket = socket;
    this.key = key;
    this.raw = Buffer.alloc(0);
    this.handshake = null;
    this.headersDone = false;
    this.frames = [];
    this.frameWaiters = [];
    this.headerWaiters = [];
    this.closed = false;

    socket.on('data', (chunk) => this._onData(chunk));
    socket.on('close', () => {
      this.closed = true;
      this._rejectWaiters(new Error('raw socket closed'));
    });
    socket.on('error', () => {});
  }

  _onData(chunk) {
    this.raw = Buffer.concat([this.raw, chunk]);

    if (!this.headersDone) {
      const headerEnd = this.raw.indexOf('\r\n\r\n');
      if (headerEnd === -1) return;
      const head = this.raw.subarray(0, headerEnd).toString('utf8');
      this.raw = this.raw.subarray(headerEnd + 4);
      const [statusLine, ...lines] = head.split('\r\n');
      const headers = {};
      for (const line of lines) {
        const colon = line.indexOf(':');
        if (colon > 0) headers[line.slice(0, colon).trim().toLowerCase()] = line.slice(colon + 1).trim();
      }
      this.handshake = { statusLine, headers };
      this.headersDone = true;
      for (const waiter of this.headerWaiters.splice(0)) waiter.resolve(this.handshake);
    }

    this._pump();
  }

  _pump() {
    for (;;) {
      const decoded = decodeServerFrame(this.raw);
      if (!decoded) break;
      this.raw = this.raw.subarray(decoded.bytes);
      const waiter = this.frameWaiters.shift();
      if (waiter) waiter.resolve(decoded.frame);
      else this.frames.push(decoded.frame);
    }
  }

  _rejectWaiters(err) {
    for (const waiter of this.headerWaiters.splice(0)) waiter.reject(err);
    for (const waiter of this.frameWaiters.splice(0)) waiter.reject(err);
  }

  waitForHandshake(timeoutMs = 3000) {
    if (this.headersDone) return Promise.resolve(this.handshake);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('handshake timeout')), timeoutMs);
      if (timer.unref) timer.unref();
      this.headerWaiters.push({
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      });
    });
  }

  readFrame(timeoutMs = 3000) {
    if (this.frames.length > 0) return Promise.resolve(this.frames.shift());
    if (this.closed) return Promise.reject(new Error('raw socket closed'));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const index = this.frameWaiters.indexOf(entry);
        if (index !== -1) this.frameWaiters.splice(index, 1);
        reject(new Error('timeout waiting for frame'));
      }, timeoutMs);
      if (timer.unref) timer.unref();
      const entry = {
        resolve: (frame) => {
          clearTimeout(timer);
          resolve(frame);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      };
      this.frameWaiters.push(entry);
    });
  }

  sendFrame(opcode, payload, options) {
    this.socket.write(encodeClientFrame(opcode, payload, options));
  }

  writeRaw(buffer) {
    this.socket.write(buffer);
  }

  destroy() {
    this.socket.destroy();
  }
}

// ---------------------------------------------------------------------------
// schema validation
// ---------------------------------------------------------------------------

test('validator accepts and clamps every sensor message type', () => {
  assert.deepEqual(validateRelayMessage({ type: 'motion', energy: 2, cx: -0.5, cy: 0.5, cover: 0.25 }), {
    type: 'motion',
    energy: 1,
    cx: 0,
    cy: 0.5,
    cover: 0.25,
  });
  assert.deepEqual(validateRelayMessage({ type: 'motion', energy: 0.4, cx: null, cy: null, cover: 0.7 }), {
    type: 'motion',
    energy: 0.4,
    cx: null,
    cy: null,
    cover: 0.7,
  });
  assert.deepEqual(validateRelayMessage({ type: 'audio', level: 0.4, low: 0.1 }), { type: 'audio', level: 0.4, low: 0.1 });
  assert.deepEqual(validateRelayMessage({ type: 'blow', level: 0.9 }), { type: 'blow', level: 0.9 });
  assert.deepEqual(validateRelayMessage({ type: 'lights', on: true, brightness: 300 }), {
    type: 'lights',
    on: true,
    brightness: 255,
  });
  assert.deepEqual(validateRelayMessage({ type: 'lightStep', dir: -1, mag: 2 }), {
    type: 'lightStep',
    dir: -1,
    mag: 1,
  });
  assert.deepEqual(validateRelayMessage({ type: 'presence', present: true, people: 99 }), {
    type: 'presence',
    present: true,
    people: 20,
  });
  assert.deepEqual(validateRelayMessage({ type: 'audience', value: 'kid' }), { type: 'audience', value: 'kid' });
  assert.deepEqual(validateRelayMessage({ type: 'calibrate', floorDb: -200 }), { type: 'calibrate', floorDb: -90 });
  assert.deepEqual(validateRelayMessage({ type: 'calibrate' }), { type: 'calibrate' });
  assert.deepEqual(validateRelayMessage({ type: 'test', kind: 'gust', dir: 1, level: 5 }), {
    type: 'test',
    kind: 'gust',
    dir: 1,
    level: 2,
  });
  assert.deepEqual(validateRelayMessage({ type: 'test', kind: 'lightOff' }), { type: 'test', kind: 'lightOff' });
  assert.deepEqual(validateRelayMessage({ type: 'tvCmd', cmd: 'sound', value: false }), {
    type: 'tvCmd',
    cmd: 'sound',
    value: false,
  });
});

test('validator accepts and clamps tv status and ping', () => {
  assert.deepEqual(
    validateRelayMessage({
      type: 'status',
      night: 1.7,
      weather: 'x'.repeat(24),
      sound: true,
      fps: 500,
      tvTier: 'y'.repeat(16),
    }),
    {
      type: 'status',
      night: 1,
      weather: 'x'.repeat(24),
      sound: true,
      fps: 240,
      tvTier: 'y'.repeat(16),
    },
  );
  assert.deepEqual(validateRelayMessage({ type: 'status' }), { type: 'status' });
  assert.deepEqual(validateRelayMessage({ type: 'ping', t: 123.5 }), { type: 'ping', t: 123.5 });
  assert.deepEqual(validateRelayMessage({ type: 'ping' }), { type: 'ping' });
});

test('validator strips unknown keys instead of forwarding them', () => {
  const message = validateRelayMessage({
    type: 'motion',
    energy: 0.5,
    cx: 0.1,
    cy: 0.2,
    cover: 0.3,
    extra: 'junk',
    nested: { a: 1 },
    admin: true,
  });
  assert.deepEqual(message, { type: 'motion', energy: 0.5, cx: 0.1, cy: 0.2, cover: 0.3 });
  assert.deepEqual(Object.keys(message).sort(), ['cover', 'cx', 'cy', 'energy', 'type']);

  const status = validateRelayMessage({ type: 'status', night: 0.5, notes: 'ignore me', tags: ['a', 'b'] });
  assert.deepEqual(status, { type: 'status', night: 0.5 });
});

test('validator rejects non-objects and unknown types', () => {
  for (const bad of [null, undefined, 42, 3.14, 'motion', '{"type":"motion"}', true, [], [{ type: 'motion' }], new Date()]) {
    assert.equal(validateRelayMessage(bad), null, `expected null for ${String(bad)}`);
  }
  for (const type of ['image', 'blob', 'frame', 'video', 'audioBlob', 'foo', 'MOTION', '', '__proto__', 'constructor']) {
    assert.equal(validateRelayMessage({ type }), null, `expected null for type=${type}`);
  }
  assert.equal(validateRelayMessage({}), null);
  assert.equal(validateRelayMessage({ type: 123 }), null);
});

test('validator rejects media blobs and oversized fields', () => {
  const base = { type: 'motion', energy: 0.5, cx: 0.1, cy: 0.2, cover: 0.3 };
  assert.equal(validateRelayMessage({ ...base, image: 'data:image/png;base64,iVBORw0KGgo=' }), null);
  assert.equal(validateRelayMessage({ ...base, img: 'AAAA' }), null);
  assert.equal(validateRelayMessage({ ...base, frame: 'AAAA' }), null);
  assert.equal(validateRelayMessage({ ...base, blob: new Uint8Array([1, 2, 3]) }), null);
  assert.equal(validateRelayMessage({ ...base, screenshot: 'x' }), null);
  assert.equal(validateRelayMessage({ ...base, payload: 'x'.repeat(4000) }), null);
  assert.equal(validateRelayMessage({ type: 'motion', energy: 0.5, cover: 0.5, image: 'tiny' }), null);
});

test('validator rejects non-finite numbers and invalid enums', () => {
  assert.equal(validateRelayMessage({ type: 'motion', energy: NaN, cx: 0, cy: 0, cover: 0.5 }), null);
  assert.equal(validateRelayMessage({ type: 'motion', energy: Infinity, cx: 0, cy: 0, cover: 0.5 }), null);
  assert.equal(validateRelayMessage({ type: 'motion', energy: '0.5', cx: 0, cy: 0, cover: 0.5 }), null);
  assert.equal(validateRelayMessage({ type: 'audio', level: 0.4 }), null);
  assert.equal(validateRelayMessage({ type: 'lights', on: 'yes', brightness: 100 }), null);
  assert.equal(validateRelayMessage({ type: 'lights', on: true, brightness: 'bright' }), null);
  assert.equal(validateRelayMessage({ type: 'lightStep', dir: 0, mag: 0.5 }), null);
  assert.equal(validateRelayMessage({ type: 'presence', present: true, people: '3' }), null);
  assert.equal(validateRelayMessage({ type: 'audience', value: 'toddler' }), null);
  assert.equal(validateRelayMessage({ type: 'calibrate', floorDb: NaN }), null);
  assert.equal(validateRelayMessage({ type: 'test', kind: 'boom' }), null);
  assert.equal(validateRelayMessage({ type: 'test', kind: 'gust', dir: 0 }), null);
  assert.equal(validateRelayMessage({ type: 'test', kind: 'gust', level: Infinity }), null);
  assert.equal(validateRelayMessage({ type: 'tvCmd', cmd: 'explode' }), null);
  assert.equal(validateRelayMessage({ type: 'tvCmd', cmd: 'reload', value: 'yes' }), null);
  assert.equal(validateRelayMessage({ type: 'status', night: NaN }), null);
  assert.equal(validateRelayMessage({ type: 'status', sound: 'yes' }), null);
  assert.equal(validateRelayMessage({ type: 'status', fps: '60' }), null);
  assert.equal(validateRelayMessage({ type: 'status', weather: 'x'.repeat(25) }), null);
  assert.equal(validateRelayMessage({ type: 'status', tvTier: 'y'.repeat(17) }), null);
  assert.equal(validateRelayMessage({ type: 'status', weather: 'x'.repeat(2000) }), null);
});

test('validator enforces message direction when a role is supplied', () => {
  const motion = { type: 'motion', energy: 0.5, cx: 0.1, cy: 0.2, cover: 0.9 };
  const status = { type: 'status', night: 0.5 };

  assert.deepEqual(validateRelayMessage(motion, 'sensor'), motion);
  assert.equal(validateRelayMessage(motion, 'tv'), null);
  assert.deepEqual(validateRelayMessage(status, 'tv'), { type: 'status', night: 0.5 });
  assert.equal(validateRelayMessage(status, 'sensor'), null);
  assert.deepEqual(validateRelayMessage({ type: 'ping', t: 1 }, 'sensor'), { type: 'ping', t: 1 });
  assert.deepEqual(validateRelayMessage({ type: 'ping', t: 1 }, 'tv'), { type: 'ping', t: 1 });
});

test('normalizeRoomCode is strict about the unambiguous alphabet', () => {
  assert.equal(normalizeRoomCode('abcd'), 'ABCD');
  assert.equal(normalizeRoomCode('  WXYZ '), 'WXYZ');
  assert.equal(normalizeRoomCode('AB23'), 'AB23');
  assert.equal(normalizeRoomCode('ABCI'), null); // I excluded
  assert.equal(normalizeRoomCode('ABCL'), null); // L excluded
  assert.equal(normalizeRoomCode('ABCO'), null); // O excluded
  assert.equal(normalizeRoomCode('ABC0'), null); // 0 excluded
  assert.equal(normalizeRoomCode('ABC1'), null); // 1 excluded
  assert.equal(normalizeRoomCode('ABC'), null);
  assert.equal(normalizeRoomCode('ABCDE'), null);
  assert.equal(normalizeRoomCode(''), null);
  assert.equal(normalizeRoomCode(null), null);
  assert.equal(normalizeRoomCode(1234), null);
});

// ---------------------------------------------------------------------------
// pairing / relaying (real WebSocket clients)
// ---------------------------------------------------------------------------

test('real handshake: TV and sensor pair, peer connect and disconnect are announced', { timeout: 15000 }, async (t) => {
  const { connect } = await startRelay(t);

  const tv = await connect('room=ABCD&role=tv');
  assert.deepEqual(await tv.next(), { type: 'welcome', room: 'ABCD', role: 'tv', peerConnected: false });

  const sensor = await connect('room=ABCD&role=sensor');
  assert.deepEqual(await sensor.next(), { type: 'welcome', room: 'ABCD', role: 'sensor', peerConnected: true });
  assert.deepEqual(await tv.next(), { type: 'peer', role: 'sensor', connected: true });

  sensor.close();
  assert.deepEqual(await tv.next(), { type: 'peer', role: 'sensor', connected: false }, 'remaining peer must see disconnect');
});

test('relay sanitizes sensor events to the TV and status from the TV to the sensor', { timeout: 15000 }, async (t) => {
  const { connect } = await startRelay(t);

  const tv = await connect('room=RM23&role=tv');
  assert.equal((await tv.next()).type, 'welcome');

  const sensor = await connect('room=RM23&role=sensor');
  assert.equal((await sensor.next()).type, 'welcome');
  assert.deepEqual(await tv.next(), { type: 'peer', role: 'sensor', connected: true });

  // Unknown keys must be stripped in transit.
  sensor.send({ type: 'motion', energy: 0.7, cx: 0.2, cy: 0.3, cover: 0.9, extra: 'drop-me', imagePath: '/tmp/a.png' });
  assert.deepEqual(await tv.next((m) => m.type === 'motion'), {
    type: 'motion',
    energy: 0.7,
    cx: 0.2,
    cy: 0.3,
    cover: 0.9,
  });

  // A media-bearing packet is refused and never forwarded; ordering proves the drop.
  sensor.send({ type: 'motion', energy: 0.6, cx: 0.1, cy: 0.1, cover: 0.9, image: 'data:image/png;base64,AAAA' });
  sensor.send({ type: 'motion', energy: 0.4, cx: 0.1, cy: 0.1, cover: 0.8 });
  const nextMotion = await tv.next((m) => m.type === 'motion');
  assert.equal(nextMotion.energy, 0.4, 'media-bearing packet must not be relayed');
  assert.equal(tv.inbox.filter((m) => m.type === 'motion' && m.energy === 0.6).length, 0);

  // Sensor -> TV commands.
  sensor.send({ type: 'tvCmd', cmd: 'sound', value: true });
  assert.deepEqual(await tv.next((m) => m.type === 'tvCmd'), { type: 'tvCmd', cmd: 'sound', value: true });

  sensor.send({ type: 'test', kind: 'gust', dir: -1, level: 0.5 });
  assert.deepEqual(await tv.next((m) => m.type === 'test'), { type: 'test', kind: 'gust', dir: -1, level: 0.5 });

  // TV -> sensor status, sanitized.
  tv.send({ type: 'status', night: 0.25, weather: 'clear', sound: true, fps: 59.5, tvTier: 'high' });
  assert.deepEqual(await sensor.next((m) => m.type === 'status'), {
    type: 'status',
    night: 0.25,
    weather: 'clear',
    sound: true,
    fps: 59.5,
    tvTier: 'high',
  });

  // Wrong-direction traffic is dropped: sensor status is ignored, the next
  // audio event is the very next thing the TV sees.
  sensor.send({ type: 'status', night: 1 });
  sensor.send({ type: 'audio', level: 0.33, low: 0.12 });
  assert.deepEqual(await tv.next((m) => m.type === 'audio'), { type: 'audio', level: 0.33, low: 0.12 });
  assert.equal(tv.inbox.filter((m) => m.type === 'status').length, 0);
});

test('invalid JSON and unknown packet types are dropped without breaking the pipe', { timeout: 15000 }, async (t) => {
  const { connect } = await startRelay(t);

  const tv = await connect('room=TEST&role=tv');
  await tv.next();
  const sensor = await connect('room=TEST&role=sensor');
  await sensor.next();
  await tv.next();

  sensor.send('this is not json at all');
  sensor.send({ type: 'image', data: 'data:image/png;base64,AAAA' });
  sensor.send({ type: 'motion', energy: NaN, cx: 0, cy: 0, cover: 0.5 });
  sensor.send({ type: 'blow', level: 0.75 });

  assert.deepEqual(await tv.next((m) => m.type === 'blow'), { type: 'blow', level: 0.75 });
  assert.equal(tv.inbox.length, 0, `unexpected forwarded messages: ${JSON.stringify(tv.inbox)}`);
});

test('ping messages are answered by the relay with pong and never forwarded', { timeout: 15000 }, async (t) => {
  const { connect } = await startRelay(t);

  const tv = await connect('room=AAAA&role=tv');
  await tv.next();
  const sensor = await connect('room=AAAA&role=sensor');
  await sensor.next();
  await tv.next();

  sensor.send({ type: 'ping', t: 42.5 });
  assert.deepEqual(await sensor.next((m) => m.type === 'pong'), { type: 'pong', t: 42.5 });

  tv.send({ type: 'ping', t: 7 });
  assert.deepEqual(await tv.next((m) => m.type === 'pong'), { type: 'pong', t: 7 });

  sensor.send({ type: 'audio', level: 0.2, low: 0.1 });
  assert.deepEqual(await tv.next(), { type: 'audio', level: 0.2, low: 0.1 }, 'ping must not be forwarded ahead of audio');
});

test('rooms are isolated from each other', { timeout: 15000 }, async (t) => {
  const { connect } = await startRelay(t);

  const tvA = await connect('room=AAAA&role=tv');
  await tvA.next();
  const sensorA = await connect('room=AAAA&role=sensor');
  await sensorA.next();
  await tvA.next();

  const tvB = await connect('room=BBBB&role=tv');
  await tvB.next();
  const sensorB = await connect('room=BBBB&role=sensor');
  await sensorB.next();
  await tvB.next();

  sensorA.send({ type: 'blow', level: 0.5 });
  assert.deepEqual(await tvA.next((m) => m.type === 'blow'), { type: 'blow', level: 0.5 });
  await sleep(100);
  assert.equal(tvB.inbox.filter((m) => m.type === 'blow').length, 0, 'room B must not see room A traffic');
});

// ---------------------------------------------------------------------------
// limits / rejection / lifecycle
// ---------------------------------------------------------------------------

test('binary frames are rejected with close 1003', { timeout: 15000 }, async (t) => {
  const { connect } = await startRelay(t);

  const sensor = await connect('room=BBBB&role=sensor');
  await sensor.next(); // welcome
  sensor.sendRaw(new Uint8Array([0x00, 0x01, 0x02, 0x03]));
  const close = await sensor.nextClose();
  assert.equal(close.code, 1003);
  assert.match(close.reason, /binary/i);
});

test('oversized payloads are rejected with close 1009', { timeout: 15000 }, async (t) => {
  const { connect } = await startRelay(t);

  const sensor = await connect('room=CCCC&role=sensor');
  await sensor.next(); // welcome
  sensor.send('x'.repeat(4096));
  const close = await sensor.nextClose();
  assert.equal(close.code, 1009);
  assert.match(close.reason, /large/i);
});

test('invalid room codes and roles are rejected with close 4000', { timeout: 15000 }, async (t) => {
  const { connect } = await startRelay(t);

  const badRoom = await connect('room=IIII&role=tv');
  assert.equal((await badRoom.nextClose()).code, 4000);

  const shortRoom = await connect('room=ABC&role=tv');
  assert.equal((await shortRoom.nextClose()).code, 4000);

  const badRole = await connect('room=ABCD&role=phone');
  assert.equal((await badRole.nextClose()).code, 4000);

  const noRole = await connect('room=ABCD');
  assert.equal((await noRole.nextClose()).code, 4000);
});

test('a reconnecting TV replaces the old TV cleanly with close 4001', { timeout: 15000 }, async (t) => {
  const { connect, fetchHealth } = await startRelay(t);

  const tv1 = await connect('room=WXYZ&role=tv');
  await tv1.next(); // welcome
  const sensor = await connect('room=WXYZ&role=sensor');
  await sensor.next(); // welcome
  await tv1.next(); // peer sensor connected

  const tv2 = await connect('room=WXYZ&role=tv');
  assert.deepEqual(await tv2.next(), { type: 'welcome', room: 'WXYZ', role: 'tv', peerConnected: true });

  const oldClose = await tv1.nextClose();
  assert.equal(oldClose.code, 4001);
  assert.equal(oldClose.reason, 'replaced');

  assert.deepEqual(await sensor.next((m) => m.type === 'peer' && m.role === 'tv'), {
    type: 'peer',
    role: 'tv',
    connected: true,
  });

  // The sensor's messages now flow to the replacement TV only.
  sensor.send({ type: 'blow', level: 0.61 });
  assert.deepEqual(await tv2.next((m) => m.type === 'blow'), { type: 'blow', level: 0.61 });
  assert.equal(tv1.inbox.filter((m) => m.type === 'blow').length, 0, 'replaced TV must not receive relayed traffic');

  const health = await waitFor(
    async () => {
      const h = await fetchHealth();
      return h.tvPeers === 1 && h.sensorPeers === 1 && h.rooms === 1 ? h : null;
    },
    { label: 'health to settle after replacement' },
  );
  assert.equal(health.tvPeers, 1);
});

test('a room cap is enforced with close 4005', { timeout: 15000 }, async (t) => {
  const { connect } = await startRelay(t, { maxRooms: 2 });

  const tvA = await connect('room=AAAA&role=tv');
  await tvA.next();
  const tvB = await connect('room=BBBB&role=tv');
  await tvB.next();

  const tvC = await connect('room=CCCC&role=tv');
  const close = await tvC.nextClose();
  assert.equal(close.code, 4005);
  assert.match(close.reason, /full/i);

  // A second peer in an existing room is still fine.
  const sensorA = await connect('room=AAAA&role=sensor');
  assert.equal((await sensorA.next()).peerConnected, true);
});

test('heartbeat keeps healthy peers and terminates sockets that miss two pongs', { timeout: 15000 }, async (t) => {
  const { connect, port } = await startRelay(t, { heartbeatMs: 80 });

  const healthy = await connect('room=ABCD&role=tv');
  await healthy.next(); // welcome

  const raw = await RawWsClient.connect(port, '/ws/relay?room=WXYZ&role=sensor');
  t.after(() => raw.destroy());
  await raw.readFrame(); // welcome; we deliberately never answer pings

  await sleep(600);
  assert.equal(healthy.readyState, 1, 'healthy WebSocket peer should have answered pings and survived');
  assert.equal(raw.closed, true, 'unanswering socket should have been terminated after two missed pongs');
});

// ---------------------------------------------------------------------------
// health endpoint
// ---------------------------------------------------------------------------

test('health endpoint reports accurate room and peer counts', { timeout: 15000 }, async (t) => {
  const { connect, fetchHealth } = await startRelay(t);

  const initial = await fetchHealth();
  assert.deepEqual(Object.keys(initial).sort(), ['ok', 'rooms', 'sensorPeers', 'tvPeers', 'uptimeSec']);
  assert.equal(initial.ok, true);
  assert.equal(initial.rooms, 0);
  assert.equal(initial.tvPeers, 0);
  assert.equal(initial.sensorPeers, 0);
  assert.equal(typeof initial.uptimeSec, 'number');
  assert.ok(initial.uptimeSec >= 0);

  const tv = await connect('room=HAND&role=tv');
  await tv.next();
  await waitFor(async () => (await fetchHealth()).tvPeers === 1, { label: 'tv peer count' });

  const sensor = await connect('room=HAND&role=sensor');
  await sensor.next();
  await tv.next();

  const paired = await waitFor(
    async () => {
      const h = await fetchHealth();
      return h.rooms === 1 && h.tvPeers === 1 && h.sensorPeers === 1 ? h : null;
    },
    { label: 'paired health counts' },
  );
  assert.equal(paired.rooms, 1);

  sensor.close();
  const afterSensor = await waitFor(
    async () => {
      const h = await fetchHealth();
      return h.rooms === 1 && h.tvPeers === 1 && h.sensorPeers === 0 ? h : null;
    },
    { label: 'sensor disconnect health counts' },
  );
  assert.equal(afterSensor.tvPeers, 1);

  tv.close();
  await waitFor(
    async () => {
      const h = await fetchHealth();
      return h.rooms === 0 && h.tvPeers === 0 && h.sensorPeers === 0;
    },
    { label: 'empty relay health counts' },
  );
});

test('health endpoint answers HEAD without a body', { timeout: 15000 }, async (t) => {
  const { healthUrl } = await startRelay(t);
  const res = await fetch(healthUrl, { method: 'HEAD' });
  assert.equal(res.status, 200);
  assert.equal(await res.text(), '');
});

// ---------------------------------------------------------------------------
// raw framing: handshake, ping/pong, fragmentation, chunking, concatenation
// ---------------------------------------------------------------------------

test('RFC 6455 handshake computes Sec-WebSocket-Accept and auto-replies to ping with pong', { timeout: 15000 }, async (t) => {
  const { port } = await startRelay(t);

  const raw = await RawWsClient.connect(port, '/ws/relay?room=HAND&role=tv');
  t.after(() => raw.destroy());

  assert.match(raw.handshake.statusLine, /^HTTP\/1\.1 101 /);
  assert.equal((raw.handshake.headers.upgrade || '').toLowerCase(), 'websocket');
  assert.match((raw.handshake.headers.connection || '').toLowerCase(), /upgrade/);

  const expectedAccept = createHash('sha1').update(raw.key + WS_GUID).digest('base64');
  assert.equal(raw.handshake.headers['sec-websocket-accept'], expectedAccept);

  const welcome = await raw.readFrame();
  assert.equal(welcome.opcode, 0x1);
  assert.deepEqual(JSON.parse(welcome.payload.toString('utf8')), {
    type: 'welcome',
    room: 'HAND',
    role: 'tv',
    peerConnected: false,
  });

  raw.sendFrame(0x9, Buffer.from('heartbeat'));
  const pong = await raw.readFrame();
  assert.equal(pong.opcode, 0xa);
  assert.equal(pong.payload.toString('utf8'), 'heartbeat');

  // A client pong must be accepted without disturbing the connection.
  raw.sendFrame(0xa, Buffer.from('keepalive'));
  raw.sendFrame(0x1, Buffer.from(JSON.stringify({ type: 'ping', t: 9 })));
  const reply = await raw.readFrame();
  assert.deepEqual(JSON.parse(reply.payload.toString('utf8')), { type: 'pong', t: 9 });
});

test('fragmented frames split across TCP chunks are reassembled', { timeout: 15000 }, async (t) => {
  const { connect, port } = await startRelay(t);

  const tv = await connect('room=FRAG&role=tv');
  await tv.next(); // welcome

  const raw = await RawWsClient.connect(port, '/ws/relay?room=FRAG&role=sensor');
  t.after(() => raw.destroy());
  await raw.readFrame(); // sensor welcome
  await tv.next(); // peer sensor connected

  const json = JSON.stringify({ type: 'motion', energy: 0.42, cx: 0.1, cy: 0.2, cover: 0.8 });
  const parts = [json.slice(0, 10), json.slice(10, 30), json.slice(30)];

  const firstFrame = encodeClientFrame(0x1, Buffer.from(parts[0]), { fin: false });
  raw.writeRaw(firstFrame.subarray(0, 3)); // header + 1 mask byte
  await sleep(10);
  raw.writeRaw(firstFrame.subarray(3, 7)); // rest of header/mask
  await sleep(10);
  raw.writeRaw(firstFrame.subarray(7)); // payload tail

  raw.sendFrame(0x0, Buffer.from(parts[1]), { fin: false });
  raw.sendFrame(0x0, Buffer.from(parts[2]), { fin: true });

  assert.deepEqual(await tv.next((m) => m.type === 'motion'), {
    type: 'motion',
    energy: 0.42,
    cx: 0.1,
    cy: 0.2,
    cover: 0.8,
  });
});

test('multiple complete frames concatenated in one TCP write are all relayed in order', { timeout: 15000 }, async (t) => {
  const { connect, port } = await startRelay(t);

  const tv = await connect('room=CNCR&role=tv');
  await tv.next();

  const raw = await RawWsClient.connect(port, '/ws/relay?room=CNCR&role=sensor');
  t.after(() => raw.destroy());
  await raw.readFrame();
  await tv.next();

  const frames = Buffer.concat([
    encodeClientFrame(0x1, Buffer.from(JSON.stringify({ type: 'audio', level: 0.11, low: 0.05 }))),
    encodeClientFrame(0x1, Buffer.from(JSON.stringify({ type: 'blow', level: 0.22 }))),
    encodeClientFrame(0x1, Buffer.from(JSON.stringify({ type: 'lights', on: false, brightness: 12 }))),
  ]);
  raw.writeRaw(frames);

  assert.deepEqual(await tv.next((m) => m.type === 'audio'), { type: 'audio', level: 0.11, low: 0.05 });
  assert.deepEqual(await tv.next((m) => m.type === 'blow'), { type: 'blow', level: 0.22 });
  assert.deepEqual(await tv.next((m) => m.type === 'lights'), { type: 'lights', on: false, brightness: 12 });
});

test('rate limit drops excess messages quietly and keeps the connection alive', { timeout: 15000 }, async (t) => {
  const { connect, port } = await startRelay(t);

  const tv = await connect('room=AAAA&role=tv');
  await tv.next();

  const raw = await RawWsClient.connect(port, '/ws/relay?room=AAAA&role=sensor');
  t.after(() => raw.destroy());
  await raw.readFrame();
  await tv.next();

  const frames = [];
  for (let i = 0; i < 300; i += 1) {
    frames.push(encodeClientFrame(0x1, Buffer.from(JSON.stringify({ type: 'blow', level: (i % 100) / 100 }))));
  }
  raw.writeRaw(Buffer.concat(frames));

  await sleep(400);
  const blows = tv.inbox.filter((m) => m.type === 'blow');

  assert.ok(blows.length > 0, 'some messages within the burst allowance must be relayed');
  assert.ok(blows.length < 300, 'excess messages must be dropped');
  assert.ok(blows.length <= 160, `rate limit should cap a burst near 80, got ${blows.length}`);

  // Quietly dropped means the socket stays usable afterwards.
  await sleep(120); // let the bucket refill a little
  raw.sendFrame(0x1, Buffer.from(JSON.stringify({ type: 'presence', present: true, people: 2 })));
  assert.deepEqual(await tv.next((m) => m.type === 'presence'), { type: 'presence', present: true, people: 2 });
});

test('unmasked frames and reserved bits are protocol errors (close 1002)', { timeout: 15000 }, async (t) => {
  const { port } = await startRelay(t);

  const unmasked = await RawWsClient.connect(port, '/ws/relay?room=WXYZ&role=tv');
  t.after(() => unmasked.destroy());
  await unmasked.readFrame(); // welcome
  unmasked.sendFrame(0x1, Buffer.from('{"type":"ping"}'), { mask: false });
  const unmaskedClose = await unmasked.readFrame();
  assert.equal(unmaskedClose.opcode, 0x8);
  assert.equal(unmaskedClose.payload.readUInt16BE(0), 1002);

  const rsv = await RawWsClient.connect(port, '/ws/relay?room=WXYZ&role=sensor');
  t.after(() => rsv.destroy());
  await rsv.readFrame(); // welcome
  const reservedFrame = encodeClientFrame(0x1, Buffer.from('{"type":"ping"}'));
  reservedFrame[0] |= 0x40; // RSV1
  rsv.writeRaw(reservedFrame);
  const rsvClose = await rsv.readFrame();
  assert.equal(rsvClose.opcode, 0x8);
  assert.equal(rsvClose.payload.readUInt16BE(0), 1002);
});

test('client close frame is echoed and the TCP socket closes', { timeout: 15000 }, async (t) => {
  const { port } = await startRelay(t);

  const raw = await RawWsClient.connect(port, '/ws/relay?room=WXYZ&role=tv');
  t.after(() => raw.destroy());
  await raw.readFrame(); // welcome

  const payload = Buffer.alloc(2 + 'bye'.length);
  payload.writeUInt16BE(1000, 0);
  payload.write('bye', 2);
  raw.sendFrame(0x8, payload);

  const reply = await raw.readFrame();
  assert.equal(reply.opcode, 0x8);
  assert.equal(reply.payload.readUInt16BE(0), 1000);
  assert.equal(reply.payload.subarray(2).toString('utf8'), 'bye');
  await waitFor(() => raw.closed, { label: 'socket close after close handshake' });
});

test('other upgrade paths are left untouched', { timeout: 15000 }, async (t) => {
  const { server, port } = await startRelay(t);

  // A second WebSocket endpoint on the same HTTP server, mounted at /other.
  const { attachWebSocketServer } = await import('../relay/ws-server.mjs');
  const other = attachWebSocketServer(server, {
    path: '/other',
    onConnection(ws) {
      ws.sendText('other-endpoint');
    },
  });
  t.after(() => other.close());

  const socket = net.connect({ host: '127.0.0.1', port });
  await once(socket, 'connect');
  t.after(() => socket.destroy());
  const key = randomBytes(16).toString('base64');
  socket.write(
    'GET /other HTTP/1.1\r\nHost: 127.0.0.1\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
      `Sec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\n\r\n`,
  );

  const chunks = [];
  socket.on('data', (chunk) => chunks.push(chunk));
  await waitFor(() => chunks.join('').includes('\r\n\r\n'), { label: 'other endpoint handshake' });

  const head = Buffer.concat(chunks).toString('latin1');
  assert.match(head, /^HTTP\/1\.1 101 /, 'the other upgrade handler must receive its own upgrade');
  assert.match(head, /other-endpoint/);
});

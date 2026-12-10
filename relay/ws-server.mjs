/**
 * ws-server.mjs — minimal, zero-dependency RFC 6455 WebSocket server helper.
 *
 * Scope: server side of the wire protocol only. No extensions, no subprotocols,
 * no permessage-deflate. Client -> server frames MUST be masked; server frames
 * are never masked. Binary data frames are refused outright (close 1003) because
 * the Microworlds relay privacy invariant is "no media blobs, ever".
 */

import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

const OPCODE = Object.freeze({
  CONT: 0x0,
  TEXT: 0x1,
  BINARY: 0x2,
  CLOSE: 0x8,
  PING: 0x9,
  PONG: 0xa,
});

export const READY_STATES = Object.freeze({
  CONNECTING: 0,
  OPEN: 1,
  CLOSING: 2,
  CLOSED: 3,
});

const OPEN = READY_STATES.OPEN;
const CLOSING = READY_STATES.CLOSING;
const CLOSED = READY_STATES.CLOSED;

const EMPTY = Buffer.alloc(0);
const utf8 = new TextDecoder('utf-8', { fatal: true });

function encodeFrame(opcode, payload, fin = true) {
  const length = payload.length;
  let header;
  if (length < 126) {
    header = Buffer.allocUnsafe(2);
    header[0] = (fin ? 0x80 : 0) | opcode;
    header[1] = length;
  } else if (length < 65536) {
    header = Buffer.allocUnsafe(4);
    header[0] = (fin ? 0x80 : 0) | opcode;
    header[1] = 126;
    header.writeUInt16BE(length, 2);
  } else {
    header = Buffer.allocUnsafe(10);
    header[0] = (fin ? 0x80 : 0) | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(length), 2);
  }
  return Buffer.concat([header, payload], header.length + length);
}

function buildClosePayload(code, reason) {
  if (code === undefined || code === null) return EMPTY;
  let reasonBuf = Buffer.from(String(reason ?? ''), 'utf8');
  if (reasonBuf.length > 123) reasonBuf = reasonBuf.subarray(0, 123);
  const payload = Buffer.allocUnsafe(2 + reasonBuf.length);
  payload.writeUInt16BE(code & 0xffff, 0);
  reasonBuf.copy(payload, 2);
  return payload;
}

/** RFC 6455 §7.4: codes a peer may legitimately put on the wire. */
function isValidCloseCode(code) {
  if (code >= 1000 && code <= 1003) return true;
  if (code >= 1007 && code <= 1014) return true;
  if (code >= 3000 && code <= 4999) return true;
  return false;
}

function acceptKeyFor(key) {
  return createHash('sha1').update(key + WS_GUID).digest('base64');
}

function writeHttpError(socket, status, text, extraHeaders = '') {
  if (socket.destroyed) return;
  const body = `${text}\n`;
  try {
    socket.end(
      `HTTP/1.1 ${status} ${text}\r\n` +
        'Connection: close\r\n' +
        'Content-Type: text/plain; charset=utf-8\r\n' +
        `Content-Length: ${Buffer.byteLength(body)}\r\n` +
        extraHeaders +
        '\r\n' +
        body,
    );
  } catch {
    socket.destroy();
    return;
  }
  const t = setTimeout(() => {
    try {
      socket.destroy();
    } catch {
      /* ignore */
    }
  }, 200);
  if (t.unref) t.unref();
}

export class WebSocketConnection extends EventEmitter {
  constructor(socket, maxPayloadBytes = 2048) {
    super();
    this.socket = socket;
    this.maxPayloadBytes = maxPayloadBytes;
    this.readyState = OPEN;
    this.remoteAddress = socket.remoteAddress;

    this._buf = EMPTY;
    this._frag = null;
    this._closeEmitted = false;
    this._closeSent = false;
    this._localClose = null;
    this._hardCloseTimer = null;

    socket.setNoDelay(true);
    socket.on('data', (chunk) => this._feed(chunk));
    socket.on('end', () => this._onSocketGone());
    socket.on('close', () => this._onSocketGone());
    socket.on('error', (err) => {
      this._emitSafe('error', err);
      this._onSocketGone();
    });
  }

  // ---------------------------------------------------------------- public API

  sendText(str) {
    if (this.readyState !== OPEN) return false;
    return this._sendFrame(OPCODE.TEXT, Buffer.from(String(str), 'utf8'));
  }

  sendJson(obj) {
    try {
      return this.sendText(JSON.stringify(obj));
    } catch {
      return false;
    }
  }

  ping(payload = EMPTY) {
    if (this.readyState !== OPEN) return false;
    let body;
    if (Buffer.isBuffer(payload)) body = payload.subarray(0, 125);
    else body = Buffer.from(String(payload ?? ''), 'utf8').subarray(0, 125);
    return this._sendFrame(OPCODE.PING, body);
  }

  close(code = 1000, reason = '') {
    if (this.readyState === CLOSED || this.readyState === CLOSING) return;
    this.readyState = CLOSING;
    this._closeSent = true;
    this._localClose = { code, reason: String(reason ?? '') };
    this._sendFrame(OPCODE.CLOSE, buildClosePayload(code, reason));
    // RFC 6455: after sending a Close frame, wait for the peer's Close.
    // Do not hang forever on a half-dead peer.
    this._scheduleHardClose(1000);
  }

  /** Forcibly drop the TCP connection without a close handshake. */
  terminate() {
    this.readyState = CLOSED;
    this._closeSent = true;
    this._clearHardClose();
    try {
      this.socket.destroy();
    } catch {
      /* ignore */
    }
    this._finalize(this._localClose?.code ?? 1006, this._localClose?.reason ?? '');
  }

  // -------------------------------------------------------------- frame input

  _feed(chunk) {
    if (this.readyState === CLOSED) return;
    if (!chunk || chunk.length === 0) return;
    this._buf = this._buf.length === 0 ? Buffer.from(chunk) : Buffer.concat([this._buf, chunk], this._buf.length + chunk.length);
    try {
      this._drain();
    } catch (err) {
      this._emitSafe('error', err);
      this._fail(1011, 'internal error');
    }
  }

  _drain() {
    while (this.readyState !== CLOSED && this._buf.length >= 2) {
      const b0 = this._buf[0];
      const b1 = this._buf[1];

      const fin = (b0 & 0x80) !== 0;
      const rsv = b0 & 0x70;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let length = b1 & 0x7f;
      let offset = 2;

      if (rsv !== 0) return void this._fail(1002, 'reserved bits set');
      if (!masked) return void this._fail(1002, 'client frames must be masked');

      if (length === 126) {
        if (this._buf.length < 4) return;
        length = this._buf.readUInt16BE(2);
        offset = 4;
      } else if (length === 127) {
        if (this._buf.length < 10) return;
        const big = this._buf.readBigUInt64BE(2);
        if (big > BigInt(this.maxPayloadBytes)) return void this._fail(1009, 'payload too large');
        length = Number(big);
        offset = 10;
      }

      const isControl = opcode >= 0x8;
      if (isControl) {
        if (!fin) return void this._fail(1002, 'fragmented control frame');
        if (length > 125) return void this._fail(1002, 'control frame too large');
        if (opcode !== OPCODE.CLOSE && opcode !== OPCODE.PING && opcode !== OPCODE.PONG) {
          return void this._fail(1002, 'unknown control opcode');
        }
      } else if (opcode === OPCODE.BINARY) {
        return void this._fail(1003, 'binary frames are not allowed');
      } else if (opcode !== OPCODE.TEXT && opcode !== OPCODE.CONT) {
        return void this._fail(1002, 'unknown data opcode');
      }

      const continuing = opcode === OPCODE.CONT && this._frag !== null;
      const projected = continuing ? this._frag.length + length : length;
      if (projected > this.maxPayloadBytes) return void this._fail(1009, 'payload too large');

      const frameEnd = offset + 4 + length;
      if (this._buf.length < frameEnd) return;

      const maskKey = this._buf.subarray(offset, offset + 4);
      const payload = Buffer.allocUnsafe(length);
      const start = offset + 4;
      for (let i = 0; i < length; i += 1) {
        payload[i] = this._buf[start + i] ^ maskKey[i & 3];
      }
      this._buf = this._buf.subarray(frameEnd);

      this._handleFrame(fin, opcode, payload);
    }
  }

  _handleFrame(fin, opcode, payload) {
    if (opcode === OPCODE.CLOSE) {
      this._handleClose(payload);
      return;
    }
    if (opcode === OPCODE.PING) {
      if (this.readyState !== CLOSED) this._sendFrame(OPCODE.PONG, payload);
      return;
    }
    if (opcode === OPCODE.PONG) {
      this._emitSafe('pong', payload);
      return;
    }

    // Data frames are only meaningful while the connection is open.
    if (this.readyState !== OPEN) return;

    if (opcode === OPCODE.CONT) {
      if (!this._frag) return void this._fail(1002, 'unexpected continuation frame');
      this._frag.chunks.push(payload);
      this._frag.length += payload.length;
      if (fin) {
        const message = Buffer.concat(this._frag.chunks, this._frag.length);
        this._frag = null;
        this._deliver(message);
      }
      return;
    }

    // OPCODE.TEXT (binary was rejected at header parse time)
    if (this._frag) return void this._fail(1002, 'new data frame during fragmentation');
    if (!fin) {
      this._frag = { chunks: [payload], length: payload.length };
      return;
    }
    this._deliver(payload);
  }

  _deliver(payload) {
    let text;
    try {
      text = utf8.decode(payload);
    } catch {
      return void this._fail(1007, 'invalid utf-8');
    }
    this._emitSafe('message', text, payload);
  }

  _handleClose(payload) {
    if (payload.length === 1) return void this._fail(1002, 'invalid close payload');
    let code = 1005;
    let reason = '';
    if (payload.length >= 2) {
      code = payload.readUInt16BE(0);
      if (!isValidCloseCode(code)) return void this._fail(1002, 'invalid close code');
      try {
        reason = utf8.decode(payload.subarray(2));
      } catch {
        return void this._fail(1007, 'invalid utf-8');
      }
    }
    if (!this._closeSent) {
      this._closeSent = true;
      this._sendFrame(OPCODE.CLOSE, payload.length >= 2 ? buildClosePayload(code, reason) : EMPTY);
    }
    const local = this._localClose;
    this.readyState = CLOSING;
    this._finalize(local?.code ?? code, local?.reason ?? reason);
  }

  _fail(code, reason) {
    if (this.readyState === CLOSED) return;
    if (this.readyState === OPEN) {
      this.readyState = CLOSING;
      this._closeSent = true;
      this._localClose = { code, reason: String(reason ?? '') };
      this._sendFrame(OPCODE.CLOSE, buildClosePayload(code, reason));
    }
    this._finalize(this._localClose?.code ?? code, this._localClose?.reason ?? String(reason ?? ''));
  }

  // ------------------------------------------------------------- frame output

  _sendFrame(opcode, payload) {
    if (this.readyState === CLOSED || this.socket.destroyed) return false;
    try {
      this.socket.write(encodeFrame(opcode, payload));
      return true;
    } catch (err) {
      this._emitSafe('error', err);
      return false;
    }
  }

  _scheduleHardClose(delayMs) {
    if (this._hardCloseTimer) return;
    this._hardCloseTimer = setTimeout(() => {
      this._hardCloseTimer = null;
      try {
        this.socket.end();
      } catch {
        /* ignore */
      }
      const t = setTimeout(() => {
        try {
          this.socket.destroy();
        } catch {
          /* ignore */
        }
      }, 100);
      if (t.unref) t.unref();
    }, delayMs);
    if (this._hardCloseTimer.unref) this._hardCloseTimer.unref();
  }

  _clearHardClose() {
    if (this._hardCloseTimer) {
      clearTimeout(this._hardCloseTimer);
      this._hardCloseTimer = null;
    }
  }

  _onSocketGone() {
    this._clearHardClose();
    if (this._closeEmitted) {
      try {
        this.socket.destroy();
      } catch {
        /* ignore */
      }
      return;
    }
    const local = this._localClose;
    this._finalize(local?.code ?? 1006, local?.reason ?? '');
  }

  _finalize(code, reason) {
    if (this._closeEmitted) return;
    this._closeEmitted = true;
    this.readyState = CLOSED;
    this._frag = null;
    this._buf = EMPTY;
    this._clearHardClose();
    try {
      this.socket.end();
    } catch {
      /* ignore */
    }
    const t = setTimeout(() => {
      try {
        this.socket.destroy();
      } catch {
        /* ignore */
      }
    }, 100);
    if (t.unref) t.unref();
    this._emitSafe('close', code, reason);
  }

  _emitSafe(event, ...args) {
    if (event === 'error' && this.listenerCount('error') === 0) return;
    this.emit(event, ...args);
  }
}

/**
 * Attaches a WebSocket endpoint to an existing http.Server.
 *
 * @param {import('node:http').Server} httpServer
 * @param {{ path?: string, maxPayloadBytes?: number, onConnection?: (ws: WebSocketConnection, req: import('node:http').IncomingMessage) => void }} options
 * @returns {{ connections: Set<WebSocketConnection>, close: () => void }}
 */
export function attachWebSocketServer(httpServer, options = {}) {
  if (!httpServer || typeof httpServer.on !== 'function') {
    throw new TypeError('attachWebSocketServer(httpServer): an http.Server is required');
  }

  const path = typeof options.path === 'string' && options.path.length > 0 ? options.path : '/ws';
  const maxPayloadBytes = Number.isFinite(options.maxPayloadBytes) && options.maxPayloadBytes > 0 ? Math.floor(options.maxPayloadBytes) : 2048;
  const onConnection = typeof options.onConnection === 'function' ? options.onConnection : () => {};
  const connections = new Set();

  function handleUpgrade(req, socket, head) {
    let url;
    try {
      url = new URL(req.url || '/', 'http://localhost');
    } catch {
      return;
    }
    if (url.pathname !== path) return; // not ours: leave the upgrade alone

    socket.on('error', () => {}); // never let a post-upgrade error become uncaught

    const key = req.headers['sec-websocket-key'];
    const version = String(req.headers['sec-websocket-version'] || '');
    const upgrade = String(req.headers.upgrade || '').toLowerCase();
    const connectionHeader = String(req.headers.connection || '').toLowerCase();
    const connectionTokens = connectionHeader.split(',').map((t) => t.trim());

    if (upgrade !== 'websocket' || !connectionTokens.includes('upgrade')) {
      writeHttpError(socket, 400, 'Bad Request');
      return;
    }
    if (typeof key !== 'string' || key.length === 0 || Buffer.from(key, 'base64').length !== 16) {
      writeHttpError(socket, 400, 'Bad Request');
      return;
    }
    if (version !== '13') {
      writeHttpError(socket, 426, 'Upgrade Required', 'Sec-WebSocket-Version: 13\r\n');
      return;
    }

    const accept = acceptKeyFor(key);
    try {
      socket.write(
        'HTTP/1.1 101 Switching Protocols\r\n' +
          'Upgrade: websocket\r\n' +
          'Connection: Upgrade\r\n' +
          `Sec-WebSocket-Accept: ${accept}\r\n` +
          '\r\n',
      );
    } catch {
      socket.destroy();
      return;
    }

    const ws = new WebSocketConnection(socket, maxPayloadBytes);
    connections.add(ws);
    ws.on('close', () => connections.delete(ws));

    try {
      onConnection(ws, req);
    } catch {
      ws.close(1011, 'internal error');
    }

    if (head && head.length > 0) ws._feed(head);
  }

  // Prepended: when mounted next to a dev server (e.g. Vite on :5173) this
  // endpoint must claim its own path before any catch-all upgrade handler.
  httpServer.prependListener('upgrade', handleUpgrade);

  return {
    connections,
    close() {
      httpServer.off('upgrade', handleUpgrade);
      for (const ws of connections) {
        try {
          ws.terminate();
        } catch {
          /* ignore */
        }
      }
      connections.clear();
    },
  };
}

export { OPCODE as WS_OPCODES };

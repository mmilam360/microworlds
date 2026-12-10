// Auto-reconnecting WebSocket client for Microworlds TV <-> iPhone sensor relay.
// Transmits ONLY tiny numeric/event sensor telemetry (never images, video, or audio).

const ROOM_RE = /^[A-HJ-NP-Z2-9]{4}$/;

export function normalizeRoomCode(raw) {
  const s = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
  return ROOM_RE.test(s) ? s : null;
}

export function relayWsUrl({ room, role, origin = typeof location !== 'undefined' ? location.origin : 'http://127.0.0.1:5173', path = '/ws/relay' } = {}) {
  const u = new URL(path, origin);
  u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
  u.searchParams.set('room', room);
  u.searchParams.set('role', role);
  return u.toString();
}

export class RelayClient {
  constructor({ room, role, url = null, onMessage = null, onState = null } = {}) {
    this.room = normalizeRoomCode(room);
    this.role = role === 'sensor' ? 'sensor' : 'tv';
    this.url = url || (this.room ? relayWsUrl({ room: this.room, role: this.role }) : null);
    this.onMessage = onMessage;
    this.onState = onState;
    this.ws = null;
    this.closed = false;
    this.connected = false;
    this.peerConnected = false;
    this.latencyMs = null;
    this._retryMs = 600;
    this._retryTimer = null;
    this._pingTimer = null;
    this._lastPingAt = 0;
  }

  _emitState() {
    this.onState?.({
      connected: this.connected,
      peerConnected: this.peerConnected,
      room: this.room,
      role: this.role,
      latencyMs: this.latencyMs,
    });
  }

  start() {
    if (!this.url || this.closed || typeof WebSocket === 'undefined') return this;
    this._connect();
    return this;
  }

  _connect() {
    if (this.closed) return;
    clearTimeout(this._retryTimer);
    try {
      const ws = new WebSocket(this.url);
      this.ws = ws;
      ws.addEventListener('open', () => {
        if (this.ws !== ws) return;
        this.connected = true;
        this._retryMs = 600;
        this._emitState();
        this._startPing();
      });
      ws.addEventListener('message', (ev) => {
        if (this.ws !== ws) return;
        let msg;
        try { msg = JSON.parse(String(ev.data)); } catch { return; }
        if (!msg || typeof msg !== 'object') return;
        if (msg.type === 'welcome') {
          this.peerConnected = !!msg.peerConnected;
          this._emitState();
          return;
        }
        if (msg.type === 'peer') {
          this.peerConnected = !!msg.connected;
          this._emitState();
          return;
        }
        if (msg.type === 'pong') {
          if (this._lastPingAt > 0) {
            this.latencyMs = Math.max(1, Math.round(performance.now() - this._lastPingAt));
            this._emitState();
          }
          return;
        }
        this.onMessage?.(msg);
      });
      ws.addEventListener('close', (ev) => {
        if (this.ws !== ws) return;
        this.ws = null;
        this.connected = false;
        this.peerConnected = false;
        this._stopPing();
        this._emitState();
        // 4000 = invalid room, 4001 = replaced by newer session with same role
        if (ev.code === 4000 || ev.code === 4001) return;
        if (!this.closed) this._scheduleReconnect();
      });
      ws.addEventListener('error', () => {
        try { ws.close(); } catch {}
      });
    } catch {
      this._scheduleReconnect();
    }
  }

  _startPing() {
    this._stopPing();
    this._pingTimer = setInterval(() => {
      if (!this.connected || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
      this._lastPingAt = performance.now();
      this.send({ type: 'ping', t: Date.now() });
    }, 15000);
  }

  _stopPing() {
    if (this._pingTimer) { clearInterval(this._pingTimer); this._pingTimer = null; }
  }

  _scheduleReconnect() {
    if (this.closed) return;
    clearTimeout(this._retryTimer);
    const delay = this._retryMs;
    this._retryMs = Math.min(8000, Math.round(this._retryMs * 1.6));
    this._retryTimer = setTimeout(() => this._connect(), delay);
  }

  send(obj) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    try {
      this.ws.send(JSON.stringify(obj));
      return true;
    } catch {
      return false;
    }
  }

  stop() {
    this.closed = true;
    clearTimeout(this._retryTimer);
    this._stopPing();
    if (this.ws) { try { this.ws.close(1000, 'bye'); } catch {} this.ws = null; }
    this.connected = false;
    this.peerConnected = false;
  }
}

// Fire TV / Living-room launcher (/tv).
// Generates a local SVG QR code (zero external CDN), pairs over /ws/relay, and hands off automatically
// into the pure zero-DOM-overlay full-bleed diorama (/?room=XXXX&tv=1) the moment the iPhone connects.
import { qrToSvg } from './qr.js';
import { RelayClient, normalizeRoomCode } from '../src/relay-client.js';

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const ROOM_KEY = 'mw-tv-room';
const SOUND_KEY = 'mw-sound';

const qrBox = document.getElementById('qrBox');
const roomCodeEl = document.getElementById('roomCode');
const statusDot = document.getElementById('statusDot');
const statusText = document.getElementById('statusText');
const pairUrlEl = document.getElementById('pairUrl');
const launchBtn = document.getElementById('launchBtn');
const soundBtn = document.getElementById('soundBtn');
const newCodeBtn = document.getElementById('newCodeBtn');

function makeCode() {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < 4; i++) out += ALPHABET[bytes[i] % ALPHABET.length];
  return out;
}

const params = new URLSearchParams(location.search);
let room = normalizeRoomCode(params.get('room'));
if (!room) {
  try { room = normalizeRoomCode(localStorage.getItem(ROOM_KEY)); } catch { room = null; }
}
if (!room) room = makeCode();

let soundOn = params.get('sound') === '1' || (() => { try { return localStorage.getItem(SOUND_KEY) === '1'; } catch { return false; } })();
let relay = null;
let handoffDone = false;

function updateSoundButton() {
  soundBtn.textContent = soundOn ? 'TV sound: On' : 'TV sound: Off';
  soundBtn.setAttribute('aria-pressed', String(soundOn));
  soundBtn.classList.toggle('active', soundOn);
}

function dioramaUrl(withRoom = true) {
  const u = new URL('/', location.origin);
  if (withRoom && room) u.searchParams.set('room', room);
  else u.searchParams.set('sensors', '0');
  u.searchParams.set('tv', '1');
  if (soundOn) u.searchParams.set('sound', '1');
  return u.toString();
}

function launchNow() {
  if (handoffDone) return;
  handoffDone = true;
  try { localStorage.setItem(ROOM_KEY, room); } catch {}
  try { localStorage.setItem(SOUND_KEY, soundOn ? '1' : '0'); } catch {}
  relay?.stop();
  location.href = dioramaUrl(true);
}

function setStatus(kind, text) {
  statusDot.className = 'dot ' + kind;
  statusText.textContent = text;
}

function mountRoom(nextCode) {
  room = nextCode;
  try { localStorage.setItem(ROOM_KEY, room); } catch {}
  roomCodeEl.textContent = room;
  const sensorUrl = `${location.origin}/sensor?room=${room}`;
  pairUrlEl.textContent = sensorUrl.replace(/^https?:\/\//, '');
  qrBox.innerHTML = qrToSvg(sensorUrl, { size: 300, margin: 3, fg: '#0c101b', bg: '#ffffff' });

  relay?.stop();
  setStatus('wait', 'Connecting to relay...');
  relay = new RelayClient({
    room,
    role: 'tv',
    onState: (st) => {
      if (handoffDone) return;
      if (st.peerConnected) {
        setStatus('ok', 'iPhone paired. Opening town...');
        setTimeout(() => launchNow(), 350);
      } else if (st.connected) {
        setStatus('wait', 'Waiting for iPhone...');
      } else {
        setStatus('err', 'Reconnecting to relay...');
      }
    },
    onMessage: (msg) => {
      if (msg?.type === 'tvCmd' && msg.cmd === 'sound') {
        soundOn = !!msg.value;
        updateSoundButton();
      }
    },
  });
  relay.start();
}

launchBtn.addEventListener('click', launchNow);
soundBtn.addEventListener('click', () => {
  soundOn = !soundOn;
  try { localStorage.setItem(SOUND_KEY, soundOn ? '1' : '0'); } catch {}
  updateSoundButton();
});
newCodeBtn.addEventListener('click', () => mountRoom(makeCode()));

// Fire TV remote D-pad navigation support
const focusables = [launchBtn, soundBtn, newCodeBtn];
launchBtn.focus();
addEventListener('keydown', (e) => {
  const idx = focusables.indexOf(document.activeElement);
  if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
    e.preventDefault();
    focusables[(idx + 1) % focusables.length].focus();
  } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
    e.preventDefault();
    focusables[(idx - 1 + focusables.length) % focusables.length].focus();
  }
});

updateSoundButton();
mountRoom(room);
window.__mwTv = { get room() { return room; }, get relay() { return relay; }, launchNow };

// Developer-only controls, built ONLY when the page is opened with ?dev=1. The product has no UI at all.
// Used by the QA harnesses (they drive time / weather / the "environment" from here) and for tuning sensors.
const PANEL_HTML = `
<aside id="panel" aria-label="Microworlds developer controls">
  <div class="phead"><h1>Microworlds (dev)</h1><button id="panelHide" class="ghost" title="Hide panel (H)">Hide</button></div>
  <section>
    <h2>World</h2>
    <div class="row"><span class="lab">Time</span><div class="seg" id="timeSeg"><button data-v="auto">Auto</button><button data-v="day">Day</button><button data-v="dusk">Dusk</button><button data-v="night">Night</button></div></div>
    <div class="row"><span class="lab">Weather</span><div class="seg wrap" id="wxSeg"><button data-v="live">Live</button><button data-v="clear">Clear</button><button data-v="rain">Rain</button><button data-v="storm">Storm</button><button data-v="snow">Snow</button><button data-v="fog">Fog</button></div></div>
    <p id="liveInfo" class="muted">Live weather off.</p>
  </section>
  <section>
    <h2>Rain &amp; Lightning (dev)</h2>
    <div class="row"><span class="lab">Regime</span><div class="seg wrap" id="rainSeg"><button data-v="">Auto</button><button data-v="drizzle">Drizzle</button><button data-v="steady">Steady</button><button data-v="downpour">Downpour</button><button data-v="squall">Squall</button><button data-v="lull">Lull</button><button data-v="clearing">Clearing</button></div></div>
    <div class="grid2">
      <button data-act="strikeSheet">Sheet flash</button>
      <button data-act="strikeMid">Mid bolt</button>
      <button data-act="strikeNear">Near strike</button>
      <button data-act="dryStreet">Dry street</button>
    </div>
    <label class="slide">Wetness<input id="rngWet" type="range" min="0" max="100" value="0"></label>
  </section>
  <section>
    <h2>Simulate the room</h2>
    <div class="grid2">
      <button data-act="gustL">Gust from the left <kbd>A</kbd></button>
      <button data-act="gustR">Gust from the right <kbd>D</kbd></button>
      <button data-act="startle">Loud noise <kbd>X</kbd></button>
      <button data-act="quake">Heavy thump <kbd>E</kbd></button>
      <button data-act="lights">Lights off/on <kbd>L</kbd></button>
      <button data-act="visitor">Someone walks up <kbd>W</kbd></button>
      <button data-act="event">Something happens <kbd>V</kbd></button>
    </div>
  </section>
  <section>
    <h2>Sensors (local only)</h2>
    <div class="grid2"><button id="btnCam">Enable camera</button><button id="btnMic">Enable microphone</button></div>
    <canvas id="camPreview" width="320" height="240"></canvas>
    <dl class="stat">
      <dt>Presence</dt><dd id="sPresence">-</dd><dt>People</dt><dd id="sPeople">-</dd><dt>Vision AI</dt><dd id="sVision">off</dd>
      <dt>Lights</dt><dd id="sLights">-</dd><dt>Motion</dt><dd><span class="bar"><i id="barMotion"></i></span></dd>
      <dt>Sound</dt><dd><span class="bar"><i id="barSound"></i></span> <span id="sSound" class="muted"></span></dd>
      <dt>Blow</dt><dd><span class="bar"><i id="barBlow"></i></span></dd>
      <dt>Audience</dt><dd><div class="seg" id="audSeg"><button data-v="auto">Auto</button><button data-v="kid">Kid</button><button data-v="adult">Adult</button></div></dd>
    </dl>
    <label class="slide">Motion sensitivity<input id="rngMotion" type="range" min="8" max="50" value="22"></label>
    <label class="slide">Blow sensitivity<input id="rngBlow" type="range" min="50" max="200" value="100"></label>
  </section>
  <section><h2>Event log</h2><ol id="log"></ol></section>
</aside>`;

export function mountDevPanel(ctx) {
  const { world, sensors, setWeatherMode, enableCamera, enableMic } = ctx;
  const $ = (s) => document.querySelector(s);
  document.body.classList.add('dev'); document.body.classList.remove('nopanel');
  document.body.insertAdjacentHTML('beforeend', PANEL_HTML);
  const logEl = $('#log');
  const setSeg = (sel, v) => document.querySelectorAll(`${sel} button`).forEach((b) => b.classList.toggle('on', b.dataset.v === v));
  const info = (t) => { $('#liveInfo').textContent = t; };
  document.querySelectorAll('#timeSeg button').forEach((b) => b.addEventListener('click', () => { world.setTimeMode(b.dataset.v); setSeg('#timeSeg', b.dataset.v); ctx.log('Time', b.textContent); }));
  document.querySelectorAll('#wxSeg button').forEach((b) => b.addEventListener('click', () => { setWeatherMode(b.dataset.v); setSeg('#wxSeg', b.dataset.v); ctx.log('Weather', b.textContent); }));
  document.querySelectorAll('#rainSeg button').forEach((b) => b.addEventListener('click', () => { const v = b.dataset.v; world.setRainRegime?.(v || null, { lock: !!v }); setSeg('#rainSeg', v); ctx.log('Rain regime', v || 'auto'); }));
  document.querySelectorAll('#audSeg button').forEach((b) => b.addEventListener('click', () => { sensors.setAudienceMode(b.dataset.v); setSeg('#audSeg', b.dataset.v); world.setViewer({ audience: sensors.state.audience }); }));
  const actions = {
    quake: () => world.quake(1), gustL: () => world.gust(1, -1), gustR: () => world.gust(1, 1), gust: () => world.gust(1),
    visitor: () => { world.setViewer({ present: true }); world.waveAtViewer(); }, wave: () => actions.visitor(),
    startle: () => world.noise(0.8), cheer: () => world.cheer(),
    event: () => { const e = world.director.pickEvent({ night: world.env.night, daylight: 1 - world.env.night, precip: world.env.precipKind, overcast: world.env.overcast, lively: 0 }); if (e) world.director.trigger(e.id); },
    lights: () => { world.setRoomDark(!world.time.roomDark); ctx.log('Lights', world.time.roomDark ? 'off' : 'on'); },
    strikeSheet: () => world.triggerLightning?.('sheet'),
    strikeMid: () => world.triggerLightning?.('mid'),
    strikeNear: () => world.triggerLightning?.('near'),
    dryStreet: () => { world.setWetness?.(0); $('#rngWet').value = '0'; },
  };
  document.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => actions[b.dataset.act]()));
  const KEYS = { e: 'quake', g: 'gust', a: 'gustL', d: 'gustR', w: 'visitor', x: 'startle', v: 'event', l: 'lights' };
  addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (KEYS[k]) actions[KEYS[k]](); else if (k === 'h') document.body.classList.toggle('nopanel');
    else if (k === 'r') setWeatherMode('rain'); else if (k === 's') setWeatherMode('snow'); else if (k === 't') setWeatherMode('storm'); else if (k === 'o') setWeatherMode('fog');
    else if (k === 'n') { const m = world.time.mode === 'night' ? 'auto' : 'night'; world.setTimeMode(m); setSeg('#timeSeg', m); }
  });
  $('#panelHide').addEventListener('click', () => document.body.classList.add('nopanel'));
  $('#btnCam').addEventListener('click', async () => { await enableCamera(); });
  $('#btnMic').addEventListener('click', async () => { await enableMic(); });
  $('#rngMotion').addEventListener('input', (e) => { sensors.settings.motionThreshold = 58 - Number(e.target.value); sensors.applySettings(); });
  $('#rngBlow').addEventListener('input', (e) => { sensors.settings.blowSens = Number(e.target.value) / 100; sensors.applySettings(); });
  $('#rngWet').addEventListener('input', (e) => { world.setWetness?.(Number(e.target.value) / 100); });
  setSeg('#timeSeg', 'auto'); setSeg('#wxSeg', 'clear'); setSeg('#rainSeg', ''); setSeg('#audSeg', 'auto');

  const prev = $('#camPreview'), pctx = prev.getContext('2d');
  const drawPreview = () => {
    const s = sensors.state, v = sensors.video;
    pctx.fillStyle = '#0d0f13'; pctx.fillRect(0, 0, prev.width, prev.height);
    if (!s.camera || !v || v.readyState < 2) { pctx.fillStyle = '#566'; pctx.font = '13px system-ui'; pctx.fillText('Camera off', 12, 22); return; }
    pctx.save(); pctx.translate(prev.width, 0); pctx.scale(-1, 1); pctx.drawImage(v, 0, 0, prev.width, prev.height); pctx.restore();
    pctx.strokeStyle = '#e0644f'; pctx.lineWidth = 2;
    for (const f of s.faceBoxes) pctx.strokeRect((f.cx - f.w / 2) * prev.width, (f.cy - f.h / 2) * prev.height, f.w * prev.width, f.h * prev.height);
    if (s.motion.energy > 0) { pctx.fillStyle = 'rgba(255,255,255,.85)'; pctx.beginPath(); pctx.arc(s.motion.cx * prev.width, s.motion.cy * prev.height, 6, 0, 7); pctx.fill(); }
  };
  let statT = 0;
  return {
    info, setSeg,
    log(msg, detail = '') { const li = document.createElement('li'); li.innerHTML = `<b>${msg}</b> ${detail}`; logEl.prepend(li); while (logEl.children.length > 12) logEl.lastChild.remove(); },
    tick(now) {
      if (now - statT < 120) return; statT = now;
      const s = sensors.state;
      $('#sPresence').textContent = s.camera ? (s.presence ? 'Someone is here' : 'Nobody') : '-';
      $('#sPeople').textContent = s.camera ? (sensors.faceDetector ? String(s.people) : (s.presence ? '1+ (motion only)' : '0')) : '-';
      $('#sVision').textContent = s.vision === 'unavailable' ? `unavailable: ${(s.visionError || '').slice(0, 60)}` : s.vision;
      $('#sLights').textContent = s.camera ? `${s.lightsOn ? 'On' : 'Off'} (${Math.round(s.brightness)})` : '-';
      $('#barMotion').style.width = `${Math.min(100, s.motion.energy * 500)}%`;
      $('#barSound').style.width = `${Math.min(100, ctx.ambient.level * 100)}%`;
      $('#sSound').textContent = s.mic ? `${ctx.audioContextState()} ${(20 * Math.log10(Math.max(s.level || 0, 1e-5))).toFixed(0)} dBFS` : 'mic off';
      $('#barBlow').style.width = `${Math.min(100, Math.max(s.blow, 0) * 100)}%`;
      drawPreview();
    },
  };
}

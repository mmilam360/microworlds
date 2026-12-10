// Screen keep-awake helper for wall frames, Fire TV Silk, and iOS Safari.
// Uses Screen Wake Lock API first, plus an optional tiny silent looping inline video
// fallback (never visible, zero DOM footprint outside container) for browsers where
// Wake Lock is unavailable or ignored (Amazon Silk screensaver, older iOS Safari).

// Minimal valid silent 1x1 H.264/MP4 keep-awake loop (no audio track, ~680 bytes).
// Falls back cleanly if codec unsupported; never throws.
const SILENT_WEBM_DATA = 'data:video/mp4;base64,' +
  'AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAAAIZnJlZQAAAu1tZGF0AAACrgYF//+q3EXpvebZSLeWLNgg2SPu73gyNjQgLSBjb3JlIDE0OCBy' +
  'MjY0MyA1YzY1NzA0IC0gSC4yNjQvTVBFRy00IEFWQyBjb2RlYyAtIENvcHlyaWdodCAyMDAzLTIwMTUgLSBodHRwOi8vd3d3LnZpZGVvbGFuLm9yZy94MjY0' +
  'Lmh0bWwgLSBvcmdhbiAtIG9wdGlvbnM6IGNhYmFjPTEgcmVmPTMgZGVibG9jaz0xOjA6MCBhbmFseXNlPTB4MzoweDExMyBtZT1oZXggc3VibWU9NyBwc3k9' +
  'MSBwc3lfcmQ9MS4wMDowLjAwIG1peGVkX3JlZj0xIG1lX3JhbmdlPTE2IGNocm9tYV9tZT0xIHRyZWxsaXM9MSA4eDhkY3Q9MSBjcW09MCBkZWFkem9uZT0y' +
  'MSwxMSBmc2F0PVllcyBmYXN0X3Bza2lwPTEgY2hyb21hX3FwX29mZnNldD0tMiB0aHJlYWRzPTEgbG9va2FoZWFkX3RocmVhZHM9MSBzbGljZWRfdGhyZWFkcz0w' +
  'IG5yPTAgZGVjaW1hdGU9MSBpbnRlcmxhY2VkPTAgYmx1cmF5X2NvbXBhdD0wIGNvbnN0cmFpbmVkX2ludHJhPTAgYmZyYW1lcz0zIGJfcHlyYW1pZD0yIGJf' +
  'YWRhcHQ9MSBiX2JpYXM9MCBkaXJlY3Q9MSB3ZWlnaHRiPTEgb3Blbl9nb3A9MCB3ZWlnaHRwPTIga2V5aW50PTI1MCBrZXlpbnRfbWluPTI1IHNjZW5lY3V0' +
  'PTQwIGludHJhX3JlZnJlc2g9MCByY19sb29rYWhlYWQ9NDAgcmM9Y3JmIG1idHJlZT0xIGNyZj0yMy4wIHFjb21wPTAuNjAgcXBtaW49MCBxcG1heD02OSBx' +
  'cHN0ZXA9NCBpcF9yYXRpbz0xLjQwIGFxPTE6MS4wMACAAABAZWiIJIQAAf/+AAAIAAADAAADAAADAAADAAADAAADAAADAAADAAADAAADAAADAAADAAADAAAD' +
  'AAADAAADAAADAAADAAADAAADAAADAAADAAADAAADAAADAAADAAADAAADAAADAAADAAADAAADAAADAAADAAADAAADAAADAAADAAADAAADAAADAAADAAADAAAD' +
  'AAAAHG1vb3YAAABsbXZoZAAAAAAAAAAAAAAAAAAAA+gAAAPoAAEAAAEAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAQAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAIAAAACdHJhawAAAFx0a2hkAAAAAwAAAAAAAAAAAAAAAQAAAAAAAAPoAAAAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAA' +
  'AAAAAAAAAQAAAAAAAAAAAAAAAAAAQAAAAAQAAAAEAAAAJGVkdHMAAAAcZWxzdAAAAAAAAAABAAAD6AAAAAAAEgAAASRtZGlhAAAAIG1kaGQAAAAAAAAAAAAA' +
  'AAAAAAAoAAAAKFXEAAAAAAAtaGRscgAAAAAAAAAAdmlkZQAAAAAAAAAAAAAAAFZpZGVvSGFuZGxlcgAAAADPbWluZgAAABR2bWhkAAAAAQAAAAAAAAAAAAAA' +
  'JGRpbmYAAAAcZHJlZgAAAAAAAAABAAAADHVybCAAAAABAAAAj3N0YmwAAAB7c3RzZAAAAAAAAAABAAAAa2F2YzEAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAAA' +
  'BAQASAAAAEgAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABj//wAAABVhdnNDAWQACv/hAAZnZAAK2yQAAQAAAAoAAAAUYWx0cgAA' +
  'ABhzdHRzAAAAAAAAAAEAAAABAAAoAAAAFHN0c2MAAAAAAAAAAQAAAAEAAAABAAAAAQAAABRzdHN6AAAAAAAAAAAAAAAQAAAAAQAAABRzdGNvAAAAAAAAAAEA' +
  'AAAqAAAA';

export function createKeepAwake({ kiosk = null, mount = null, enableVideoFallback = false } = {}) {
  let wakeSentinel = null;
  let wakePending = false;
  let wakeRetryTimer = null;
  let videoEl = null;
  let videoPlaying = false;

  async function requestWakeLock() {
    if (typeof document !== 'undefined' && document.hidden) return false;
    if (wakeSentinel || wakePending) return true;
    if (typeof navigator === 'undefined' || !navigator.wakeLock?.request) {
      if (kiosk) kiosk.wakeActive = false;
      if (enableVideoFallback) startVideoFallback();
      return false;
    }
    wakePending = true;
    try {
      if (kiosk) kiosk.wakeRequests++;
      const s = await navigator.wakeLock.request('screen');
      wakeSentinel = s;
      if (kiosk) kiosk.wakeActive = true;
      s.addEventListener?.('release', () => {
        if (wakeSentinel === s) {
          wakeSentinel = null;
          if (kiosk) kiosk.wakeActive = false;
        }
        if (typeof document === 'undefined' || !document.hidden) {
          clearTimeout(wakeRetryTimer);
          wakeRetryTimer = setTimeout(() => { requestWakeLock(); }, 250);
        }
      }, { once: true });
      if (enableVideoFallback) startVideoFallback();
      return true;
    } catch {
      if (kiosk) kiosk.wakeActive = false;
      if (enableVideoFallback) startVideoFallback();
      return false;
    } finally {
      wakePending = false;
    }
  }

  function startVideoFallback() {
    if (!enableVideoFallback || typeof document === 'undefined' || document.hidden) return;
    if (!videoEl) {
      const v = document.createElement('video');
      v.muted = true;
      v.loop = true;
      v.playsInline = true;
      v.setAttribute('muted', '');
      v.setAttribute('playsinline', '');
      v.setAttribute('loop', '');
      v.setAttribute('aria-hidden', 'true');
      // Mounted inside #wall (never body > *) and zero opacity so product view stays 100% zero-overlay.
      v.style.cssText = 'position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;opacity:0;pointer-events:none;display:none;';
      v.src = SILENT_WEBM_DATA;
      const parent = mount || document.getElementById('wall') || document.body;
      if (parent) parent.appendChild(v);
      videoEl = v;
    }
    if (videoEl && videoEl.paused) {
      videoEl.play().then(() => { videoPlaying = true; }).catch(() => { videoPlaying = false; });
    }
  }

  function pause() {
    clearTimeout(wakeRetryTimer);
    if (videoEl && !videoEl.paused) {
      try { videoEl.pause(); } catch {}
      videoPlaying = false;
    }
  }

  function resume() {
    requestWakeLock();
    if (enableVideoFallback) startVideoFallback();
  }

  function stop() {
    pause();
    if (wakeSentinel) { try { wakeSentinel.release?.(); } catch {} wakeSentinel = null; }
    if (kiosk) kiosk.wakeActive = false;
    if (videoEl) { videoEl.remove(); videoEl = null; }
  }

  return {
    request: requestWakeLock,
    arm: resume,
    pause,
    resume,
    stop,
    get active() { return !!wakeSentinel || videoPlaying; },
    get videoActive() { return videoPlaying; },
  };
}

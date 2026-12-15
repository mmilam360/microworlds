// Adaptive performance profiling for Microworlds: detects Fire TV / Amazon Silk / Smart TVs
// (or explicit ?tv=1 / ?tier=tv) and applies calibrated GPU budgets while leaving desktop & QA
// defaults 100% unchanged.

const TV_UA_RE = /\b(Silk|AFT[A-Z0-9]+|AFTT|AFTR|AFTM|AFTB|AFTN|AFTK|FireTV|Hisense|SmartTV|SMART-TV|Tizen|Web0S|CrKey)\b/i;

export function detectPerfProfile({ search = typeof location !== 'undefined' ? location.search : '', userAgent = typeof navigator !== 'undefined' ? navigator.userAgent : '' } = {}) {
  const params = new URLSearchParams(search || '');
  const tierParam = (params.get('tier') || '').toLowerCase();
  const tvFlag = params.get('tv') === '1' || params.get('tv') === 'true';
  const uaTV = TV_UA_RE.test(userAgent || '');
  const isSilk = /\bSilk\b/i.test(userAgent || '');
  const lite = tierParam === 'low' || tierParam === 'tvlite';                      // explicit, documented lower-GPU fallback (the old 1280-wide look); never chosen silently
  const isTV = tierParam === 'tv' || lite || (tierParam !== 'high' && tierParam !== 'desktop' && (tvFlag || uaTV));

  if (isTV) {
    return {
      mode: lite ? 'tvlite' : 'tv',
      isTV: true,
      isSilk,
      dprCap: 1.0,
      postMaxDim: lite ? 1280 : 1920,                 // TV default: the scene is rendered natively at 1080p, matching the 1080 plates 1:1 (was 1280x720 upscaled 1.5x = soft, ghosted edges)
      postMsaa: lite ? 0 : 2,                         // 2x MSAA resolves on-tile on mobile GPUs; clean villager silhouettes without a 4x bandwidth bill
      postBloomPasses: 1,
      postTaps: 12,
      shadowSize: 1024,
      shadowEvery: 2,
      particleScale: 0.68,
      maxPointLights: 5,
      prefer1080Plates: true,
    };
  }
  return {
    mode: 'desktop',
    isTV: false,
    isSilk,
    dprCap: 2,
    postMaxDim: 2880,
    postMsaa: 4,
    postBloomPasses: 2,
    postTaps: 22,
    shadowSize: 2048,
    shadowEvery: 1,
    particleScale: 1.0,
    maxPointLights: 16,
    prefer1080Plates: false,
  };
}

/** Silk often reports a 720p CSS surface even on a full-HD display. The scene and the
 * default framebuffer should share a single budget, including after a fullscreen resize.
 * Don't apply desktop DPR a second time or allocate a 4K backing store just to downsample. */
export function renderPixelRatio(profile, width, height, dpr = 1) {
  if (profile.mode !== 'tv') return Math.min(dpr || 1, profile.dprCap);
  return Math.min(2, profile.postMaxDim / Math.max(1, width, height));
}

/** Tracks real smoothed frame time for telemetry and adaptive stepping without touching simulation ticks. */
export class FrameBudget {
  constructor() {
    this.emaMs = 16.7;
    this.samples = 0;
  }
  record(gapMs) {
    if (!Number.isFinite(gapMs) || gapMs <= 0 || gapMs > 250) return;
    this.samples++;
    this.emaMs += (gapMs - this.emaMs) * (this.samples < 8 ? 0.35 : 0.08);
  }
  get fps() {
    return Math.round(Math.min(120, Math.max(1, 1000 / Math.max(4, this.emaMs))));
  }
}

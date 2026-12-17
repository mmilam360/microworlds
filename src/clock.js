// Main-loop frame clock. A 10 fps floor used to clamp frame deltas at 0.1 s, so slower
// machines (and frames that hitched past 100 ms) silently ran the simulation in slow motion.
// Here each frame advances at most MAX_FRAME_S of simulated time and splits it into equal
// substeps no larger than MAX_STEP_S. Leftover debt is never carried into later frames, so a
// stalled or backgrounded tab cannot trigger a catch-up burst when it resumes.
export const MAX_FRAME_S = 0.25;
export const MAX_STEP_S = 0.05;

/** Clamp one frame's elapsed seconds to [0, maxFrame]. Invalid/backwards deltas become 0. */
export function clampFrameDt(dt, maxFrame = MAX_FRAME_S) {
  if (!Number.isFinite(dt) || !(dt > 0) || !(maxFrame > 0)) return 0;
  return Math.min(maxFrame, dt);
}

/** Split dt into equal substeps, each <= maxStep. Returns [] for non-positive/invalid dt. */
export function substeps(dt, maxStep = MAX_STEP_S) {
  if (!Number.isFinite(dt) || !(dt > 0) || !(maxStep > 0)) return [];
  const n = Math.max(1, Math.ceil(dt / maxStep - 1e-9));
  const step = dt / n;
  return Array.from({ length: n }, () => step);
}

export class FrameClock {
  constructor({ now = () => performance.now(), maxFrame = MAX_FRAME_S, maxStep = MAX_STEP_S } = {}) {
    this.now = now;
    this.maxFrame = maxFrame;
    this.maxStep = maxStep;
    this.last = null;
  }

  /** Forget the previous timestamp (used when the render loop starts or resumes). */
  reset(nowMs = this.now()) {
    this.last = Number.isFinite(nowMs) ? nowMs : this.now();
  }

  /** Read the next frame's timestamp and return its clamped delta in seconds. */
  delta(nowMs) {
    if (!Number.isFinite(nowMs)) return 0;
    if (!Number.isFinite(this.last)) { this.last = nowMs; return 0; }
    const raw = (nowMs - this.last) / 1000;
    this.last = nowMs;
    return clampFrameDt(raw, this.maxFrame);
  }

  /** Run update(step) for every substep of dt; returns { dt, steps, advanced }. */
  step(dt, update) {
    const total = clampFrameDt(dt, this.maxFrame);
    if (!(total > 0)) return { dt: 0, steps: 0, advanced: 0 };
    const parts = substeps(total, this.maxStep);
    for (let i = 0; i < parts.length; i++) update(parts[i]);
    return { dt: total, steps: parts.length, advanced: total };
  }

  /** Read nowMs, clamp its delta, and advance the simulation through update(step). */
  frame(nowMs, update) {
    const dt = this.delta(nowMs);
    const { steps } = this.step(dt, update);
    return { dt, steps };
  }
}

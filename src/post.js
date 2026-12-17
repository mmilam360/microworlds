// The miniature look. The scene is rendered once into a half-float target (linear, MSAA), then ONE composite pass gives it the
// optics of a macro lens on a tiny world:
//   - tilt-shift: sharp across the band where villagers live, softening smoothly toward the far hills and the near snow
//   - a soft glow on emitters (fire, windows, lamps, the tree), stronger after dark - a cheap two-pass bloom at quarter res
//   - a hint of saturation and filmic tone mapping applied AFTER the blur (blurring tone-mapped pixels is wrong)
//   - blue-noise-ish dither so the dusk/night gradients never band
// No overlay, no vignette, no border: the picture still fills the screen edge to edge.
// Quality steps itself down if the screen cannot keep up (level 2 full, 1 blur only, 0 off = the plain renderer).
import * as THREE from 'three';

const VERT = `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const BRIGHT = `
precision highp float; varying vec2 vUv;
uniform sampler2D tScene; uniform vec2 texel; uniform float threshold;
void main() {
  // 4 bilinear taps over a 4x4 block of the full-resolution picture, then a soft knee on luminance
  vec3 c = (texture2D(tScene, vUv + texel * vec2(-1.0, -1.0)).rgb + texture2D(tScene, vUv + texel * vec2(1.0, -1.0)).rgb
          + texture2D(tScene, vUv + texel * vec2(-1.0, 1.0)).rgb + texture2D(tScene, vUv + texel * vec2(1.0, 1.0)).rgb) * 0.25;
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float k = smoothstep(threshold, threshold + 1.1, l);
  gl_FragColor = vec4(c * k, 1.0);
}`;

const BLUR = `
precision highp float; varying vec2 vUv;
uniform sampler2D tSrc; uniform vec2 dir;                   // dir = texel step along the blur axis
void main() {
  vec3 s = texture2D(tSrc, vUv).rgb * 0.227027;
  s += (texture2D(tSrc, vUv + dir * 1.3846153846).rgb + texture2D(tSrc, vUv - dir * 1.3846153846).rgb) * 0.3162162162;
  s += (texture2D(tSrc, vUv + dir * 3.2307692308).rgb + texture2D(tSrc, vUv - dir * 3.2307692308).rgb) * 0.0702702703;
  gl_FragColor = vec4(s, 1.0);
}`;

const COMPOSITE = `
precision highp float; varying vec2 vUv;
uniform sampler2D tScene, tBloom; uniform vec2 texel;
uniform float focusLo, focusHi, falloff, maxR, bloomK, sat, contrast, seed; uniform int taps;
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main() {
  float d = max(focusLo - vUv.y, vUv.y - focusHi);          // distance outside the in-focus band, in screen heights
  float k = smoothstep(0.0, falloff, d); k = k * k * (1.5 - 0.5 * k);
  float r = maxR * k;                                        // blur radius in pixels
  vec4 base = texture2D(tScene, vUv);
  vec3 col = base.rgb;
  if (r > 0.4) {
    float rot = ign(gl_FragCoord.xy) * 6.2831853;
    vec3 acc = col; float ws = 1.0;
    for (int i = 0; i < 24; i++) {
      if (i >= taps) break;
      float fi = float(i) + 0.5, rr = sqrt(fi / float(taps)), a = fi * 2.39996323 + rot;
      vec2 o = vec2(cos(a), sin(a)) * rr * r * texel;
      vec3 s = texture2D(tScene, vUv + o).rgb;
      float w = 1.0 + 0.6 * max(0.0, dot(s, vec3(0.2126, 0.7152, 0.0722)) - 1.0);        // bright highlights bloom into soft discs
      acc += s * w; ws += w;
    }
    col = acc / ws;
  }
  col += texture2D(tBloom, vUv).rgb * bloomK;
  float l = dot(col, vec3(0.2126, 0.7152, 0.0722)); col = mix(vec3(l), col, sat);
  gl_FragColor = vec4(col, base.a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.rgb = clamp((gl_FragColor.rgb - 0.5) * contrast + 0.5, 0.0, 1.0);        // a touch of contrast in display space: snow keeps its shading
  gl_FragColor.rgb += (ign(gl_FragCoord.xy + seed) - 0.5) / 255.0;                   // dither
}`;

export class MiniaturePost {
  constructor(renderer, opts = {}) {
    this.r = renderer; this.level = 2; this.forced = false;
    this.maxDim = opts.maxDim ?? 2880;
    this.maxSamples = opts.maxSamples ?? 4;
    this.highTaps = opts.highTaps ?? 22;
    this.bloomPasses = opts.bloomPasses ?? (this.maxSamples === 0 ? 1 : 2);
    this.onLevelChange = opts.onLevelChange || null;
    this.cfg = { focusPad: 0.02, falloff: 0.24, maxBlur: 5.4, bloom: 0.5, threshold: 1.4, sat: 1.03, contrast: 1.07, ...opts };
    this.baseCfg = { ...this.cfg };
    this.ok = renderer.capabilities.isWebGL2 && (renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float'));
    this.focus = [0.2, 0.7]; this.dirty = true; this.slow = 0; this.t = 0;
    this._sizeV = new THREE.Vector2();
    this._focusV = new THREE.Vector3();
    if (!this.ok) { this.level = 0; return; }
    const mk = (w, h, ms = 0) => {
      // The post scene target's depth is only used while drawing the scene; nothing samples
      // it afterwards. Skipping the multisample depth resolve/store saves a full-size MSAA
      // depth blit every frame without touching the resolved color image.
      const t = new THREE.WebGLRenderTarget(w, h, {
        type: THREE.HalfFloatType, format: THREE.RGBAFormat,
        minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
        depthBuffer: ms >= 0, samples: Math.max(0, ms),
        resolveDepthBuffer: false, storeMultisampledDepthBuffer: false,
      });
      t.texture.generateMipmaps = false; return t;
    };
    this.mk = mk;
    this.scene = mk(4, 4, this.maxSamples);
    this.b0 = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, samples: 0 });
    this.b0.texture.generateMipmaps = false;
    this.b1 = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, samples: 0 });
    this.b1.texture.generateMipmaps = false;
    const quad = (frag, uniforms, extra = {}) => { const m = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false, ...extra }); const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m); mesh.frustumCulled = false; const sc = new THREE.Scene(); sc.add(mesh); return { m, sc }; };
    this.cam = new THREE.Camera();
    this.qBright = quad(BRIGHT, { tScene: { value: null }, texel: { value: new THREE.Vector2() }, threshold: { value: this.cfg.threshold } });
    this.qBlur = quad(BLUR, { tSrc: { value: null }, dir: { value: new THREE.Vector2() } });
    this.qComp = quad(COMPOSITE, { tScene: { value: null }, tBloom: { value: null }, texel: { value: new THREE.Vector2() }, focusLo: { value: 0.2 }, focusHi: { value: 0.7 }, falloff: { value: this.cfg.falloff }, maxR: { value: 4 }, bloomK: { value: 0 }, sat: { value: this.cfg.sat }, contrast: { value: this.cfg.contrast }, seed: { value: 0 }, taps: { value: this.highTaps } }, { toneMapped: true });
    this.resize();
  }

  /** Match the drawing buffer. Call after renderer.setSize. */
  resize() {
    if (!this.ok) return;
    const v = this.r.getDrawingBufferSize(this._sizeV), cap = Math.min(1, this.maxDim / Math.max(1, v.x, v.y));          // a 4K wall does not need a 4K float target: sampled linearly it is the same picture
    this.W = Math.max(2, Math.round(v.x * cap)); this.H = Math.max(2, Math.round(v.y * cap));
    this.scene.samples = this.maxSamples === 0 ? 0 : (this.W * this.H > 3.4e6 ? Math.min(2, this.maxSamples) : this.maxSamples);
    this.scene.setSize(this.W, this.H);
    const qw = Math.max(2, Math.round(this.W / 4)), qh = Math.max(2, Math.round(this.H / 4)); this.b0.setSize(qw, qh); this.b1.setSize(qw, qh);
    this.dirty = true;
  }

  setLevel(n, forced = false) {
    this.level = this.ok ? Math.max(0, Math.min(2, n)) : 0;
    if (forced) this.forced = true;
    this.onLevelChange?.(this.level);
  }

  /** Where the in-focus band sits on screen, from the world itself: the ground the villagers can walk, front to back. */
  _focus(camera, bounds) {
    const v = this._focusV, y = (z, h) => { v.set(0, h, z).project(camera); return v.y * 0.5 + 0.5; };
    const front = y(bounds.maxZ + 0.5, 0.0), back = y(bounds.minZ + 1.5, 1.2);
    this.focus[0] = Math.min(front, back) - this.cfg.focusPad;
    this.focus[1] = Math.max(front, back) + this.cfg.focusPad;
    this.dirty = false;
  }

  /** Feed real frame times; steps the look down (never up) when the screen cannot keep up. dtMs is the raw frame gap. */
  adapt(dtMs) {
    if (this.forced || this.level === 0 || dtMs > 250) return;                      // hidden tab / debugger pause: not a signal
    this.slow = dtMs > 40 ? this.slow + dtMs : Math.max(0, this.slow - dtMs * 2);
    if (this.slow > 7000) {
      this.level--; this.slow = 0;
      console.debug('[mw] look quality stepped down to', this.level);
      this.onLevelChange?.(this.level);
    }
  }

  render(scene, camera, theme, night = 0, dt = 0.016) {
    const r = this.r;
    if (!this.ok || this.level === 0) { r.render(scene, camera); return; }
    this.t += dt; const c = this.cfg, u = this.qComp.m.uniforms;
    if (this.dirty) { const b = theme.bounds || { minZ: -11, maxZ: 7 }, f = theme.focus; this._focus(camera, f ? { minZ: f.minZ - 1.5, maxZ: f.maxZ - 0.5 } : { minZ: (b.deepZ ?? b.minZ) - 3, maxZ: b.maxZ }); }   // the back country (deep woods) is the soft distance: people can walk there, but it sits out of focus like a real miniature's far end
    const prev = r.getRenderTarget();
    r.setRenderTarget(this.scene); r.clear(); r.render(scene, camera);
    const px = this.H / 1080;                                                       // blur sizes are defined at 1080p and scale with the screen
    if (this.level >= 2) {
      this.qBright.m.uniforms.tScene.value = this.scene.texture; this.qBright.m.uniforms.texel.value.set(1 / this.W, 1 / this.H);
      this.qBright.m.uniforms.threshold.value = c.threshold;
      r.setRenderTarget(this.b0); r.render(this.qBright.sc, this.cam);
      const passes = this.bloomPasses;                                               // TV tier: single H+V quarter-res blur saves 2 fullscreen passes with identical glow radius
      for (let pass = 0; pass < passes; pass++) {
        this.qBlur.m.uniforms.tSrc.value = this.b0.texture; this.qBlur.m.uniforms.dir.value.set((passes === 1 ? 2.2 : 1.6) / this.b0.width, 0); r.setRenderTarget(this.b1); r.render(this.qBlur.sc, this.cam);
        this.qBlur.m.uniforms.tSrc.value = this.b1.texture; this.qBlur.m.uniforms.dir.value.set(0, (passes === 1 ? 2.2 : 1.6) / this.b0.height); r.setRenderTarget(this.b0); r.render(this.qBlur.sc, this.cam);
      }
    }
    r.setRenderTarget(prev);
    u.tScene.value = this.scene.texture; u.tBloom.value = this.b0.texture; u.texel.value.set(1 / this.W, 1 / this.H);
    u.focusLo.value = this.focus[0]; u.focusHi.value = this.focus[1]; u.falloff.value = c.falloff;
    u.maxR.value = c.maxBlur * px; u.taps.value = this.level >= 2 ? this.highTaps : Math.min(10, this.highTaps);
    u.bloomK.value = this.level >= 2 ? c.bloom * (0.1 + 0.9 * night) : 0;           // faint by day, a real glow after dark
    u.sat.value = c.sat; u.contrast.value = c.contrast; u.seed.value = (this.t * 37) % 100;
    r.render(this.qComp.sc, this.cam);
  }
}

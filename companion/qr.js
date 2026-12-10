/**
 * qr.js — zero-dependency QR Code encoder (ISO/IEC 18004).
 *
 * Supports: Byte mode, error-correction level M, versions 1..6
 * (~106 bytes at v6-M). Output is a raw module matrix plus a tiny,
 * crisp SVG renderer (a single <path> for every dark module).
 *
 * No dependencies. Works in Node (>=16) and modern browsers.
 */

/* ------------------------------------------------------------------ */
/* GF(256), primitive polynomial x^8 + x^4 + x^3 + x^2 + 1 = 0x11d     */
/* ------------------------------------------------------------------ */

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);

{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
}

/** Multiply two GF(256) elements. */
export function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

/**
 * Reed-Solomon generator polynomial of the given degree, highest
 * coefficient first (leading coefficient is always 1).
 */
const RS_GENERATOR_CACHE = new Map();

function rsGeneratorPoly(degree) {
  const cached = RS_GENERATOR_CACHE.get(degree);
  if (cached) return cached;

  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const root = GF_EXP[i];
    const next = new Array(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j]; // multiply by x
      next[j + 1] ^= gfMul(poly[j], root); // multiply by alpha^i
    }
    poly = next;
  }
  RS_GENERATOR_CACHE.set(degree, poly);
  return poly;
}

/**
 * Compute `ecLen` Reed-Solomon error-correction codewords for `data`.
 * @param {ArrayLike<number>} data
 * @param {number} ecLen
 * @returns {number[]}
 */
export function rsEncode(data, ecLen) {
  const gen = rsGeneratorPoly(ecLen); // length ecLen + 1
  const rem = new Array(ecLen).fill(0);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ rem[0];
    rem.shift();
    rem.push(0);
    if (factor !== 0) {
      for (let j = 0; j < ecLen; j++) rem[j] ^= gfMul(gen[j + 1], factor);
    }
  }
  return rem;
}

/* ------------------------------------------------------------------ */
/* Version / block tables (error-correction level M)                   */
/* ------------------------------------------------------------------ */

/**
 * total    — total codewords in the symbol
 * ecPer    — EC codewords per block
 * dataLens — data codewords per block (one entry per block)
 * alignment— alignment-pattern center coordinates
 */
const VERSIONS = [
  null,
  { total: 26, ecPer: 10, dataLens: [16], alignment: [] },
  { total: 44, ecPer: 16, dataLens: [28], alignment: [6, 18] },
  { total: 70, ecPer: 26, dataLens: [44], alignment: [6, 22] },
  { total: 100, ecPer: 18, dataLens: [32, 32], alignment: [6, 26] },
  { total: 134, ecPer: 24, dataLens: [43, 43], alignment: [6, 30] },
  { total: 172, ecPer: 16, dataLens: [27, 27, 27, 27], alignment: [6, 34] },
];

const MIN_VERSION = 1;
const MAX_VERSION = 6;
const EC_FORMAT_BITS_M = 0b00; // L=01, M=00, Q=11, H=10
const FORMAT_MASK = 0x5412;

// Guard the hand-written table against typos.
for (let version = MIN_VERSION; version <= MAX_VERSION; version++) {
  const info = VERSIONS[version];
  const total =
    info.dataLens.reduce((sum, count) => sum + count, 0) +
    info.ecPer * info.dataLens.length;
  if (total !== info.total) {
    throw new Error(`QR version table is inconsistent for version ${version}`);
  }
}

/* ------------------------------------------------------------------ */
/* Bit buffer                                                          */
/* ------------------------------------------------------------------ */

class BitBuffer {
  constructor() {
    this.bytes = [];
    this.length = 0; // in bits
  }
  put(value, bits) {
    for (let i = bits - 1; i >= 0; i--) {
      const bit = (value >>> i) & 1;
      if ((this.length & 7) === 0) this.bytes.push(0);
      this.bytes[this.bytes.length - 1] |= bit << (7 - (this.length & 7));
      this.length++;
    }
  }
}

/* ------------------------------------------------------------------ */
/* Encoding                                                           */
/* ------------------------------------------------------------------ */

/** Number of data codewords available at a version (level M). */
export function dataCodewordCount(version) {
  const info = VERSIONS[version];
  return info.dataLens.reduce((a, b) => a + b, 0);
}

/** Largest UTF-8 byte payload that fits at a version (level M). */
export function byteCapacity(version) {
  const capacityBits = dataCodewordCount(version) * 8;
  // 4-bit mode indicator + 8-bit character count (versions 1..9) = 12 bits
  return Math.floor((capacityBits - 12) / 8);
}

/** Pick the smallest supported version that fits `byteLen` bytes. */
export function chooseVersion(byteLen) {
  for (let v = MIN_VERSION; v <= MAX_VERSION; v++) {
    if (byteLen <= byteCapacity(v)) return v;
  }
  throw new RangeError(
    `Text too long: ${byteLen} bytes; maximum for versions 1..6 (level M) is ${byteCapacity(MAX_VERSION)} bytes`
  );
}

/**
 * Build the final data codeword sequence: mode indicator, character
 * count, payload, terminator, byte padding, and EC/0x11 pad codewords.
 */
export function buildDataCodewords(bytes, version) {
  const info = VERSIONS[version];
  const totalData = info.dataLens.reduce((a, b) => a + b, 0);
  const capacityBits = totalData * 8;
  const buf = new BitBuffer();

  buf.put(0b0100, 4); // Byte mode
  buf.put(bytes.length, 8); // versions 1..9 use an 8-bit count
  for (let i = 0; i < bytes.length; i++) buf.put(bytes[i], 8);

  // Terminator: up to four zero bits.
  const terminator = Math.min(4, capacityBits - buf.length);
  buf.put(0, terminator);

  // Pad to a codeword boundary.
  if (buf.length & 7) buf.put(0, 8 - (buf.length & 7));
  if (buf.bytes.length > totalData) {
    throw new RangeError(`Internal error: ${buf.bytes.length} > ${totalData} data codewords`);
  }

  // Alternating pad codewords.
  for (let pad = 0xec; buf.bytes.length < totalData; pad ^= 0xec ^ 0x11) {
    buf.bytes.push(pad);
  }
  return buf.bytes;
}

/**
 * Split data into blocks, append EC codewords, and interleave
 * (ISO/IEC 18004 section 8.5). Returns the complete codeword stream
 * in placement order. Versions 1..6 use equal-sized blocks.
 */
export function buildCodewords(bytes, version) {
  const info = VERSIONS[version];
  const data = buildDataCodewords(bytes, version);
  const blocks = [];
  let offset = 0;
  for (const len of info.dataLens) {
    const blockData = data.slice(offset, offset + len);
    offset += len;
    blocks.push({ data: blockData, ec: rsEncode(blockData, info.ecPer) });
  }

  const out = [];
  const maxData = Math.max(...blocks.map((b) => b.data.length));
  for (let i = 0; i < maxData; i++) {
    for (const block of blocks) {
      if (i < block.data.length) out.push(block.data[i]);
    }
  }
  for (let i = 0; i < info.ecPer; i++) {
    for (const block of blocks) out.push(block.ec[i]);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Matrix construction                                                */
/* ------------------------------------------------------------------ */

function makeBaseMatrix(version) {
  const size = version * 4 + 17;
  const modules = new Uint8Array(size * size);
  const isFunction = new Uint8Array(size * size);

  const set = (row, col, dark) => {
    modules[row * size + col] = dark ? 1 : 0;
    isFunction[row * size + col] = 1;
  };

  // Finder patterns plus their light separators.
  for (const [r0, c0] of [
    [0, 0],
    [0, size - 7],
    [size - 7, 0],
  ]) {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = r0 + dr;
        const c = c0 + dc;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        const inCore = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const dark =
          inCore &&
          (dr === 0 || dr === 6 || dc === 0 || dc === 6 ||
            (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
        set(r, c, dark);
      }
    }
  }

  // Timing patterns.
  for (let i = 8; i < size - 8; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }

  // Alignment patterns (versions 2..6: exactly one, near bottom-right).
  const centers = VERSIONS[version].alignment;
  for (const r of centers) {
    for (const c of centers) {
      const overlapsFinder =
        (r === 6 && c === 6) || (r === 6 && c === centers[centers.length - 1]) ||
        (r === centers[centers.length - 1] && c === 6);
      if (overlapsFinder) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const ring = Math.max(Math.abs(dr), Math.abs(dc));
          set(r + dr, c + dc, ring !== 1);
        }
      }
    }
  }

  // Reserve format-info areas (values are written per mask later).
  for (const [row, col] of formatPositions(size)) set(row, col, 0);
  // Dark module.
  set(size - 8, 8, true);

  return { size, modules, isFunction };
}

/** BCH(15,5) format information word, already XOR-masked. */
export function formatBits(mask) {
  const data = (EC_FORMAT_BITS_M << 3) | (mask & 7);
  let rem = data;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  return ((data << 10) | (rem & 0x3ff)) ^ FORMAT_MASK; // 15 bits
}

function bitAt(value, index) {
  return (value >>> index) & 1;
}

/**
 * Coordinates of both copies of the format information, paired with
 * the bit index each position carries (bit 0 is the least significant).
 */
function formatPositions(size) {
  const positions = [];
  for (let i = 0; i <= 5; i++) positions.push([i, 8, i]);
  positions.push([7, 8, 6], [8, 8, 7], [8, 7, 8]);
  for (let i = 9; i < 15; i++) positions.push([8, 14 - i, i]);
  for (let i = 0; i < 8; i++) positions.push([8, size - 1 - i, i]);
  for (let i = 8; i < 15; i++) positions.push([size - 15 + i, 8, i]);
  return positions;
}

/**
 * Draw both copies of the 15 format bits (the dark module is a
 * separate function module).
 */
function drawFormatBits(modules, size, mask) {
  const bits = formatBits(mask);
  for (const [row, col, index] of formatPositions(size)) {
    modules[row * size + col] = bitAt(bits, index);
  }
}

/** True when mask pattern `mask` inverts the module at (row, col). */
export function maskBit(mask, row, col) {
  switch (mask) {
    case 0: return (row + col) % 2 === 0;
    case 1: return row % 2 === 0;
    case 2: return col % 3 === 0;
    case 3: return (row + col) % 3 === 0;
    case 4: return (Math.floor(row / 2) + Math.floor(col / 3)) % 2 === 0;
    case 5: return ((row * col) % 2) + ((row * col) % 3) === 0;
    case 6: return (((row * col) % 2) + ((row * col) % 3)) % 2 === 0;
    case 7: return (((row + col) % 2) + ((row * col) % 3)) % 2 === 0;
    default: throw new RangeError(`Bad mask pattern ${mask}`);
  }
}

function placeData(modules, isFunction, size, codewords, mask) {
  let bitIndex = 0;
  const totalBits = codewords.length * 8;

  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5; // skip the vertical timing column
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const col = right - j;
        const upward = ((right + 1) & 2) === 0;
        const row = upward ? size - 1 - vert : vert;
        const idx = row * size + col;
        if (!isFunction[idx]) {
          // Remainder bits (after the last codeword) are zero, and the
          // mask is applied to every module in the encoding region.
          const bit =
            bitIndex < totalBits
              ? (codewords[bitIndex >>> 3] >>> (7 - (bitIndex & 7))) & 1
              : 0;
          modules[idx] = bit ^ (maskBit(mask, row, col) ? 1 : 0);
          if (bitIndex < totalBits) bitIndex++;
        }
      }
    }
  }
}

/** Build the module matrix for a specific mask pattern. */
export function buildMatrixForMask(version, codewords, mask) {
  const { size, modules, isFunction } = makeBaseMatrix(version);
  placeData(modules, isFunction, size, codewords, mask);
  drawFormatBits(modules, size, mask); // re-write reserved format modules
  return { size, modules };
}

/* ------------------------------------------------------------------ */
/* Mask penalty scoring (ISO/IEC 18004 section 8.8.2)                  */
/* ------------------------------------------------------------------ */

function penaltyRuns(getter, size) {
  let score = 0;
  for (let line = 0; line < size; line++) {
    let run = 1;
    for (let i = 1; i < size; i++) {
      if (getter(line, i) === getter(line, i - 1)) {
        run++;
      } else {
        if (run >= 5) score += 3 + (run - 5);
        run = 1;
      }
    }
    if (run >= 5) score += 3 + (run - 5);
  }
  return score;
}

/**
 * Evaluate the four standard penalty rules.
 * @param {Uint8Array} modules
 * @param {number} size
 */
export function penaltyScore(modules, size) {
  let score = 0;

  // Rule 1: runs of same-coloured modules (5 or more) in rows/columns.
  score += penaltyRuns((row, col) => modules[row * size + col], size);
  score += penaltyRuns((col, row) => modules[row * size + col], size);

  // Rule 2: 2x2 blocks of the same colour.
  for (let row = 0; row < size - 1; row++) {
    for (let col = 0; col < size - 1; col++) {
      const a = modules[row * size + col];
      if (
        a === modules[row * size + col + 1] &&
        a === modules[(row + 1) * size + col] &&
        a === modules[(row + 1) * size + col + 1]
      ) {
        score += 3;
      }
    }
  }

  // Rule 3: 1:1:3:1:1 finder-like patterns with a 4-module light flank.
  // The symbol boundary counts as light (the quiet zone), so each line
  // is padded with four light modules on both ends.
  const PATTERN_A = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0];
  const PATTERN_B = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1];
  const paddedSize = size + 8;
  const padded = new Uint8Array(paddedSize);
  const matches = (start, pattern) => {
    for (let k = 0; k < pattern.length; k++) {
      if (padded[start + k] !== pattern[k]) return false;
    }
    return true;
  };
  for (let line = 0; line < size; line++) {
    for (let i = 0; i < size; i++) padded[i + 4] = modules[line * size + i];
    for (let start = 0; start + 11 <= paddedSize; start++) {
      if (matches(start, PATTERN_A) || matches(start, PATTERN_B)) score += 40;
    }
    for (let i = 0; i < size; i++) padded[i + 4] = modules[i * size + line];
    for (let start = 0; start + 11 <= paddedSize; start++) {
      if (matches(start, PATTERN_A) || matches(start, PATTERN_B)) score += 40;
    }
  }

  // Rule 4: dark/light balance.
  let dark = 0;
  for (let i = 0; i < modules.length; i++) dark += modules[i];
  const total = size * size;
  score += Math.floor(Math.abs(dark * 20 - total * 10) / total) * 10;

  return score;
}

/* ------------------------------------------------------------------ */
/* Public API                                                         */
/* ------------------------------------------------------------------ */

/** UTF-8 encode without relying on Buffer (browser + Node). */
function utf8Bytes(text) {
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(text);
  return Uint8Array.from(Buffer.from(String(text), 'utf8'));
}

/**
 * Encode text as an ISO/IEC 18004 QR Code symbol.
 *
 * @param {string} text
 * @returns {{ version: number, size: number, modules: Uint8Array }}
 */
export function encodeQR(text) {
  const bytes = utf8Bytes(text);
  const version = chooseVersion(bytes.length);
  const codewords = buildCodewords(bytes, version);

  let best = null;
  let bestPenalty = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    const { size, modules } = buildMatrixForMask(version, codewords, mask);
    const penalty = penaltyScore(modules, size);
    if (penalty < bestPenalty) {
      bestPenalty = penalty;
      best = { version, size, modules };
    }
  }
  return best;
}

function esc(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Render text as a compact, self-contained SVG QR code.
 * All dark modules are emitted as a single <path>.
 *
 * @param {string} text
 * @param {{size?: number, margin?: number, fg?: string, bg?: string, radius?: number}} [options]
 * @returns {string}
 */
export function qrToSvg(text, options = {}) {
  const {
    size: pixelSize = 280,
    margin = 4,
    fg = '#111111',
    bg = '#ffffff',
    radius = 0,
  } = options;

  if (!Number.isFinite(pixelSize) || pixelSize <= 0) {
    throw new RangeError(`size must be a positive number, got ${pixelSize}`);
  }
  if (!Number.isInteger(margin) || margin < 0) {
    throw new RangeError(`margin must be a non-negative integer, got ${margin}`);
  }

  const { size: n, modules } = encodeQR(text);
  const dim = n + margin * 2;
  const r = Math.min(0.5, Math.max(0, Number(radius) || 0));
  const fgColor = esc(fg);
  const bgColor = esc(bg);

  let d = '';
  if (r === 0) {
    // Merge horizontal runs of dark modules into one rectangle each.
    for (let row = 0; row < n; row++) {
      let col = 0;
      while (col < n) {
        if (!modules[row * n + col]) {
          col++;
          continue;
        }
        const start = col;
        while (col < n && modules[row * n + col]) col++;
        const runLength = col - start;
        const x = start + margin;
        const y = row + margin;
        d += `M${x} ${y}h${runLength}v1H${x}z`;
      }
    }
  } else {
    // Rounded modules: one rounded square per dark module.
    for (let row = 0; row < n; row++) {
      for (let col = 0; col < n; col++) {
        if (!modules[row * n + col]) continue;
        const x = col + margin;
        const y = row + margin;
        const inner = 1 - 2 * r;
        d +=
          `M${x + r} ${y}` +
          `h${inner}` +
          `a${r} ${r} 0 0 1 ${r} ${r}` +
          `v${inner}` +
          `a${r} ${r} 0 0 1 ${-r} ${r}` +
          `h${-inner}` +
          `a${r} ${r} 0 0 1 ${-r} ${-r}` +
          `v${-inner}` +
          `a${r} ${r} 0 0 1 ${r} ${-r}z`;
      }
    }
  }

  const background =
    String(bg).toLowerCase() === 'none'
      ? ''
      : `<rect width="${dim}" height="${dim}" fill="${bgColor}"/>`;

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${pixelSize}" height="${pixelSize}" ` +
    `viewBox="0 0 ${dim} ${dim}" role="img" aria-label="QR code" shape-rendering="crispEdges">` +
    background +
    `<path fill="${fgColor}" d="${d}"/>` +
    `</svg>`
  );
}

/* Internal surface for tests (not part of the public API contract). */
export const internals = {
  VERSIONS,
  GF_EXP,
  GF_LOG,
  rsGeneratorPoly,
  makeBaseMatrix,
  placeData,
  drawFormatBits,
  utf8Bytes,
};

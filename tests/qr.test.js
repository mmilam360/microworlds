/**
 * qr.test.js — verification for the zero-dependency QR encoder.
 *
 * Run with: node --test /home/mm/.cache/mw-work/w2-qr/qr.test.js
 *
 * Covers structural invariants (finders, timing, alignment, dark module,
 * format info), exact ISO/IEC 18004 vectors, mask selection, the SVG
 * renderer, and real end-to-end scanability (matrix -> PNG -> zxing-cpp).
 * When a reference implementation (python `qrcode`) or decoder is not
 * installed, those two tests skip instead of failing.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  encodeQR,
  qrToSvg,
  formatBits,
  gfMul,
  rsEncode,
  buildDataCodewords,
  buildCodewords,
  buildMatrixForMask,
  byteCapacity,
  chooseVersion,
  penaltyScore,
  internals,
} from '../companion/qr.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));

/* ------------------------------------------------------------------ */
/* Fixtures                                                           */
/* ------------------------------------------------------------------ */

const PAIR_URL = 'https://microworlds.159.195.14.37.sslip.io/sensor?room=K7M2';
const BASE45 = 'https://microworlds.example/sensor?room=';

const URL10 = 'https://mw';
const URL20 = 'https://mw.io/r/' + 'C'.repeat(20 - 'https://mw.io/r/'.length);
const URL30 = 'https://microworlds.example' + 'D'.repeat(30 - 'https://microworlds.example'.length);
const URL45 = BASE45 + 'A'.repeat(45 - BASE45.length);
const URL59 = PAIR_URL;
const URL62 = PAIR_URL + 'XYZ';
const URL70 = PAIR_URL + '&x=' + 'E'.repeat(70 - PAIR_URL.length - '&x='.length);
const URL95 = PAIR_URL + '&pad=' + 'B'.repeat(95 - PAIR_URL.length - '&pad='.length);

const PAYLOADS = [
  { label: '10 bytes', text: URL10, bytes: 10, version: 1 },
  { label: '20 bytes', text: URL20, bytes: 20, version: 2 },
  { label: '30 bytes', text: URL30, bytes: 30, version: 3 },
  { label: '45 bytes', text: URL45, bytes: 45, version: 4 },
  { label: '59 bytes (pair URL)', text: URL59, bytes: 59, version: 4 },
  { label: '62 bytes', text: URL62, bytes: 62, version: 4 },
  { label: '70 bytes', text: URL70, bytes: 70, version: 5 },
  { label: '95 bytes', text: URL95, bytes: 95, version: 6 },
];

function encodeCase(text) {
  const bytes = internals.utf8Bytes(text);
  const version = chooseVersion(bytes.length);
  const codewords = buildCodewords(bytes, version);
  return { bytes, version, codewords, ...encodeQR(text) };
}

const get = (modules, size, row, col) => modules[row * size + col];

function art(modules, size) {
  let out = '';
  for (let row = 0; row < size; row++) {
    let line = '';
    for (let col = 0; col < size; col++) {
      line += modules[row * size + col] ? '██' : '  ';
    }
    out += line + '\n';
  }
  return out;
}

/** Read both copies of the 15 format-info bits out of a matrix. */
function readFormatCopies(modules, size) {
  const first = (index) => get(modules, size, index[0], index[1]);
  let a = 0;
  let b = 0;

  for (let i = 0; i <= 5; i++) if (first([i, 8])) a |= 1 << i;
  if (first([7, 8])) a |= 1 << 6;
  if (first([8, 8])) a |= 1 << 7;
  if (first([8, 7])) a |= 1 << 8;
  for (let i = 9; i < 15; i++) if (first([8, 14 - i])) a |= 1 << i;

  for (let i = 0; i < 8; i++) if (first([8, size - 1 - i])) b |= 1 << i;
  for (let i = 8; i < 15; i++) if (first([size - 15 + i, 8])) b |= 1 << i;

  return { a, b };
}

/** Mask index encoded in a valid level-M format word. */
function maskFromFormat(word) {
  // Bits 14..10 are (level << 3 | mask) XOR 0b10101; M is 0b00.
  const mask = ((word >> 10) & 0b111) ^ 0b101;
  return formatBits(mask) === word ? mask : -1;
}

/** Independent re-implementation of the four penalty rules, for cross-checking. */
function independentPenalty(modules, size) {
  const at = (row, col) => modules[row * size + col];
  let score = 0;

  for (let line = 0; line < size; line++) {
    for (const horizontal of [true, false]) {
      let run = 1;
      for (let i = 1; i < size; i++) {
        const prev = horizontal ? at(line, i - 1) : at(i - 1, line);
        const cur = horizontal ? at(line, i) : at(i, line);
        if (cur === prev) {
          run++;
        } else {
          if (run >= 5) score += 3 + (run - 5);
          run = 1;
        }
      }
      if (run >= 5) score += 3 + (run - 5);
    }
  }

  for (let row = 0; row < size - 1; row++) {
    for (let col = 0; col < size - 1; col++) {
      const v = at(row, col);
      if (v === at(row, col + 1) && v === at(row + 1, col) && v === at(row + 1, col + 1)) {
        score += 3;
      }
    }
  }

  const A = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0];
  const B = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1];
  for (let line = 0; line < size; line++) {
    const rowArr = Array.from({ length: size }, (_, i) => at(line, i));
    const colArr = Array.from({ length: size }, (_, i) => at(i, line));
    for (const arr of [rowArr, colArr]) {
      const padded = [0, 0, 0, 0, ...arr, 0, 0, 0, 0];
      for (let start = 0; start + 11 <= padded.length; start++) {
        let matchesA = true;
        let matchesB = true;
        for (let k = 0; k < 11; k++) {
          if (padded[start + k] !== A[k]) matchesA = false;
          if (padded[start + k] !== B[k]) matchesB = false;
        }
        if (matchesA) score += 40;
        if (matchesB) score += 40;
      }
    }
  }

  let dark = 0;
  for (const value of modules) dark += value;
  const total = size * size;
  score += Math.floor(Math.abs(dark * 20 - total * 10) / total) * 10;
  return score;
}

/* ------------------------------------------------------------------ */
/* Optional external verifiers                                        */
/* ------------------------------------------------------------------ */

const PY_LIBS = [path.join(HERE, 'pylibs314'), path.join(HERE, 'pylibs')];
const PY_ENV = {
  ...process.env,
  PYTHONPATH: [...PY_LIBS, process.env.PYTHONPATH].filter(Boolean).join(path.delimiter),
};

function pythonWorks(code) {
  try {
    execFileSync('python3', ['-c', code], { stdio: 'pipe', env: PY_ENV });
    return true;
  } catch {
    return false;
  }
}

function commandWorks(command, args) {
  try {
    execFileSync(command, args, { stdio: 'pipe' });
    return true;
  } catch {
    return false;
  }
}

const HAS_REFERENCE = pythonWorks('import qrcode, qrcode.util');
const HAS_DECODER = pythonWorks('from PIL import Image; import zxingcpp');
const HAS_IMAGEMAGICK = commandWorks('convert', ['-version']);

/* ------------------------------------------------------------------ */
/* Capacity and low-level vectors                                     */
/* ------------------------------------------------------------------ */

test('byte capacities and version selection cover versions 1 through 6', () => {
  assert.deepEqual(
    [1, 2, 3, 4, 5, 6].map(byteCapacity),
    [14, 26, 42, 62, 84, 106]
  );

  const boundaries = [
    [0, 1], [14, 1], [15, 2], [26, 2], [27, 3], [42, 3],
    [43, 4], [62, 4], [63, 5], [84, 5], [85, 6], [106, 6],
  ];
  for (const [length, version] of boundaries) {
    assert.equal(chooseVersion(length), version, `${length} bytes should use version ${version}`);
  }
  assert.throws(() => chooseVersion(107), RangeError);
});

test('GF(256) uses polynomial 0x11d', () => {
  // Doubling 0x80 overflows x^8, so the reduction polynomial appears.
  assert.equal(gfMul(0x02, 0x80), 0x1d);
  assert.equal(gfMul(0x80, 0x02), 0x1d);
  assert.equal(gfMul(0, 0x5a), 0);
  assert.equal(gfMul(1, 0x5a), 0x5a);
  // Field identities over every non-zero element.
  for (let a = 1; a < 256; a++) {
    assert.equal(gfMul(a, 1), a);
    assert.equal(gfMul(a, 0), 0);
  }
});

test('ISO/IEC 18004 vector: 10-EC generator polynomial exponents', () => {
  const gen = internals.rsGeneratorPoly(10);
  const exponents = gen.map((coefficient) => internals.GF_LOG[coefficient]);
  assert.deepEqual(exponents, [0, 251, 67, 46, 61, 118, 70, 64, 94, 32, 45]);
});

test('ISO/IEC 18004 Annex I vector: numeric payload, level M, 10 EC codewords', () => {
  // Annex I data codewords for "01234567" at version 1-M (numeric mode).
  const data = [
    0x10, 0x20, 0x0c, 0x56, 0x61, 0x80, 0xec, 0x11,
    0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11,
  ];
  const expectedEc = [0xa5, 0x24, 0xd4, 0xc1, 0xed, 0x36, 0xc7, 0x87, 0x2c, 0x55];
  assert.deepEqual(rsEncode(data, 10), expectedEc);
});

test('ISO/IEC 18004 known vector: level-M format information (all masks)', () => {
  const expected = [
    '101010000010010',
    '101000100100101',
    '101111001111100',
    '101101101001011',
    '100010111111001',
    '100000011001110',
    '100111110010111',
    '100101010100000',
  ];
  for (let mask = 0; mask < 8; mask++) {
    assert.equal(formatBits(mask).toString(2).padStart(15, '0'), expected[mask], `mask ${mask}`);
    // The 15-bit word is BCH(15,5) XOR 0x5412: level bits decode to 10 for M,
    // and the mask bits are inverted by the same mask constant.
    const word = formatBits(mask);
    assert.equal((word >> 13) & 0b11, 0b10, `level bits for mask ${mask}`);
    assert.equal(((word >> 10) & 0b111) ^ 0b101, mask, `mask bits for mask ${mask}`);
  }
});

test('byte-mode framing matches the reference bit layout', () => {
  const bytes = internals.utf8Bytes('01234567');
  assert.deepEqual(buildDataCodewords(bytes, 1), [
    0x40, 0x83, 0x03, 0x13, 0x23, 0x33, 0x43, 0x53,
    0x63, 0x70, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11,
  ]);
  assert.deepEqual(buildCodewords(bytes, 1), [
    0x40, 0x83, 0x03, 0x13, 0x23, 0x33, 0x43, 0x53,
    0x63, 0x70, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11,
    0x86, 0x4d, 0xdb, 0xe9, 0x75, 0x2e, 0x45, 0x67, 0x02, 0xbf,
  ]);
});

/* ------------------------------------------------------------------ */
/* Symbol structure                                                   */
/* ------------------------------------------------------------------ */

test('encodeQR returns the expected version and size for each payload length', () => {
  for (const payload of PAYLOADS) {
    assert.equal(payload.text.length, payload.bytes, `${payload.label} length`);
    const symbol = encodeQR(payload.text);
    assert.ok(symbol.modules instanceof Uint8Array, 'modules must be a Uint8Array');
    assert.equal(symbol.version, payload.version, `${payload.label} version`);
    assert.equal(symbol.size, 17 + 4 * payload.version, `${payload.label} size`);
    assert.equal(symbol.modules.length, symbol.size * symbol.size, `${payload.label} module count`);
    for (const value of symbol.modules) assert.ok(value === 0 || value === 1, 'modules are binary');
  }

  // UTF-8 length, not character count, drives version selection.
  assert.equal(encodeQR('é'.repeat(9)).version, 2); // 18 bytes
  assert.equal(encodeQR('é'.repeat(9)).size, 25);
});

test('finder patterns, separators and dark module are exact', () => {
  for (const payload of PAYLOADS) {
    const { modules, size, version } = encodeQR(payload.text);
    const expectedFinder = (dr, dc) =>
      dr === 0 || dr === 6 || dc === 0 || dc === 6 ||
      (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4);

    for (const [r0, c0] of [[0, 0], [0, size - 7], [size - 7, 0]]) {
      for (let dr = 0; dr < 7; dr++) {
        for (let dc = 0; dc < 7; dc++) {
          assert.equal(
            get(modules, size, r0 + dr, c0 + dc),
            expectedFinder(dr, dc) ? 1 : 0,
            `v${version} finder (${r0},${c0}) at ${dr},${dc}\n${art(modules, size)}`
          );
        }
      }
    }

    // Separators: the one-module light border around each finder.
    for (let i = 0; i < 8; i++) {
      assert.equal(get(modules, size, 7, i), 0, 'top-left horizontal separator');
      assert.equal(get(modules, size, i, 7), 0, 'top-left vertical separator');
      assert.equal(get(modules, size, 7, size - 1 - i), 0, 'top-right separator');
      assert.equal(get(modules, size, i, size - 8), 0, 'top-right vertical separator');
      assert.equal(get(modules, size, size - 8, i), 0, 'bottom-left horizontal separator');
      assert.equal(get(modules, size, size - 1 - i, 7), 0, 'bottom-left vertical separator');
    }

    // The dark module sits immediately above the bottom-left format strip.
    assert.equal(get(modules, size, size - 8, 8), 1, 'dark module');
  }
});

test('timing patterns alternate between the finders', () => {
  for (const payload of PAYLOADS) {
    const { modules, size } = encodeQR(payload.text);
    for (let i = 8; i < size - 8; i++) {
      const expected = i % 2 === 0 ? 1 : 0;
      assert.equal(get(modules, size, 6, i), expected, `horizontal timing at col ${i}`);
      assert.equal(get(modules, size, i, 6), expected, `vertical timing at row ${i}`);
    }
  }
});

test('alignment pattern is exact for versions 2 through 6', () => {
  for (const payload of PAYLOADS) {
    const { modules, size, version } = encodeQR(payload.text);
    if (version === 1) continue;
    const center = size - 7; // versions 2..6 have a single alignment pattern
    for (let dr = -2; dr <= 2; dr++) {
      for (let dc = -2; dc <= 2; dc++) {
        const expected = Math.max(Math.abs(dr), Math.abs(dc)) === 1 ? 0 : 1;
        assert.equal(
          get(modules, size, center + dr, center + dc),
          expected,
          `v${version} alignment at ${dr},${dc}`
        );
      }
    }
  }
});

test('format information: both copies agree and decode to level M plus the chosen mask', () => {
  for (const payload of PAYLOADS) {
    const { modules, size, version, codewords } = encodeCase(payload.text);
    const { a, b } = readFormatCopies(modules, size);
    assert.equal(a, b, `v${version} format copies differ`);
    const mask = maskFromFormat(a);
    assert.notEqual(mask, -1, `v${version} format word is not a valid level-M word`);

    // Rebuilding with the decoded mask must reproduce the symbol exactly.
    const rebuilt = buildMatrixForMask(version, codewords, mask);
    assert.deepEqual(
      Array.from(modules),
      Array.from(rebuilt.modules),
      `v${version} matrix does not match its own decoded mask ${mask}`
    );

    // And every other mask must produce a different format strip.
    for (let other = 0; other < 8; other++) {
      if (other !== mask) assert.notEqual(formatBits(other), a);
    }
  }
});

test('chosen mask minimizes the standard four-rule penalty', () => {
  for (const payload of PAYLOADS) {
    const { version, codewords, modules, size } = encodeCase(payload.text);
    const scores = [];
    for (let mask = 0; mask < 8; mask++) {
      const candidate = buildMatrixForMask(version, codewords, mask).modules;
      const score = penaltyScore(candidate, size);
      assert.equal(score, independentPenalty(candidate, size), `penalty mismatch, mask ${mask}`);
      scores.push(score);
    }

    const { a } = readFormatCopies(modules, size);
    const chosen = maskFromFormat(a);
    const best = Math.min(...scores);
    assert.equal(scores[chosen], best, `mask ${chosen} is not optimal: ${scores.join(', ')}`);
    for (let lower = 0; lower < chosen; lower++) {
      assert.ok(scores[lower] > best, `tie with lower mask ${lower} must break toward ${lower}`);
    }
  }
});

/* ------------------------------------------------------------------ */
/* External verification                                              */
/* ------------------------------------------------------------------ */

test(
  'every mask reproduces the reference encoder matrix',
  { skip: HAS_REFERENCE ? false : 'python qrcode reference not installed' },
  () => {
    const cases = PAYLOADS.map((payload) => {
      const { version, codewords } = encodeCase(payload.text);
      const masks = [];
      for (let mask = 0; mask < 8; mask++) {
        masks.push(Array.from(buildMatrixForMask(version, codewords, mask).modules));
      }
      return { text: payload.text, version, masks };
    });

    const script = `
import json, sys
import qrcode
import qrcode.util as u
from qrcode.constants import ERROR_CORRECT_M

cases = json.load(sys.stdin)
diffs = []
for case in cases:
    for mask in range(8):
        qr = qrcode.QRCode(version=case["version"], error_correction=ERROR_CORRECT_M,
                           box_size=1, border=0, mask_pattern=mask)
        qr.add_data(u.QRData(case["text"].encode("utf-8"), mode=u.MODE_8BIT_BYTE))
        qr.make(fit=False)
        ref = [1 if value else 0 for row in qr.modules for value in row]
        ours = case["masks"][mask]
        diffs.append(sum(1 for a, b in zip(ref, ours) if a != b))
print(json.dumps(diffs))
`;
    const stdout = execFileSync('python3', ['-c', script], {
      input: JSON.stringify(cases),
      encoding: 'utf8',
      env: PY_ENV,
      maxBuffer: 32 * 1024 * 1024,
    });
    const diffs = JSON.parse(stdout);
    assert.equal(diffs.length, cases.length * 8);
    assert.deepEqual(diffs, new Array(diffs.length).fill(0), `reference module diffs: ${diffs}`);
  }
);

test(
  'rendered symbols decode end-to-end from PNG',
  { skip: HAS_DECODER ? false : 'Pillow/zxing-cpp not installed' },
  () => {
    const cases = PAYLOADS.map((payload) => {
      const symbol = encodeQR(payload.text);
      return {
        text: payload.text,
        size: symbol.size,
        modules: Array.from(symbol.modules),
      };
    });

    const script = `
import json, sys
from PIL import Image
import zxingcpp

cases = json.load(sys.stdin)
SCALE, QUIET = 8, 4
results = []
for case in cases:
    n = case["size"]
    dim = (n + 2 * QUIET) * SCALE
    image = Image.new("L", (dim, dim), 255)
    pixels = image.load()
    modules = case["modules"]
    for row in range(n):
        for col in range(n):
            if modules[row * n + col]:
                x0 = (col + QUIET) * SCALE
                y0 = (row + QUIET) * SCALE
                for y in range(y0, y0 + SCALE):
                    for x in range(x0, x0 + SCALE):
                        pixels[x, y] = 0
    found = zxingcpp.read_barcodes(image)
    results.append({
        "text": found[0].text if found else None,
        "valid": bool(found[0].valid) if found else False,
        "ec_level": str(found[0].ec_level) if found else None,
    })
print(json.dumps(results))
`;
    const stdout = execFileSync('python3', ['-c', script], {
      input: JSON.stringify(cases),
      encoding: 'utf8',
      env: PY_ENV,
      maxBuffer: 32 * 1024 * 1024,
    });
    const results = JSON.parse(stdout);
    assert.equal(results.length, cases.length);
    for (let i = 0; i < cases.length; i++) {
      assert.equal(results[i].text, cases[i].text, `decoded payload ${i} (${PAYLOADS[i].label})`);
      assert.equal(results[i].valid, true, `decoder flagged payload ${i} invalid`);
      assert.equal(results[i].ec_level, 'M', `decoder read the wrong EC level for payload ${i}`);
    }
  }
);

/* ------------------------------------------------------------------ */
/* SVG renderer                                                       */
/* ------------------------------------------------------------------ */

test('SVG is self-contained and uses a single crisp path', () => {
  const svg = qrToSvg(URL59);
  assert.ok(svg.startsWith('<svg '), 'must start with an <svg> element');
  assert.match(svg, /xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.match(svg, /width="280"/);
  assert.match(svg, /height="280"/);
  // v4 = 33 modules, default margin 4 -> 41 user units.
  assert.match(svg, /viewBox="0 0 41 41"/);
  assert.match(svg, /shape-rendering="crispEdges"/);
  assert.equal((svg.match(/<path/g) || []).length, 1, 'exactly one path');
  assert.equal((svg.match(/<rect/g) || []).length, 1, 'exactly one background rect');
  assert.match(svg, /fill="#111111"/);
  assert.match(svg, /fill="#ffffff"/);
  assert.doesNotMatch(svg, /href=|<image|<script/, 'must not reference external resources');
  assert.ok(svg.endsWith('</svg>'));
});

test('SVG path geometry maps exactly onto the module matrix', () => {
  const margin = 4;
  const { modules, size } = encodeQR(URL59);
  const svg = qrToSvg(URL59, { margin });
  const pathData = svg.match(/<path[^>]* d="([^"]+)"/)[1];

  const rebuilt = new Uint8Array(size * size);
  let covered = 0;
  const token = /M(\d+) (\d+)h(\d+)v1H(\d+)z/g;
  let match;
  while ((match = token.exec(pathData)) !== null) {
    const x = Number(match[1]);
    const y = Number(match[2]);
    const width = Number(match[3]);
    const closeX = Number(match[4]);
    assert.equal(closeX, x, 'H command must return to the run start');
    assert.ok(width >= 1);
    assert.ok(x >= margin && y >= margin, 'path must respect the quiet zone');
    assert.ok(x + width <= margin + size && y + 1 <= margin + size, 'path must stay inside viewBox');

    for (let col = x - margin; col < x - margin + width; col++) {
      const index = (y - margin) * size + col;
      assert.equal(rebuilt[index], 0, `module (${y - margin},${col}) painted twice`);
      rebuilt[index] = 1;
      covered++;
    }
  }

  assert.equal(pathData.replace(token, ''), '', 'path contains unexpected commands');
  assert.equal(covered, Array.from(modules).reduce((sum, value) => sum + value, 0), 'dark module count');
  assert.deepEqual(Array.from(rebuilt), Array.from(modules), 'SVG and matrix disagree');
});

test(
  'SVG output scans from a rasterized render at the default size',
  { skip: HAS_DECODER && HAS_IMAGEMAGICK ? false : 'ImageMagick/Pillow/zxing-cpp not installed' },
  () => {
    const dir = fs.mkdtempSync(path.join(HERE, '.svg-scan-'));
    try {
      const svgPath = path.join(dir, 'qr.svg');
      const pngPath = path.join(dir, 'qr.png');
      fs.writeFileSync(svgPath, qrToSvg(PAIR_URL)); // default 280x280
      execFileSync('convert', [svgPath, pngPath], { stdio: 'pipe' });

      const script = `
import json, sys
from PIL import Image
import zxingcpp

found = zxingcpp.read_barcodes(Image.open(sys.argv[1]).convert("L"))
print(json.dumps({
    "text": found[0].text if found else None,
    "ec_level": str(found[0].ec_level) if found else None,
    "valid": bool(found[0].valid) if found else False,
}))
`;
      const decoded = JSON.parse(
        execFileSync('python3', ['-c', script, pngPath], { encoding: 'utf8', env: PY_ENV })
      );
      assert.equal(decoded.text, PAIR_URL);
      assert.equal(decoded.ec_level, 'M');
      assert.equal(decoded.valid, true);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
);

test('SVG options control margin, colours, rounded modules and background', () => {
  const rounded = qrToSvg(URL59, {
    size: 512,
    margin: 2,
    fg: '#ff0044',
    bg: '#101010',
    radius: 0.35,
  });
  assert.match(rounded, /width="512"/);
  assert.match(rounded, /height="512"/);
  assert.match(rounded, /viewBox="0 0 37 37"/);
  assert.match(rounded, /fill="#ff0044"/);
  assert.match(rounded, /fill="#101010"/);
  assert.match(rounded, /a0\.35 0\.35/, 'rounded modules use arcs');
  const darkCount = Array.from(encodeQR(URL59).modules).reduce((sum, value) => sum + value, 0);
  assert.equal((rounded.match(/z/g) || []).length, darkCount, 'one closed shape per dark module');
  assert.equal((rounded.match(/<path/g) || []).length, 1);

  const transparent = qrToSvg(URL59, { bg: 'none' });
  assert.doesNotMatch(transparent, /<rect/);

  assert.throws(() => qrToSvg(URL59, { size: 0 }), RangeError);
  assert.throws(() => qrToSvg(URL59, { margin: -1 }), RangeError);
});

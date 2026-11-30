/**
 * Zero-dependency client-side QR Code encoder (ISO/IEC 18004, Byte mode,
 * Error Correction Level M, Versions 1–6) with crisp SVG rendering for
 * custom-room lobby invite links.
 */

interface VersionSpec {
  version: number;
  size: number;
  dataCodewords: number;
  ecPerBlock: number;
  blocks: number;
  alignmentCenters: readonly number[];
}

// Level M (15% recovery) capacities in Byte mode for Versions 1–6 (up to 106 UTF-8 bytes).
const VERSION_SPECS: readonly VersionSpec[] = [
  { version: 1, size: 21, dataCodewords: 16, ecPerBlock: 10, blocks: 1, alignmentCenters: [] },
  { version: 2, size: 25, dataCodewords: 28, ecPerBlock: 16, blocks: 1, alignmentCenters: [6, 18] },
  { version: 3, size: 29, dataCodewords: 44, ecPerBlock: 26, blocks: 1, alignmentCenters: [6, 22] },
  { version: 4, size: 33, dataCodewords: 64, ecPerBlock: 18, blocks: 2, alignmentCenters: [6, 26] },
  { version: 5, size: 37, dataCodewords: 86, ecPerBlock: 24, blocks: 2, alignmentCenters: [6, 30] },
  { version: 6, size: 41, dataCodewords: 108, ecPerBlock: 16, blocks: 4, alignmentCenters: [6, 34] },
];

// GF(256) with primitive polynomial 0x11d (x^8 + x^4 + x^3 + x^2 + 1).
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
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255]!;
}

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a]! + GF_LOG[b]!]!;
}

function rsGenerator(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    const factor = GF_EXP[i]!;
    for (let j = 0; j < poly.length; j++) {
      next[j] = (next[j] ?? 0) ^ poly[j]!;
      next[j + 1] = (next[j + 1] ?? 0) ^ gfMul(poly[j]!, factor);
    }
    poly = next;
  }
  return poly;
}

function rsEncode(data: Uint8Array, ecCount: number): Uint8Array {
  const gen = rsGenerator(ecCount);
  const rem = new Uint8Array(ecCount);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i]! ^ rem[0]!;
    rem.copyWithin(0, 1);
    rem[ecCount - 1] = 0;
    for (let j = 0; j < ecCount; j++) {
      rem[j] = (rem[j] ?? 0) ^ gfMul(gen[j + 1]!, factor);
    }
  }
  return rem;
}

function chooseVersion(byteLen: number): VersionSpec {
  // Byte mode header = 4 mode bits + 8 count bits = 12 bits (+ 4 terminator bits = 2 bytes overhead).
  for (const spec of VERSION_SPECS) {
    if (byteLen + 2 <= spec.dataCodewords) return spec;
  }
  throw new RangeError(
    `QR payload too long (${byteLen} bytes; max supported is ${VERSION_SPECS[VERSION_SPECS.length - 1]!.dataCodewords - 2})`,
  );
}

function buildCodewords(bytes: Uint8Array, spec: VersionSpec): Uint8Array {
  const bits: number[] = [];
  const pushBits = (value: number, width: number) => {
    for (let i = width - 1; i >= 0; i--) bits.push((value >>> i) & 1);
  };

  // Mode indicator 0100 (Byte mode) + 8-bit character count (Versions 1–9).
  pushBits(0b0100, 4);
  pushBits(bytes.length, 8);
  for (const b of bytes) pushBits(b, 8);

  const totalDataBits = spec.dataCodewords * 8;
  const terminator = Math.min(4, totalDataBits - bits.length);
  for (let i = 0; i < terminator; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const data = new Uint8Array(spec.dataCodewords);
  for (let i = 0; i < bits.length / 8; i++) {
    let val = 0;
    for (let b = 0; b < 8; b++) val = (val << 1) | bits[i * 8 + b]!;
    data[i] = val;
  }
  const padBytes = [0xec, 0x11];
  for (let i = bits.length / 8, p = 0; i < spec.dataCodewords; i++, p ^= 1) {
    data[i] = padBytes[p]!;
  }

  // Split into equal blocks (all Level M specs for V1–V6 have equal block sizes).
  const blockSize = spec.dataCodewords / spec.blocks;
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  for (let b = 0; b < spec.blocks; b++) {
    const slice = data.subarray(b * blockSize, (b + 1) * blockSize);
    dataBlocks.push(slice);
    ecBlocks.push(rsEncode(slice, spec.ecPerBlock));
  }

  const out = new Uint8Array(spec.dataCodewords + spec.blocks * spec.ecPerBlock);
  let idx = 0;
  for (let i = 0; i < blockSize; i++) {
    for (let b = 0; b < spec.blocks; b++) out[idx++] = dataBlocks[b]![i]!;
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (let b = 0; b < spec.blocks; b++) out[idx++] = ecBlocks[b]![i]!;
  }
  return out;
}

function createEmptyGrid(size: number): { modules: boolean[][]; reserved: boolean[][] } {
  return {
    modules: Array.from({ length: size }, () => Array<boolean>(size).fill(false)),
    reserved: Array.from({ length: size }, () => Array<boolean>(size).fill(false)),
  };
}

function setFunctionModule(
  modules: boolean[][],
  reserved: boolean[][],
  row: number,
  col: number,
  dark: boolean,
): void {
  if (row < 0 || col < 0 || row >= modules.length || col >= modules.length) return;
  modules[row]![col] = dark;
  reserved[row]![col] = true;
}

function drawFinder(modules: boolean[][], reserved: boolean[][], top: number, left: number): void {
  for (let r = -1; r <= 7; r++) {
    for (let c = -1; c <= 7; c++) {
      const dark =
        r >= 0 &&
        r <= 6 &&
        c >= 0 &&
        c <= 6 &&
        (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4));
      setFunctionModule(modules, reserved, top + r, left + c, dark);
    }
  }
}

function drawAlignment(modules: boolean[][], reserved: boolean[][], cy: number, cx: number): void {
  for (let r = -2; r <= 2; r++) {
    for (let c = -2; c <= 2; c++) {
      const dark = Math.max(Math.abs(r), Math.abs(c)) !== 1;
      setFunctionModule(modules, reserved, cy + r, cx + c, dark);
    }
  }
}

function reserveFormatAreas(modules: boolean[][], reserved: boolean[][], size: number): void {
  for (let i = 0; i < 9; i++) {
    if (i !== 6) {
      reserved[8]![i] = true;
      reserved[i]![8] = true;
    }
  }
  for (let i = 0; i < 8; i++) {
    reserved[8]![size - 1 - i] = true;
    reserved[size - 1 - i]![8] = true;
  }
  // Dark module always at (4 * version + 9, 8) = (size - 8, 8).
  setFunctionModule(modules, reserved, size - 8, 8, true);
}

function formatInfoBits(mask: number): number {
  // Error correction Level M = 00 (2-bit indicator).
  const data = (0b00 << 3) | (mask & 0b111);
  let rem = data << 10;
  const poly = 0b10100110111;
  for (let i = 4; i >= 0; i--) {
    if ((rem >>> (i + 10)) & 1) rem ^= poly << i;
  }
  return ((data << 10) | rem) ^ 0b101010000010010;
}

function writeFormatInfo(modules: boolean[][], mask: number): void {
  const size = modules.length;
  const bits = formatInfoBits(mask);
  const bit = (i: number) => ((bits >>> i) & 1) === 1;

  for (let i = 0; i <= 5; i++) modules[8]![i] = bit(14 - i);
  modules[8]![7] = bit(8);
  modules[8]![8] = bit(7);
  modules[7]![8] = bit(6);
  for (let i = 9; i < 15; i++) modules[14 - i]![8] = bit(14 - i);

  for (let i = 0; i < 8; i++) modules[8]![size - 1 - i] = bit(i);
  for (let i = 8; i < 15; i++) modules[size - 15 + i]![8] = bit(i);
}

function maskBit(mask: number, row: number, col: number): boolean {
  switch (mask) {
    case 0:
      return (row + col) % 2 === 0;
    case 1:
      return row % 2 === 0;
    case 2:
      return col % 3 === 0;
    case 3:
      return (row + col) % 3 === 0;
    case 4:
      return (Math.floor(row / 2) + Math.floor(col / 3)) % 2 === 0;
    case 5:
      return ((row * col) % 2) + ((row * col) % 3) === 0;
    case 6:
      return (((row * col) % 2) + ((row * col) % 3)) % 2 === 0;
    default:
      return (((row + col) % 2) + ((row * col) % 3)) % 2 === 0;
  }
}

function penaltyScore(modules: boolean[][]): number {
  const n = modules.length;
  let score = 0;
  // Rule 1: runs of 5+ same-colored modules in rows and columns.
  for (let r = 0; r < n; r++) {
    let runColor = modules[r]![0]!;
    let runLen = 1;
    for (let c = 1; c < n; c++) {
      if (modules[r]![c] === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) score += 3 + (runLen - 5);
        runColor = modules[r]![c]!;
        runLen = 1;
      }
    }
    if (runLen >= 5) score += 3 + (runLen - 5);
  }
  for (let c = 0; c < n; c++) {
    let runColor = modules[0]![c]!;
    let runLen = 1;
    for (let r = 1; r < n; r++) {
      if (modules[r]![c] === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) score += 3 + (runLen - 5);
        runColor = modules[r]![c]!;
        runLen = 1;
      }
    }
    if (runLen >= 5) score += 3 + (runLen - 5);
  }
  // Rule 2: 2x2 blocks of same color.
  for (let r = 0; r < n - 1; r++) {
    for (let c = 0; c < n - 1; c++) {
      const v = modules[r]![c];
      if (v === modules[r]![c + 1] && v === modules[r + 1]![c] && v === modules[r + 1]![c + 1]) {
        score += 3;
      }
    }
  }
  return score;
}

/** Encodes a UTF-8 string into a square boolean QR matrix (`true` = dark module). */
export function encodeQrMatrix(text: string): boolean[][] {
  const bytes = new TextEncoder().encode(text);
  const spec = chooseVersion(bytes.length);
  const codewords = buildCodewords(bytes, spec);
  const size = spec.size;

  const { modules, reserved } = createEmptyGrid(size);
  drawFinder(modules, reserved, 0, 0);
  drawFinder(modules, reserved, 0, size - 7);
  drawFinder(modules, reserved, size - 7, 0);

  // Timing patterns.
  for (let i = 8; i < size - 8; i++) {
    const dark = i % 2 === 0;
    setFunctionModule(modules, reserved, 6, i, dark);
    setFunctionModule(modules, reserved, i, 6, dark);
  }

  // Alignment patterns (skipping corners occupied by finders).
  for (const r of spec.alignmentCenters) {
    for (const c of spec.alignmentCenters) {
      if (reserved[r]![c]) continue;
      drawAlignment(modules, reserved, r, c);
    }
  }

  reserveFormatAreas(modules, reserved, size);

  // Place data + EC bits in standard upward/downward 2-column zigzag.
  let bitIndex = 0;
  const totalBits = codewords.length * 8;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    const upward = ((right + 1) & 2) === 0;
    for (let vert = 0; vert < size; vert++) {
      const row = upward ? size - 1 - vert : vert;
      for (let dx = 0; dx < 2; dx++) {
        const col = right - dx;
        if (reserved[row]![col]) continue;
        let dark = false;
        if (bitIndex < totalBits) {
          dark = ((codewords[bitIndex >>> 3]! >>> (7 - (bitIndex & 7))) & 1) === 1;
          bitIndex++;
        }
        modules[row]![col] = dark;
      }
    }
  }

  // Select mask 0–7 with lowest penalty score.
  let bestMask = 0;
  let bestScore = Infinity;
  let bestGrid: boolean[][] = modules;

  for (let mask = 0; mask < 8; mask++) {
    const candidate = modules.map((row, r) =>
      row.map((val, c) => (reserved[r]![c] ? val : val !== maskBit(mask, r, c))),
    );
    writeFormatInfo(candidate, mask);
    const score = penaltyScore(candidate);
    if (score < bestScore) {
      bestScore = score;
      bestMask = mask;
      bestGrid = candidate;
    }
  }

  // Ensure format info matches winning mask.
  writeFormatInfo(bestGrid, bestMask);
  return bestGrid;
}

export interface QrSvgOptions {
  /** Pixel width/height attribute on the SVG element (default 200). */
  size?: number;
  /** Quiet-zone border in modules (ISO minimum is 4; default 4). */
  quietZone?: number;
  /** Dark module fill color (default `#111827`). */
  darkColor?: string;
  /** Background fill color (default `#ffffff`). */
  lightColor?: string;
  /** Accessible label for screen readers. */
  ariaLabel?: string;
}

function escapeXmlAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/** Renders a scannable, self-contained SVG QR code string. */
export function renderQrSvg(text: string, options: QrSvgOptions = {}): string {
  const matrix = encodeQrMatrix(text);
  const quiet = Math.max(0, Math.floor(options.quietZone ?? 4));
  const pixelSize = Math.max(64, Math.floor(options.size ?? 200));
  const darkColor = options.darkColor ?? "#111827";
  const lightColor = options.lightColor ?? "#ffffff";
  const label = options.ariaLabel ?? "Room invite QR code";
  const dim = matrix.length + quiet * 2;

  const segments: string[] = [];
  for (let r = 0; r < matrix.length; r++) {
    for (let c = 0; c < matrix.length; c++) {
      if (matrix[r]![c]) {
        segments.push(`M${c + quiet},${r + quiet}h1v1h-1z`);
      }
    }
  }

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${escapeXmlAttr(label)}" ` +
    `width="${pixelSize}" height="${pixelSize}" viewBox="0 0 ${dim} ${dim}" shape-rendering="crispEdges">` +
    `<rect width="${dim}" height="${dim}" fill="${escapeXmlAttr(lightColor)}"/>` +
    `<path d="${segments.join("")}" fill="${escapeXmlAttr(darkColor)}"/>` +
    `</svg>`
  );
}

/** Builds the canonical custom-room invite URL consumed by `online.ts` (`#/join/<code>`). */
export function buildRoomInviteUrl(
  origin: string,
  inviteCode: string,
  pathname = "/",
): string {
  const cleanOrigin = origin.replace(/\/+$/, "");
  const cleanPath = pathname.startsWith("/") ? pathname : `/${pathname}`;
  return `${cleanOrigin}${cleanPath}#/join/${encodeURIComponent(inviteCode)}`;
}

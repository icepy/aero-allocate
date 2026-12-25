// Minimal QR Code encoder: byte mode, ECC level L, versions 1-9.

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

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGenerator(degree: number): number[] {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], GF_EXP[i]);
    }
    poly = next;
  }
  return poly;
}

function rsEncode(data: number[], ecCount: number): number[] {
  const gen = rsGenerator(ecCount);
  const res = new Array(ecCount).fill(0);
  for (const byte of data) {
    const factor = byte ^ res[0];
    for (let i = 0; i < ecCount - 1; i++) {
      res[i] = res[i + 1] ^ gfMul(gen[i + 1], factor);
    }
    res[ecCount - 1] = gfMul(gen[ecCount], factor);
  }
  return res;
}

// [total codewords, EC codewords per block, block count] for ECC level L.
const VERSIONS_L: [number, number, number][] = [
  [26, 7, 1],
  [44, 10, 1],
  [70, 15, 1],
  [100, 20, 1],
  [134, 26, 1],
  [172, 18, 2],
  [196, 20, 2],
  [242, 24, 2],
  [292, 30, 2],
];

const ALIGN_POS: number[][] = [
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
];

function bitLength(n: number): number {
  let len = 0;
  while (n !== 0) {
    len++;
    n >>>= 1;
  }
  return len;
}

function bchFormat(data: number): number {
  let d = data << 10;
  while (bitLength(d) - bitLength(0x537) >= 0) {
    d ^= 0x537 << (bitLength(d) - bitLength(0x537));
  }
  return ((data << 10) | d) ^ 0x5412;
}

function bchVersion(version: number): number {
  let d = version << 12;
  while (bitLength(d) - bitLength(0x1f25) >= 0) {
    d ^= 0x1f25 << (bitLength(d) - bitLength(0x1f25));
  }
  return (version << 12) | d;
}

function buildDataCodewords(bytes: Uint8Array, dataCw: number): number[] {
  const bits: number[] = [];
  const push = (value: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((value >>> i) & 1);
  };
  push(0b0100, 4);
  push(bytes.length, 8);
  for (const b of bytes) push(b, 8);
  const capacity = dataCw * 8;
  for (let i = 0; i < 4 && bits.length < capacity; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);
  const out: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let v = 0;
    for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j];
    out.push(v);
  }
  const pads = [0xec, 0x11];
  let p = 0;
  while (out.length < dataCw) {
    out.push(pads[p % 2]);
    p++;
  }
  return out;
}

function placeFinder(m: (boolean | null)[][], row: number, col: number) {
  const size = m.length;
  for (let r = -1; r <= 7; r++) {
    for (let c = -1; c <= 7; c++) {
      const rr = row + r;
      const cc = col + c;
      if (rr < 0 || rr >= size || cc < 0 || cc >= size) continue;
      const inCore = r >= 0 && r <= 6 && c >= 0 && c <= 6;
      const dark =
        inCore &&
        (r === 0 ||
          r === 6 ||
          c === 0 ||
          c === 6 ||
          (r >= 2 && r <= 4 && c >= 2 && c <= 4));
      m[rr][cc] = dark;
    }
  }
}

function placeAlignment(m: (boolean | null)[][], row: number, col: number) {
  for (let r = -2; r <= 2; r++) {
    for (let c = -2; c <= 2; c++) {
      m[row + r][col + c] = Math.max(Math.abs(r), Math.abs(c)) !== 1;
    }
  }
}

function maskBit(mask: number, i: number, j: number): boolean {
  switch (mask) {
    case 0:
      return (i + j) % 2 === 0;
    case 1:
      return i % 2 === 0;
    case 2:
      return j % 3 === 0;
    case 3:
      return (i + j) % 3 === 0;
    case 4:
      return (Math.floor(i / 2) + Math.floor(j / 3)) % 2 === 0;
    case 5:
      return ((i * j) % 2) + ((i * j) % 3) === 0;
    case 6:
      return (((i * j) % 2) + ((i * j) % 3)) % 2 === 0;
    case 7:
      return (((i * j) % 3) + ((i + j) % 2)) % 2 === 0;
    default:
      return false;
  }
}

function placeData(
  m: (boolean | null)[][],
  codewords: number[],
  mask: number,
) {
  const size = m.length;
  let bitIndex = 7;
  let byteIndex = 0;
  let row = size - 1;
  let inc = -1;
  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    for (;;) {
      for (let c = 0; c < 2; c++) {
        const cc = col - c;
        if (m[row][cc] === null) {
          let dark = false;
          if (byteIndex < codewords.length) {
            dark = ((codewords[byteIndex] >>> bitIndex) & 1) === 1;
          }
          if (maskBit(mask, row, cc)) dark = !dark;
          m[row][cc] = dark;
          bitIndex--;
          if (bitIndex === -1) {
            byteIndex++;
            bitIndex = 7;
          }
        }
      }
      row += inc;
      if (row < 0 || row >= size) {
        row -= inc;
        inc = -inc;
        break;
      }
    }
  }
}

function placeFormat(m: (boolean | null)[][], mask: number, size: number) {
  const bits = bchFormat((1 << 3) | mask);
  for (let i = 0; i < 15; i++) {
    const bit = ((bits >> i) & 1) === 1;
    if (i < 6) m[i][8] = bit;
    else if (i === 6) m[7][8] = bit;
    else if (i === 7) m[8][8] = bit;
    else if (i === 8) m[8][7] = bit;
    else m[8][14 - i] = bit;
  }
  for (let i = 0; i < 8; i++) {
    const bit = ((bits >> i) & 1) === 1;
    m[8][size - 1 - i] = bit;
  }
  for (let i = 8; i < 15; i++) {
    const bit = ((bits >> i) & 1) === 1;
    m[size - 15 + i][8] = bit;
  }
  m[size - 8][8] = true;
}

function penalty(m: (boolean | null)[][]): number {
  const size = m.length;
  let score = 0;
  for (let r = 0; r < size; r++) {
    let run = 1;
    for (let c = 1; c < size; c++) {
      if (m[r][c] === m[r][c - 1]) run++;
      else {
        if (run >= 5) score += run - 2;
        run = 1;
      }
    }
    if (run >= 5) score += run - 2;
  }
  for (let c = 0; c < size; c++) {
    let run = 1;
    for (let r = 1; r < size; r++) {
      if (m[r][c] === m[r - 1][c]) run++;
      else {
        if (run >= 5) score += run - 2;
        run = 1;
      }
    }
    if (run >= 5) score += run - 2;
  }
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const v = m[r][c];
      if (
        v === m[r][c + 1] &&
        v === m[r + 1][c] &&
        v === m[r + 1][c + 1]
      ) {
        score += 3;
      }
    }
  }
  const pattern = [true, false, true, true, true, false, true];
  const matches = (get: (k: number) => boolean | null, start: number) => {
    for (let k = 0; k < 7; k++) {
      if (get(start + k) !== pattern[k]) return false;
    }
    let before = true;
    for (let k = 1; k <= 4; k++) {
      if (start - k < 0 || get(start - k)) before = false;
    }
    let after = true;
    for (let k = 1; k <= 4; k++) {
      if (start + 6 + k >= size || get(start + 6 + k)) after = false;
    }
    return before || after;
  };
  for (let r = 0; r < size; r++) {
    for (let c = 0; c <= size - 7; c++) {
      if (matches((k) => m[r][k], c)) score += 40;
    }
  }
  for (let c = 0; c < size; c++) {
    for (let r = 0; r <= size - 7; r++) {
      if (matches((k) => m[k][c], r)) score += 40;
    }
  }
  let dark = 0;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (m[r][c]) dark++;
    }
  }
  const ratio = (dark * 100) / (size * size);
  score += Math.floor(Math.abs(ratio - 50) / 5) * 10;
  return score;
}

export function encodeQr(text: string): boolean[][] {
  const bytes = new TextEncoder().encode(text);
  let version = 0;
  for (let v = 1; v <= VERSIONS_L.length; v++) {
    const [total, ec, blocks] = VERSIONS_L[v - 1];
    const dataCw = total - ec * blocks;
    if (bytes.length <= dataCw - 2) {
      version = v;
      break;
    }
  }
  if (!version) throw new Error("QR payload too long");
  const [total, ecPerBlock, blocks] = VERSIONS_L[version - 1];
  const dataCw = total - ecPerBlock * blocks;
  const codewords = buildDataCodewords(bytes, dataCw);
  const blockSize = dataCw / blocks;
  const dataBlocks: number[][] = [];
  const ecBlocks: number[][] = [];
  for (let b = 0; b < blocks; b++) {
    const block = codewords.slice(b * blockSize, (b + 1) * blockSize);
    dataBlocks.push(block);
    ecBlocks.push(rsEncode(block, ecPerBlock));
  }
  const final: number[] = [];
  for (let i = 0; i < blockSize; i++) {
    for (let b = 0; b < blocks; b++) final.push(dataBlocks[b][i]);
  }
  for (let i = 0; i < ecPerBlock; i++) {
    for (let b = 0; b < blocks; b++) final.push(ecBlocks[b][i]);
  }
  const size = 17 + version * 4;
  const modules: (boolean | null)[][] = Array.from({ length: size }, () =>
    new Array(size).fill(null),
  );
  placeFinder(modules, 0, 0);
  placeFinder(modules, 0, size - 7);
  placeFinder(modules, size - 7, 0);
  for (let i = 8; i < size - 8; i++) {
    modules[6][i] = i % 2 === 0;
    modules[i][6] = i % 2 === 0;
  }
  const pos = ALIGN_POS[version - 1];
  for (const r of pos) {
    for (const c of pos) {
      if (
        (r === 6 && c === 6) ||
        (r === 6 && c === size - 7) ||
        (r === size - 7 && c === 6)
      ) {
        continue;
      }
      placeAlignment(modules, r, c);
    }
  }
  for (let i = 0; i < 9; i++) {
    if (modules[8][i] === null) modules[8][i] = false;
    if (modules[i][8] === null) modules[i][8] = false;
  }
  for (let i = 0; i < 8; i++) {
    if (modules[8][size - 1 - i] === null) modules[8][size - 1 - i] = false;
    if (modules[size - 1 - i][8] === null) modules[size - 1 - i][8] = false;
  }
  modules[size - 8][8] = true;
  if (version >= 7) {
    const bits = bchVersion(version);
    for (let i = 0; i < 18; i++) {
      const bit = ((bits >> i) & 1) === 1;
      modules[Math.floor(i / 3)][(i % 3) + size - 11] = bit;
      modules[(i % 3) + size - 11][Math.floor(i / 3)] = bit;
    }
  }
  let best: (boolean | null)[][] | null = null;
  let bestScore = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    const m = modules.map((row) => row.slice());
    placeData(m, final, mask);
    placeFormat(m, mask, size);
    const score = penalty(m);
    if (score < bestScore) {
      bestScore = score;
      best = m;
    }
  }
  return best as boolean[][];
}

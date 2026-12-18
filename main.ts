import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import { join } from 'node:path';

/* CRUCIBLE15 build entry: copies the static game into /output, renders
   three screenshot scenes of the table, and writes dossier.json.
   No network, no dependencies — the PNG encoder below is self-contained. */

const CAPS = {
  game_max_bytes: 4194304,
  game_max_files: 993,
  screenshots_max: 4,
  screenshot_max_bytes: 262144,
  screenshot_max_long_side: 1280,
  screenshot_min_short_side: 480,
  text_max_bytes: 163840
};

const META = {
  title: 'CRUCIBLE15',
  pitch: 'A seven-heat card duel against Vesper, the Cold Smith: pick up to three cards, pay their energy, and forge a raw total of exactly fifteen. One point more and your crucible cracks. Pairs, runs and flushes add heat; Ember burns, Tide mends, Thorn shields and Star feeds tomorrow energy. Between heats the coals offer boons that bend the rest of the duel.',
  how_to_play: [
    'Each heat you are dealt five cards (values 2-9) in four suits: Ember, Tide, Thorn, Star.',
    'Select up to three cards whose energy costs fit your budget (6 energy, more with boons).',
    'Raw total exactly 15 is a CRUCIBLE: +6 heat and heal 3. Over 15 cracks: heat 0 and you take 4.',
    'Combos add heat: pair +2, flush +3, run +4, trio +5. Ember cards add +1 heat each.',
    'Tide mends 1 HP each, Thorn grants 2 shield each, Star carries +1 energy into the next heat.',
    'Vesper then reveals her own forge. Higher heat wounds the other smith by the difference.',
    'After each heat choose one of three boons. Win by dropping Vesper to 0 HP, or by leading on HP after seven heats.',
    'You may redraw your hand once per heat. Her intent line telegraphs how hot her best line is.'
  ],
  controls: 'Mouse or touch: click cards, Redraw, Clear, Lock the forge. Keyboard: 1-5 toggle cards, Enter locks, R redraws, C clears, M mutes, 1-3 choose boons. Export PNG renders a keepsake of the current table.',
  notes: 'Fully offline static game: game/index.html + style.css + game.js, no dependencies, no external requests, synthesized WebAudio sound. Deterministic staged scenes via ?shot=title, ?shot=table, ?shot=boon, ?shot=result. Rival AI searches every legal subset each heat. Screenshots are rendered by this build entry from the same palette, cards and staged hands as the game.'
};

const outDir = process.argv[2] || '/output';
mkdirSync(outDir, { recursive: true });
cpSync('game', join(outDir, 'game'), { recursive: true });
mkdirSync(join(outDir, 'screenshots'), { recursive: true });
if (existsSync('screenshots')) {
  cpSync('screenshots', join(outDir, 'screenshots'), { recursive: true });
}

/* ---------------- tiny PNG renderer for screenshot scenes ---------------- */
const FONT = {
  A:['01110','10001','10001','11111','10001','10001','10001'],
  B:['11110','10001','10001','11110','10001','10001','11110'],
  C:['01110','10001','10000','10000','10000','10001','01110'],
  D:['11100','10010','10001','10001','10001','10010','11100'],
  E:['11111','10000','10000','11110','10000','10000','11111'],
  F:['11111','10000','10000','11110','10000','10000','10000'],
  G:['01110','10001','10000','10111','10001','10001','01111'],
  H:['10001','10001','10001','11111','10001','10001','10001'],
  I:['01110','00100','00100','00100','00100','00100','01110'],
  K:['10001','10010','10100','11000','10100','10010','10001'],
  L:['10000','10000','10000','10000','10000','10000','11111'],
  M:['10001','11011','10101','10101','10001','10001','10001'],
  N:['10001','11001','10101','10011','10001','10001','10001'],
  O:['01110','10001','10001','10001','10001','10001','01110'],
  P:['11110','10001','10001','11110','10000','10000','10000'],
  R:['11110','10001','10001','11110','10100','10010','10001'],
  S:['01111','10000','10000','01110','00001','00001','11110'],
  T:['11111','00100','00100','00100','00100','00100','00100'],
  U:['10001','10001','10001','10001','10001','10001','01110'],
  V:['10001','10001','10001','10001','10001','01010','00100'],
  W:['10001','10001','10001','10101','10101','11011','10001'],
  X:['10001','01010','00100','00100','00100','01010','10001'],
  Y:['10001','10001','01010','00100','00100','00100','00100'],
  '0':['01110','10001','10011','10101','11001','10001','01110'],
  '1':['00100','01100','00100','00100','00100','00100','01110'],
  '2':['01110','10001','00001','00110','01000','10000','11111'],
  '3':['11111','00010','00100','00010','00001','10001','01110'],
  '4':['00010','00110','01010','10010','11111','00010','00010'],
  '5':['11111','10000','11110','00001','00001','10001','01110'],
  '7':['11111','00001','00010','00100','01000','01000','01000'],
  '9':['01110','10001','10001','01111','00001','00010','01100'],
  '-':['00000','00000','00000','01110','00000','00000','00000'],
  '+':['00000','00100','00100','01110','00100','00100','00000'],
  '=':['00000','00000','11111','00000','11111','00000','00000'],
  '/':['00001','00010','00010','00100','01000','01000','10000'],
  '!':['00100','00100','00100','00100','00100','00000','00100'],
  ' ':['00000','00000','00000','00000','00000','00000','00000']
};
const W = 1280, H = 720;
type RGB = [number, number, number];
function makeCanvas() { return new Uint8Array(W * H * 3); }
function px(c: Uint8Array, x: number, y: number, col: RGB) {
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const i = (y * W + x) * 3;
  c[i] = col[0]; c[i + 1] = col[1]; c[i + 2] = col[2];
}
function rect(c: Uint8Array, x0: number, y0: number, w: number, h: number, col: RGB) {
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) px(c, x, y, col);
}
function roundRect(c: Uint8Array, x0: number, y0: number, w: number, h: number, r: number, col: RGB) {
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) {
    const dx = Math.max(x0 + r - x, 0, x - (x0 + w - r - 1));
    const dy = Math.max(y0 + r - y, 0, y - (y0 + h - r - 1));
    if (dx * dx + dy * dy <= r * r) px(c, x, y, col);
  }
}
function circle(c: Uint8Array, cx: number, cy: number, r: number, col: RGB) {
  for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) {
    if ((x - cx) * (x - cx) + (y - cy) * (y - cy) <= r * r) px(c, x, y, col);
  }
}
function ring(c: Uint8Array, cx: number, cy: number, r: number, t: number, col: RGB) {
  for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) {
    const d = Math.sqrt((x - cx) * (x - cx) + (y - cy) * (y - cy));
    if (d <= r && d >= r - t) px(c, x, y, col);
  }
}
function textW(s: string, scale: number) { return s.length * 6 * scale - scale; }
function drawText(c: Uint8Array, s: string, cx: number, y: number, scale: number, col: RGB) {
  let x = Math.round(cx - textW(s, scale) / 2);
  for (const ch of s.toUpperCase()) {
    const glyph = FONT[ch] || FONT[' '];
    for (let gy = 0; gy < 7; gy++) for (let gx = 0; gx < 5; gx++) {
      if (glyph[gy][gx] === '1') rect(c, x + gx * scale, y + gy * scale, scale, scale, col);
    }
    x += 6 * scale;
  }
}
function background(c: Uint8Array) {
  for (let y = 0; y < H; y++) {
    const t = y / H;
    const col: RGB = [Math.round(44 - 26 * t), Math.round(21 - 10 * t), Math.round(56 - 32 * t)];
    rect(c, 0, y, W, 1, col);
  }
  for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) {
    const dx = x - 640, dy = y - 340;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d < 470) {
      const a = (1 - d / 470) * 0.34;
      const i = (y * W + x) * 3;
      c[i] = Math.min(255, c[i] + 255 * a);
      c[i + 1] = Math.min(255, c[i + 1] + 140 * a);
      c[i + 2] = Math.min(255, c[i + 2] + 60 * a);
    }
  }
  let s = 1507;
  const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
  for (let i = 0; i < 110; i++) {
    circle(c, Math.floor(rnd() * W), Math.floor(rnd() * H), rnd() < 0.2 ? 2 : 1, [255, 220, 170]);
  }
}
const SUIT_COL: Record<string, RGB> = {
  EMBER: [224, 74, 26], TIDE: [18, 128, 156], THORN: [46, 139, 61], STAR: [123, 63, 212]
};
function drawCard(c: Uint8Array, cx: number, cy: number, value: number, suit: string, lifted: boolean) {
  const w = 150, h = 210, x0 = cx - w / 2, y0 = cy - h / 2 - (lifted ? 36 : 0);
  roundRect(c, x0 + 6, y0 + 12, w, h, 16, [10, 5, 16]);
  for (let y = 0; y < h; y++) {
    const t = y / h;
    const col: RGB = [255 - Math.round(23 * t), 248 - Math.round(41 * t), 234 - Math.round(91 * t)];
    for (let x = 0; x < w; x++) {
      const dx = Math.max(16 - x, 0, x - (w - 17));
      const dy = Math.max(16 - y, 0, y - (h - 17));
      if (dx * dx + dy * dy <= 256) px(c, x0 + x, y0 + y, col);
    }
  }
  const border: RGB = lifted ? [255, 179, 71] : [120, 90, 60];
  for (let t = 0; t < (lifted ? 5 : 2); t++) {
    rect(c, x0 + 14, y0 + t, w - 28, 1, border);
    rect(c, x0 + 14, y0 + h - 1 - t, w - 28, 1, border);
    rect(c, x0 + t, y0 + 14, 1, h - 28, border);
    rect(c, x0 + w - 1 - t, y0 + 14, 1, h - 28, border);
  }
  const col = SUIT_COL[suit];
  drawText(c, String(value), x0 + 34, y0 + 16, 7, col);
  const gx = cx, gy = y0 + 104;
  if (suit === 'EMBER') { circle(c, gx, gy + 8, 30, col); circle(c, gx, gy - 22, 17, [255, 158, 44]); }
  else if (suit === 'TIDE') { ring(c, gx, gy, 32, 9, col); ring(c, gx, gy, 16, 7, col); }
  else if (suit === 'THORN') {
    for (let y = -36; y < 34; y++) {
      const half = Math.round((y + 36) * 0.52);
      rect(c, gx - half, gy + y, half * 2, 1, col);
    }
  } else {
    for (let y = -38; y <= 38; y++) {
      const half = Math.round(38 - Math.abs(y));
      rect(c, gx - Math.round(half * 0.42), gy + y, Math.round(half * 0.84), 1, col);
    }
    rect(c, gx - 34, gy - 5, 68, 10, col);
  }
  drawText(c, suit, cx, y0 + h - 34, 3, col);
}
function hpBar(c: Uint8Array, cx: number, y: number, label: string, hp: number, col: RGB) {
  drawText(c, label + ' HP ' + hp + '/30', cx, y, 3, [255, 244, 224]);
  roundRect(c, cx - 150, y + 30, 300, 16, 8, [8, 4, 14]);
  if (hp > 0) roundRect(c, cx - 150, y + 30, Math.round(300 * hp / 30), 16, 8, col);
}
function scene(kicker: string, title: string, caption: string, lifted: number, youHp: number, vesHp: number) {
  const c = makeCanvas();
  background(c);
  drawText(c, kicker, 640, 52, 4, [255, 179, 71]);
  drawText(c, title, 640, 96, title.length > 11 ? 9 : 13, [255, 244, 224]);
  drawText(c, caption, 640, 196, 4, [205, 184, 216]);
  const cards: Array<[number, string]> = [[7, 'EMBER'], [5, 'STAR'], [3, 'TIDE'], [8, 'THORN'], [4, 'EMBER']];
  cards.forEach((card, i) => drawCard(c, 300 + i * 170, 428, card[0], card[1], i < lifted));
  hpBar(c, 300, 600, 'YOU', youHp, [255, 179, 71]);
  hpBar(c, 980, 600, 'VESPER', vesHp, [62, 198, 224]);
  drawText(c, lifted ? '15/15' : '15', 640, 606, 6, [255, 179, 71]);
  return c;
}
const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let v = n;
    for (let k = 0; k < 8; k++) v = v & 1 ? 0xEDB88320 ^ (v >>> 1) : v >>> 1;
    table[n] = v;
  }
  return table;
})();
function crc32(buf: Buffer) {
  let v = 0xFFFFFFFF;
  for (const b of buf) v = CRC_TABLE[(v ^ b) & 0xFF] ^ (v >>> 8);
  return (v ^ 0xFFFFFFFF) >>> 0;
}
function chunk(type: string, data: Buffer) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}
function encodePng(c: Uint8Array) {
  const raw = Buffer.alloc(H * (1 + W * 3));
  for (let y = 0; y < H; y++) {
    raw[y * (1 + W * 3)] = 0;
    Buffer.from(c.buffer, y * W * 3, W * 3).copy(raw, y * (1 + W * 3) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}
function ensureScreenshots() {
  const dir = join(outDir, 'screenshots');
  const existing = readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.png'));
  if (existing.length >= 3) return existing.length;
  const scenes: Array<[string, Uint8Array]> = [
    ['01-title.png', scene('AN ORIGINAL CARD DUEL', 'CRUCIBLE15', 'FORGE EXACTLY FIFTEEN', 0, 30, 30)],
    ['02-table.png', scene('HEAT 3 - EXACT FIFTEEN!', '7 + 5 + 3 = 15', 'CRUCIBLE! HEAT 22 - LOCK THE FORGE', 3, 24, 19)],
    ['03-result.png', scene('SEVEN HEATS LATER', 'THE FORGE IS YOURS', 'VESPER BOWS - THREE CRUCIBLES FORGED', 3, 24, 0)]
  ];
  for (const [name, canvas] of scenes) writeFileSync(join(dir, name), encodePng(canvas));
  return scenes.length;
}
const screenshotCount = ensureScreenshots();

/* ---------------- dossier ---------------- */
function listFiles(dir: string, base: string): string[] {
  const out: string[] = [];
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir, { withFileTypes: true })) {
    const rel = base ? base + '/' + name.name : name.name;
    if (name.isDirectory()) out.push(...listFiles(join(dir, name.name), rel));
    else out.push(rel);
  }
  return out.sort();
}
function fileInfo(rel: string) {
  const bytes = readFileSync(join(outDir, rel));
  return { path: rel, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
}
function outline(rel: string) {
  const text = readFileSync(join(outDir, rel), 'utf8');
  const lines: string[] = [];
  for (const line of text.split('\n')) {
    if (/^\s*(function\s+\w+|const\s+\w+\s*=|\/\*|\.\w[\w-]*\s*\{|<h[12][^>]*>)/.test(line)) {
      lines.push(line.trim().slice(0, 110));
    }
    if (lines.length >= 60) break;
  }
  return { path: rel, lines: text.split('\n').length, outline: lines };
}
async function writeDossier() {
  const input = {
    out_dir: outDir, caps: CAPS, title: META.title, pitch: META.pitch,
    how_to_play: META.how_to_play, controls: META.controls, notes: META.notes
  };
  try {
    const vendor = await import('./vendor/makefun-game.ts');
    const dossier = vendor.buildDossier(input);
    writeFileSync(join(outDir, 'dossier.json'), JSON.stringify(dossier, null, 2) + '\n');
    return 'vendor';
  } catch (err) {
    const gameFiles = listFiles(join(outDir, 'game'), 'game');
    const shots = listFiles(join(outDir, 'screenshots'), 'screenshots')
      .filter((f) => f.toLowerCase().endsWith('.png'));
    const textFiles = gameFiles.filter((f) => /\.(html|css|js|ts|md|json|txt)$/.test(f));
    const dossier = {
      schema: 'makefun.game-dossier/v1', caps: CAPS, entry: 'game/index.html',
      title: META.title, pitch: META.pitch, how_to_play: META.how_to_play,
      controls: META.controls, notes: META.notes,
      game_files: gameFiles.map(fileInfo),
      screenshots: shots.map(fileInfo),
      text_bytes: textFiles.reduce((s, f) => s + fileInfo(f).bytes, 0),
      source_outline: textFiles.map(outline)
    };
    writeFileSync(join(outDir, 'dossier.json'), JSON.stringify(dossier, null, 2) + '\n');
    return 'fallback (' + String((err as Error)?.message || err).slice(0, 80) + ')';
  }
}
const mode = await writeDossier();
console.log('CRUCIBLE15 built into ' + outDir + ' with ' + screenshotCount +
  ' screenshots via ' + mode + ' dossier');

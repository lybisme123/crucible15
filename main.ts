import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

/* CRUCIBLE15 build entry: copies the static game and screenshots into
   /output and writes dossier.json for the judges. No network, no deps. */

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
  notes: 'Fully offline static game: game/index.html + style.css + game.js, no dependencies, no external requests, synthesized WebAudio sound. Deterministic staged scenes for screenshots via ?shot=title, ?shot=table, ?shot=boon, ?shot=result. Rival AI searches every legal subset each heat and fears the crack more as heats pass.'
};

const outDir = process.argv[2] || '/output';
mkdirSync(outDir, { recursive: true });
cpSync('game', join(outDir, 'game'), { recursive: true });
if (existsSync('screenshots')) {
  cpSync('screenshots', join(outDir, 'screenshots'), { recursive: true });
} else {
  mkdirSync(join(outDir, 'screenshots'), { recursive: true });
}

function listFiles(dir, base) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir, { withFileTypes: true })) {
    const rel = base ? base + '/' + name.name : name.name;
    if (name.isDirectory()) out.push(...listFiles(join(dir, name.name), rel));
    else out.push(rel);
  }
  return out.sort();
}
function fileInfo(rel) {
  const bytes = readFileSync(join(outDir, rel));
  return {
    path: rel,
    bytes: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex')
  };
}
function outline(rel) {
  const text = readFileSync(join(outDir, rel), 'utf8');
  const lines = [];
  for (const line of text.split('\n')) {
    const m = line.match(/^\s*(?:function\s+\w+|const\s+\w+\s*=|\/\*+\s*[-=]*\s*(.+?)\s*[-=]*\s*\*\/|\/\*\s+(.+?)\s+\*\/|\.\w[\w-]*\s*\{|<h[12][^>]*>([^<]+))/);
    if (m) lines.push(line.trim().slice(0, 110));
    if (lines.length >= 60) break;
  }
  return { path: rel, lines: text.split('\n').length, outline: lines };
}

async function writeDossier() {
  const input = {
    out_dir: outDir,
    caps: CAPS,
    title: META.title,
    pitch: META.pitch,
    how_to_play: META.how_to_play,
    controls: META.controls,
    notes: META.notes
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
      schema: 'makefun.game-dossier/v1',
      caps: CAPS,
      entry: 'game/index.html',
      title: META.title,
      pitch: META.pitch,
      how_to_play: META.how_to_play,
      controls: META.controls,
      notes: META.notes,
      game_files: gameFiles.map(fileInfo),
      screenshots: shots.map(fileInfo),
      text_bytes: textFiles.reduce((s, f) => s + fileInfo(f).bytes, 0),
      source_outline: textFiles.map(outline)
    };
    writeFileSync(join(outDir, 'dossier.json'), JSON.stringify(dossier, null, 2) + '\n');
    return 'fallback (' + String(err && err.message || err).slice(0, 80) + ')';
  }
}

const mode = await writeDossier();
console.log('CRUCIBLE15 built into ' + outDir + ' via ' + mode + ' dossier');

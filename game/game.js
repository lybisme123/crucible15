'use strict';
/* CRUCIBLE15 — an original card duel. Forge exactly fifteen, or crack. */
const SUITS = {
  ember: { glyph: '♨', name: 'Ember', color: '#e04a1a', power: 'Ember: +1 heat each' },
  tide:  { glyph: '≈', name: 'Tide',  color: '#12809c', power: 'Tide: mend 1 HP each' },
  thorn: { glyph: '♣', name: 'Thorn', color: '#2e8b3d', power: 'Thorn: +2 shield each' },
  star:  { glyph: '★', name: 'Star',  color: '#7b3fd4', power: 'Star: +1 energy next heat' }
};
const SUIT_KEYS = Object.keys(SUITS);
const MAX_HEATS = 7;
const $ = (id) => document.getElementById(id);

let rng = Math.random;
function seedRng(seed) {
  let a = seed >>> 0;
  rng = function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = (n) => Math.floor(rng() * n);
const pick = (arr) => arr[rand(arr.length)];

let cardSeq = 0;
function makeCard(value, suit) {
  const v = value || (2 + rand(8));
  return { id: ++cardSeq, value: v, suit: suit || pick(SUIT_KEYS), cost: Math.max(1, Math.ceil(v / 3)) };
}
function makeHand() {
  const hand = [];
  for (let i = 0; i < 5; i++) hand.push(makeCard());
  /* Guarantee at least one reachable exact-15 line in most hands. */
  if (rng() < 0.72) {
    const a = 3 + rand(6);
    const b = 2 + rand(Math.max(2, 13 - a));
    const c = 15 - a - b;
    if (c >= 2 && c <= 9) {
      hand[0] = makeCard(a); hand[1] = makeCard(b); hand[2] = makeCard(c);
    }
  }
  return hand.sort(() => rng() - 0.5);
}

const state = {
  phase: 'title', round: 1, hand: [], rivalHand: [], selected: [], rivalPlayed: [],
  player: { hp: 30, maxHp: 30, shield: 0 },
  rival: { hp: 30, maxHp: 30, shield: 0 },
  energy: 6, energyBonus: 0, starCarry: 0, exactBonus: 0, redraws: 1,
  crucibles: 0, bestHeat: 0, damageDealt: 0, heatsWon: 0, sound: true, boonChoices: []
};

/* ---------- audio: tiny synthesized forge sounds ---------- */
let audioCtx = null;
function tone(freq, dur, type, gain, when) {
  if (!state.sound) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const t = audioCtx.currentTime + (when || 0);
    const osc = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    osc.type = type || 'sine'; osc.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(gain || 0.08, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g); g.connect(audioCtx.destination);
    osc.start(t); osc.stop(t + dur + 0.02);
  } catch (e) { /* sound is decoration; never break the game */ }
}
const sfx = {
  pick: () => tone(620, 0.09, 'triangle', 0.06),
  unpick: () => tone(380, 0.09, 'triangle', 0.05),
  deny: () => tone(150, 0.18, 'sawtooth', 0.05),
  deal: () => { tone(440, 0.08, 'triangle', 0.05); tone(554, 0.08, 'triangle', 0.05, 0.07); tone(659, 0.1, 'triangle', 0.05, 0.14); },
  exact: () => [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.34, 'sine', 0.09, i * 0.11)),
  crack: () => { tone(196, 0.4, 'sawtooth', 0.08); tone(98, 0.55, 'square', 0.06, 0.08); },
  hit: () => tone(240, 0.16, 'square', 0.06),
  boon: () => [392, 523, 659].forEach((f, i) => tone(f, 0.28, 'sine', 0.08, i * 0.1)),
  win: () => [523, 659, 784, 1046, 1318].forEach((f, i) => tone(f, 0.45, 'sine', 0.09, i * 0.14)),
  lose: () => [392, 330, 262, 196].forEach((f, i) => tone(f, 0.45, 'sine', 0.08, i * 0.16))
};

/* ---------- scoring ---------- */
function evaluate(cards, exactBonus) {
  const raw = cards.reduce((s, c) => s + c.value, 0);
  const cost = cards.reduce((s, c) => s + c.cost, 0);
  const combos = [];
  let bonus = 0;
  const counts = {};
  cards.forEach((c) => { counts[c.value] = (counts[c.value] || 0) + 1; });
  const groups = Object.values(counts);
  if (groups.includes(3)) { bonus += 5; combos.push('Trio +5'); }
  else if (groups.includes(2)) { bonus += 2; combos.push('Pair +2'); }
  if (cards.length >= 2 && cards.every((c) => c.suit === cards[0].suit)) {
    bonus += 3; combos.push('Flush +3');
  }
  const vals = [...new Set(cards.map((c) => c.value))].sort((x, y) => x - y);
  if (vals.length === 3 && vals[2] - vals[0] === 2) { bonus += 4; combos.push('Run +4'); }
  const ember = cards.filter((c) => c.suit === 'ember').length;
  const exact = raw === 15;
  const cracked = raw > 15;
  let heat = 0;
  if (!cracked && cards.length) {
    heat = raw + bonus + ember + (exact ? 6 + (exactBonus || 0) : 0);
  }
  return { raw, cost, bonus, combos, ember, exact, cracked, heat };
}
function suitCounts(cards) {
  const out = { ember: 0, tide: 0, thorn: 0, star: 0 };
  cards.forEach((c) => { out[c.suit]++; });
  return out;
}

/* ---------- rival AI: search every legal subset, prefer heat, fear the crack ---------- */
function rivalChoose() {
  const energy = 6 + (state.round >= 5 ? 1 : 0);
  let best = [], bestScore = -Infinity;
  const hand = state.rivalHand;
  const subsets = [];
  for (let mask = 1; mask < 32; mask++) {
    const cards = hand.filter((_, i) => mask & (1 << i));
    if (cards.length <= 3) subsets.push(cards);
  }
  subsets.forEach((cards) => {
    const ev = evaluate(cards, 0);
    if (ev.cost > energy) return;
    let score = ev.cracked ? -30 + rng() * 4 : ev.heat + rng() * (state.round >= 4 ? 1.2 : 3.2);
    if (ev.exact) score += 2;
    if (score > bestScore) { bestScore = score; best = cards; }
  });
  return best;
}
function rivalIntentText() {
  const energy = 6 + (state.round >= 5 ? 1 : 0);
  let bestHeat = 0;
  for (let mask = 1; mask < 32; mask++) {
    const cards = state.rivalHand.filter((_, i) => mask & (1 << i));
    if (!cards.length || cards.length > 3) continue;
    const ev = evaluate(cards, 0);
    if (ev.cost <= energy && !ev.cracked) bestHeat = Math.max(bestHeat, ev.heat);
  }
  if (bestHeat >= 21) return 'intent: the coals ROAR — brace yourself';
  if (bestHeat >= 17) return 'intent: a confident, glowing forge';
  if (bestHeat >= 13) return 'intent: steady heat, nothing fancy';
  return 'intent: searching the ash for a line';
}

/* ---------- rendering ---------- */
function cardEl(card, opts) {
  const o = opts || {};
  const suit = SUITS[card.suit];
  const el = document.createElement(o.mini ? 'div' : 'button');
  el.className = 'card ' + card.suit + (o.mini ? ' mini' : '') + (o.deal ? ' deal' : '');
  if (o.selected) el.classList.add('selected');
  if (o.deal) el.style.animationDelay = (o.index * 0.07) + 's';
  el.innerHTML =
    '<span class="corner"><span class="val">' + card.value + '</span>' +
    '<span class="cost">◆' + card.cost + '</span></span>' +
    '<span class="glyph">' + suit.glyph + '</span>' +
    '<span class="suit-name">' + suit.name + '</span>' +
    '<span class="power">' + suit.power + '</span>' +
    (o.mini ? '' : '<span class="key-hint">key ' + (o.index + 1) + '</span>');
  el.setAttribute('aria-label', card.value + ' of ' + suit.name + ', cost ' + card.cost);
  if (!o.mini) {
    el.type = 'button';
    el.disabled = state.phase !== 'pick';
    el.addEventListener('click', () => toggleCard(card.id));
  }
  return el;
}
function renderSlots(el, cards) {
  el.innerHTML = '';
  for (let i = 0; i < 3; i++) {
    if (cards[i]) el.appendChild(cardEl(cards[i], { mini: true }));
    else { const s = document.createElement('div'); s.className = 'slot'; s.textContent = '·'; el.appendChild(s); }
  }
}
function selectedCards() {
  return state.hand.filter((c) => state.selected.includes(c.id));
}
function log(html) { $('log').innerHTML = html; }
function render() {
  const p = state.player, r = state.rival;
  $('roundLabel').textContent = 'Heat ' + Math.min(state.round, MAX_HEATS) + ' / ' + MAX_HEATS;
  $('scoreLabel').textContent = 'Crucibles ' + state.crucibles + ' · best heat ' + state.bestHeat;
  $('rivalHp').textContent = 'HP ' + Math.max(0, r.hp) + ' / ' + r.maxHp;
  $('playerHp').textContent = 'HP ' + Math.max(0, p.hp) + ' / ' + p.maxHp;
  $('rivalShield').textContent = 'Shield ' + r.shield;
  $('playerShield').textContent = 'Shield ' + p.shield;
  const rb = $('rivalHpBar'), pb = $('playerHpBar');
  rb.style.width = Math.max(0, (r.hp / r.maxHp) * 100) + '%';
  pb.style.width = Math.max(0, (p.hp / p.maxHp) * 100) + '%';
  rb.parentElement.classList.toggle('low', r.hp <= 9);
  pb.parentElement.classList.toggle('low', p.hp <= 9);
  $('rivalIntent').textContent = state.phase === 'pick' ? rivalIntentText() : 'intent: —';
  const ev = evaluate(selectedCards(), state.exactBonus);
  const spent = ev.cost;
  $('energyLabel').textContent = 'Energy ' + '◆'.repeat(Math.max(0, state.energy - spent)) +
    '◇'.repeat(Math.min(spent, state.energy)) + ' (' + (state.energy - spent) + '/' + state.energy + ')';
  const orb = document.querySelector('.center-orb');
  $('orbTotal').textContent = ev.raw;
  orb.classList.toggle('exact', ev.exact);
  orb.classList.toggle('cracked', ev.cracked);
  if (!state.selected.length) {
    $('orbWord').textContent = 'choose up to 3 cards';
    $('comboLabel').textContent = 'exact 15 = CRUCIBLE!';
  } else if (ev.cracked) {
    $('orbWord').textContent = 'CRACKED — over fifteen!';
    $('comboLabel').textContent = 'locking now burns you for 4';
  } else if (ev.exact) {
    $('orbWord').textContent = 'CRUCIBLE! heat ' + ev.heat;
    $('comboLabel').textContent = (ev.combos.join(' · ') || 'perfect fifteen') + ' · heal 3';
  } else {
    $('orbWord').textContent = 'heat ' + ev.heat + ' · ' + (15 - ev.raw) + ' short of fifteen';
    $('comboLabel').textContent = ev.combos.length ? ev.combos.join(' · ') : 'pairs, runs, flushes add heat';
  }
  $('playerHeat').textContent = 'Heat ' + (state.selected.length ? ev.heat : '—');
  renderSlots($('playerSlots'), selectedCards());
  renderSlots($('rivalSlots'), state.rivalPlayed);
  const backs = $('rivalHand');
  backs.innerHTML = '';
  const hidden = state.rivalHand.length - state.rivalPlayed.length;
  for (let i = 0; i < hidden; i++) {
    const b = document.createElement('div'); b.className = 'back'; b.textContent = '15'; backs.appendChild(b);
  }
  const hand = $('hand');
  hand.innerHTML = '';
  state.hand.forEach((card, i) => {
    hand.appendChild(cardEl(card, { index: i, selected: state.selected.includes(card.id), deal: state.phase === 'pick' }));
  });
  $('lockBtn').disabled = state.phase !== 'pick' || !state.selected.length;
  $('clearBtn').disabled = state.phase !== 'pick' || !state.selected.length;
  $('redrawBtn').disabled = state.phase !== 'pick' || state.redraws <= 0;
  $('redrawBtn').innerHTML = 'Redraw hand (' + state.redraws + ') <kbd>R</kbd>';
}

/* ---------- flow ---------- */
function dealRound() {
  state.hand = makeHand();
  state.rivalHand = makeHand();
  state.selected = [];
  state.rivalPlayed = [];
  state.redraws = 1;
  state.energy = 6 + state.energyBonus + state.starCarry;
  state.starCarry = 0;
  state.player.shield = 0;
  state.rival.shield = 0;
  state.phase = 'pick';
  $('rivalHeat').textContent = 'Heat —';
  render();
  sfx.deal();
}
function startGame() {
  state.round = 1;
  state.player = { hp: 30, maxHp: 30, shield: 0 };
  state.rival = { hp: 30, maxHp: 30, shield: 0 };
  state.energyBonus = 0; state.starCarry = 0; state.exactBonus = 0;
  state.crucibles = 0; state.bestHeat = 0; state.damageDealt = 0; state.heatsWon = 0;
  $('overlay').classList.add('hidden');
  $('boonOverlay').classList.add('hidden');
  dealRound();
  log('Heat 1. Vesper watches from the cold side of the forge. <b>Forge fifteen.</b>');
}
function toggleCard(id) {
  if (state.phase !== 'pick') return;
  const i = state.selected.indexOf(id);
  if (i >= 0) { state.selected.splice(i, 1); sfx.unpick(); render(); return; }
  const card = state.hand.find((c) => c.id === id);
  const spent = evaluate(selectedCards(), 0).cost;
  if (state.selected.length >= 3) { sfx.deny(); log('A crucible holds <b>three cards</b> at most.'); return; }
  if (spent + card.cost > state.energy) {
    sfx.deny();
    log('Not enough energy for the ' + card.value + ' of ' + SUITS[card.suit].name + ' (cost ◆' + card.cost + ').');
    return;
  }
  state.selected.push(id);
  sfx.pick();
  render();
}
function applyDamage(target, amount) {
  const absorbed = Math.min(target.shield, amount);
  target.shield -= absorbed;
  target.hp -= (amount - absorbed);
  return amount - absorbed;
}
function lockForge() {
  if (state.phase !== 'pick' || !state.selected.length) return;
  state.phase = 'reveal';
  const mine = selectedCards();
  const theirs = rivalChoose();
  state.rivalPlayed = theirs;
  const evP = evaluate(mine, state.exactBonus);
  const evR = evaluate(theirs, 0);
  const scP = suitCounts(mine), scR = suitCounts(theirs);
  /* suit gifts land before damage */
  state.player.shield += scP.thorn * 2;
  state.rival.shield += scR.thorn * 2;
  state.player.hp = Math.min(state.player.maxHp, state.player.hp + scP.tide + (evP.exact ? 3 : 0));
  state.rival.hp = Math.min(state.rival.maxHp, state.rival.hp + scR.tide + (evR.exact ? 3 : 0));
  state.starCarry = Math.min(2, scP.star);
  if (evP.exact) state.crucibles++;
  state.bestHeat = Math.max(state.bestHeat, evP.heat);
  $('rivalHeat').textContent = 'Heat ' + evR.heat;
  const lines = [];
  lines.push('You forge <b>' + evP.raw + '</b>' + (evP.exact ? ' — <b>CRUCIBLE!</b>' : evP.cracked ? ' — <b>it cracks!</b>' : '') +
    ' for heat <b>' + evP.heat + '</b>.');
  lines.push('Vesper answers with <b>' + evR.raw + '</b>' + (evR.exact ? ' — her own CRUCIBLE!' : evR.cracked ? ' — hers cracks too!' : '') +
    ' for heat <b>' + evR.heat + '</b>.');
  if (evP.cracked) {
    const hurt = applyDamage(state.player, 4);
    lines.push('Shards bite you for ' + hurt + '.');
  }
  if (evR.cracked) {
    const hurt = applyDamage(state.rival, 4);
    lines.push('Her shards bite her for ' + hurt + '.');
  }
  const diff = evP.heat - evR.heat;
  if (diff > 0) {
    const dealt = applyDamage(state.rival, diff);
    state.damageDealt += dealt;
    state.heatsWon++;
    lines.push('Your hotter forge wounds Vesper for <b>' + dealt + '</b>.');
  } else if (diff < 0) {
    const dealt = applyDamage(state.player, -diff);
    lines.push('Her hotter forge wounds you for <b>' + dealt + '</b>.');
  } else {
    lines.push('Equal heat. The forge holds its breath — no wounds.');
  }
  log(lines.join(' '));
  if (evP.exact) sfx.exact(); else if (evP.cracked) sfx.crack(); else sfx.hit();
  render();
  setTimeout(afterHeat, 1900);
}
function afterHeat() {
  const p = state.player, r = state.rival;
  if (p.hp <= 0 || r.hp <= 0 || state.round >= MAX_HEATS) { showResult(); return; }
  showBoons();
}
const BOONS = [
  { glyph: '♥', name: 'Iron Heart', text: '+6 max HP and mend 6 now.', apply: () => { state.player.maxHp += 6; state.player.hp = Math.min(state.player.maxHp, state.player.hp + 6); } },
  { glyph: '◆', name: 'Deep Bellows', text: '+1 energy every remaining heat.', apply: () => { state.energyBonus += 1; } },
  { glyph: '♨', name: 'Crucible Heart', text: 'Exact fifteens burn for +3 more heat.', apply: () => { state.exactBonus += 3; } },
  { glyph: '≈', name: 'Cooling Bath', text: 'Mend 8 HP right now.', apply: () => { state.player.hp = Math.min(state.player.maxHp, state.player.hp + 8); } },
  { glyph: '♣', name: 'Thorn Mantle', text: 'Begin each heat with 4 shield.', apply: () => { state.player.shield += 4; state.thornMantle = true; } },
  { glyph: '★', name: 'Star Chart', text: 'Mend 3, and +1 energy next heat.', apply: () => { state.player.hp = Math.min(state.player.maxHp, state.player.hp + 3); state.starCarry += 1; } }
];
function showBoons() {
  state.phase = 'boon';
  const pool = [...BOONS].sort(() => rng() - 0.5);
  state.boonChoices = pool.slice(0, 3);
  const wrap = $('boons');
  wrap.innerHTML = '';
  state.boonChoices.forEach((boon, i) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'boon';
    b.innerHTML = '<span class="boon-glyph">' + boon.glyph + '</span><b>' + (i + 1) + '. ' + boon.name + '</b><span>' + boon.text + '</span>';
    b.addEventListener('click', () => chooseBoon(i));
    wrap.appendChild(b);
  });
  $('boonOverlay').classList.remove('hidden');
  sfx.boon();
}
function chooseBoon(i) {
  if (state.phase !== 'boon' || !state.boonChoices[i]) return;
  const boon = state.boonChoices[i];
  boon.apply();
  $('boonOverlay').classList.add('hidden');
  state.round++;
  const keepShield = state.thornMantle ? 4 : 0;
  dealRound();
  state.player.shield = keepShield;
  render();
  log('The coals grant <b>' + boon.name + '</b>. Heat ' + state.round + ' — Vesper stirs.');
}
function showResult() {
  state.phase = 'result';
  const p = state.player, r = state.rival;
  const won = r.hp <= 0 || (p.hp > 0 && p.hp > r.hp);
  const tied = p.hp > 0 && r.hp > 0 && p.hp === r.hp;
  const title = tied ? 'A PERFECT DRAW' : won ? 'THE FORGE IS YOURS' : 'THE COALS GO COLD';
  const story = tied ? 'Two smiths, one temperature. Fifteen keeps its secret.'
    : won ? 'Vesper bows over her cracked crucible. Fifteen, forged true.'
    : 'Vesper banks the fire and smiles. The fifteen will wait for you.';
  document.querySelector('.panel h1').innerHTML = title;
  document.querySelector('.tagline').textContent = story;
  $('overlayBody').innerHTML =
    '<div class="result-stats">' +
    '<div><b>' + state.crucibles + '</b><span>crucibles</span></div>' +
    '<div><b>' + state.bestHeat + '</b><span>best heat</span></div>' +
    '<div><b>' + state.heatsWon + '</b><span>heats won</span></div>' +
    '<div><b>' + Math.max(0, p.hp) + '–' + Math.max(0, r.hp) + '</b><span>final HP</span></div></div>';
  $('startBtn').textContent = 'Forge again';
  $('overlay').classList.remove('hidden');
  if (won) sfx.win(); else if (!tied) sfx.lose();
  render();
}

/* ---------- PNG export: the game renders its own keepsake ---------- */
function exportPng() {
  const c = document.createElement('canvas');
  c.width = 1280; c.height = 720;
  const x = c.getContext('2d');
  const bg = x.createLinearGradient(0, 0, 0, 720);
  bg.addColorStop(0, '#2c1538'); bg.addColorStop(0.55, '#1c1026'); bg.addColorStop(1, '#120b18');
  x.fillStyle = bg; x.fillRect(0, 0, 1280, 720);
  const glow = x.createRadialGradient(640, 330, 40, 640, 330, 460);
  glow.addColorStop(0, 'rgba(255,140,60,0.5)'); glow.addColorStop(1, 'rgba(255,140,60,0)');
  x.fillStyle = glow; x.fillRect(0, 0, 1280, 720);
  let s = 15;
  const srnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
  x.fillStyle = 'rgba(255,220,170,0.8)';
  for (let i = 0; i < 130; i++) { x.beginPath(); x.arc(srnd() * 1280, srnd() * 720, srnd() * 1.8 + 0.4, 0, 7); x.fill(); }
  x.textAlign = 'center';
  x.fillStyle = '#ffb347'; x.font = '700 26px Georgia';
  x.fillText('A N   O R I G I N A L   C A R D   D U E L', 640, 74);
  x.fillStyle = '#fff4e0'; x.font = '900 92px Georgia';
  x.fillText('CRUCIBLE15', 640, 164);
  x.fillStyle = '#cdb8d8'; x.font = 'italic 30px Georgia';
  const ev = evaluate(selectedCards(), state.exactBonus);
  const caption = state.phase === 'result' ? 'The forge has spoken.'
    : ev.exact ? 'CRUCIBLE! Exactly fifteen.'
    : 'Forge exactly fifteen. One point more and it cracks.';
  x.fillText(caption, 640, 212);
  function drawCard(card, cx, cy, w, h, lifted) {
    const suit = SUITS[card.suit];
    x.save();
    x.shadowColor = lifted ? 'rgba(255,179,71,0.9)' : 'rgba(0,0,0,0.6)';
    x.shadowBlur = lifted ? 34 : 16; x.shadowOffsetY = 10;
    x.fillStyle = '#fff4dc';
    x.beginPath(); x.roundRect(cx - w / 2, cy - h / 2, w, h, 16); x.fill();
    x.restore();
    x.strokeStyle = lifted ? '#ffb347' : 'rgba(0,0,0,0.25)'; x.lineWidth = lifted ? 5 : 2;
    x.beginPath(); x.roundRect(cx - w / 2, cy - h / 2, w, h, 16); x.stroke();
    x.fillStyle = suit.color; x.font = '900 ' + Math.round(h * 0.24) + 'px Georgia';
    x.textAlign = 'left'; x.fillText(String(card.value), cx - w / 2 + 14, cy - h / 2 + h * 0.26);
    x.textAlign = 'center'; x.font = Math.round(h * 0.42) + 'px Georgia';
    x.fillText(suit.glyph, cx, cy + h * 0.16);
    x.font = '700 ' + Math.round(h * 0.1) + 'px Georgia';
    x.fillText(suit.name.toUpperCase(), cx, cy + h * 0.38);
  }
  const cards = state.hand.length ? state.hand : [makeCard(7, 'ember'), makeCard(5, 'star'), makeCard(3, 'tide'), makeCard(8, 'thorn'), makeCard(4, 'ember')];
  cards.forEach((card, i) => {
    const lifted = state.selected.includes(card.id);
    drawCard(card, 300 + i * 170, 452 - (lifted ? 34 : 0), 142, 198, lifted);
  });
  function hpBar(cx, cy, label, hp, maxHp, color) {
    x.textAlign = 'center'; x.fillStyle = '#fff4e0'; x.font = '700 24px Georgia';
    x.fillText(label + '  HP ' + Math.max(0, hp) + '/' + maxHp, cx, cy);
    x.fillStyle = 'rgba(0,0,0,0.55)'; x.beginPath(); x.roundRect(cx - 150, cy + 12, 300, 16, 8); x.fill();
    x.fillStyle = color; x.beginPath();
    x.roundRect(cx - 150, cy + 12, Math.max(0, 300 * hp / maxHp), 16, 8); x.fill();
  }
  hpBar(300, 628, 'YOU', state.player.hp, state.player.maxHp, '#ffb347');
  hpBar(980, 628, 'VESPER', state.rival.hp, state.rival.maxHp, '#3ec6e0');
  x.fillStyle = '#ffb347'; x.font = '900 40px Georgia'; x.textAlign = 'center';
  x.fillText(state.selected.length ? String(ev.raw) + ' / 15' : '15', 640, 646);
  const a = document.createElement('a');
  a.download = 'crucible15-' + state.phase + '.png';
  a.href = c.toDataURL('image/png');
  a.click();
}

/* ---------- wiring ---------- */
$('startBtn').addEventListener('click', startGame);
$('lockBtn').addEventListener('click', lockForge);
$('clearBtn').addEventListener('click', () => { state.selected = []; sfx.unpick(); render(); });
$('redrawBtn').addEventListener('click', () => {
  if (state.phase !== 'pick' || state.redraws <= 0) return;
  state.redraws--; state.selected = []; state.hand = makeHand();
  sfx.deal(); render();
  log('Fresh cards from the ash. Choose again, smith.');
});
$('soundBtn').addEventListener('click', () => {
  state.sound = !state.sound;
  $('soundBtn').textContent = state.sound ? 'Sound on' : 'Sound off';
  if (state.sound) sfx.pick();
});
$('shotBtn').addEventListener('click', exportPng);
document.addEventListener('keydown', (e) => {
  if (state.phase === 'boon' && ['1', '2', '3'].includes(e.key)) { chooseBoon(Number(e.key) - 1); return; }
  if (state.phase === 'title' || state.phase === 'result') {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); startGame(); }
    return;
  }
  if (state.phase !== 'pick') return;
  if (['1', '2', '3', '4', '5'].includes(e.key)) {
    const card = state.hand[Number(e.key) - 1];
    if (card) toggleCard(card.id);
  } else if (e.key === 'Enter') lockForge();
  else if (e.key === 'r' || e.key === 'R') $('redrawBtn').click();
  else if (e.key === 'c' || e.key === 'C') $('clearBtn').click();
  else if (e.key === 'm' || e.key === 'M') $('soundBtn').click();
});

/* ---------- staged scenes for screenshots: ?shot=title|table|boon|result ---------- */
(function stage() {
  const params = new URLSearchParams(window.location.search);
  const shot = params.get('shot');
  if (params.get('seed')) seedRng(Number(params.get('seed')) || 15);
  if (!shot || shot === 'title') { render(); return; }
  seedRng(1507);
  startGame();
  state.hand = [makeCard(7, 'ember'), makeCard(5, 'star'), makeCard(3, 'tide'), makeCard(8, 'thorn'), makeCard(4, 'ember')];
  state.rivalHand = [makeCard(6, 'tide'), makeCard(6, 'thorn'), makeCard(2, 'star'), makeCard(9, 'ember'), makeCard(4, 'tide')];
  state.selected = [state.hand[0].id, state.hand[1].id, state.hand[2].id];
  state.round = 3; state.crucibles = 1; state.bestHeat = 24;
  state.player.hp = 24; state.rival.hp = 19;
  render();
  log('7 + 5 + 3 — <b>exactly fifteen</b>. Lock the forge and ring the bells.');
  if (shot === 'boon') showBoons();
  if (shot === 'result') {
    state.rival.hp = 0; state.crucibles = 3; state.heatsWon = 5; state.damageDealt = 31;
    showResult();
  }
})();

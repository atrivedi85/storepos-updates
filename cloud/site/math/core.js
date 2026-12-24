/* Math Quest: the rules of the game with no screen code (levels, stars, quests, chests, saving).
   Works in the browser (window.MQCore) and in Node (for the tests). Nothing here talks to any server. */
(function (root) {
'use strict';
const KEY = 'mathquest.v1';
const clamp = (n, a, b) => Math.max(a, Math.min(b, n));

const REALMS = [
  { id: 1, name: 'Sunny Meadow', short: 'Meadow', boss: 'The boss grows back a little if you miss.' },
  { id: 2, name: 'Crystal Caverns', short: 'Caverns', boss: 'A crystal shield! The first hit of a chain only does half.' },
  { id: 3, name: 'Sky Citadel', short: 'Citadel', boss: 'Every third question you must type the answer.' }
];
const STAGES = 8;
const RANKS = [[1, 'Rookie'], [3, 'Apprentice'], [5, 'Squire'], [8, 'Knight'], [11, 'Champion'], [15, 'Wizard'], [20, 'Archmage'], [28, 'Legend']];
const POWERS = [
  { id: 'freeze', name: 'Time Freeze', text: 'Stops the clock for 10 seconds.', price: 100 },
  { id: 'double', name: 'Double Points', text: 'Double points for 5 questions.', price: 150 },
  { id: 'life', name: 'Extra Life', text: 'Adds one heart in a battle.', price: 200 },
  { id: 'skip', name: 'Skip', text: 'Pass a question. No heart lost.', price: 75 },
  { id: 'hint', name: 'Hint', text: 'Shows a clue and takes away 2 wrong answers.', price: 50 }
];
const THEMES = [
  { id: 'twilight', name: 'Twilight', price: 0 },
  { id: 'galaxy', name: 'Galaxy', price: 400 },
  { id: 'forest', name: 'Forest', price: 400 },
  { id: 'sunset', name: 'Sunset', price: 400 },
  { id: 'ocean', name: 'Ocean', price: 400 }
];

/* ---------- levels ---------- */
const xpNeed = level => 100 + 50 * (level - 1);
function levelInfo(xp) {
  let level = 1, left = Math.max(0, Math.floor(xp || 0));
  while (left >= xpNeed(level)) { left -= xpNeed(level); level++; }
  return { level, into: left, need: xpNeed(level) };
}
const rankName = level => RANKS.reduce((n, r) => (level >= r[0] ? r[1] : n), RANKS[0][1]);

const ageGrade = age => (age <= 6 ? 1 : age >= 11 ? 6 : age - 5);
const mathGrade = p => clamp(ageGrade(p.age) + (p.adj || 0), 1, 6);

/* ---------- names ---------- */
const cleanName = s => String(s || '').replace(/[^\p{L}\p{M}\p{N} .'\-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 14);

/* ---------- players ---------- */
const dayStr = d => { d = d || new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const yesterday = day => { const [y, m, d] = day.split('-').map(Number); return dayStr(new Date(y, m - 1, d - 1)); };

function newPlayer(name, age, hero) {
  age = clamp(Math.floor(age) || 6, 4, 12);
  return {
    id: 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    name: cleanName(name) || 'Hero', age, adj: 0, hero: hero || '', skin: '', theme: 'twilight',
    xp: 0, coins: 50, gems: 0,
    inv: { freeze: 1, double: 1, life: 1, skip: 1, hint: 2 },
    owned: [], stars: {}, skills: {},
    stats: { right: 0, wrong: 0, wins: 0, losses: 0, chests: 0, bestCombo: 0, bestScore: 0, duelWins: 0, powers: 0 },
    daily: { date: '', prog: {}, claimed: [] },
    streak: { days: 0, last: '' },
    tutorial: false,
    guj: { stars: {}, heat: {} },
    set: { timer: age >= 8, calm: false, read: age <= 6 }
  };
}

/* Anything read back from the device is checked, so a damaged save can never break the game. */
function fixPlayer(x) {
  if (!x || typeof x !== 'object' || typeof x.id !== 'string') return null;
  const base = newPlayer(x.name, x.age, typeof x.hero === 'string' ? x.hero : '');
  const num = (v, d) => (Number.isFinite(v) && v >= 0 ? Math.floor(v) : d);
  const obj = v => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
  const p = Object.assign(base, { id: x.id.replace(/[^a-z0-9]/gi, ''), adj: Number.isInteger(x.adj) ? clamp(x.adj, -5, 5) : 0 });
  if (typeof x.skin === 'string') p.skin = x.skin;
  if (THEMES.some(t => t.id === x.theme)) p.theme = x.theme;
  p.xp = num(x.xp, 0); p.coins = num(x.coins, 0); p.gems = num(x.gems, 0);
  for (const k in p.inv) p.inv[k] = num(obj(x.inv)[k], p.inv[k]);
  for (const k in p.stats) p.stats[k] = num(obj(x.stats)[k], 0);
  p.owned = Array.isArray(x.owned) ? x.owned.filter(s => typeof s === 'string') : [];
  for (const k in obj(x.stars)) if (/^[1-3]-[1-8]$/.test(k)) p.stars[k] = clamp(num(x.stars[k], 0), 0, 3);
  for (const k in obj(x.skills)) p.skills[k] = { r: num(obj(x.skills[k]).r, 0), w: num(obj(x.skills[k]).w, 0), heat: clamp(num(obj(x.skills[k]).heat, 0), 0, 4) };
  const d = obj(x.daily); p.daily = { date: String(d.date || ''), prog: obj(d.prog), claimed: Array.isArray(d.claimed) ? d.claimed : [] };
  const s = obj(x.streak); p.streak = { days: num(s.days, 0), last: String(s.last || '') };
  const gj = obj(x.guj);
  for (const k in obj(gj.stars)) if (k.length < 30) p.guj.stars[k] = clamp(num(gj.stars[k], 0), 0, 3);
  for (const k in obj(gj.heat)) if (k.length < 40) p.guj.heat[k] = clamp(num(gj.heat[k], 0), 0, 4);
  p.tutorial = !!x.tutorial;
  for (const k in p.set) if (typeof obj(x.set)[k] === 'boolean') p.set[k] = x.set[k];
  return p;
}

function load(storage) {
  const out = { players: [], last: '', muted: false, sound: true, music: true };
  try {
    const d = JSON.parse(storage.getItem(KEY) || 'null');
    if (d && Array.isArray(d.players)) {
      out.players = d.players.map(fixPlayer).filter(Boolean);
      out.last = String(d.last || ''); out.muted = !!d.muted; out.sound = d.sound !== false; out.music = d.music !== false;
    }
  } catch (e) { /* private browsing or a damaged save: start fresh */ }
  return out;
}
function save(storage, data) { try { storage.setItem(KEY, JSON.stringify(data)); return true; } catch (e) { return false; } }

/* ---------- adventure map ---------- */
const stageKey = (realm, stage) => realm + '-' + stage;
function unlocked(p, realm, stage) {
  if (realm === 1 && stage === 1) return true;
  if (stage > 1) return (p.stars[stageKey(realm, stage - 1)] || 0) > 0;
  return (p.stars[stageKey(realm - 1, STAGES)] || 0) > 0;
}
const realmOpen = (p, realm) => unlocked(p, realm, 1);
const realmStars = (p, realm) => { let n = 0; for (let s = 1; s <= STAGES; s++) n += p.stars[stageKey(realm, s)] || 0; return n; };
const totalStars = p => REALMS.reduce((n, r) => n + realmStars(p, r.id), 0);
function nextStage(p, realm) { for (let s = 1; s <= STAGES; s++) if (!(p.stars[stageKey(realm, s)] > 0)) return s; return STAGES; }

const HIT = 20;
function stageInfo(realm, stage) {
  const boss = stage === STAGES;
  const hits = boss ? 8 + realm : 4 + Math.floor((stage - 1) / 3) + (realm - 1);
  return {
    realm, stage, boss, hp: hits * HIT,
    difficulty: realm === 1 ? (stage > 5 ? 2 : 1) : realm,
    typed: stage === 4 || stage === 7
  };
}
/* A chain of right answers hits harder. The cavern boss halves the first hit of a chain. */
function damage(info, combo) {
  let d = HIT * (1 + 0.25 * clamp(combo - 1, 0, 3));
  if (info.boss && info.realm === 2 && combo === 1) d = HIT / 2;
  return Math.round(d);
}
const points = (combo, doubled) => Math.round(100 * Math.min(3, 1 + 0.1 * (combo - 1))) * (doubled ? 2 : 1);
const starsFor = lost => (lost <= 0 ? 3 : lost === 1 ? 2 : 1);

/* ---------- learning: missed skills come back more often ---------- */
function record(p, skill, ok) {
  const s = p.skills[skill] || (p.skills[skill] = { r: 0, w: 0, heat: 0 });
  if (ok) { s.r++; s.heat = Math.max(0, s.heat - 1); p.stats.right++; }
  else { s.w++; s.heat = Math.min(4, s.heat + 2); p.stats.wrong++; }
}
const weights = (p, skills) => Object.fromEntries(skills.map(s => [s.id, 1 + 2 * ((p.skills[s.id] || {}).heat || 0)]));

/* ---------- daily quests and streak ---------- */
const QUESTS = [
  { id: 'right15', text: 'Answer 15 right', key: 'right', goal: 15, coins: 60, xp: 60, icon: 'star' },
  { id: 'right30', text: 'Answer 30 right', key: 'right', goal: 30, coins: 100, xp: 100, icon: 'star' },
  { id: 'win2', text: 'Win 2 battles', key: 'wins', goal: 2, coins: 70, xp: 80, icon: 'heart' },
  { id: 'win4', text: 'Win 4 battles', key: 'wins', goal: 4, coins: 120, xp: 120, icon: 'heart' },
  { id: 'combo5', text: 'Get 5 right in a row', key: 'combo', goal: 5, coins: 60, xp: 60, icon: 'flame' },
  { id: 'perfect', text: 'Win with no hearts lost', key: 'perfect', goal: 1, coins: 80, xp: 80, icon: 'life' },
  { id: 'chest2', text: 'Open 2 treasure boxes', key: 'chests', goal: 2, coins: 50, xp: 50, icon: 'coin' },
  { id: 'power1', text: 'Use a power-up', key: 'powers', goal: 1, coins: 40, xp: 40, icon: 'freeze' }
];
function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; }
function todayQuests(p, day) {
  day = day || dayStr();
  if (p.daily.date !== day) p.daily = { date: day, prog: {}, claimed: [] };
  const pool = QUESTS.slice(), out = [], keys = new Set();
  let h = hash(day + p.id);
  while (out.length < 3 && pool.length) {
    const q = pool.splice(h % pool.length, 1)[0];
    h = hash(h + q.id);
    if (!keys.has(q.key)) { keys.add(q.key); out.push(q); }
  }
  return out;
}
function bump(p, key, n, day) {
  todayQuests(p, day);
  const cur = p.daily.prog[key] || 0;
  p.daily.prog[key] = key === 'combo' ? Math.max(cur, n) : cur + n;
}
const questDone = (p, q) => (p.daily.prog[q.key] || 0) >= q.goal;
function claimQuest(p, id, day) {
  const q = todayQuests(p, day).find(x => x.id === id);
  if (!q || !questDone(p, q) || p.daily.claimed.includes(id)) return null;
  p.daily.claimed.push(id); p.coins += q.coins; p.xp += q.xp;
  return q;
}
/* The daily streak gift: more coins each day in a row, a gold box on every 7th day. */
function streakState(p, day) {
  day = day || dayStr();
  const ready = p.streak.last !== day;
  const days = !ready ? p.streak.days : p.streak.last === yesterday(day) ? p.streak.days + 1 : 1;
  return { ready, days, coins: 20 + 10 * Math.min(days, 7), gold: days % 7 === 0 };
}
function claimStreak(p, day) {
  day = day || dayStr();
  const s = streakState(p, day);
  if (!s.ready) return null;
  p.streak = { days: s.days, last: day }; p.coins += s.coins;
  return s;
}

/* ---------- treasure boxes ---------- */
function chestLoot(p, tier, cosmetics, rng) {
  rng = rng || Math.random;
  const r = (a, b) => a + Math.floor(rng() * (b - a + 1));
  const size = tier === 'gold' ? 3 : tier === 'silver' ? 2 : 1;
  const loot = [{ type: 'coins', n: r(20, 35) * size }];
  if (tier === 'gold' || rng() < 0.2 * size) loot.push({ type: 'gems', n: r(1, 2) * (tier === 'gold' ? 2 : 1) });
  if (size > 1 || rng() < 0.5) loot.push({ type: 'power', id: POWERS[r(0, POWERS.length - 1)].id });
  const left = (cosmetics || []).filter(c => !p.owned.includes(c.id));
  if (left.length && (tier === 'gold' || rng() < 0.04 * size)) loot.push({ type: 'cosmetic', id: left[r(0, left.length - 1)].id });
  return loot;
}
function giveLoot(p, loot) {
  for (const l of loot) {
    if (l.type === 'coins') p.coins += l.n;
    else if (l.type === 'gems') p.gems += l.n;
    else if (l.type === 'power') p.inv[l.id]++;
    else if (l.type === 'cosmetic' && !p.owned.includes(l.id)) p.owned.push(l.id);
  }
}

/* ---------- achievements ---------- */
const ACHIEVEMENTS = [
  { id: 'first', name: 'First Victory', text: 'Win a battle', goal: 1, get: p => p.stats.wins },
  { id: 'hundred', name: 'Number Cruncher', text: 'Answer 100 right', goal: 100, get: p => p.stats.right },
  { id: 'streak10', name: 'On Fire', text: '10 right in a row', goal: 10, get: p => p.stats.bestCombo },
  { id: 'meadow', name: 'Meadow Hero', text: 'Beat the Meadow boss', goal: 1, get: p => (p.stars['1-8'] ? 1 : 0) },
  { id: 'caves', name: 'Crystal Breaker', text: 'Beat the Caverns boss', goal: 1, get: p => (p.stars['2-8'] ? 1 : 0) },
  { id: 'citadel', name: 'Sky Champion', text: 'Beat the Citadel boss', goal: 1, get: p => (p.stars['3-8'] ? 1 : 0) },
  { id: 'stars', name: 'Star Collector', text: 'Earn 36 stars', goal: 36, get: totalStars },
  { id: 'chests', name: 'Treasure Hunter', text: 'Open 20 treasure boxes', goal: 20, get: p => p.stats.chests },
  { id: 'duel', name: 'Duel Winner', text: 'Win 5 two-player duels', goal: 5, get: p => p.stats.duelWins },
  { id: 'level10', name: 'Math Champion', text: 'Reach level 10', goal: 10, get: p => levelInfo(p.xp).level }
];

const ranking = players => players.slice().sort((a, b) => totalStars(b) - totalStars(a) || b.xp - a.xp || a.name.localeCompare(b.name));

const api = { KEY, REALMS, STAGES, RANKS, POWERS, THEMES, QUESTS, ACHIEVEMENTS, HIT,
  clamp, xpNeed, levelInfo, rankName, ageGrade, mathGrade, cleanName, dayStr, newPlayer, fixPlayer, load, save,
  stageKey, unlocked, realmOpen, realmStars, totalStars, nextStage, stageInfo, damage, points, starsFor,
  record, weights, todayQuests, bump, questDone, claimQuest, streakState, claimStreak, chestLoot, giveLoot, ranking };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.MQCore = api;
})(typeof window !== 'undefined' ? window : globalThis);

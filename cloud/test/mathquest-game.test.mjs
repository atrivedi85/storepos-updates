// Run:  node --test cloud/test/mathquest-game.test.mjs
// Kid Quest (trivedipos.com/math): the game's rules, and the promise that it needs no sign-in and sends nothing anywhere.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, 'site/math');
const C = require(path.join(dir, 'core.js')), A = require(path.join(dir, 'art.js')), Q = require(path.join(dir, 'questions.js'));
const read = f => fs.readFileSync(path.join(dir, f), 'utf8');
const memory = () => { const m = {}; return { getItem: k => m[k] ?? null, setItem: (k, v) => { m[k] = v; } }; };

test('the page needs no sign-in, calls no server and loads nothing from other sites', () => {
  for (const f of ['index.html', 'style.css', 'core.js', 'audio.js', 'fx.js', 'game.js', 'duel.js', 'questions.js', 'art.js', 'guj.css', 'guj-data.js', 'guj-art.js', 'guj-voice.js', 'guj.js', 'guj-trace.js', 'guj-arcade.js', 'guj-puzzles.js']) {
    const s = read(f);
    assert.doesNotMatch(s, /\/api\/|fetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|account-bar|\/signin/, f);
    assert.doesNotMatch(s.replace(/http:\/\/www\.w3\.org\/[^'"\s]*/g, ''), /https?:\/\//, f);
  }
  const html = read('index.html');
  for (const m of html.matchAll(/(?:src|href)="([^"]+)"/g)) if (!m[1].startsWith('data:')) assert.ok(fs.existsSync(path.join(dir, m[1].split('?')[0])), m[1]);
  assert.deepEqual([...read('game.js').matchAll(/href="([^"]+)"/g)].map(m => m[1]).sort(), ['/', 'THIRD_PARTY_NOTICES.txt'], 'the only links out');
  assert.ok(!fs.existsSync(path.join(dir, 'games.js')));
  assert.doesNotMatch(fs.readFileSync(path.join(root, 'build-public.sh'), 'utf8'), /public\/math\/index\.html/, 'no account button is added to the game');
  assert.match(read('THIRD_PARTY_NOTICES.txt'), /Copyright \(c\) 2025 Monish\.R[\s\S]*THE SOFTWARE IS PROVIDED "AS IS"/);
});

test('age picks the grade; easier and harder stay between 1 and 6', () => {
  assert.deepEqual([4, 6, 7, 8, 9, 10, 11, 12].map(age => C.mathGrade(C.newPlayer('a', age))), [1, 1, 2, 3, 4, 5, 6, 6]);
  for (let age = 4; age <= 12; age++) assert.equal(C.ageGrade(age), Q.gradeForAge(age), 'age ' + age);
  assert.equal(C.mathGrade({ age: 6, adj: -3 }), 1);
  assert.equal(C.mathGrade({ age: 12, adj: 3 }), 6);
});

test('names are cleaned, saves are checked, a damaged save starts fresh', () => {
  assert.equal(C.cleanName('  <img src=x> Zoë-Ann  '), 'img srcx Zoë-A');
  const store = memory(), p = C.newPlayer('Maya', 8, 'rosie');
  p.coins = 321; p.stars['1-1'] = 3; C.save(store, { players: [p, C.newPlayer('Leo', 10)], last: p.id });
  const back = C.load(store);
  assert.equal(back.players.length, 2);
  assert.deepEqual(back.players[0], p);
  store.setItem(C.KEY, '{oops'); assert.deepEqual(C.load(store).players, []);
  store.setItem(C.KEY, JSON.stringify({ players: [null, 5, { id: 'x"><', name: '<b>', age: 99, coins: -4, stars: { '9-9': 3 } }] }));
  const [bad] = C.load(store).players;
  assert.deepEqual([bad.id, bad.name, bad.age, bad.coins, bad.stars], ['x', 'b', 12, 0, {}]);
  assert.deepEqual(C.load({ getItem() { throw new Error('blocked'); } }).players, []);
});

test('three realms of eight stages open in order and get harder', () => {
  const p = C.newPlayer('a', 8);
  assert.ok(C.unlocked(p, 1, 1)); assert.ok(!C.unlocked(p, 1, 2)); assert.ok(!C.unlocked(p, 2, 1));
  for (let s = 1; s <= C.STAGES; s++) p.stars['1-' + s] = 1;
  assert.ok(C.unlocked(p, 2, 1)); assert.ok(!C.unlocked(p, 3, 1));
  for (const r of [1, 2, 3]) {
    assert.ok(C.stageInfo(r, 8).boss); assert.ok(C.stageInfo(r, 8).hp > C.stageInfo(r, 7).hp);
    assert.equal(A.monsters.filter(m => m.realm === r && m.boss).length, 1);
    assert.ok(A.monsters.filter(m => m.realm === r && !m.boss).length >= 5);
  }
  assert.ok(C.stageInfo(3, 1).difficulty > C.stageInfo(1, 1).difficulty);
  assert.ok(C.damage(C.stageInfo(1, 1), 4) > C.damage(C.stageInfo(1, 1), 1), 'combos hit harder');
  assert.ok(C.damage(C.stageInfo(2, 8), 1) < C.damage(C.stageInfo(2, 7), 1), 'crystal shield');
  assert.deepEqual([0, 1, 2, 3].map(C.starsFor), [3, 2, 1, 1]);
});

test('missed skills come back more often', () => {
  const p = C.newPlayer('a', 8), skills = Q.skillsFor(3);
  C.record(p, skills[0].id, false);
  const w = C.weights(p, skills);
  assert.ok(w[skills[0].id] > w[skills[1].id]);
  C.record(p, skills[0].id, true); C.record(p, skills[0].id, true);
  assert.equal(C.weights(p, skills)[skills[0].id], 1);
});

test('quests, the daily gift, treasure boxes and ranking', () => {
  const p = C.newPlayer('a', 8), day = '2026-12-22';
  const quests = C.todayQuests(p, day);
  assert.equal(quests.length, 3); assert.equal(new Set(quests.map(q => q.key)).size, 3);
  assert.equal(C.claimQuest(p, quests[0].id, day), null, 'not done yet');
  C.bump(p, quests[0].key, quests[0].goal, day);
  assert.ok(C.claimQuest(p, quests[0].id, day)); assert.equal(C.claimQuest(p, quests[0].id, day), null, 'only once');
  assert.equal(C.claimStreak(p, day).days, 1); assert.equal(C.claimStreak(p, day), null);
  assert.equal(C.claimStreak(p, '2026-12-23').days, 2);
  assert.equal(C.claimStreak(p, '2026-12-30').days, 1, 'a missed day starts again');
  p.streak = { days: 6, last: '2026-12-31' }; assert.ok(C.claimStreak(p, '2027-01-01').gold);
  const cosmetics = [{ id: 'skin:x' }];
  for (const tier of ['wood', 'silver', 'gold']) for (let i = 0; i < 200; i++) {
    const before = p.coins, loot = C.chestLoot(p, tier, cosmetics);
    C.giveLoot(p, loot); assert.ok(p.coins > before);
  }
  assert.deepEqual(p.owned, ['skin:x'], 'a surprise is never given twice');
  const b = C.newPlayer('b', 8); b.stars['1-1'] = 3;
  assert.equal(C.ranking([p, b])[0].name, 'b');
});

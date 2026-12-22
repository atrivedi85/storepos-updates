/* Math Quest art: every picture in the game, drawn as inline SVG strings. All original; no files, fonts or libraries.
 *
 *   MQArt.heroes   [{id, name, svg({skin, size})}]
 *   MQArt.skins    [{id, name, heroId, price}]              pass the id as opts.skin to that hero
 *   MQArt.monsters [{id, name, realm, boss, svg({size})}]
 *   MQArt.chest('closed'|'open', 'wood'|'silver'|'gold', {size})
 *   MQArt.realmBackground(1|2|3)                            layers .mq-layer-1 (far) .. .mq-layer-4 (near)
 *   MQArt.icon(name, {size})                                names in MQArt.iconNames
 *   MQArt.css, MQArt.palette
 *
 * Put a sprite inside a wrapper and set ONE state class on the wrapper: is-idle, is-attack, is-hit, is-defeat.
 * Heroes face / lunge to the right, monsters to the left. With no size the SVG fills its wrapper.
 */
(function () {
  'use strict';

  var INK = '#1b1430';
  var SW = 6;
  var seq = 0;

  var palette = {
    ink: INK, white: '#ffffff', cream: '#fff6dc',
    gold: '#ffc73a', goldDark: '#e08f12', goldLight: '#fff0a0',
    red: '#ee4b5a', redDark: '#b92c48', blue: '#3f8df0', blueDark: '#2a5fbe',
    green: '#5cc94a', greenDark: '#35913c', purple: '#9b62e8', purpleDark: '#6a3bb5',
    pink: '#ff8fb4', orange: '#ff8a2a', gray: '#c3c6da', grayDark: '#878ba8',
    realms: {
      1: { name: 'Sunny Meadow', sky: '#8fdcff', main: '#5cc94a', dark: '#2f8a41', light: '#c8f27a', accent: '#ffc73a' },
      2: { name: 'Crystal Caverns', sky: '#2b1a55', main: '#8d55dc', dark: '#4a2a86', light: '#d7a8ff', accent: '#5ff0e0' },
      3: { name: 'Sky Citadel', sky: '#4aa8ff', main: '#3f8df0', dark: '#24589f', light: '#fff0b8', accent: '#ffc73a' }
    }
  };

  /* ---------- tiny drawing kit ---------- */
  function n(v) { return Math.round(v * 10) / 10; }
  function E(cx, cy, rx, ry) {
    ry = ry === undefined ? rx : ry;
    return 'M' + n(cx - rx) + ' ' + n(cy) + 'a' + rx + ' ' + ry + ' 0 1 0 ' + n(rx * 2) + ' 0a' + rx + ' ' + ry + ' 0 1 0 ' + n(-rx * 2) + ' 0Z';
  }
  function R(x, y, w, h, r) {
    r = Math.min(r || 0, w / 2, h / 2);
    return 'M' + n(x + r) + ' ' + y + 'H' + n(x + w - r) + 'Q' + n(x + w) + ' ' + y + ' ' + n(x + w) + ' ' + n(y + r) +
      'V' + n(y + h - r) + 'Q' + n(x + w) + ' ' + n(y + h) + ' ' + n(x + w - r) + ' ' + n(y + h) +
      'H' + n(x + r) + 'Q' + x + ' ' + n(y + h) + ' ' + x + ' ' + n(y + h - r) + 'V' + n(y + r) + 'Q' + x + ' ' + y + ' ' + n(x + r) + ' ' + y + 'Z';
  }
  function P(pts) { return 'M' + pts.replace(/ /g, ' L').replace(/,/g, ' ') + 'Z'; }
  function path(d, fill, sw, extra) {
    if (sw === undefined) sw = SW;
    return '<path d="' + d + '" fill="' + (fill || 'none') + '"' +
      (sw ? ' stroke="' + INK + '" stroke-width="' + sw + '" stroke-linejoin="round" stroke-linecap="round"' : '') +
      (extra ? ' ' + extra : '') + '/>';
  }
  function fill(d, color, op) { return '<path d="' + d + '" fill="' + color + '"' + (op === undefined ? '' : ' opacity="' + op + '"') + '/>'; }
  function line(d, color, w, extra) {
    return '<path d="' + d + '" fill="none" stroke="' + (color || INK) + '" stroke-width="' + (w || SW) + '" stroke-linecap="round" stroke-linejoin="round"' + (extra ? ' ' + extra : '') + '/>';
  }
  /* cel shading: shade tone underneath, base tone nudged up-left and clipped, optional highlight, ink on top */
  function cel(d, c, o) {
    o = o || {};
    var id = 'mq' + (++seq) + 'c';
    var dx = o.dx === undefined ? -7 : o.dx, dy = o.dy === undefined ? -8 : o.dy;
    return '<clipPath id="' + id + '"><path d="' + d + '"/></clipPath>' +
      '<path d="' + d + '" fill="' + c[1] + '"/>' +
      '<g clip-path="url(#' + id + ')"><path d="' + d + '" fill="' + c[0] + '" transform="translate(' + dx + ' ' + dy + ')"/>' +
      (o.in || '') + (o.hi ? fill(o.hi, c[2] || '#ffffff', c[2] ? 1 : 0.45) : '') + '</g>' +
      path(d, 'none', o.sw === undefined ? SW : o.sw);
  }
  function limb(d, color, w) { return line(d, INK, w + 11) + line(d, color, w); }
  function g(cls, inner, ox, oy) {
    return '<g class="' + cls + '"' + (ox === undefined ? '' : ' style="transform-origin:' + ox + 'px ' + oy + 'px"') + '>' + inner + '</g>';
  }
  function arm(inner, sx, sy) { return g('mq-arm', inner, sx, sy); }

  function eye(x, y, rx, ry, iris, o) {
    o = o || {};
    var lx = o.lx || 0, ly = o.ly === undefined ? 1 : o.ly;
    var s = path(E(x, y, rx, ry), o.white || '#fff', o.sw === undefined ? 4.5 : o.sw) +
      fill(E(x + lx, y + ly + 1, n(rx * 0.7), n(ry * 0.7)), iris || '#3a2a6a') +
      fill(E(x + lx, y + ly + 2, n(rx * 0.42), n(ry * 0.45)), INK) +
      fill(E(x + lx - rx * 0.26, y + ly - ry * 0.24, n(rx * 0.27), n(ry * 0.23)), '#fff') +
      fill(E(x + lx + rx * 0.3, y + ly + ry * 0.36, n(rx * 0.12), n(ry * 0.1)), '#fff');
    return g('mq-eye', s);
  }
  function eyes(cx, y, gap, rx, ry, iris, o) { return eye(cx - gap, y, rx, ry, iris, o) + eye(cx + gap, y, rx, ry, iris, o); }
  function smile(x, y, w, h) { return line('M' + (x - w) + ' ' + y + 'Q' + x + ' ' + (y + (h || w * 0.9)) + ' ' + (x + w) + ' ' + y, INK, 5); }
  function grin(x, y, w, h) {
    var d = 'M' + (x - w) + ' ' + y + 'Q' + x + ' ' + (y + 3) + ' ' + (x + w) + ' ' + y + 'Q' + (x + w * 0.7) + ' ' + (y + h) + ' ' + x + ' ' + (y + h) + 'Q' + (x - w * 0.7) + ' ' + (y + h) + ' ' + (x - w) + ' ' + y + 'Z';
    return path(d, '#7a1f3d', 4.5) + fill(E(x, y + h - 4.5, n(w * 0.45), 3), '#ff7a92');
  }
  function blush(cx, y, gap) { return fill(E(cx - gap, y, 8, 5), '#ff5f7e', 0.45) + fill(E(cx + gap, y, 8, 5), '#ff5f7e', 0.45); }
  function starPath(cx, cy, r, r2, pts) {
    pts = pts || 5; r2 = r2 || r * 0.48;
    var d = '';
    for (var i = 0; i < pts * 2; i++) {
      var a = Math.PI * i / pts - Math.PI / 2, rr = i % 2 ? r2 : r;
      d += (i ? 'L' : 'M') + n(cx + Math.cos(a) * rr) + ' ' + n(cy + Math.sin(a) * rr);
    }
    return d + 'Z';
  }
  function sparkle(x, y, r, color) { return fill(starPath(x, y, r, r * 0.3, 4), color || '#fff'); }
  function gemShape(x, y, w, h, c) {
    var d = P(n(x) + ',' + n(y - h) + ' ' + n(x + w) + ',' + n(y - h * 0.35) + ' ' + n(x + w * 0.65) + ',' + n(y + h) + ' ' + n(x - w * 0.65) + ',' + n(y + h) + ' ' + n(x - w) + ',' + n(y - h * 0.35));
    return path(d, c[0]) + fill(P(n(x) + ',' + n(y - h + 5) + ' ' + n(x + w - 5) + ',' + n(y - h * 0.3) + ' ' + n(x + w * 0.65 - 4) + ',' + n(y + h - 4) + ' ' + x + ',' + n(y + h - 4)), c[1]) +
      line('M' + n(x - w * 0.45) + ' ' + n(y - h * 0.3) + 'L' + n(x - w * 0.3) + ' ' + n(y + h * 0.5), c[2] || '#fff', 4) + path(d, 'none');
  }

  /* ---------- sprite shell: shadow, body, hit burst, poof ---------- */
  function sizeAttr(size) { return size ? ' width="' + size + '" height="' + size + '"' : ' width="100%" height="100%"'; }
  function burst(cx, cy) {
    return '<g class="mq-fx" opacity="0">' + path(starPath(cx, cy, 36, 16, 8), '#fff6a8', 5) + fill(starPath(cx, cy, 17, 8, 8), '#ff9d2e') + '</g>';
  }
  function poof() {
    var s = '', pts = [[60, 120, 30], [104, 92, 36], [144, 122, 30], [82, 152, 26], [126, 154, 28], [100, 126, 34]];
    pts.forEach(function (p) { s += path(E(p[0], p[1], p[2]), '#fff', 5); });
    pts.forEach(function (p) { s += fill(E(p[0], p[1], p[2] - 3), '#fff'); });
    s += sparkle(46, 66, 14, '#ffc73a') + sparkle(160, 70, 11, '#5ff0e0') + sparkle(108, 42, 9, '#ff8fb4');
    return '<g class="mq-poof" opacity="0" style="transform-origin:100px 120px">' + s + '</g>';
  }
  function sprite(kind, label, body, opts, shadow) {
    shadow = shadow || [100, 187, 56, 9];
    return '<svg xmlns="http://www.w3.org/2000/svg" class="mq-sprite ' + kind + '" viewBox="0 0 200 200"' + sizeAttr(opts && opts.size) +
      ' overflow="visible" role="img" aria-label="' + label + '">' +
      '<ellipse class="mq-shadow" cx="' + shadow[0] + '" cy="' + shadow[1] + '" rx="' + shadow[2] + '" ry="' + shadow[3] + '" fill="' + INK + '" opacity="0.25"/>' +
      '<g class="mq-body" style="transform-origin:100px 185px">' + body + '</g>' + burst(100, 112) + poof() + '</svg>';
  }

  /* ================= HEROES ================= */
  var TONES = {
    light: ['#ffd9b8', '#f0b28c'], peach: ['#f5c393', '#d99a68'], tan: ['#d99a64', '#b4743f'],
    brown: ['#a86b42', '#854d2c'], deep: ['#7d4c32', '#5f3522']
  };

  function legs(pants, boots) {
    return limb('M87 152V173', pants, 15) + limb('M113 152V173', pants, 15) +
      cel(R(68, 169, 30, 16, 8), boots, { dx: -3, dy: -4 }) + cel(R(102, 169, 30, 16, 8), boots, { dx: -3, dy: -4 });
  }
  function armL(sleeve, skin, hx, hy) {
    return arm(limb('M78 128Q' + (hx + 6) + ' 132 ' + hx + ' ' + hy, sleeve[0], 13) + cel(E(hx, hy + 3, 11), skin, { dx: -3, dy: -3, sw: 5 }), 78, 128);
  }
  function armR(sleeve, skin, hx, hy, weapon) {
    return arm(limb('M122 128Q' + (hx - 6) + ' 134 ' + hx + ' ' + hy, sleeve[0], 13) +
      g('mq-weapon', weapon || '', hx, hy) + cel(E(hx, hy + 2, 11), skin, { dx: -3, dy: -3, sw: 5 }), 122, 128);
  }
  function torso(c, extra) {
    return cel('M76 119Q100 110 124 119L134 156Q135 163 127 164Q100 170 73 164Q65 163 66 156Z', c, { in: extra });
  }
  function face(skin, iris, mouth, brow) {
    return line('M70 60Q80 55 90 59', brow || INK, 4.5) + line('M110 59Q120 55 130 60', brow || INK, 4.5) +
      eyes(100, 78, 19, 12, 14, iris) + blush(100, 96, 31) + (mouth || smile(100, 99, 9));
  }
  function head(skin) {
    return cel(E(54, 84, 9, 11), skin, { dx: -3, dy: -3 }) + cel(E(146, 84, 9, 11), skin, { dx: -3, dy: -3 }) +
      cel(E(100, 74, 47, 45), skin, { dx: -6, dy: -7 });
  }

  var HEROES = {
    /* Rosie, a knight */
    rosie: function (s) {
      var skin = TONES.tan, steel = s.steel, trim = s.trim, hair = s.hair;
      var sword = path('M147 142L153 66L163 54L171 68L162 143Z', '#e6ecfa') + line('M162 70L154 138', '#aab4d0', 5) +
        cel(R(136, 139, 40, 11, 5), trim, { dx: -2, dy: -3, sw: 5 }) + limb('M155 151L153 167', '#8a5230', 7) + path(E(153, 171, 6), trim[0], 4.5);
      var shield = cel('M30 126Q52 118 74 126Q76 162 52 178Q28 162 30 126Z', s.shield, { in: fill(starPath(52, 146, 14), trim[0]) });
      return cel('M74 118Q52 150 50 176Q100 188 150 176Q148 150 126 118Z', s.cape) +
        legs(steel[1], trim) +
        torso(steel, fill('M92 112H108V170H92Z', s.cape[0]) + fill('M62 148H138V157H62Z', trim[0])) +
        armL(steel, skin, 58, 148) + shield +
        cel('M44 84Q36 34 100 24Q164 34 156 84Q166 126 140 128L60 128Q34 126 44 84Z', hair) +
        head(skin) +
        face(skin, '#5a3418', grin(100, 99, 12, 14)) +
        cel('M50 66Q46 20 100 18Q154 20 150 66Q128 46 100 48Q72 46 50 66Z', steel, { hi: E(74, 32, 12, 6) }) +
        cel('M50 66Q72 44 100 46Q128 44 150 66L146 54Q126 34 100 36Q74 34 54 54Z', trim, { sw: 4.5, dx: -2, dy: -3 }) +
        cel('M100 20Q86 0 108 2Q134 4 138 22Q122 12 100 20Z', s.cape, { dx: -3, dy: -3 }) +
        armR(steel, skin, 152, 147, sword);
    },
    /* Theo, a wizard */
    theo: function (s) {
      var skin = TONES.light, robe = s.robe, trim = s.trim;
      var staff = limb('M156 184L152 70', '#a2683c', 8) + path(E(152, 56, 19), s.orb[0], 5) + fill(E(152, 56, 10), s.orb[1]) + fill(E(146, 49, 5), '#fff') +
        sparkle(177, 40, 9, trim[0]) + sparkle(130, 34, 6, trim[0]);
      return legs(robe[1], ['#8a5230', '#6b3a20']) +
        cel('M76 118Q100 110 124 118L144 172Q100 186 56 172Z', robe, { in: fill(starPath(82, 154, 9), trim[0]) + fill(starPath(118, 166, 7), trim[0]) + fill('M93 112L107 112L112 186L88 186Z', trim[0]) }) +
        armL(robe, skin, 58, 148) +
        head(skin) +
        cel('M52 80Q46 46 72 38L130 38Q156 46 148 80Q138 62 128 58Q120 68 108 54Q92 68 78 56Q68 70 62 62Q56 68 52 80Z', s.hair) +
        face(skin, '#2f6fd0', smile(100, 100, 10, 11), s.hair[1]) +
        line(E(81, 78, 17, 18), trim[1], 4) + line(E(119, 78, 17, 18), trim[1], 4) + line('M97 74Q100 71 103 74', trim[1], 4) +
        cel('M58 46Q84 36 92 8Q100 -6 126 4Q146 14 156 30Q136 22 126 28Q136 40 142 48Z', robe, { in: fill(starPath(100, 26, 10), trim[0]) + fill(starPath(123, 42, 6), trim[0]) }) +
        cel('M40 52Q42 38 100 36Q158 38 160 52Q132 44 100 45Q68 44 40 52Z', trim, { dx: -2, dy: -3 }) +
        armR(robe, skin, 154, 146, staff);
    },
    /* Maya, a ranger */
    maya: function (s) {
      var skin = TONES.brown, coat = s.coat, hair = s.hair;
      var bow = line('M150 104Q192 144 150 184', INK, 14) + line('M150 104Q192 144 150 184', s.bow, 6) + line('M150 106L150 182', '#f4f0ff', 2.5) +
        cel(R(163, 133, 14, 24, 6), ['#8a5230', '#6b3a20'], { sw: 4, dx: -2, dy: -2 });
      var quiver = '<g transform="rotate(-24 66 116)">' + cel(R(54, 92, 24, 52, 8), ['#a2683c', '#7c4a28']) +
        path(P('58,92 54,72 62,78 66,68 70,78 78,72 74,92'), s.feather, 4) + '</g>';
      return quiver + legs('#5b4a6e', ['#8a5230', '#6b3a20']) +
        torso(coat, fill('M66 146H134V156H66Z', '#8a5230') + fill(R(92, 145, 16, 12, 3), '#ffc73a') + line('M82 118L118 146', '#8a5230', 7)) +
        armL(coat, skin, 56, 148) +
        /* twin puffs */
        cel(E(48, 46, 25, 24), hair, { hi: E(40, 34, 8, 5) }) + cel(E(152, 46, 25, 24), hair, { hi: E(144, 34, 8, 5) }) +
        head(skin) +
        cel('M52 80Q40 24 100 24Q160 24 148 80Q138 52 100 50Q62 52 52 80Z', hair) +
        face(skin, '#2e6b3a', grin(100, 100, 11, 13)) +
        cel('M56 52Q100 34 144 52L142 64Q100 47 58 64Z', coat, { sw: 5, dx: -2, dy: -3 }) +
        cel('M126 52Q132 20 164 10Q160 40 134 54Z', [s.feather, coat[1]], { sw: 4.5, dx: -3, dy: -3 }) + line('M130 50Q142 32 158 18', INK, 2.5) +
        armR(coat, skin, 154, 145, bow);
    },
    /* Bolt, a robot */
    bolt: function (s) {
      var m = s.metal, a = s.accent, glow = s.glow;
      var dark = ['#6d7396', '#4c5170'];
      var wrench = limb('M156 148L164 84', '#d5daee', 10) +
        path('M152 82Q140 62 156 50L160 68L173 68L174 49Q190 60 180 80Q166 92 152 82Z', '#d5daee', 5);
      return limb('M84 154V172', dark[0], 12) + limb('M116 154V172', dark[0], 12) +
        cel(R(64, 168, 34, 18, 9), a, { dx: -3, dy: -4 }) + cel(R(102, 168, 34, 18, 9), a, { dx: -3, dy: -4 }) +
        cel(R(66, 112, 68, 50, 18), m, { in: path(R(80, 123, 40, 26, 8), '#2b2550', 4) + fill(E(91, 136, 5), '#ff5d6c') + fill(E(105, 136, 5), '#ffc73a') + line('M113 131V142', glow, 4) }) +
        arm(limb('M70 128Q54 132 52 148', dark[0], 10) + cel(E(52, 154, 13), a, { dx: -3, dy: -3, sw: 5 }), 70, 128) +
        line('M100 30V12', INK, 8) + path(E(100, 11, 9), a[0], 5) + fill(E(97, 8, 3), '#fff') +
        cel(R(42, 62, 18, 32, 7), a, { dx: -3, dy: -3 }) + cel(R(140, 62, 18, 32, 7), a, { dx: -3, dy: -3 }) +
        cel(R(52, 28, 96, 86, 30), m, { hi: R(64, 36, 30, 9, 4), dx: -7, dy: -8 }) +
        path(R(62, 50, 76, 50, 20), '#231d47', 5) +
        g('mq-eye', fill(E(83, 71, 10, 13), glow) + fill(E(80, 66, 4), '#fff')) + g('mq-eye', fill(E(117, 71, 10, 13), glow) + fill(E(114, 66, 4), '#fff')) +
        line('M90 89Q100 96 110 89', glow, 4.5) +
        arm(limb('M130 128Q148 134 154 148', dark[0], 10) + g('mq-weapon', wrench, 156, 148) + cel(E(156, 150, 13), a, { dx: -3, dy: -3, sw: 5 }), 130, 128);
    },
    /* Ember, a fox */
    ember: function (s) {
      var fur = s.fur, tip = s.tip, vest = s.vest;
      var sword = path('M148 142Q146 94 172 56Q180 100 162 143Z', s.blade) + line('M166 76Q162 110 155 132', '#fff', 4) +
        cel(R(138, 140, 36, 11, 5), ['#ffc73a', '#e08f12'], { dx: -2, dy: -3, sw: 5 }) + limb('M155 152L153 166', '#8a5230', 7);
      return cel('M72 154Q24 180 20 138Q18 108 40 92Q36 120 56 126Q72 132 84 146Z', fur, { in: fill('M10 80H52V112Q34 108 26 124Q10 112 10 80Z', tip) }) +
        legs(fur[1], ['#5a3320', '#41220f']) +
        torso(fur, fill('M84 112Q100 176 116 112Z', tip) + fill('M62 112L84 118L90 168H62Z', vest[0]) + fill('M138 112L116 118L110 168H138Z', vest[0])) +
        armL(fur, ['#5a3320', '#41220f'], 58, 148) +
        cel('M52 68L40 6Q68 10 86 36Z', fur) + fill('M53 52L49 20Q64 24 73 37Z', '#5a3320') +
        cel('M148 68L160 6Q132 10 114 36Z', fur) + fill('M147 52L151 20Q136 24 127 37Z', '#5a3320') +
        cel('M100 30Q146 30 152 72L170 90L148 94Q136 120 100 120Q64 120 52 94L30 90L48 72Q54 30 100 30Z', fur, { in: fill('M24 88Q70 70 100 98Q130 70 176 88L150 130H50Z', tip) }) +
        line('M71 56Q80 51 89 56', INK, 4.5) + line('M111 56Q120 51 129 56', INK, 4.5) +
        eyes(100, 74, 20, 11.5, 13.5, '#2f8a41') +
        path('M91 92Q100 87 109 92Q105 101 100 101Q95 101 91 92Z', INK, 3) + line('M100 101V106', INK, 3.5) + smile(100, 106, 11, 9) +
        cel('M70 114Q100 130 130 114L132 126Q100 142 68 126Z', s.scarf, { dx: -2, dy: -3 }) +
        cel('M112 130L130 128L134 154L120 148Z', s.scarf, { dx: -3, dy: -3, sw: 5 }) +
        armR(fur, ['#5a3320', '#41220f'], 154, 146, sword);
    },
    /* Arjun and Puff, a dragon rider */
    arjun: function (s) {
      var skin = TONES.peach, d = s.dragon, belly = s.belly, tunic = s.tunic;
      var lance = limb('M146 118L176 46', '#a2683c', 6) + path('M169 42L188 14L190 48L178 56Z', '#e6ecfa', 5) +
        path('M168 60L140 52L162 76Z', s.flag, 4.5);
      var wing = function (flip) {
        var d0 = 'M62 126Q30 80 6 92Q18 102 12 116Q28 112 30 130Q42 124 48 142Q58 136 68 146Z';
        return flip ? '<g transform="translate(200 0) scale(-1 1)">' + cel(d0, s.wing) + '</g>' : cel(d0, s.wing);
      };
      return arm(wing(false), 64, 136) + arm(wing(true), 136, 136) +
        /* rider */
        cel('M80 72Q100 64 120 72L128 120H72Z', tunic, { in: line('M84 74L116 116', '#ffc73a', 7) }) +
        arm(limb('M82 84Q66 90 62 104', tunic[0], 11) + cel(E(61, 108, 9), skin, { sw: 5, dx: -2, dy: -2 }), 82, 84) +
        cel(E(100, 44, 34, 32), skin, { dx: -5, dy: -6 }) +
        cel('M64 46Q54 6 100 6Q138 4 138 46Q126 24 108 30Q84 36 78 28Q70 34 64 46Z', s.hair) +
        eyes(100, 46, 14, 8.5, 10, '#4a2c14', { sw: 4 }) + grin(100, 60, 8, 9) + blush(100, 58, 24) +
        path(R(68, 24, 64, 8, 4), '#8a5230', 4) + path(E(84, 24, 10, 8), '#8fe8ff', 4) + path(E(116, 24, 10, 8), '#8fe8ff', 4) +
        arm(limb('M118 84Q140 92 148 106', tunic[0], 11) + g('mq-weapon', lance, 150, 108) + cel(E(150, 109, 9), skin, { sw: 5, dx: -2, dy: -2 }), 118, 84) +
        /* dragon */
        cel('M132 166Q176 184 184 146L196 150L186 126L170 144L178 148Q170 166 140 148Z', d, { dx: -4, dy: -5 }) +
        cel(E(100, 154, 46, 30), d) +
        cel(E(72, 180, 18, 9), d, { dx: -3, dy: -4 }) + cel(E(128, 180, 18, 9), d, { dx: -3, dy: -4 }) +
        cel('M68 100L56 80L84 94Z', belly, { sw: 5, dx: -2, dy: -3 }) + cel('M132 100L144 80L116 94Z', belly, { sw: 5, dx: -2, dy: -3 }) +
        cel('M100 90Q140 90 142 122Q166 132 156 152Q142 170 100 168Q58 170 44 152Q34 132 58 122Q60 90 100 90Z', d, { hi: E(78, 102, 11, 6) }) +
        cel(E(100, 148, 38, 17), belly, { sw: 4, dx: -3, dy: -4 }) +
        eyes(100, 116, 22, 11.5, 13, '#8a2f9e') +
        fill(E(88, 142, 4, 5), INK) + fill(E(112, 142, 4, 5), INK) + smile(100, 151, 18, 11) + path('M86 154L90 163L95 156Z', '#fff', 3);
    },
    /* Zuri, an inventor */
    zuri: function (s) {
      var skin = TONES.deep, top = s.top, over = s.over, hair = s.hair;
      var gizmo = '<g transform="translate(12 14)">' + limb('M154 148L158 112', '#8d93b4', 9) + cel(E(160, 90, 24), s.gear, {
        in: fill(E(160, 90, 11), '#231d47') + fill(E(160, 90, 6), s.spark)
      }) + line('M160 62V56M188 90H194M132 90H138M180 70L184 66M140 70L136 66', INK, 9) + sparkle(182, 52, 11, s.spark) + sparkle(135, 112, 7, s.spark) + '</g>';
      return legs(over[1], ['#ee4b5a', '#b92c48']) +
        torso(top, fill('M84 130H116V150H136V172H64V150H84Z', over[0]) + line('M86 132L80 112M114 132L120 112', over[0], 8) + fill(E(87, 135, 4), '#ffc73a') + fill(E(113, 135, 4), '#ffc73a') + path(R(89, 145, 22, 13, 3), over[1], 3)) +
        armL(top, skin, 57, 148) +
        cel('M46 92Q20 82 34 62Q20 40 46 34Q48 8 76 18Q96 -2 116 14Q146 4 152 32Q180 36 168 60Q182 80 154 92Q150 112 132 100L68 100Q50 112 46 92Z', hair, { hi: E(62, 32, 9, 6) }) +
        head(skin) +
        cel('M54 68Q58 28 100 29Q142 28 146 68Q130 46 108 52Q90 42 76 54Q62 52 54 68Z', hair, { sw: 5, dx: -3, dy: -4 }) +
        face(skin, '#7a3fb0', smile(100, 99, 12, 12), '#2a1430') +
        cel('M50 50Q100 26 150 50L148 62Q100 40 52 62Z', s.band, { sw: 5, dx: -2, dy: -3 }) +
        cel(E(78, 40, 17, 14), s.gear, { dx: -3, dy: -3, sw: 5 }) + path(E(78, 40, 9, 7.5), '#9ff0ff', 3.5) +
        cel(E(122, 40, 17, 14), s.gear, { dx: -3, dy: -3, sw: 5 }) + path(E(122, 40, 9, 7.5), '#9ff0ff', 3.5) +
        armR(top, skin, 164, 148, gizmo);
    }
  };

  var HERO_LIST = [
    ['rosie', 'Sir Rosie', { steel: ['#c9d3ee', '#8f9ac4'], trim: ['#ffc73a', '#e08f12'], cape: ['#ee4b5a', '#b92c48'], shield: ['#3f8df0', '#2a5fbe'], hair: ['#4a2a22', '#2e1712'] }],
    ['theo', 'Wizard Theo', { robe: ['#4f6fe0', '#33489f'], trim: ['#ffd44a', '#e09a18'], hair: ['#e8782c', '#b4531a'], orb: ['#7df0ff', '#31b9e8'] }],
    ['maya', 'Ranger Maya', { coat: ['#4fb54a', '#2f8040'], hair: ['#3a2038', '#241022'], feather: '#ff8a2a', bow: '#c98444' }],
    ['bolt', 'Bolt the Robot', { metal: ['#d5daee', '#989fc4'], accent: ['#ff8a2a', '#d2601a'], glow: '#5ff0e0' }],
    ['ember', 'Ember Fox', { fur: ['#ff8a2a', '#cf5a16'], tip: '#fff6e4', vest: ['#3f8df0', '#2a5fbe'], scarf: ['#35c6a8', '#1f8d7c'], blade: '#e6ecfa' }],
    ['arjun', 'Arjun and Puff', { dragon: ['#35c6a8', '#1f8d7c'], belly: ['#ffe69a', '#efbb55'], wing: ['#ff8fb4', '#d95d8c'], tunic: ['#9b62e8', '#6a3bb5'], hair: ['#2c2350', '#1b1430'], flag: '#ee4b5a' }],
    ['zuri', 'Inventor Zuri', { top: ['#ffc73a', '#e08f12'], over: ['#3f8df0', '#2a5fbe'], hair: ['#3b2150', '#231034'], band: ['#35c6a8', '#1f8d7c'], gear: ['#c9d3ee', '#8f9ac4'], spark: '#5ff0e0' }]
  ];

  var SKIN_LIST = [
    ['rosie-emerald', 'Emerald Knight', 'rosie', 150, { steel: ['#8fe0b0', '#46a47c'], cape: ['#9b62e8', '#6a3bb5'], shield: ['#8d55dc', '#5c34a0'] }],
    ['rosie-gold', 'Golden Knight', 'rosie', 500, { steel: ['#ffd95a', '#dd9a1c'], trim: ['#fff6dc', '#d9c48a'], cape: ['#3f8df0', '#2a5fbe'], shield: ['#ee4b5a', '#b92c48'] }],
    ['theo-ember', 'Flame Robes', 'theo', 150, { robe: ['#e8493f', '#a92a3c'], hair: ['#3a2a50', '#221636'], orb: ['#ffb02e', '#ff6a22'] }],
    ['theo-midnight', 'Starry Night', 'theo', 400, { robe: ['#3b2f78', '#231a4e'], trim: ['#8ff5ea', '#35b9b0'], hair: ['#eef0ff', '#b9bdde'], orb: ['#ff9ee0', '#e456b8'] }],
    ['maya-snow', 'Snow Ranger', 'maya', 150, { coat: ['#bfe6ff', '#7fb2e0'], feather: '#3f8df0', bow: '#e8eefc' }],
    ['maya-sunset', 'Sunset Ranger', 'maya', 300, { coat: ['#ff7a5c', '#c7463f'], feather: '#ffd44a', bow: '#ffc73a' }],
    ['bolt-mint', 'Mint Bolt', 'bolt', 150, { metal: ['#b9f2d6', '#6fc2a0'], accent: ['#3f8df0', '#2a5fbe'], glow: '#fff27a' }],
    ['bolt-royal', 'Royal Bolt', 'bolt', 450, { metal: ['#ffd95a', '#dd9a1c'], accent: ['#9b62e8', '#6a3bb5'], glow: '#ff9ee0' }],
    ['ember-arctic', 'Arctic Fox', 'ember', 200, { fur: ['#eef4ff', '#aebbe0'], tip: '#ffffff', vest: ['#9b62e8', '#6a3bb5'], scarf: ['#3f8df0', '#2a5fbe'], blade: '#9ff0ff' }],
    ['ember-shadow', 'Night Fox', 'ember', 400, { fur: ['#6a5a9e', '#43356e'], tip: '#e7defc', vest: ['#ee4b5a', '#b92c48'], scarf: ['#ffc73a', '#e08f12'], blade: '#ffd95a' }],
    ['arjun-ruby', 'Ruby Puff', 'arjun', 250, { dragon: ['#f2605a', '#b93648'], wing: ['#ffb03a', '#da7516'], tunic: ['#3f8df0', '#2a5fbe'], flag: '#ffc73a' }],
    ['arjun-sky', 'Sky Puff', 'arjun', 450, { dragon: ['#6fb6ff', '#3c76c8'], belly: ['#ffffff', '#c3d4f4'], wing: ['#c9a2ff', '#8d62d0'], tunic: ['#ff8a2a', '#d2601a'] }],
    ['zuri-bubblegum', 'Bubblegum Zuri', 'zuri', 200, { top: ['#ff8fb4', '#d95d8c'], over: ['#9b62e8', '#6a3bb5'], hair: ['#d94f9c', '#a22e74'], band: ['#ffc73a', '#e08f12'] }],
    ['zuri-neon', 'Neon Zuri', 'zuri', 350, { top: ['#5ff0e0', '#27b3b4'], over: ['#4a3a78', '#2c2050'], hair: ['#2f4fb8', '#1d3278'], gear: ['#ffd95a', '#dd9a1c'], spark: '#ff6fd0', band: ['#ff8a2a', '#d2601a'] }]
  ];

  var skins = SKIN_LIST.map(function (s) { return { id: s[0], name: s[1], heroId: s[2], price: s[3] }; });

  function merge(a, b) { var o = {}, k; for (k in a) o[k] = a[k]; for (k in b) o[k] = b[k]; return o; }
  var heroes = HERO_LIST.map(function (h) {
    return {
      id: h[0], name: h[1],
      svg: function (opts) {
        var colors = h[2];
        SKIN_LIST.forEach(function (s) { if (opts && s[0] === opts.skin && s[2] === h[0]) colors = merge(h[2], s[4]); });
        return sprite('mq-hero', h[1], HEROES[h[0]](colors), opts);
      }
    };
  });

  /* ================= MONSTERS ================= */
  var monsters = [];
  function monster(id, name, realm, boss, draw, shadow) {
    monsters.push({
      id: id, name: name, realm: realm, boss: boss,
      svg: function (opts) { return sprite('mq-monster' + (boss ? ' mq-boss' : ''), name, draw(), opts, shadow); }
    });
  }
  function fit(k, inner) { return '<g transform="translate(' + n(100 * (1 - k)) + ' ' + n(190 * (1 - k)) + ') scale(' + k + ')">' + inner + '</g>'; }
  function foot(x, y, c) { return cel(E(x, y, 18, 10), c, { dx: -3, dy: -4 }); }
  function grumpy(cx, y, gap, color) {
    return line('M' + (cx - gap - 12) + ' ' + (y - 6) + 'L' + (cx - gap + 11) + ' ' + (y + 3), color || INK, 7) +
      line('M' + (cx + gap + 12) + ' ' + (y - 6) + 'L' + (cx + gap - 11) + ' ' + (y + 3), color || INK, 7);
  }

  /* ----- realm 1: sunny meadow ----- */
  monster('jellybop', 'Jellybop', 1, false, function () {
    var c = ['#8ee04c', '#4faf3a', '#d9ff9a'];
    return cel('M100 54Q128 54 148 86Q178 128 178 158Q176 186 148 182Q132 192 112 184Q92 194 72 184Q44 190 28 176Q14 160 36 126Q62 54 100 54Z', c, { hi: E(68, 94, 11, 19), dx: -9, dy: -10 }) +
      line('M100 56Q98 38 106 28', INK, 9) + line('M100 56Q98 38 106 28', '#35913c', 4) +
      cel('M106 30Q112 6 142 10Q136 36 106 30Z', ['#5cc94a', '#2f8a41'], { sw: 5, dx: -3, dy: -4 }) +
      eyes(100, 116, 24, 16, 19, '#2f6b30') + grin(100, 144, 19, 20) + blush(100, 144, 48) +
      fill(E(146, 154, 7), '#d9ff9a', 0.9) + fill(E(52, 162, 4), '#d9ff9a', 0.9);
  }, [100, 186, 74, 10]);

  monster('grumbleshroom', 'Grumbleshroom', 1, false, function () {
    var stem = ['#ffedc8', '#e4c08a'], cap = ['#f2555a', '#bb2f48', '#ffc0b8'];
    return foot(74, 180, stem) + foot(126, 180, stem) +
      arm(limb('M64 138Q42 140 36 160', stem[0], 12), 64, 138) + arm(limb('M136 138Q158 140 164 160', stem[0], 12), 136, 138) +
      cel('M62 100H138Q154 180 100 180Q46 180 62 100Z', stem) +
      cel('M14 100Q18 22 100 20Q182 22 186 100Q186 116 164 116Q100 100 36 116Q14 116 14 100Z', cap, {
        in: fill(E(56, 58, 17, 14), '#fff6dc') + fill(E(122, 46, 21, 16), '#fff6dc') + fill(E(166, 88, 13, 12), '#fff6dc') + fill(E(30, 100, 10, 9), '#fff6dc') + fill(E(96, 90, 10, 8), '#fff6dc')
      }) +
      eyes(100, 134, 20, 12, 13, '#7a3a1a') + grumpy(100, 119, 20) + line('M86 164Q100 153 114 164', INK, 5) + blush(100, 156, 34);
  }, [100, 188, 58, 9]);

  monster('buzzlet', 'Buzzlet', 1, false, function () {
    var y = ['#ffd23a', '#e59a12', '#fff3a0'], wing = ['#e8fbff', '#a9def5'];
    return arm(cel('M62 98Q4 82 8 58Q34 36 80 76Z', wing, { dx: -4, dy: -5 }), 72, 90) +
      arm(cel('M138 98Q196 82 192 58Q166 36 120 76Z', wing, { dx: -4, dy: -5 }), 128, 90) +
      path('M146 134L182 150L144 158Z', '#4a3560') +
      line('M86 66Q84 36 70 30', INK, 6) + path(E(69, 30, 8), INK, 0) + line('M114 66Q116 36 130 30', INK, 6) + path(E(131, 30, 8), INK, 0) +
      cel(E(100, 114, 58, 54), y, { in: fill('M30 134Q100 150 170 134V150Q100 168 30 150Z', '#3a2850') + fill('M30 164Q100 182 170 164V190H30Z', '#3a2850'), hi: E(72, 76, 14, 8) }) +
      eyes(100, 104, 23, 15, 17, '#5a3418') + smile(100, 127, 10, 9) + blush(100, 124, 42) +
      line('M80 166L74 178M120 166L126 178', INK, 7);
  }, [100, 190, 38, 6]);

  monster('bramblet', 'Bramblet', 1, false, function () {
    var spikes = 'M100 34L116 56L142 40L144 68L176 66L162 92L190 108L164 122L184 150L154 148L156 176L128 164L100 182L72 164L44 176L46 148L16 150L36 122L10 108L38 92L24 66L56 68L58 40L84 56Z';
    return foot(72, 176, ['#c98444', '#955a2a']) + foot(128, 176, ['#c98444', '#955a2a']) +
      cel(spikes, ['#c46a3a', '#8e4128', '#eb9a60']) +
      cel(E(100, 118, 48, 46), ['#ffd9a0', '#e3ac68'], { sw: 5 }) +
      eyes(100, 108, 18, 12, 15, '#6a3418') + path(E(100, 130, 9, 7), INK, 0) + fill(E(97, 127, 3, 2), '#fff') + smile(100, 141, 13, 10) + blush(100, 134, 33) +
      path('M122 46Q132 26 156 30Q148 52 122 46Z', '#5cc94a', 5) + path(E(120, 50, 9), '#ff5a78', 5);
  }, [100, 186, 68, 9]);

  monster('snailsworth', 'Snailsworth', 1, false, function () {
    var b = ['#ffb3c9', '#e0809f'], sh = ['#4fb8e8', '#2a80b8', '#b4ecff'];
    return cel('M30 160Q28 132 56 130L90 160L172 164Q196 178 172 184L46 184Q28 180 30 160Z', b, { dx: -3, dy: -5 }) +
      cel(E(128, 112, 56, 58), sh, { hi: E(108, 76, 13, 9) }) +
      line('M128 112Q142 106 144 120Q142 138 122 136Q100 130 104 106Q112 80 142 84Q170 94 168 124', INK, 6) +
      arm(limb('M48 100L40 54', b[0], 8) + eye(40, 46, 15, 17, '#35508a'), 48, 100) +
      arm(limb('M72 100L82 56', b[0], 8) + eye(84, 48, 15, 17, '#35508a'), 72, 100) +
      cel('M24 122Q26 90 58 90Q92 92 90 126Q92 176 58 176Q26 170 24 122Z', b, { dx: -5, dy: -6 }) +
      grin(54, 132, 14, 15) + blush(56, 128, 24);
  }, [104, 186, 80, 9]);

  monster('old-mossbeard', 'Old Mossbeard', 1, true, function () {
    var bark = ['#b5773f', '#7f4a28', '#d99c5c'], leaf = ['#5cc94a', '#2f8a41', '#b8f06a'], moss = ['#a9dc48', '#6fa32e'];
    function branchArm(dir) {
      var f = function (x) { return 100 + dir * x; };
      return arm(limb('M' + f(50) + ' 112Q' + f(82) + ' 108 ' + f(80) + ' 146', bark[0], 18) +
        limb('M' + f(80) + ' 146L' + f(92) + ' 162M' + f(80) + ' 146L' + f(76) + ' 166M' + f(80) + ' 146L' + f(62) + ' 160', bark[0], 7) +
        cel(E(f(82), 108, 13, 10), leaf, { sw: 5, dx: -3, dy: -3 }), f(50), 112);
    }
    return fit(0.9, cel('M46 178Q30 180 22 192Q52 196 68 184L90 192L100 182L110 192L132 184Q148 196 178 192Q170 180 154 178Z', bark, { dx: -2, dy: -4 }) +
      branchArm(-1) + branchArm(1) +
      cel('M50 64Q100 50 150 64Q144 130 160 184Q100 196 40 184Q56 130 50 64Z', bark, { dx: -11, dy: -6, in: line('M62 92Q68 120 60 146M142 96Q136 130 144 164M60 164L66 176', '#7f4a28', 5) }) +
      cel('M36 66Q4 60 14 38Q6 14 38 16Q44 -6 72 6Q94 -14 120 4Q150 -8 164 16Q196 14 186 40Q198 62 164 66Q150 82 126 68Q104 82 82 68Q58 82 36 66Z', leaf, { hi: E(52, 26, 15, 8), in: fill(E(150, 40, 6), '#ff5a78') + fill(E(96, 20, 6), '#ff5a78') + fill(E(40, 48, 5), '#ffd23a') }) +
      path('M76 18L72 -8L88 4L100 -14L112 4L128 -8L124 18Z', '#ffc73a', 5) + fill(E(100, 7, 5), '#ee4b5a') +
      eyes(100, 96, 23, 15, 17, '#c2541a', { white: '#fff6dc' }) +
      cel('M56 80Q70 66 94 82L92 90Q72 82 60 90Z', moss, { sw: 4.5, dx: -2, dy: -3 }) + cel('M144 80Q130 66 106 82L108 90Q128 82 140 90Z', moss, { sw: 4.5, dx: -2, dy: -3 }) +
      cel('M58 124Q80 112 100 126Q120 112 142 124Q154 150 134 154Q130 176 114 166Q104 188 90 168Q72 178 68 156Q46 152 58 124Z', moss) +
      cel('M90 108Q100 100 110 108Q116 130 100 132Q84 130 90 108Z', bark, { sw: 4.5, dx: -3, dy: -4 }) +
      smile(100, 144, 14, 10));
  }, [100, 190, 80, 10]);

  /* ----- realm 2: crystal caverns ----- */
  monster('glimwing', 'Glimwing Bat', 2, false, function () {
    var b = ['#8d6ae8', '#5d3fb0', '#c4acff'], w = ['#e27ad8', '#a748a8'];
    function wing(flip) {
      var d = 'M70 92Q40 40 4 52Q18 72 8 106Q28 96 34 122Q50 110 72 132Z';
      var s = cel(d, w) + line('M68 100Q38 70 14 60M68 108Q46 96 34 116', INK, 4);
      return flip ? '<g transform="translate(200 0) scale(-1 1)">' + s + '</g>' : s;
    }
    return arm(wing(false), 72, 108) + arm(wing(true), 128, 108) +
      cel('M62 74L52 20L92 56Z', b) + fill('M65 62L60 36L80 55Z', '#ff9ee0') +
      cel('M138 74L148 20L108 56Z', b) + fill('M135 62L140 36L120 55Z', '#ff9ee0') +
      cel(E(100, 106, 50, 54), b, { hi: E(78, 70, 11, 7) }) +
      gemShape(100, 60, 10, 12, ['#8ff5ea', '#35b9b0']) +
      eyes(100, 100, 21, 15, 18, '#c22f8a') + grin(100, 126, 15, 15) + path('M90 128L94 137L98 129Z', '#fff', 2.5) + path('M102 129L106 137L110 128Z', '#fff', 2.5) +
      blush(100, 124, 36) + line('M86 160V170M114 160V170', INK, 8);
  }, [100, 190, 36, 6]);

  monster('pebblepup', 'Pebblepup', 2, false, function () {
    var s = ['#a9a4cc', '#716c9e', '#d8d4f4'];
    return foot(70, 178, s) + foot(130, 178, s) +
      gemShape(70, 62, 15, 30, ['#ff9ee0', '#d352ac']) + gemShape(132, 60, 17, 34, ['#8ff5ea', '#35b9b0']) + gemShape(102, 48, 13, 28, ['#c9a2ff', '#8d62d0']) +
      cel('M48 82L80 68L126 68L156 86L166 132L150 170L100 180L50 170L34 130Z', s, { hi: P('56,90 80,78 96,80 66,96'), in: line('M146 108L132 116L140 128M52 146L66 150', '#716c9e', 5) }) +
      arm(cel('M40 118L12 130L12 156L32 164L46 148Z', s, { dx: -4, dy: -5 }), 42, 124) +
      arm(cel('M160 118L188 130L188 156L168 164L154 148Z', s, { dx: -4, dy: -5 }), 158, 124) +
      eyes(100, 114, 23, 14, 16, '#1f8d9c') + grin(100, 138, 17, 18) + path(R(92, 139, 9, 8, 2), '#fff', 2.5) + blush(100, 138, 44);
  }, [100, 188, 68, 9]);

  monster('wispling', 'Wispling', 2, false, function () {
    var c = ['#7df0e4', '#38b4bc', '#e2fffb'];
    return fill(E(100, 100, 82, 84), '#7df0e4', 0.18) +
      arm(cel(E(34, 120, 17, 13), c, { sw: 5, dx: -3, dy: -4 }), 52, 112) + arm(cel(E(166, 120, 17, 13), c, { sw: 5, dx: -3, dy: -4 }), 148, 112) +
      cel('M100 14Q108 36 130 46Q160 64 158 108Q158 136 148 172Q134 156 122 170Q112 184 100 166Q86 184 74 166Q64 154 50 174Q42 138 42 108Q40 62 74 46Q96 36 100 14Z', c, { hi: E(68, 76, 10, 17), dx: -9, dy: -9 }) +
      eyes(100, 96, 22, 15, 20, '#5a3fc0') + path(E(100, 130, 10, 12), '#1f4a66', 4.5) + blush(100, 118, 40) +
      sparkle(24, 62, 12, '#fff') + sparkle(178, 56, 9, '#ff9ee0') + sparkle(172, 162, 10, '#fff');
  }, [100, 191, 40, 6]);

  monster('dusty-mole', 'Dusty Mole', 2, false, function () {
    var f = ['#9a6a86', '#6c4264', '#c497ac'];
    var pick = limb('M158 150L170 88', '#b57a46', 8) + path('M132 90Q170 58 196 100Q170 84 134 100Z', '#c9d3ee', 5);
    return foot(70, 180, ['#ff9bb0', '#d96a86']) + foot(130, 180, ['#ff9bb0', '#d96a86']) +
      cel('M100 48Q158 50 160 130Q166 184 100 182Q34 184 40 130Q42 50 100 48Z', f, { in: fill(E(100, 158, 34, 26), '#e8c7c8') }) +
      cel('M48 82Q46 30 100 30Q154 30 152 82Z', ['#ffc73a', '#e08f12', '#fff0a0'], { hi: E(76, 46, 11, 6) }) +
      cel(R(40, 74, 120, 13, 6), ['#ffc73a', '#e08f12'], { dx: -2, dy: -4 }) +
      fill('M84 42L40 10L34 46Z', '#fff6a8', 0.35) + path(E(100, 52, 17, 16), '#fff6a8', 5) + fill(E(95, 47, 5), '#fff') +
      eyes(100, 106, 22, 11, 12, '#3a2a6a') + cel(E(100, 128, 19, 14), ['#ff9bb0', '#d96a86'], { sw: 5, dx: -3, dy: -4 }) + fill(E(94, 123, 4, 3), '#fff') +
      smile(100, 148, 14, 9) + path(R(93, 151, 14, 11, 2), '#fff', 3) + line('M100 152V161', INK, 2.5) +
      line('M70 130L46 124M70 138L48 142M130 130L154 124M130 138L152 142', INK, 3.5) +
      arm(cel(E(44, 148, 17, 14), ['#ff9bb0', '#d96a86'], { dx: -3, dy: -4 }), 56, 130) +
      arm(g('mq-weapon', pick, 160, 148) + cel(E(158, 150, 17, 14), ['#ff9bb0', '#d96a86'], { dx: -3, dy: -4 }), 146, 130);
  }, [100, 188, 66, 9]);

  monster('shellspark', 'Shellspark', 2, false, function () {
    var skin = ['#8ee0a0', '#4ca874'], shell = ['#6a54b8', '#44328a', '#a794ec'];
    return cel(E(58, 176, 20, 12), skin, { dx: -3, dy: -4 }) + cel(E(160, 176, 20, 12), skin, { dx: -3, dy: -4 }) +
      path('M178 152L196 162L176 168Z', skin[0], 5) +
      gemShape(92, 68, 13, 30, ['#ff9ee0', '#d352ac']) + gemShape(154, 70, 14, 30, ['#c9a2ff', '#8d62d0']) + gemShape(122, 52, 17, 40, ['#8ff5ea', '#35b9b0']) +
      cel('M60 164Q56 76 122 76Q188 78 188 164Z', shell, { hi: E(100, 98, 14, 8), in: line('M104 100L130 96L146 116L132 138L102 136L92 116ZM146 116L176 110M132 138L144 164M102 136L92 164', '#44328a', 5) }) +
      cel(R(58, 156, 132, 18, 9), ['#d7a8ff', '#9b62e8'], { dx: -2, dy: -5 }) +
      cel(E(90, 178, 18, 11), skin, { dx: -3, dy: -4 }) +
      cel(E(54, 122, 44, 42), skin, { hi: E(36, 96, 9, 6) }) +
      eyes(52, 112, 19, 13, 16, '#35508a', { lx: -2 }) + smile(48, 139, 14, 10) + blush(52, 137, 31);
  }, [108, 188, 82, 9]);

  monster('geodra', 'Geodra the Crystal Dragon', 2, true, function () {
    var d = ['#9b62e8', '#6236ac', '#c9a2ff'], belly = ['#8ff5ea', '#35b9b0'], w = ['#e86ac8', '#a83c94'];
    function wing(flip) {
      var p = 'M66 98Q36 12 -2 22Q14 40 2 72Q20 66 18 100Q36 90 40 124Q54 110 72 132Z';
      var s = cel(p, w) + line('M66 104Q42 46 6 26M62 108Q40 80 20 96', INK, 4.5) + path(E(2, 22, 6), '#fff6a8', 4);
      return flip ? '<g transform="translate(200 0) scale(-1 1)">' + s + '</g>' : s;
    }
    return fit(0.93, arm(wing(false), 70, 118) + arm(wing(true), 130, 118) +
      cel('M140 160Q182 196 190 148L176 152Q170 170 150 142Z', d, { dx: -3, dy: -4 }) + gemShape(186, 138, 13, 20, ['#8ff5ea', '#35b9b0']) +
      cel('M58 118Q100 94 142 118Q166 186 100 186Q34 186 58 118Z', d) +
      cel('M74 130Q100 116 126 130Q134 180 100 180Q66 180 74 130Z', belly, { sw: 5, in: line('M70 144Q100 152 130 144M70 160Q100 168 130 160', '#35b9b0', 4.5) }) +
      cel(E(58, 182, 23, 12), d, { dx: -3, dy: -5 }) + cel(E(142, 182, 23, 12), d, { dx: -3, dy: -5 }) +
      line('M46 186V193M58 188V195M70 186V193M130 186V193M142 188V195M154 186V193', '#fff6dc', 5) +
      arm(limb('M66 134Q48 146 52 160', d[0], 14) + cel(E(54, 162, 12), d, { sw: 5, dx: -3, dy: -3 }), 66, 134) +
      arm(limb('M134 134Q152 146 148 160', d[0], 14) + cel(E(146, 162, 12), d, { sw: 5, dx: -3, dy: -3 }), 134, 134) +
      cel('M58 46Q26 34 28 2Q52 20 80 28Z', belly, { dx: -3, dy: -4 }) + cel('M142 46Q174 34 172 2Q148 20 120 28Z', belly, { dx: -3, dy: -4 }) +
      cel('M100 20Q152 20 154 66Q176 84 162 104Q146 124 100 124Q54 124 38 104Q24 84 46 66Q48 20 100 20Z', d, { hi: E(68, 36, 13, 7) }) +
      gemShape(100, 26, 13, 20, ['#ff9ee0', '#d352ac']) +
      eyes(100, 66, 24, 15, 17, '#e0a010', { white: '#fff6c8' }) + grumpy(100, 48, 24, INK) +
      cel(E(100, 101, 36, 17), d, { sw: 4.5, dx: -3, dy: -4 }) +
      fill(E(87, 95, 4.5, 3.5), INK) + fill(E(113, 95, 4.5, 3.5), INK) + line('M76 106Q100 118 124 106', INK, 5) +
      path('M82 109L87 119L93 112Z', '#fff', 3) + path('M118 109L113 119L107 112Z', '#fff', 3) +
      sparkle(24, 150, 11, '#fff') + sparkle(182, 98, 9, '#8ff5ea'));
  }, [100, 191, 76, 9]);

  /* ----- realm 3: sky citadel ----- */
  var CLOUD = ['#ffffff', '#c3d6fa'];
  monster('puffle', 'Puffle', 3, false, function () {
    return cel('M44 170Q10 170 16 138Q4 108 38 100Q34 62 70 66Q84 34 116 46Q152 40 156 80Q192 86 184 120Q200 154 164 166Q152 190 120 178Q98 194 78 178Q56 188 44 170Z', CLOUD, { hi: E(78, 70, 14, 8), dx: -8, dy: -11 }) +
      arm(cel(E(24, 148, 15, 13), CLOUD, { dx: -3, dy: -4 }), 38, 140) + arm(cel(E(176, 148, 15, 13), CLOUD, { dx: -3, dy: -4 }), 162, 140) +
      eyes(100, 112, 24, 15, 18, '#2a6fd0') + grin(100, 140, 14, 15) + blush(100, 136, 44) +
      path('M76 50L72 22L88 34L100 16L112 34L128 22L124 50Q100 42 76 50Z', '#ffc73a', 5) + fill(E(100, 38, 4.5), '#3f8df0');
  }, [100, 191, 62, 7]);

  monster('drizzlegrump', 'Drizzlegrump', 3, false, function () {
    var c = ['#8c9ccc', '#5c6c9e', '#bcc8ee'];
    return path('M58 158Q68 174 58 180Q48 174 58 158ZM100 166Q112 184 100 192Q88 184 100 166ZM144 156Q154 172 144 178Q134 172 144 156Z', '#5fc8ff', 4.5) +
      cel('M42 146Q8 146 14 114Q6 82 42 78Q42 40 82 48Q104 22 132 44Q168 42 164 78Q198 86 186 118Q192 148 156 146Q138 164 116 150Q96 166 76 150Q56 164 42 146Z', c, { hi: E(64, 64, 13, 8), dx: -8, dy: -10 }) +
      eyes(100, 102, 24, 14, 15, '#c28a10', { white: '#fff6c8' }) + grumpy(100, 84, 24) + line('M84 137Q100 123 116 137', INK, 5.5) + blush(100, 126, 46) +
      arm(path('M168 112L190 112L178 132L192 132L164 168L172 140L158 140Z', '#ffd23a', 5), 170, 116);
  }, [100, 193, 46, 5]);

  monster('cogwhirl', 'Cogwhirl Owl', 3, false, function () {
    var brass = ['#f2b53c', '#bd7a18', '#ffe58a'], blue = ['#4f9af0', '#2c62b8'];
    return line('M100 46V20', INK, 8) + cel(R(70, 8, 60, 14, 7), blue, { dx: -2, dy: -4, sw: 5 }) +
      line('M80 176V188M72 188H90M120 176V188M110 188H128', INK, 7) +
      cel('M54 56L44 28L80 44Z', brass) + cel('M146 56L156 28L120 44Z', brass) +
      cel('M100 40Q164 42 162 112Q162 180 100 180Q38 180 38 112Q36 42 100 40Z', brass, { hi: E(66, 62, 10, 7) }) +
      cel(E(100, 150, 34, 25), ['#fff0c0', '#e8c878'], { sw: 5, in: line('M76 142Q84 152 92 142Q100 152 108 142Q116 152 124 142M84 160Q92 170 100 160Q108 170 116 160', '#bd7a18', 4) }) +
      arm(cel('M42 98Q4 112 18 162Q44 156 52 128Z', blue) + fill(E(34, 118, 4), '#ffe58a'), 46, 104) +
      arm(cel('M158 98Q196 112 182 162Q156 156 148 128Z', blue) + fill(E(166, 118, 4), '#ffe58a'), 154, 104) +
      path(E(74, 90, 29, 29), '#c9d3ee', 5) + path(E(126, 90, 29, 29), '#c9d3ee', 5) +
      eyes(100, 90, 26, 18, 19, '#d0641a') +
      path('M90 108L110 108L100 128Z', '#ff8a2a', 5);
  }, [100, 190, 52, 7]);

  monster('kitewing', 'Zippy Kite', 3, false, function () {
    var q = 'M100 16L166 86L100 158L34 86Z';
    return line('M100 156Q70 170 92 180Q120 190 96 198', INK, 4.5) +
      path('M74 164L90 174L74 184ZM108 164L90 174L108 184Z', '#ff8fb4', 4) + path('M104 184L118 192L104 200ZM132 184L118 192L132 200Z', '#ffc73a', 4) +
      arm(limb('M46 90Q22 94 18 116', '#ffc73a', 7) + path(E(18, 120, 9), '#fff', 5), 46, 90) +
      arm(limb('M154 90Q178 84 182 62', '#ffc73a', 7) + path(E(182, 58, 9), '#fff', 5), 154, 90) +
      cel(q, ['#ff6a5a', '#c93c4c'], { dx: -5, dy: -6, in: fill('M100 16L166 86H100Z', '#ffc73a') + fill('M100 86V158L34 86Z', '#ffc73a') + fill('M100 86H166L100 158Z', '#3f8df0') }) +
      line('M100 18V46M100 130V154M36 86H52M148 86H164', INK, 3.5) +
      eyes(100, 76, 20, 15, 18, '#35508a') + grin(100, 102, 16, 18) + blush(100, 100, 36);
  }, [100, 194, 30, 5]);

  monster('goldie-gryphlet', 'Goldie Gryphlet', 3, false, function () {
    var fur = ['#ffc73a', '#d98a14', '#fff0a0'], head = ['#fff8e8', '#d8cde8'], w = ['#4f9af0', '#2c62b8'];
    function wing(flip) {
      var s = cel('M66 112Q34 50 6 58Q18 72 10 84Q24 86 18 102Q34 102 32 118Q48 116 68 138Z', w);
      return flip ? '<g transform="translate(200 0) scale(-1 1)">' + s + '</g>' : s;
    }
    return arm(wing(false), 68, 124) + arm(wing(true), 132, 124) +
      line('M138 164Q184 176 178 134', INK, 17) + line('M138 164Q184 176 178 134', fur[0], 7) + cel(E(178, 130, 12, 14), head, { sw: 5 }) +
      cel(E(100, 148, 44, 36), fur) + fill(E(100, 144, 22, 22), '#ffe58a') +
      cel(E(74, 180, 18, 11), fur, { dx: -3, dy: -4 }) + cel(E(126, 180, 18, 11), fur, { dx: -3, dy: -4 }) +
      cel('M100 34Q116 14 132 24Q122 30 126 40Q154 56 152 88Q166 100 148 108Q146 130 124 118Q112 138 100 122Q88 138 76 118Q54 130 52 108Q34 100 48 88Q46 36 100 34Z', head, { hi: E(72, 54, 10, 7) }) +
      eyes(100, 74, 23, 14, 17, '#2a6fd0') +
      path('M84 94Q100 84 116 94Q114 108 100 120Q86 108 84 94Z', '#ff8a2a', 5) + line('M88 99Q100 104 112 99', INK, 3.5) + blush(100, 96, 37);
  }, [100, 189, 60, 8]);

  monster('thunder-titan', 'Thunder Titan', 3, true, function () {
    var c = ['#dfe8ff', '#9fb4ea'], gold = ['#ffc73a', '#d98a14', '#fff0a0'], armor = ['#3f8df0', '#24589f', '#8fc4ff'];
    var bolt = path('M178 22L198 22L184 68L200 68L168 138L174 90L160 90Z', '#ffe23a', 5.5);
    return fit(0.92, cel('M50 184Q24 184 34 164Q36 144 64 150L82 146L90 178Q84 192 66 186Q58 192 50 184Z', c) +
      cel('M150 184Q176 184 166 164Q164 144 136 150L118 146L110 178Q116 192 134 186Q142 192 150 184Z', c) +
      cel('M48 90Q100 72 152 90L140 162Q100 178 60 162Z', armor, { hi: E(68, 100, 9, 16), in: fill(R(54, 146, 92, 14, 3), '#ffc73a') + path('M106 108L86 138H100L92 162L118 128H104Z', '#ffe23a', 4) }) +
      arm(limb('M50 108Q26 116 24 144', c[1], 22) + cel('M24 134Q2 132 6 156Q4 180 28 176Q52 180 46 156Q48 134 24 134Z', c) + cel(R(12, 128, 28, 13, 6), gold, { dx: -2, dy: -3, sw: 5 }), 50, 108) +
      cel(E(46, 98, 27, 23), gold, { hi: E(36, 86, 8, 5) }) + cel(E(154, 98, 27, 23), gold, { hi: E(144, 86, 8, 5) }) +
      cel('M62 94Q40 90 48 68Q42 42 68 42Q76 18 100 30Q124 18 132 42Q158 42 152 68Q160 90 138 94Q126 106 110 98Q100 110 90 98Q74 106 62 94Z', c, { hi: E(68, 52, 9, 6) }) +
      path('M66 40L56 4L82 20L100 -8L118 20L144 4L134 40Q100 28 66 40Z', '#ffc73a') + line('M70 32Q100 22 130 32', '#d98a14', 4) + fill(E(100, 17, 6), '#ee4b5a') +
      eyes(100, 64, 21, 12, 14, '#e09a10', { white: '#fff6c8' }) + grumpy(100, 49, 21, '#3b4d8a') +
      cel('M72 82Q86 76 100 84Q114 76 128 82Q134 98 118 96Q110 108 100 96Q90 108 82 96Q66 98 72 82Z', ['#ffffff', '#c3d6fa'], { sw: 4.5, dx: -3, dy: -4 }) +
      line('M92 101Q100 96 108 101', INK, 4) +
      arm(limb('M150 108Q172 114 174 130', c[1], 22) + g('mq-weapon', bolt, 176, 132) + cel('M176 114Q152 112 156 136Q154 160 178 156Q202 160 196 136Q198 114 176 114Z', c), 150, 108));
  }, [100, 191, 80, 9]);

  /* ================= CHESTS ================= */
  var TIERS = {
    wood: { body: ['#c4814a', '#8e5530', '#e2a86a'], band: ['#8d93b4', '#62678a'], gem: ['#8ee04c', '#4faf3a'], name: 'Wooden' },
    silver: { body: ['#cdd8f2', '#8f9cc8', '#ffffff'], band: ['#4f9af0', '#2c62b8'], gem: ['#8ff5ea', '#35b9b0'], name: 'Silver' },
    gold: { body: ['#ffd23a', '#d98a14', '#fff3a0'], band: ['#ee4b5a', '#b92c48'], gem: ['#c9a2ff', '#8d62d0'], name: 'Gold' }
  };
  function coinShape(x, y, r) { return path(E(x, y, r, r * 0.82), '#ffd23a', 4) + line('M' + x + ' ' + n(y - r * 0.38) + 'V' + n(y + r * 0.38), '#d98a14', 4); }
  function chest(state, tier, opts) {
    var t = TIERS[tier] || TIERS.wood, open = state === 'open', body;
    var base = cel(R(30, 104, 140, 80, 12), t.body, { in: line('M32 132H168M32 158H168', t.body[1], 4) }) +
      cel(R(46, 102, 18, 84, 4), t.band, { sw: 5, dx: -4, dy: -3 }) + cel(R(136, 102, 18, 84, 4), t.band, { sw: 5, dx: -4, dy: -3 });
    if (!open) {
      body = base + cel('M28 108Q28 48 100 46Q172 48 172 108Z', t.body, { hi: E(70, 66, 17, 7) }) +
        cel('M46 108V66Q54 58 64 55V108Z', t.band, { sw: 5, dx: -4, dy: -3 }) + cel('M136 108V55Q146 58 154 66V108Z', t.band, { sw: 5, dx: -4, dy: -3 }) +
        cel(R(24, 100, 152, 18, 8), t.band, { dx: -2, dy: -5 }) +
        cel(R(82, 94, 36, 40, 9), ['#ffd95a', '#d98a14'], { dx: -3, dy: -4 }) + fill(E(100, 109, 6), INK) + line('M100 111V122', INK, 6);
      if (tier === 'gold') body += gemShape(100, 74, 12, 13, t.gem) + sparkle(36, 54, 11, '#fff') + sparkle(166, 64, 8, '#fff');
      else if (tier === 'silver') body += gemShape(100, 74, 10, 11, t.gem) + sparkle(36, 56, 9, '#fff');
    } else {
      var rays = '';
      [[18, 20], [56, -2], [100, -12], [144, -2], [182, 20]].forEach(function (p) {
        rays += fill('M86 108L' + (p[0] - 12) + ' ' + p[1] + 'L' + (p[0] + 12) + ' ' + p[1] + 'L114 108Z', '#fff2a0', 0.55);
      });
      body = g('mq-rays', rays, 100, 108) +
        /* lid tipped back */
        cel('M34 76Q32 22 100 20Q168 22 166 76Z', t.body, { hi: E(68, 36, 16, 6) }) +
        cel('M48 76V36Q56 30 65 28V76Z', t.band, { sw: 5, dx: -4, dy: -3 }) + cel('M135 76V28Q144 30 152 36V76Z', t.band, { sw: 5, dx: -4, dy: -3 }) +
        path(R(30, 72, 140, 34, 8), '#4a2038') +
        coinShape(54, 98, 14) + coinShape(78, 90, 15) + coinShape(146, 98, 14) + coinShape(122, 89, 15) + coinShape(98, 96, 17) +
        gemShape(100, 72, 15, 17, t.gem) + (tier !== 'wood' ? gemShape(65, 76, 10, 12, ['#ff9ee0', '#d352ac']) : '') + (tier === 'gold' ? gemShape(138, 76, 11, 13, ['#8ff5ea', '#35b9b0']) : '') +
        base + cel(R(24, 100, 152, 18, 8), t.band, { dx: -2, dy: -5 }) +
        cel(R(84, 108, 32, 30, 8), ['#ffd95a', '#d98a14'], { dx: -3, dy: -4 }) + fill(E(100, 120, 5), INK) +
        sparkle(34, 56, 13, '#fff') + sparkle(172, 48, 11, '#fff') + sparkle(130, 40, 7, '#ffd23a');
    }
    return '<svg xmlns="http://www.w3.org/2000/svg" class="mq-sprite mq-chest mq-chest-' + (open ? 'open' : 'closed') + '" viewBox="0 0 200 200"' + sizeAttr(opts && opts.size) +
      ' overflow="visible" role="img" aria-label="' + t.name + ' chest, ' + (open ? 'open' : 'closed') + '">' +
      '<ellipse class="mq-shadow" cx="100" cy="186" rx="84" ry="10" fill="' + INK + '" opacity="0.25"/>' +
      '<g class="mq-body" style="transform-origin:100px 185px">' + body + '</g></svg>';
  }

  /* ================= BACKGROUNDS (1600 x 900, sliced to cover) ================= */
  function cloud(x, y, s, c, sw) {
    var d = 'M' + x + ' ' + y + 'q' + (-6 * s) + ' ' + (-34 * s) + ' ' + (34 * s) + ' ' + (-34 * s) + 'q' + (14 * s) + ' ' + (-34 * s) + ' ' + (56 * s) + ' ' + (-18 * s) +
      'q' + (38 * s) + ' ' + (-18 * s) + ' ' + (50 * s) + ' ' + (18 * s) + 'q' + (40 * s) + ' 0 ' + (28 * s) + ' ' + (34 * s) + 'Z';
    return path(d, c || '#fff', sw === undefined ? 4 : sw);
  }
  function sky(stops) {
    var id = 'mq' + (++seq) + 'g';
    return '<linearGradient id="' + id + '" x1="0" y1="0" x2="0" y2="1">' + stops.map(function (s) { return '<stop offset="' + s[0] + '" stop-color="' + s[1] + '"/>'; }).join('') +
      '</linearGradient><rect x="-80" y="-40" width="1760" height="980" fill="url(#' + id + ')"/>';
  }
  function flower(x, y, c, s) {
    s = s || 1;
    var out = line('M' + x + ' ' + y + 'v' + (22 * s), '#2f8a41', 6);
    [[0, -11], [11, -3], [7, 10], [-7, 10], [-11, -3]].forEach(function (p) { out += path(E(x + p[0] * s, y + p[1] * s, 9 * s), c, 3.5); });
    return out + path(E(x, y, 7 * s), '#ffd23a', 3.5);
  }
  function tuft(x, y, c) { return path('M' + (x - 30) + ' ' + y + 'l6 -34l12 22l12 -38l12 38l12 -22l6 34Z', c, 4); }
  function tree(x, y, s) {
    return path(R(x - 11 * s, y - 70 * s, 22 * s, 74 * s, 6 * s), '#a2683c', 4) +
      cel(E(x, y - 112 * s, 62 * s, 58 * s), ['#4cbf52', '#31953f'], { sw: 4, dx: -12 * s, dy: -14 * s }) +
      fill(E(x - 24 * s, y - 132 * s, 15 * s, 10 * s), '#8fe36a') + fill(E(x + 20 * s, y - 100 * s, 7 * s), '#ff5a5a') + fill(E(x - 14 * s, y - 86 * s, 7 * s), '#ff5a5a');
  }
  function crystal(x, y, w, h, c, tilt) {
    var d = P((x - w) + ',' + y + ' ' + (x - w + tilt) + ',' + (y - h * 0.75) + ' ' + (x + tilt * 1.4) + ',' + (y - h) + ' ' + (x + w + tilt) + ',' + (y - h * 0.75) + ' ' + (x + w) + ',' + y);
    return path(d, c[1], 4) + fill(P((x - w + 4) + ',' + (y - 2) + ' ' + (x - w + tilt + 4) + ',' + (y - h * 0.74) + ' ' + (x + tilt * 1.4) + ',' + (y - h + 5) + ' ' + x + ',' + (y - 2)), c[0]) + path(d, 'none', 4);
  }
  function tower(x, y, w, h, roof) {
    return path(R(x - w / 2, y - h, w, h, 6), '#fff3d0', 4) + fill(R(x + w * 0.12, y - h + 3, w * 0.36, h - 6, 3), '#f0d394') +
      path('M' + (x - w * 0.72) + ' ' + (y - h) + 'Q' + x + ' ' + (y - h - w * 0.5) + ' ' + x + ' ' + (y - h - w * 1.4) + 'Q' + x + ' ' + (y - h - w * 0.5) + ' ' + (x + w * 0.72) + ' ' + (y - h) + 'Z', roof || '#ffc73a', 4) +
      path(R(x - w * 0.16, y - h + 24, w * 0.32, w * 0.55, w * 0.16), '#3f8df0', 3.5) +
      line('M' + x + ' ' + (y - h - w * 1.4) + 'v-26', INK, 4) + path('M' + x + ' ' + (y - h - w * 1.4 - 26) + 'l30 8l-30 10Z', '#ee4b5a', 3);
  }
  function island(cx, cy, w, depth) {
    return cel('M' + (cx - w) + ' ' + cy + 'Q' + (cx - w * 0.6) + ' ' + (cy + depth * 0.5) + ' ' + (cx - w * 0.25) + ' ' + (cy + depth * 0.55) + 'L' + cx + ' ' + (cy + depth) + 'L' + (cx + w * 0.2) + ' ' + (cy + depth * 0.6) + 'Q' + (cx + w * 0.7) + ' ' + (cy + depth * 0.4) + ' ' + (cx + w) + ' ' + cy + 'Z', ['#c99a6a', '#946a52'], { sw: 4, dx: -18, dy: -6 }) +
      path(R(cx - w - 10, cy - 14, w * 2 + 20, 26, 13), '#8fd85a', 4);
  }

  var BG = {
    1: function () {
      var l1 = sky([[0, '#58bdf5'], [0.6, '#aee8ff'], [1, '#e8fbd8']]) +
        '<g transform="translate(1010 170)">' + fill(E(0, 0, 112), '#fff6b0', 0.45) + path(E(0, 0, 76), '#ffd84a', 5) + fill(E(-24, -24, 22), '#fff3a0') + '</g>' +
        cloud(170, 190, 1.3) + cloud(640, 120, 0.9) + cloud(1340, 240, 1.1);
      var l2 = path('M-80 620Q120 390 330 560Q520 360 760 540Q900 420 1090 560Q1300 370 1500 540Q1600 480 1680 520V940H-80Z', '#9fdc8a', 4) +
        fill('M330 560Q520 360 760 540Q640 500 560 520Q460 470 330 560Z', '#bdeba0');
      var l3 = path('M-80 640Q180 540 440 640Q700 720 960 620Q1240 520 1680 640V940H-80Z', '#6fcb52', 5) +
        tree(150, 620, 1.25) + tree(290, 645, 0.8) + tree(1380, 600, 1.35) + tree(1540, 640, 0.9) + tree(1130, 600, 0.6) + tree(470, 660, 0.55) +
        /* a little windmill */
        path('M656 668L672 560H716L732 668Z', '#fff3d0', 4) + path('M664 560L694 522L724 560Z', '#ee4b5a', 4) + path(R(684, 624, 20, 44, 9), '#a2683c', 3) +
        line('M646 512L742 608M742 512L646 608', INK, 12) + line('M646 512L742 608M742 512L646 608', '#fff', 5) + path(E(694, 560, 9), '#ffc73a', 3);
      var l4 = path('M-80 742Q200 690 520 730Q820 765 1120 722Q1400 690 1680 735V940H-80Z', '#4fb844', 6) +
        fill('M-80 760Q200 712 520 750Q820 785 1120 742Q1400 710 1680 755V790Q1400 748 1120 780Q820 820 520 784Q200 750 -80 800Z', '#7ed957') +
        path('M520 940Q720 830 700 790Q690 760 800 744L880 746Q800 780 860 830Q960 890 1060 940Z', '#f1d08a', 5) +
        tuft(90, 800, '#3fa03c') + tuft(420, 880, '#3fa03c') + tuft(1210, 815, '#3fa03c') + tuft(1530, 880, '#3fa03c') +
        flower(190, 838, '#ff8fb4', 1.2) + flower(330, 790, '#fff', 0.9) + flower(560, 800, '#ff5a5a') + flower(1090, 798, '#fff') + flower(1320, 858, '#b98cff', 1.2) + flower(1440, 780, '#ff8fb4', 0.8) +
        path(E(70, 900, 90, 52), '#b9bdd6', 5) + path(E(1590, 790, 66, 40), '#b9bdd6', 5);
      return [l1, l2, l3, l4];
    },
    2: function () {
      var stars = '';
      [[120, 180], [300, 320], [480, 150], [720, 260], [860, 120], [1020, 340], [1180, 190], [1400, 300], [1520, 130], [620, 400], [220, 480], [1300, 450], [940, 470]].forEach(function (p, i) {
        stars += sparkle(p[0], p[1], i % 3 ? 9 : 15, i % 2 ? '#8ff5ea' : '#ffc0f0');
      });
      var l1 = sky([[0, '#190f38'], [0.55, '#3b2275'], [1, '#6a3da8']]) + fill(E(800, 520, 520, 300), '#8d55dc', 0.22) + fill(E(800, 540, 330, 200), '#c98cf0', 0.22) + stars;
      var l2 = path('M-80 940V-40H1680V940H1540Q1500 520 1340 470Q1260 250 1020 240Q820 130 600 230Q360 240 280 460Q110 540 80 940Z', '#2c1a5c', 0) +
        fill('M-80 700L60 560L140 640L260 500L360 690L470 600L560 720H-80ZM1040 720L1130 590L1220 680L1330 520L1450 660L1560 570L1680 660V720Z', '#4c2f8c') +
        crystal(420, 700, 26, 150, ['#8a6ad8', '#6a4cb8'], -18) + crystal(470, 705, 18, 90, ['#8a6ad8', '#6a4cb8'], 14) + crystal(1180, 700, 30, 175, ['#8a6ad8', '#6a4cb8'], 20) + crystal(1130, 705, 18, 95, ['#8a6ad8', '#6a4cb8'], -12);
      var spikes = 'M-80 -40H1680V90L1600 250L1540 100L1470 190L1400 70L1300 130L1250 60L1130 100L1080 200L1020 60L880 90L820 150L760 60L620 80L560 210L490 70L380 120L320 260L240 90L160 160L90 70L20 280L-80 100Z';
      var l3 = path(spikes, '#1d1146', 5) +
        path('M-80 690Q120 640 260 700Q520 750 800 700Q1100 660 1340 715Q1520 650 1680 690V940H-80Z', '#4a2a86', 5) +
        crystal(120, 720, 42, 250, ['#ff9ee0', '#d352ac'], -30) + crystal(200, 730, 30, 150, ['#c9a2ff', '#8d62d0'], 22) + crystal(52, 730, 28, 130, ['#8ff5ea', '#35b9b0'], -26) +
        crystal(1460, 725, 44, 270, ['#8ff5ea', '#35b9b0'], 30) + crystal(1380, 735, 30, 160, ['#c9a2ff', '#8d62d0'], -20) + crystal(1545, 735, 28, 140, ['#ff9ee0', '#d352ac'], 26);
      var l4 = path('M-80 758Q220 720 500 752Q800 775 1100 744Q1400 722 1680 760V940H-80Z', '#6a42aa', 6) +
        fill('M-80 776Q220 740 500 772Q800 795 1100 764Q1400 742 1680 780V804Q1400 772 1100 794Q800 830 500 800Q220 770 -80 806Z', '#8d62d0') +
        line('M180 850L260 838L300 868M680 866L760 886L860 870M1240 850L1320 872L1390 858', '#4a2a86', 7) +
        crystal(330, 806, 17, 74, ['#8ff5ea', '#35b9b0'], -10) + crystal(362, 810, 12, 44, ['#8ff5ea', '#35b9b0'], 10) +
        crystal(1280, 800, 18, 80, ['#ff9ee0', '#d352ac'], 12) + crystal(1248, 806, 12, 46, ['#ff9ee0', '#d352ac'], -9) +
        path(E(70, 910, 130, 70), '#3b2275', 5) + path(E(1550, 915, 140, 75), '#3b2275', 5) + path(E(540, 880, 34, 20), '#54328e', 4) + path(E(1080, 850, 28, 17), '#54328e', 4);
      return [l1, l2, l3, l4];
    },
    3: function () {
      var rays = '';
      for (var i = -5; i <= 5; i++) rays += fill('M800 760L' + (800 + i * 190 - 45) + ' -40L' + (800 + i * 190 + 45) + ' -40Z', '#fff6c0', 0.13);
      var l1 = sky([[0, '#2a6fd6'], [0.55, '#73c1ff'], [1, '#ffe9a8']]) + rays + cloud(100, 180, 1.2, '#fff', 0) + cloud(1280, 140, 1.5, '#fff', 0) + cloud(520, 270, 0.7, '#fff', 0) + sparkle(380, 120, 14) + sparkle(1100, 240, 11);
      var l2 = island(800, 540, 230, 150) + tower(670, 530, 66, 150, '#3f8df0') + tower(930, 530, 66, 150, '#3f8df0') + tower(735, 530, 56, 205) + tower(865, 530, 56, 205) + tower(800, 530, 92, 260) +
        path(R(645, 490, 310, 44, 6), '#fff3d0', 4) + path('M766 534V506Q800 472 834 506V534Z', '#a2683c', 4) +
        island(240, 470, 110, 100) + tower(240, 460, 50, 90) + island(1370, 430, 130, 110) + tower(1335, 420, 46, 100, '#3f8df0') + tower(1405, 420, 56, 70);
      var puffs = function (y, c, off, r) {
        var d = 'M-80 940V' + y;
        for (var x = -80; x < 1680; x += r * 2) d += 'q' + r + ' ' + (-r * ((x / (r * 2) + off) % 2 ? 0.95 : 0.6)) + ' ' + (r * 2) + ' 0';
        return path(d + 'V940Z', c, 4);
      };
      var l3 = puffs(680, '#cfe4ff', 0, 110) + puffs(735, '#eaf4ff', 1, 85);
      var l4 = path(R(-80, 756, 1760, 190, 0), '#e9c46a', 6) + fill(R(-80, 759, 1760, 26, 0), '#fff0b8') + line('M-80 788H1680', INK, 4) +
        line('M-80 846H1680', '#c99a3c', 5) + line('M100 790V846M400 790V846M700 790V846M1000 790V846M1300 790V846M1600 790V846M-50 846V940M250 846V940M550 846V940M850 846V940M1150 846V940M1450 846V940', '#c99a3c', 5) +
        [40, 1560].map(function (x) {
          return path(R(x - 34, 560, 68, 216, 8), '#fff3d0', 5) + fill(R(x + 6, 564, 24, 208, 4), '#f0d394') + path(R(x - 48, 540, 96, 30, 10), '#ffc73a', 5) + path(R(x - 46, 760, 92, 30, 10), '#ffc73a', 5) + path(E(x, 512, 28), '#3f8df0', 5) + fill(E(x - 9, 502, 8), '#bfe2ff');
        }).join('') +
        [300, 800, 1300].map(function (x) { return path(starPath(x, 818, 22, 10), '#3f8df0', 3); }).join('');
      return [l1, l2, l3, l4];
    }
  };
  function realmBackground(realm) {
    var r = BG[realm] ? realm : 1;
    return '<svg xmlns="http://www.w3.org/2000/svg" class="mq-bg mq-realm-' + r + '" viewBox="0 0 1600 900" width="100%" height="100%" preserveAspectRatio="xMidYMid slice" aria-hidden="true">' +
      BG[r]().map(function (l, i) { return '<g class="mq-layer-' + (i + 1) + '">' + l + '</g>'; }).join('') + '</svg>';
  }

  /* ================= ICONS (48 x 48) ================= */
  var GOLD = ['#ffd23a', '#e59a12'];
  function ip(d, c, sw) { return path(d, c, sw === undefined ? 3.5 : sw); }
  function thick(d, color) { return line(d, INK, 11) + line(d, color || '#fff', 5); }
  var HEART = 'M24 42C10 33 4 25 4 16.5C4 9.5 9 6 14 6C19 6 22.5 9 24 12.5C25.5 9 29 6 34 6C39 6 44 9.5 44 16.5C44 25 38 33 24 42Z';
  var ICONS = {
    coin: function () { return ip(E(24, 24, 20), GOLD[0]) + fill(E(24, 24, 13), GOLD[1]) + fill(E(23, 23, 11), '#ffc73a') + ip(starPath(24, 24, 9, 4.5), '#fff0a0', 2) + line('M10 19Q13 10 22 8', '#fff6c0', 3); },
    gem: function () { return ip(P('13,7 35,7 45,19 24,43 3,19'), '#4fe0e8') + fill(P('17,10 31,10 34,19 24,37 14,19'), '#a8f8f6') + line('M5 19H43M17 9L14 19L24 40M31 9L34 19L24 40', INK, 1.8) + ip(P('13,7 35,7 45,19 24,43 3,19'), 'none'); },
    heart: function () { return ip(HEART, '#ff4d67') + fill('M12 22Q8 12 15 10Q20 10 20 14Q14 14 12 22Z', '#ffb3be') + ip(HEART, 'none'); },
    'heart-empty': function () { return ip(HEART, '#4a3f6e') + line('M10 17Q10 11 16 10', '#8a7fb4', 3); },
    star: function () { return ip(starPath(24, 26, 22, 11.5), GOLD[0]) + fill(P('24,10 27,20 24,25 18,22'), '#fff0a0'); },
    'star-empty': function () { return ip(starPath(24, 26, 22, 11.5), '#4a3f6e') + line('M19 20L22 12', '#8a7fb4', 3); },
    timer: function () { return thick('M24 9V6M20 5H28M37 11L40 14', '#ffc73a') + ip(E(24, 27, 17), '#3f8df0') + fill(E(24, 27, 11.5), '#fff') + line('M24 27V19M24 27L30 30', INK, 3.5); },
    flame: function () { return ip('M25 3C27 12 40 16 40 29C40 39 33 45 24 45C15 45 8 39 8 30C8 23 12 20 14 15C17 18 18 20 19 22C23 17 26 11 25 3Z', '#ff7a1f') + fill('M24 23C28 28 33 30 33 35C33 39 29 42 24 42C19 42 15 39 15 35C15 30 21 29 24 23Z', '#ffd23a'); },
    freeze: function () {
      var d = '', i, a, c, s;
      for (i = 0; i < 6; i++) {
        a = i * Math.PI / 3; c = Math.cos(a); s = Math.sin(a);
        d += 'M24 24L' + n(24 + c * 18) + ' ' + n(24 + s * 18);
        [a - 0.7, a + 0.7].forEach(function (b) { d += 'M' + n(24 + c * 11) + ' ' + n(24 + s * 11) + 'L' + n(24 + c * 11 + Math.cos(b) * 6) + ' ' + n(24 + s * 11 + Math.sin(b) * 6); });
      }
      return line(d, INK, 9) + line(d, '#8fe8ff', 3.5) + ip(E(24, 24, 5), '#fff', 2.5);
    },
    'double': function () { return ip(E(24, 24, 21), '#9b62e8') + thick('M9 18L20 30M20 18L9 30') + thick('M27 19Q28 15 33 15Q39 16 37 22L27 32H39'); },
    life: function () { return ip(HEART, '#ff4d67') + thick('M24 15V31M16 23H32'); },
    skip: function () { return ip('M5 11Q5 7 9 9L23 21V11Q23 7 27 9L44 22Q46 24 44 26L27 39Q23 41 23 37V27L9 39Q5 41 5 37Z', '#5cc94a'); },
    hint: function () { return ip('M24 4C15 4 9 10 9 18C9 24 13 26 16 31V35H32V31C35 26 39 24 39 18C39 10 33 4 24 4Z', '#ffd23a') + line('M15 17Q16 11 22 10', '#fff6c0', 3.5) + line('M20 34V24L24 28L28 24V34', INK, 2.5) + ip(R(16, 34, 16, 10, 4), '#c9d3ee'); },
    lock: function () { return thick('M15 22V15Q15 6 24 6Q33 6 33 15V22', '#c9d3ee') + ip(R(8, 20, 32, 24, 7), GOLD[0]) + fill(E(24, 29, 4), INK) + line('M24 30V37', INK, 4); },
    sound: function () { return ip('M5 17H13L25 7V41L13 31H5Z', '#3f8df0') + thick('M31 17Q35 24 31 31M37 11Q46 24 37 37'); },
    mute: function () { return ip('M5 17H13L25 7V41L13 31H5Z', '#878ba8') + thick('M31 18L43 30M43 18L31 30', '#ff4d67'); },
    music: function () { return thick('M18 36V11L40 6V31', '#c9a2ff') + thick('M18 18L40 13', '#c9a2ff') + ip(E(12, 37, 8, 6.5), '#9b62e8') + ip(E(34, 33, 8, 6.5), '#9b62e8'); },
    settings: function () {
      var d = '', i;
      for (i = 0; i < 32; i++) {
        var a = (i + 0.5) * Math.PI / 16 - Math.PI / 2, r = (i % 4 < 2) ? 21 : 15.5;
        d += (i ? 'L' : 'M') + n(24 + Math.cos(a) * r) + ' ' + n(24 + Math.sin(a) * r);
      }
      return ip(d + 'Z', '#c3c6da') + ip(E(24, 24, 7), '#4a3f6e');
    },
    back: function () { return ip('M4 24L22 7V16H40Q44 16 44 20V28Q44 32 40 32H22V41Z', '#ffc73a'); },
    play: function () { return ip(E(24, 24, 21), '#5cc94a') + ip('M18 13L36 24L18 35Z', '#fff'); },
    duel: function () {
      var sword = function (flip) {
        return '<g transform="' + (flip ? 'translate(48 0) scale(-1 1) ' : '') + 'rotate(45 24 24)">' + ip('M20 7L24 1L28 7V32H20Z', '#e6ecfa', 3) + ip(R(14, 31, 20, 6, 3), '#ffc73a', 3) + ip(R(21, 37, 6, 9, 2), '#a2683c', 3) + '</g>';
      };
      return sword(false) + sword(true);
    },
    shop: function () {
      return ip(R(8, 20, 32, 24, 4), '#ffe9b8') + ip(R(20, 28, 10, 16, 3), '#a2683c', 3) + ip('M7 5H41L45 17Q45 23 39 23Q34 23 33 18Q32 23 27 23H21Q16 23 15 18Q14 23 9 23Q3 23 3 17Z', '#ff4d67') +
        fill('M17 7H24V21H21Q17 21 16 17ZM31 7H38L42 17Q41 21 38 21Q34 20 33 17Z', '#fff');
    },
    quest: function () { return ip(R(9, 7, 30, 35, 3), '#ffe9b8') + ip(R(5, 4, 38, 8, 4), '#c98444') + ip(R(5, 37, 38, 8, 4), '#c98444') + line('M15 20Q20 16 23 23T31 27', '#8e5530', 3, 'stroke-dasharray="3 5"') + thick('M29 26L36 33M36 26L29 33', '#ff4d67'); },
    trophy: function () { return thick('M12 10H6Q5 22 16 24M36 10H42Q43 22 32 24', GOLD[0]) + ip('M12 5H36V17Q36 30 24 30Q12 30 12 17Z', GOLD[0]) + ip(R(20, 29, 8, 8, 1), GOLD[1]) + ip(R(12, 36, 24, 9, 3), '#a2683c') + fill(starPath(24, 16, 7, 3.4), '#fff6c0'); },
    chest: function () { return ip(R(5, 21, 38, 22, 4), '#c4814a') + ip('M5 22Q5 6 24 6Q43 6 43 22Z', '#c4814a') + fill(R(11, 10, 5, 31, 1), '#8d93b4') + fill(R(32, 10, 5, 31, 1), '#8d93b4') + line('M5 22H43', INK, 3.5) + ip(R(19, 18, 10, 12, 3), GOLD[0], 3); },
    check: function () { return ip(E(24, 24, 21), '#3fbf4a') + thick('M13 25L21 33L35 16'); },
    cross: function () { return ip(E(24, 24, 21), '#ee4b5a') + thick('M15 15L33 33M33 15L15 33'); },
    speaker: function () { return ip(E(24, 24, 21), '#3f8df0') + ip('M10 19H16L25 11V37L16 29H10Z', '#fff', 3) + line('M30 18Q34 24 30 30M35 13Q42 24 35 35', '#fff', 3.5); }
  };
  function icon(name, opts) {
    if (!Object.prototype.hasOwnProperty.call(ICONS, name)) return '';
    return '<svg xmlns="http://www.w3.org/2000/svg" class="mq-icon mq-icon-' + name + '" viewBox="0 0 48 48"' + (opts && opts.size ? sizeAttr(opts.size) : ' width="1em" height="1em"') +
      ' aria-hidden="true" focusable="false">' + ICONS[name]() + '</svg>';
  }

  /* ================= ANIMATION CSS ================= */
  var css = [
    '.mq-sprite{display:block;overflow:visible}',
    '.mq-sprite .mq-eye{transform-box:fill-box;transform-origin:50% 50%}',
    '.mq-sprite .mq-shadow{transform-box:fill-box;transform-origin:50% 50%}',
    '.mq-sprite .mq-fx{transform-box:fill-box;transform-origin:50% 50%}',
    /* idle */
    '.is-idle .mq-body{animation:mq-bob 2.2s ease-in-out infinite}',
    '.is-idle .mq-shadow{animation:mq-shadow 2.2s ease-in-out infinite}',
    '.is-idle .mq-eye{animation:mq-blink 3.8s linear infinite}',
    '.is-idle .mq-arm{animation:mq-sway 2.2s ease-in-out infinite}',
    '.is-idle .mq-rays{animation:mq-glow 1.8s ease-in-out infinite}',
    '@keyframes mq-bob{0%,100%{transform:translateY(0) scale(1,1)}50%{transform:translateY(-4px) scale(.99,1.015)}}',
    '@keyframes mq-shadow{0%,100%{transform:scale(1)}50%{transform:scale(.92)}}',
    '@keyframes mq-blink{0%,92%,100%{transform:scaleY(1)}95%{transform:scaleY(.1)}}',
    '@keyframes mq-sway{0%,100%{transform:rotate(0)}50%{transform:rotate(3deg)}}',
    '@keyframes mq-glow{0%,100%{opacity:.65}50%{opacity:1}}',
    /* attack */
    '.is-attack .mq-hero .mq-body{animation:mq-lunge-r .6s ease-in-out both}',
    '.is-attack .mq-monster .mq-body{animation:mq-lunge-l .6s ease-in-out both}',
    '.is-attack .mq-hero .mq-weapon{animation:mq-swing .6s ease-in-out both}',
    '.is-attack .mq-monster .mq-arm{animation:mq-wave .6s ease-in-out both}',
    '@keyframes mq-lunge-r{0%,100%{transform:translate(0,0) rotate(0)}22%{transform:translate(-12px,0) rotate(-7deg)}50%{transform:translate(46px,-10px) rotate(10deg)}68%{transform:translate(36px,0) rotate(6deg)}}',
    '@keyframes mq-lunge-l{0%,100%{transform:translate(0,0) rotate(0)}22%{transform:translate(12px,0) scale(1.05,.92)}50%{transform:translate(-46px,-12px) rotate(-10deg)}68%{transform:translate(-36px,0) rotate(-5deg)}}',
    '@keyframes mq-swing{0%,100%{transform:rotate(0)}22%{transform:rotate(-30deg)}52%{transform:rotate(48deg)}72%{transform:rotate(30deg)}}',
    '@keyframes mq-wave{0%,100%{transform:rotate(0)}25%{transform:rotate(-14deg)}55%{transform:rotate(16deg)}}',
    /* hit */
    '.is-hit .mq-hero .mq-body{animation:mq-hit-l .55s ease-out both}',
    '.is-hit .mq-monster .mq-body{animation:mq-hit-r .55s ease-out both}',
    '.is-hit .mq-eye{animation:mq-squint .55s linear both}',
    '.is-hit .mq-fx{animation:mq-burst .45s ease-out both}',
    '@keyframes mq-hit-l{0%,100%{transform:translate(0,0) rotate(0);opacity:1}15%{transform:translate(-22px,-4px) rotate(-10deg);opacity:.25}30%{opacity:1}45%{transform:translate(-14px,0) rotate(-6deg);opacity:.35}60%{opacity:1}80%{transform:translate(4px,0) rotate(1deg)}}',
    '@keyframes mq-hit-r{0%,100%{transform:translate(0,0) rotate(0);opacity:1}15%{transform:translate(22px,-4px) rotate(10deg);opacity:.25}30%{opacity:1}45%{transform:translate(14px,0) rotate(6deg);opacity:.35}60%{opacity:1}80%{transform:translate(-4px,0) rotate(-1deg)}}',
    '@keyframes mq-squint{0%,100%{transform:scaleY(1)}15%,65%{transform:scaleY(.18)}}',
    '@keyframes mq-burst{0%{opacity:0;transform:scale(.3)}25%{opacity:1;transform:scale(1)}60%{opacity:.9;transform:scale(1.15)}100%{opacity:0;transform:scale(1.3)}}',
    /* defeat */
    '.is-defeat .mq-body{animation:mq-defeat .9s ease-in forwards}',
    '.is-defeat .mq-shadow{animation:mq-fade .9s ease-in forwards}',
    '.is-defeat .mq-poof{animation:mq-poof .8s .5s ease-out both}',
    '@keyframes mq-defeat{0%{transform:scale(1) rotate(0);opacity:1}25%{transform:translateY(-20px) scale(1.08) rotate(-12deg);opacity:1}100%{transform:translateY(-30px) scale(0) rotate(540deg);opacity:0}}',
    '@keyframes mq-fade{to{opacity:0;transform:scale(.2)}}',
    '@keyframes mq-poof{0%{opacity:0;transform:scale(.3)}25%{opacity:1;transform:scale(.9)}100%{opacity:0;transform:scale(1.4)}}',
    /* backgrounds drift */
    '.mq-bg{display:block;overflow:hidden}',
    '.mq-bg .mq-layer-1{animation:mq-drift1 26s ease-in-out infinite alternate}',
    '.mq-bg .mq-layer-2{animation:mq-drift2 19s ease-in-out infinite alternate}',
    '.mq-bg .mq-layer-3{animation:mq-drift3 23s ease-in-out infinite alternate}',
    '@keyframes mq-drift1{from{transform:translateX(-14px)}to{transform:translateX(14px)}}',
    '@keyframes mq-drift2{from{transform:translate(10px,0)}to{transform:translate(-10px,-6px)}}',
    '@keyframes mq-drift3{from{transform:translateX(-7px)}to{transform:translateX(7px)}}',
    /* reduced motion: nothing moves; a beaten monster simply disappears */
    '@media (prefers-reduced-motion: reduce){',
    '.mq-sprite *,.mq-bg *,.is-idle *,.is-attack *,.is-hit *,.is-defeat *{animation:none!important}',
    '.is-defeat .mq-body,.is-defeat .mq-shadow{opacity:0}',
    '}'
  ].join('\n');

  var MQArt = {
    heroes: heroes, skins: skins, monsters: monsters, chest: chest, realmBackground: realmBackground,
    icon: icon, iconNames: Object.keys(ICONS), css: css, palette: palette
  };
  if (typeof window !== 'undefined') window.MQArt = MQArt;
  if (typeof module !== 'undefined' && module.exports) module.exports = MQArt;
})();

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
 *
 * Look: soft 3D. ONE light for everything, from the top left. Shapes are formed by gradients, soft shadows,
 * rim light and highlights, with only a thin edge in a darker tone of the fill. No SVG filters anywhere.
 */
(function () {
  'use strict';

  var INK = '#1b1430';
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

  /* line ends and corners are round everywhere (said once per picture) */
  var ROUND = ' stroke-linecap="round" stroke-linejoin="round"';

  /* ---------- colour ---------- */
  function mix(a, b, t) {
    var x = parseInt(a.slice(1), 16), y = parseInt(b.slice(1), 16), out = 0, i;
    for (i = 16; i >= 0; i -= 8) out += Math.round(((x >> i) & 255) * (1 - t) + ((y >> i) & 255) * t) * Math.pow(2, i);
    return '#' + (out + 16777216).toString(16).slice(1);
  }
  function lit(c, t) { return mix(c, '#fffaec', t); }            /* toward warm light */
  function dim(c, t, tint) { return mix(c, tint || '#26105c', t); } /* toward cool shadow */

  /* ---------- shapes ---------- */
  function n(v) { return Math.round(v * 10) / 10; }
  function E(cx, cy, rx, ry) {
    ry = ry === undefined ? rx : ry;
    return 'M' + n(cx - rx) + ' ' + n(cy) + 'a' + n(rx) + ' ' + n(ry) + ' 0 1 0 ' + n(rx * 2) + ' 0a' + n(rx) + ' ' + n(ry) + ' 0 1 0 ' + n(-rx * 2) + ' 0Z';
  }
  function R(x, y, w, h, r) {
    r = Math.min(r || 0, w / 2, h / 2);
    return 'M' + n(x + r) + ' ' + n(y) + 'H' + n(x + w - r) + 'Q' + n(x + w) + ' ' + n(y) + ' ' + n(x + w) + ' ' + n(y + r) +
      'V' + n(y + h - r) + 'Q' + n(x + w) + ' ' + n(y + h) + ' ' + n(x + w - r) + ' ' + n(y + h) +
      'H' + n(x + r) + 'Q' + n(x) + ' ' + n(y + h) + ' ' + n(x) + ' ' + n(y + h - r) + 'V' + n(y + r) + 'Q' + n(x) + ' ' + n(y) + ' ' + n(x + r) + ' ' + n(y) + 'Z';
  }
  function P(pts) { return 'M' + pts.replace(/ /g, ' L').replace(/,/g, ' ') + 'Z'; }
  function starPath(cx, cy, r, r2, pts) {
    pts = pts || 5; r2 = r2 || r * 0.48;
    var d = '';
    for (var i = 0; i < pts * 2; i++) {
      var a = Math.PI * i / pts - Math.PI / 2, rr = i % 2 ? r2 : r;
      d += (i ? 'L' : 'M') + n(cx + Math.cos(a) * rr) + ' ' + n(cy + Math.sin(a) * rr);
    }
    return d + 'Z';
  }
  function fill(d, color, op) { return '<path d="' + d + '" fill="' + color + '"' + (op === undefined ? '' : ' opacity="' + op + '"') + '/>'; }
  function line(d, color, w, op, extra) {
    return '<path d="' + d + '" fill="none" stroke="' + color + '" stroke-width="' + w + '"' +
      (op === undefined ? '' : ' opacity="' + op + '"') + (extra ? ' ' + extra : '') + '/>';
  }
  function edged(d, f, edge, w) { return '<path d="' + d + '" fill="' + f + '" stroke="' + edge + '" stroke-width="' + (w || 1.4) + '"/>'; }
  function g(cls, inner, ox, oy) {
    return '<g class="' + cls + '"' + (ox === undefined ? '' : ' style="transform-origin:' + ox + 'px ' + oy + 'px"') + '>' + inner + '</g>';
  }
  function arm(inner, sx, sy) { return g('mq-arm', inner, sx, sy); }
  function mirror(s) { return '<g transform="translate(200 0) scale(-1 1)">' + s + '</g>'; }

  /* ---------- gradients: one <defs> per picture, ids unique on the page ---------- */
  var K = null;
  function begin() { K = { id: 'mq' + (++seq) + '-', defs: '', seen: {}, i: 0 }; }
  function finish() { var d = K.defs ? '<defs>' + K.defs + '</defs>' : ''; K = null; return d; }
  function stops(list) {
    return list.map(function (s) { return '<stop offset="' + s[0] + '" stop-color="' + s[1] + '"' + (s[2] === undefined || s[2] === 1 ? '' : ' stop-opacity="' + s[2] + '"') + '/>'; }).join('');
  }
  function grad(tag, attrs, list) {
    var key = tag + attrs + list.join(';');
    if (!K.seen[key]) {
      var id = K.id + (++K.i);
      K.defs += '<' + tag + ' id="' + id + '"' + attrs + '>' + stops(list) + '</' + tag + '>';
      K.seen[key] = 'url(#' + id + ')';
    }
    return K.seen[key];
  }
  /* a left side drawn once, shown on both sides */
  function twin(inner) {
    var id = K.id + (++K.i);
    K.defs += '<g id="' + id + '">' + inner + '</g>';
    return ['<use href="#' + id + '"/>', '<use href="#' + id + '" transform="translate(200 0) scale(-1 1)"/>'];
  }
  /* linear, direction in 0..1 of the shape (default: top to bottom) */
  function lin(list, x1, y1, x2, y2) { return grad('linearGradient', ' x1="' + (x1 || 0) + '" y1="' + (y1 || 0) + '" x2="' + (x2 || 0) + '" y2="' + (y2 === undefined ? 1 : y2) + '"', list); }
  /* linear in picture coordinates, so that overlapping shapes join up seamlessly */
  function span(list, x1, y1, x2, y2) { return grad('linearGradient', ' gradientUnits="userSpaceOnUse" x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '"', list); }
  function rad(list, cx, cy, r) { return grad('radialGradient', cx === undefined ? '' : ' cx="' + cx + '" cy="' + cy + '" r="' + r + '"', list); }
  /* a ball lit from the top left */
  function ball(c, tint) { return rad([[0, lit(c, 0.55)], [0.38, lit(c, 0.08)], [0.68, c], [0.9, dim(c, 0.24, tint)], [1, dim(c, 0.34, tint)]], 0.38, 0.32, 0.76); }
  /* polished metal */
  function metal(c) { return lin([[0, lit(c, 0.75)], [0.28, lit(c, 0.2)], [0.5, c], [0.66, dim(c, 0.34)], [0.82, dim(c, 0.08)], [1, lit(c, 0.28)]], 0, 0, 0.55, 1); }
  /* a soft round patch that fades to nothing: shadows, glows, blushes */
  function soft(cx, cy, rx, ry, color, op) {
    return '<ellipse cx="' + n(cx) + '" cy="' + n(cy) + '" rx="' + n(rx) + '" ry="' + n(ry) + '" fill="' +
      rad([[0, color, 1], [0.55, color, 0.6], [1, color, 0]]) + '" opacity="' + (op === undefined ? 1 : op) + '"/>';
  }
  /* glossy highlight */
  function spec(cx, cy, rx, ry, rot, op) {
    return '<ellipse cx="' + n(cx) + '" cy="' + n(cy) + '" rx="' + n(rx) + '" ry="' + n(ry) + '" fill="' +
      rad([[0, '#ffffff', 1], [0.6, '#ffffff', 0.75], [1, '#ffffff', 0]]) + '" opacity="' + (op === undefined ? 0.85 : op) + '"' +
      (rot ? ' transform="rotate(' + rot + ' ' + n(cx) + ' ' + n(cy) + ')"' : '') + '/>';
  }
  function clip(d, inner) {
    var id = K.id + (++K.i);
    return '<clipPath id="' + id + '"><path d="' + d + '"/></clipPath><g clip-path="url(#' + id + ')">' + inner + '</g>';
  }
  /* the main shading tool: a solid-looking form.
   * o.f fill (else a lit ball of c), o.in details clipped inside, o.rim bounce light on the lower right,
   * o.edge outline colour, o.w outline width, o.tint shadow tint */
  function vol(d, c, o) {
    o = o || {};
    var shape = '<path d="' + d + '"', id = '';
    if (d.length > 70) { id = K.id + (++K.i); K.defs += '<path id="' + id + '" d="' + d + '"/>'; shape = '<use href="#' + id + '"'; }
    function draw(attrs) { return shape + ' ' + attrs + '/>'; }
    var s = draw('fill="' + (o.f || ball(c, o.tint)) + '"');
    var inner = o.in || '';
    if (o.rim !== 0) inner += draw('fill="none" stroke="' + (o.rim || lit(c, 0.6)) + '" stroke-width="4.6" opacity="0.42" transform="translate(-2.2 -2.6)"');
    if (inner) {
      var cl = K.id + (++K.i);
      s += '<clipPath id="' + cl + '">' + draw('') + '</clipPath><g clip-path="url(#' + cl + ')">' + inner + '</g>';
    }
    if (o.w !== 0) s += draw('fill="none" stroke="' + (o.edge || dim(c, 0.52, o.tint)) + '" stroke-width="' + (o.w || 1.5) + '" opacity="0.9"');
    return s;
  }
  /* a rounded tube: arms, legs, handles */
  function tube(d, c, w, o) {
    o = o || {};
    return line(d, dim(c, 0.5, o.tint), w + 2.6) + line(d, dim(c, 0.18, o.tint), w) +
      line(d, c, w * 0.72, 1, 'transform="translate(-0.9 -1.1)"') + line(d, lit(c, 0.5), w * 0.24, 0.75, 'transform="translate(-' + n(w * 0.17) + ' -' + n(w * 0.21) + ')"');
  }
  function orb(cx, cy, r, c, o) { o = o || {}; return edged(E(cx, cy, r, o.ry || r), ball(c, o.tint), dim(c, 0.48, o.tint), o.w || 1.3) + spec(cx - r * 0.34, cy - (o.ry || r) * 0.42, r * 0.34, (o.ry || r) * 0.24, -28, o.hi); }
  function sparkle(x, y, r, color) { return soft(x, y, r * 1.1, r * 1.1, color || '#ffffff', 0.55) + fill(starPath(x, y, r, r * 0.16, 4), color || '#ffffff') + fill(E(x, y, r * 0.18), '#ffffff'); }
  /* a cut gem: flat facets, lit top left */
  function gem(x, y, w, h, c) {
    var T = [x, y - h], R1 = [x + w, y - h * 0.38], R2 = [x + w * 0.62, y + h], L2 = [x - w * 0.62, y + h], L1 = [x - w, y - h * 0.38], M = [x, y - h * 0.22], B = [x, y + h * 0.58];
    function f(pts, col) { return fill('M' + pts.map(function (p) { return n(p[0]) + ' ' + n(p[1]); }).join('L') + 'Z', col); }
    var d = 'M' + [T, R1, R2, L2, L1].map(function (p) { return n(p[0]) + ' ' + n(p[1]); }).join('L') + 'Z';
    return fill(d, c) + f([T, M, L1], lit(c, 0.6)) + f([T, R1, M], lit(c, 0.25)) + f([L1, M, B, L2], lit(c, 0.12)) + f([M, R1, R2, B], dim(c, 0.28)) + f([L2, B, R2], dim(c, 0.08)) +
      line('M' + n(L1[0]) + ' ' + n(L1[1]) + 'L' + n(M[0]) + ' ' + n(M[1]) + 'L' + n(T[0]) + ' ' + n(T[1]) + 'M' + n(M[0]) + ' ' + n(M[1]) + 'L' + n(B[0]) + ' ' + n(B[1]), '#ffffff', 0.9, 0.7) +
      line(d, dim(c, 0.5), 1.4, 0.9) + fill(starPath(x - w * 0.34, y - h * 0.4, Math.max(2.6, w * 0.36), w * 0.06, 4), '#ffffff');
  }

  /* ---------- faces ---------- */
  function eye(x, y, rx, ry, iris, o) {
    o = o || {};
    var lx = o.lx || 0, ly = o.ly === undefined ? 1.2 : o.ly, lid = o.lid || '#2a1736';
    var ix = x + lx, iy = y + ly, irx = rx * 0.76, iry = ry * 0.76;
    var s = soft(x, y + 1, rx * 1.35, ry * 1.3, '#4a1a3a', 0.22) +
      fill(E(x, y, rx, ry), lin([[0, '#b9bfe0'], [0.34, o.white || '#ffffff'], [1, o.white || '#ffffff']])) +
      fill(E(ix, iy, irx, iry), lin([[0, dim(iris, 0.7, '#0d0520')], [0.45, dim(iris, 0.15)], [1, lit(iris, 0.45)]])) +
      line(E(ix, iy, irx - 0.5, iry - 0.5), dim(iris, 0.65, '#0d0520'), 1.1, 0.9) +
      fill(E(ix, iy - iry * 0.04, irx * 0.52, iry * 0.54), '#120820') +
      line('M' + n(ix - irx * 0.6) + ' ' + n(iy + iry * 0.48) + 'Q' + n(ix) + ' ' + n(iy + iry * 0.98) + ' ' + n(ix + irx * 0.6) + ' ' + n(iy + iry * 0.48), lit(iris, 0.7), n(Math.max(1, rx * 0.13)), 0.8) +
      fill(E(ix - irx * 0.36, iy - iry * 0.4, rx * 0.27, ry * 0.24), '#ffffff') +
      fill(E(ix + irx * 0.4, iy + iry * 0.34, rx * 0.12, ry * 0.11), '#ffffff', 0.95) +
      line('M' + n(x - rx - 0.6) + ' ' + n(y - ry * 0.12) + 'C' + n(x - rx) + ' ' + n(y - ry * 1.3) + ' ' + n(x + rx) + ' ' + n(y - ry * 1.3) + ' ' + n(x + rx + 0.6) + ' ' + n(y - ry * 0.12), lid, n(Math.max(2, rx * 0.24))) +
      line('M' + n(x - rx * 0.7) + ' ' + n(y + ry * 0.82) + 'Q' + n(x) + ' ' + n(y + ry * 1.16) + ' ' + n(x + rx * 0.7) + ' ' + n(y + ry * 0.82), lid, 1, 0.35);
    return g('mq-eye', s);
  }
  function eyes(cx, y, gap, rx, ry, iris, o) { return eye(cx - gap, y, rx, ry, iris, o) + eye(cx + gap, y, rx, ry, iris, o); }
  function smile(x, y, w, h, c) {
    h = h || w * 0.9;
    return line('M' + n(x - w) + ' ' + y + 'Q' + x + ' ' + n(y + h) + ' ' + n(x + w) + ' ' + y, c || '#57162f', 3.2) +
      line('M' + n(x - w * 0.5) + ' ' + n(y + h * 0.5 + 3.4) + 'Q' + x + ' ' + n(y + h * 0.5 + 5) + ' ' + n(x + w * 0.5) + ' ' + n(y + h * 0.5 + 3.4), '#ffffff', 1.8, 0.35);
  }
  function grin(x, y, w, h) {
    var d = 'M' + (x - w) + ' ' + y + 'Q' + x + ' ' + (y + 3) + ' ' + (x + w) + ' ' + y + 'Q' + n(x + w * 0.7) + ' ' + (y + h) + ' ' + x + ' ' + (y + h) + 'Q' + n(x - w * 0.7) + ' ' + (y + h) + ' ' + (x - w) + ' ' + y + 'Z';
    return fill(d, lin([[0, '#3d0a22'], [1, '#8e2846']])) +
      clip(d, fill(E(x, y + h, w * 0.66, h * 0.42), ball('#ff6f8e', '#7a0f3a')) + fill(R(x - w, y - 3, w * 2, h * 0.3 + 3, 3), '#ffffff', 0.96)) +
      line(d, '#5a1430', 1.6) + line('M' + n(x - w * 0.45) + ' ' + n(y + h + 3.4) + 'Q' + x + ' ' + n(y + h + 5) + ' ' + n(x + w * 0.45) + ' ' + n(y + h + 3.4), '#ffffff', 1.8, 0.35);
  }
  function blush(cx, y, gap) { return soft(cx - gap, y, 11, 7.5, '#ff4470', 0.62) + soft(cx + gap, y, 11, 7.5, '#ff4470', 0.62); }
  /* tapered eyebrow or grumpy brow */
  function brow(x1, y1, qx, qy, x2, y2, c, t) {
    return fill('M' + x1 + ' ' + y1 + 'Q' + qx + ' ' + n(qy - t) + ' ' + x2 + ' ' + y2 + 'Q' + qx + ' ' + n(qy + t * 0.5) + ' ' + x1 + ' ' + y1 + 'Z', c) +
      line('M' + x1 + ' ' + y1 + 'Q' + qx + ' ' + n(qy - t * 0.25) + ' ' + x2 + ' ' + y2, c, 1.6);
  }
  function grumpy(cx, y, gap, color) {
    var c = color || '#3a1038';
    return brow(cx - gap - 13, y - 7, cx - gap, y - 4, cx - gap + 12, y + 4, c, 7) + brow(cx + gap + 13, y - 7, cx + gap, y - 4, cx + gap - 12, y + 4, c, 7);
  }

  /* ---------- sprite shell: shadow, body, hit burst, poof ---------- */
  function sizeAttr(size) { return size ? ' width="' + size + '" height="' + size + '"' : ' width="100%" height="100%"'; }
  function burst(cx, cy) {
    return '<g class="mq-fx" opacity="0">' + soft(cx, cy, 48, 48, '#ffd23a', 0.9) +
      edged(starPath(cx, cy, 39, 14, 8), rad([[0, '#ffffff'], [0.45, '#fff39a'], [1, '#ff9d1e']]), '#f07c10', 1.6) +
      fill(starPath(cx, cy, 18, 7, 8), '#ffffff') + '</g>';
  }
  function poof() {
    var s = '', pts = [[60, 120, 30], [104, 92, 36], [144, 122, 30], [82, 152, 26], [126, 154, 28], [100, 126, 34]];
    var f = rad([[0, '#ffffff'], [0.62, '#f2f4ff'], [0.88, '#c9cdf2'], [1, '#b4b6ea', 0.85]], 0.4, 0.34, 0.66);
    pts.forEach(function (p) { s += fill(E(p[0], p[1], p[2]), f); });
    s += sparkle(46, 66, 15, '#ffc73a') + sparkle(160, 70, 12, '#5ff0e0') + sparkle(108, 42, 10, '#ff8fb4');
    return '<g class="mq-poof" opacity="0" style="transform-origin:100px 120px">' + s + '</g>';
  }
  function sprite(kind, label, draw, opts, shadow) {
    shadow = shadow || [100, 187, 56, 9];
    begin();
    var floor = '<ellipse class="mq-shadow" cx="' + shadow[0] + '" cy="' + shadow[1] + '" rx="' + n(shadow[2] * 1.22) + '" ry="' + n(shadow[3] * 1.35) + '" fill="' +
      rad([[0, '#120a30', 0.62], [0.55, '#120a30', 0.36], [1, '#120a30', 0]]) + '"/>';
    var body = '<g class="mq-body" style="transform-origin:100px 185px">' + draw() + '</g>' + burst(100, 112) + poof();
    return '<svg xmlns="http://www.w3.org/2000/svg" class="mq-sprite ' + kind + '" viewBox="0 0 200 200"' + sizeAttr(opts && opts.size) +
      ROUND + ' overflow="visible" role="img" aria-label="' + label + '">' + finish() + floor + body + '</svg>';
  }

  /* ================= HEROES ================= */
  var TONES = { light: '#ffd2b0', peach: '#f3bd8a', tan: '#d8955e', brown: '#a6653c', deep: '#80492f' };
  var SKIN_TINT = '#6e1230';

  /* shiny boot / shoe */
  function boot(x, y, w, h, c) {
    var d = 'M' + (x + 3) + ' ' + (y + 2) + 'Q' + (x + w * 0.45) + ' ' + (y - 3) + ' ' + (x + w * 0.62) + ' ' + (y + 1) + 'Q' + (x + w + 3) + ' ' + (y + 4) + ' ' + (x + w) + ' ' + (y + h - 3) +
      'Q' + (x + w - 1) + ' ' + (y + h + 1) + ' ' + (x + w - 7) + ' ' + (y + h) + 'H' + (x + 5) + 'Q' + (x - 1) + ' ' + (y + h) + ' ' + x + ' ' + (y + h - 6) + 'Q' + x + ' ' + (y + 4) + ' ' + (x + 3) + ' ' + (y + 2) + 'Z';
    return vol(d, c, { in: fill(R(x - 2, y + h - 3.5, w + 6, 6, 2), dim(c, 0.55)) }) + spec(x + w * 0.62, y + 5.5, w * 0.2, 2.6, 8, 0.7);
  }
  function legs(pants, boots) {
    return tube('M87 150V172', pants, 15) + tube('M113 150V172', pants, 15) + boot(68, 168, 30, 17, boots) + boot(102, 168, 30, 17, boots) +
      soft(87, 169, 12, 5, INK, 0.35) + soft(115, 169, 12, 5, INK, 0.35);
  }
  /* a hand with a thumb */
  function hand(x, y, c, r) {
    r = r || 11;
    return orb(x, y, r, c, { tint: SKIN_TINT, hi: 0.45 }) +
      line('M' + n(x - r * 0.15) + ' ' + n(y - r * 0.7) + 'Q' + n(x + r * 0.55) + ' ' + n(y - r * 0.45) + ' ' + n(x + r * 0.5) + ' ' + n(y + r * 0.2), dim(c, 0.4, SKIN_TINT), 1.6, 0.7);
  }
  function cuff(x, y, c) { return orb(x, y, 7.5, c, { ry: 6, hi: 0.4 }); }
  function armL(sleeve, skin, hx, hy) {
    return arm(tube('M79 128Q' + (hx + 6) + ' 132 ' + hx + ' ' + hy, sleeve, 14) + cuff(hx + 2, hy - 4, dim(sleeve, 0.12)) + hand(hx, hy + 4, skin), 78, 128);
  }
  function armR(sleeve, skin, hx, hy, weapon) {
    return arm(tube('M121 128Q' + (hx - 6) + ' 134 ' + hx + ' ' + hy, sleeve, 14) +
      g('mq-weapon', weapon || '', hx, hy) + cuff(hx - 3, hy - 3, dim(sleeve, 0.12)) + hand(hx, hy + 3, skin), 122, 128);
  }
  var TORSO = 'M78 118Q100 109 122 118Q132 128 134 154Q136 163 127 165Q100 171 73 165Q64 163 66 154Q68 128 78 118Z';
  /* tunic: folds, then the head's shadow falling on it */
  function torso(c, extra, o) {
    var folds = line('M80 132Q84 148 78 166', dim(c, 0.4), 3, 0.45) + line('M122 134Q117 150 124 166', dim(c, 0.4), 3.4, 0.45) +
      line('M84 134Q87 147 84 160', lit(c, 0.55), 2, 0.5);
    return vol(TORSO, c, { f: o && o.f, in: folds + (extra || '') + soft(100, 114, 36, 17, '#1a0838', 0.62) });
  }
  function belt(y, c, buckle) {
    return vol('M66 ' + y + 'Q100 ' + (y + 7) + ' 134 ' + y + 'L134 ' + (y + 9) + 'Q100 ' + (y + 17) + ' 66 ' + (y + 9) + 'Z', c, { rim: 0 }) +
      edged(R(92, y + 2, 16, 13, 3.5), metal(buckle), dim(buckle, 0.5)) + fill(R(96.5, y + 6, 7, 5, 1.5), dim(c, 0.3));
  }
  var HEAD = 'M100 27C131 27 149 47 149 73C149 93 141 105 128 112C118 118 109 120 100 120C91 120 82 118 72 112C59 105 51 93 51 73C51 47 69 27 100 27Z';
  function ear(x, c, dir) { return orb(x, 85, 9.5, c, { ry: 11.5, tint: SKIN_TINT, hi: 0.3 }) + line('M' + (x + dir * 2) + ' 80Q' + (x - dir * 4) + ' 85 ' + (x + dir * 1) + ' 91', dim(c, 0.3, SKIN_TINT), 2.2, 0.75); }
  function head(skin, extra) {
    return ear(53, skin, 1) + ear(147, skin, -1) +
      vol(HEAD, skin, { tint: SKIN_TINT, edge: dim(skin, 0.42, SKIN_TINT), rim: lit(skin, 0.5), in: soft(100, 46, 52, 20, dim(skin, 0.45, SKIN_TINT), 0.75) + soft(78, 62, 20, 13, lit(skin, 0.5), 0.5) + (extra || '') });
  }
  function nose(skin) { return soft(101, 93, 6, 4.6, dim(skin, 0.32, SKIN_TINT), 0.85) + fill(E(98.6, 90.4, 2.3, 1.8), lit(skin, 0.55)); }
  function face(skin, iris, mouth, browC) {
    var b = browC || '#4a2218';
    return brow(69, 60, 80, 53, 92, 59, b, 5) + brow(108, 59, 120, 53, 131, 60, b, 5) +
      eyes(100, 77, 19, 12, 14, iris) + nose(skin) + blush(100, 97, 31) + (mouth || smile(100, 101, 10, 9));
  }
  /* locks of light and dark drawn along the hair */
  function strands(c, lights, darks) {
    return (darks ? line(darks, dim(c, 0.45, '#12041e'), 2.6, 0.6) : '') + (lights ? line(lights, lit(c, 0.42), 2.4, 0.65) : '');
  }
  function hairVol(d, c, inner) { return vol(d, c, { tint: '#12041e', rim: lit(c, 0.3), in: inner }); }

  var HEROES = {
    /* Rosie, a knight */
    rosie: function (s) {
      var skin = TONES.tan, steel = s.steel, trim = s.trim, hair = s.hair, cape = s.cape;
      var sword = vol('M147 141L153 66L163.5 52L171 68L162 142Z', steel, { f: lin([[0, '#ffffff'], [0.48, '#eef3ff'], [0.52, '#a9b4d8'], [1, '#d8def4']], 0, 0, 1, 0.1), rim: 0, edge: '#6b76a4' }) +
        line('M162 66L154.5 137', '#8e99c4', 2.2, 0.8) + spec(158, 90, 2.4, 20, 5, 0.95) +
        tube('M155 150L153 168', '#8a4f2c', 7) + line('M151.5 155L157 157M151 161L156.5 163', '#4c2714', 1.6, 0.8) +
        vol('M134 140Q136 135 142 138L173 142Q180 141 179 147Q177 153 171 150L140 147Q132 148 134 140Z', trim, { f: metal(trim), rim: 0 }) +
        orb(153, 172, 6.5, trim) + gem(156.5, 144.5, 4, 4.5, '#e8324e') + sparkle(166, 56, 7);
      var shield = vol('M29 126Q52 115 75 126Q78 163 52 180Q26 163 29 126Z', trim, { f: metal(trim), rim: 0 }) +
        vol('M34.5 129.5Q52 122 69.5 129.5Q71 160 52 173Q33 160 34.5 129.5Z', s.shield, { in: fill('M52 120V180H20V120Z', '#ffffff', 0.14) }) +
        edged(starPath(52, 147, 14.5, 7), metal(trim), dim(trim, 0.45), 1.2) + spec(42, 134, 8, 4, -30, 0.75) +
        [[35, 130], [69, 130], [52, 176]].map(function (p) { return fill(E(p[0], p[1], 1.8), '#fff7d0'); }).join('');
      var capeD = 'M76 116Q50 148 44 177Q60 186 72 177Q86 190 100 180Q116 190 128 178Q142 186 156 176Q150 146 124 116Z';
      return vol(capeD, cape, { in: line('M64 140Q56 160 58 182M84 130Q76 160 82 186M118 130Q126 158 120 186M136 140Q144 160 142 182', dim(cape, 0.45), 6, 0.55) + line('M58 146Q50 164 51 178M132 140Q139 160 134 180', lit(cape, 0.4), 3, 0.6) + soft(100, 120, 52, 26, '#1a0838', 0.55) }) +
        hairVol('M46 80Q38 34 100 24Q162 34 154 80Q166 98 155 108Q162 122 146 124Q134 128 126 118L74 118Q66 128 54 124Q38 122 45 108Q34 98 46 80Z', hair,
          strands(hair, 'M52 74Q44 98 52 116M150 78Q158 98 148 116', 'M60 88Q54 104 62 118M140 90Q146 104 138 118')) +
        legs(dim(steel, 0.22), trim) +
        torso(steel, fill('M90 108H110L112 172H88Z', ball(cape)) + line('M90 112L88 170M110 112L112 170', trim, 2.2) + edged(starPath(100, 134, 8, 4), metal(trim), dim(trim, 0.4), 1), { f: metal(steel) }) +
        belt(149, '#7a3f26', trim) +
        armL(steel, skin, 58, 148) + shield +
        head(skin) +
        face(skin, '#7a4418', grin(100, 101, 12, 13)) +
        /* side lock */
        hairVol('M55 66Q62 58 74 55Q66 68 66 84Q62 98 54 96Q50 80 55 66Z', hair) + hairVol('M145 66Q138 58 126 55Q134 68 134 84Q138 98 146 96Q150 80 145 66Z', hair) +
        vol('M49 66Q45 19 100 17Q155 19 151 66Q129 46 100 48Q71 46 49 66Z', steel, { f: metal(steel), rim: 0, in: line('M100 17V48', dim(steel, 0.4), 2, 0.7) + line('M101.6 17V48', '#ffffff', 1.4, 0.8) }) +
        spec(74, 31, 15, 6.5, -24, 0.95) + spec(132, 40, 4, 8, -40, 0.5) +
        vol('M49 66Q72 43 100 45Q128 43 151 66L147 53Q127 33 100 35Q73 33 53 53Z', trim, { f: metal(trim), rim: 0 }) +
        gem(100, 39, 5.5, 6, '#3f8df0') +
        vol('M100 19Q82 2 104 -1Q136 -2 144 22Q130 14 122 16Q126 22 124 27Q114 17 100 19Z', cape, { in: line('M96 8Q116 0 134 12M104 14Q116 10 126 18', lit(cape, 0.45), 2, 0.8) }) +
        armR(steel, skin, 152, 147, sword);
    },
    /* Theo, a wizard */
    theo: function (s) {
      var skin = TONES.light, robe = s.robe, trim = s.trim, orbC = s.orb, hair = s.hair;
      var staff = tube('M156 184Q157 150 153 120Q150 96 152 70', '#9a5c33', 8) + line('M155 170L156 140M153 112L151 92', '#4c2714', 1.4, 0.7) +
        soft(152, 55, 34, 34, orbC, 0.75) +
        edged(E(152, 56, 18), rad([[0, '#ffffff'], [0.3, lit(orbC, 0.4)], [0.75, orbC], [1, dim(orbC, 0.4)]], 0.4, 0.36, 0.68), dim(orbC, 0.35), 1.4) +
        line('M143 60Q150 70 162 63', '#ffffff', 2.2, 0.7) + spec(145, 48, 7, 5, -35, 1) +
        vol('M140 72Q152 82 164 72Q162 66 158 71Q152 75 146 71Q142 66 140 72Z', trim, { f: metal(trim), rim: 0 }) +
        sparkle(178, 38, 9, trim) + sparkle(130, 32, 7, orbC) + sparkle(178, 76, 5);
      var robeD = 'M76 117Q100 109 124 117Q134 140 146 172Q134 181 122 176Q112 184 100 178Q88 184 78 176Q66 182 54 172Q66 140 76 117Z';
      return legs(dim(robe, 0.25), '#8a4f2c') +
        vol(robeD, robe, { in: line('M78 132Q72 154 66 176M122 132Q128 154 134 177', dim(robe, 0.45), 6, 0.5) + line('M72 142Q68 158 62 170', lit(robe, 0.4), 3, 0.6) +
          fill('M92 112L108 112L114 186L86 186Z', lin([[0, lit(trim, 0.35)], [1, dim(trim, 0.2, '#8a2a00')]])) + line('M92 114L87 184M108 114L113 184', dim(trim, 0.35, '#8a2a00'), 1.6) +
          fill(starPath(78, 156, 8), lit(trim, 0.2)) + fill(starPath(127, 166, 6.5), lit(trim, 0.2)) + fill(starPath(124, 143, 3.5), trim) + soft(100, 114, 36, 19, '#1a0838', 0.62) }) +
        armL(robe, skin, 58, 148) +
        head(skin) +
        face(skin, '#2f7ae0', smile(100, 101, 10, 10), dim(hair, 0.3)) +
        /* freckles */
        fill(E(70, 93, 1.4), '#c0704a', 0.7) + fill(E(75, 96, 1.2), '#c0704a', 0.7) + fill(E(130, 93, 1.4), '#c0704a', 0.7) + fill(E(125, 96, 1.2), '#c0704a', 0.7) +
        /* round glasses */
        [81, 119].map(function (x) { return fill(E(x, 77, 16.5, 17.5), lin([[0, '#ffffff', 0.34], [0.45, '#ffffff', 0.02], [1, '#bfe4ff', 0.16]], 0, 0, 1, 1)) + line(E(x, 77, 16.5, 17.5), dim(trim, 0.42, '#7a2a00'), 3.6) + line(E(x, 77, 16.5, 17.5), trim, 2) + line('M' + (x - 11) + ' 68Q' + (x - 5) + ' 62 ' + (x + 2) + ' 62', '#ffffff', 2, 0.9); }).join('') +
        line('M97.5 74Q100 71 102.5 74', dim(trim, 0.2, '#7a2a00'), 2.8) +
        hairVol('M51 82Q44 46 72 37L130 37Q158 46 149 82Q142 66 132 60Q122 72 110 55Q94 70 80 55Q70 70 62 63Q55 68 51 82Z', hair,
          strands(hair, 'M62 50Q56 60 56 72M92 44Q88 58 80 60M122 44Q122 56 112 58', 'M74 42Q70 56 62 62M106 42Q104 56 94 62M140 46Q146 58 144 72')) +
        /* hat */
        vol('M58 45Q84 36 92 8Q100 -7 126 3Q148 14 158 31Q138 21 126 27Q136 38 144 49Z', robe, { in: soft(128, 34, 16, 14, dim(robe, 0.55), 0.8) + line('M96 12Q92 30 76 42M112 4Q130 12 140 24', lit(robe, 0.4), 3, 0.6) +
          fill(starPath(100, 26, 10), lit(trim, 0.25)) + fill(starPath(123, 41, 6), lit(trim, 0.25)) + fill(starPath(113, 12, 3.5), '#ffffff') }) +
        vol('M38 53Q41 37 100 35Q159 37 162 53Q132 45 100 46Q68 45 38 53Z', trim, { f: lin([[0, lit(trim, 0.6)], [0.5, trim], [1, dim(trim, 0.25, '#8a2a00')]]), rim: 0 }) +
        armR(robe, skin, 154, 146, staff);
    },
    /* Maya, a ranger */
    maya: function (s) {
      var skin = TONES.brown, coat = s.coat, hair = s.hair, feather = s.feather;
      var bow = line('M150 106L150 182', '#fdfaff', 1.6, 0.9) +
        line('M150 104Q194 144 150 184', dim(s.bow, 0.55), 9.5) + line('M150 104Q194 144 150 184', s.bow, 6.5) + line('M150 104Q192 143 150 181', lit(s.bow, 0.55), 2, 0.85) +
        vol(R(164, 132, 13, 25, 5), '#8a4f2c') + line('M165 138H176M165 144H176M165 150H176', '#4c2714', 1.4, 0.7) +
        orb(150, 104, 4, '#ffc73a') + orb(150, 184, 4, '#ffc73a');
      var quiver = '<g transform="rotate(-24 66 116)">' +
        [[57, 72], [67, 66], [76, 72]].map(function (p) { return line('M' + p[0] + ' 100V' + (p[1] + 8), '#c98a52', 3) + vol('M' + p[0] + ' ' + (p[1] - 4) + 'Q' + (p[0] + 8) + ' ' + (p[1] + 6) + ' ' + (p[0] + 5) + ' ' + (p[1] + 20) + 'L' + p[0] + ' ' + (p[1] + 15) + 'L' + (p[0] - 5) + ' ' + (p[1] + 20) + 'Q' + (p[0] - 8) + ' ' + (p[1] + 6) + ' ' + p[0] + ' ' + (p[1] - 4) + 'Z', feather, { rim: 0 }); }).join('') +
        vol(R(54, 92, 25, 54, 9), '#a2643a', { in: fill(R(52, 100, 30, 7), '#6a3818') + fill(R(52, 132, 30, 5), '#6a3818') }) + '</g>';
      return quiver + legs('#5f4a7a', '#8a4f2c') +
        /* hair behind */
        [48, 152].map(function (x) {
          var d = 'M' + (x - 24) + ' 46a11 11 0 0 1 7 -18a11 11 0 0 1 17 -7a11 11 0 0 1 18 8a11 11 0 0 1 6 18a11 11 0 0 1 -7 17a11 11 0 0 1 -17 7a11 11 0 0 1 -17 -7a11 11 0 0 1 -7 -18Z';
          return hairVol(d, hair, spec(x - 9, 33, 12, 7, -30, 0.28) + line('M' + (x - 14) + ' 40q4 -7 11 -5M' + (x + 2) + ' 32q8 0 9 8M' + (x - 9) + ' 54q6 6 13 2M' + (x + 8) + ' 48q6 3 6 9M' + (x - 2) + ' 42q5 1 5 7', lit(hair, 0.35), 2, 0.6));
        }).join('') +
        torso(coat, line('M100 120V150', dim(coat, 0.4), 2, 0.7) + line('M88 118L100 132L112 118', lit(coat, 0.5), 3, 0.9) + line('M80 117L122 150', '#4c2714', 8.5) + line('M80 117L122 150', '#9a5c33', 6) + line('M80 115.5L121 147.5', '#dca46c', 1.4, 0.8, 'stroke-dasharray="3 4"')) +
        belt(146, '#8a4f2c', '#ffc73a') +
        armL(coat, skin, 56, 148) +
        head(skin) +
        face(skin, '#3c8a3a', grin(100, 101, 11, 12), '#2a1226') +
        hairVol('M51 80Q39 23 100 23Q161 23 149 80Q142 56 118 49Q108 58 92 50Q66 50 60 62Q54 68 51 80Z', hair,
          strands(hair, 'M62 40Q80 28 100 28M58 54Q64 44 78 38M118 34Q136 40 144 56', 'M100 24Q94 36 92 48M100 24Q112 36 118 46M66 34Q58 46 55 62M136 36Q146 50 147 66')) +
        vol('M55 51Q100 32 145 51L143 64Q100 46 57 64Z', coat, { rim: 0, in: line('M58 55Q100 38 142 55', lit(coat, 0.55), 1.4, 0.8, 'stroke-dasharray="3 4"') }) +
        vol('M124 52Q128 16 168 8Q164 42 134 55Z', feather, { in: fill('M124 56Q146 40 170 4V60Z', dim(feather, 0.22)) + line('M140 38L152 40M145 31L157 32M136 45L146 49', dim(feather, 0.45), 1.6, 0.8) }) +
        line('M128 52Q144 30 162 13', '#fff3dc', 2) + orb(128, 52, 5, '#ffc73a') +
        armR(coat, skin, 154, 145, bow);
    },
    /* Bolt, a robot */
    bolt: function (s) {
      var m = s.metal, a = s.accent, glow = s.glow, dark = '#6a7096';
      function joint(x, y) { return orb(x, y, 7, dark); }
      function mitt(x, y) { return orb(x, y, 13, a, { hi: 0.9 }) + line('M' + (x - 9) + ' ' + (y + 3) + 'Q' + x + ' ' + (y + 9) + ' ' + (x + 9) + ' ' + (y + 3), dim(a, 0.4), 1.8, 0.7); }
      var wrench = tube('M156 148L164 84', '#c9d0ea', 10) +
        vol('M152 82Q139 62 156 49L160 68L173 68L174 48Q191 60 181 80Q167 93 152 82Z', '#c9d0ea', { f: metal('#c9d0ea'), rim: '#ffffff' }) + spec(153, 62, 3, 9, 20, 0.95);
      var chest = vol(R(66, 112, 68, 51, 20), m, { f: metal(m), in: soft(100, 112, 40, 16, '#120a30', 0.6) + line('M70 156Q100 164 130 156', dim(m, 0.45), 1.6, 0.8) }) +
        edged(R(79, 122, 42, 28, 9), lin([[0, '#15102e'], [1, '#3a3270']]), dim(m, 0.55), 2) +
        [[90, '#ff4d67'], [104, '#ffc73a']].map(function (p) { return soft(p[0], 136, 9, 9, p[1], 0.8) + orb(p[0], 136, 4.6, p[1]); }).join('') +
        soft(115, 136, 6, 13, glow, 0.8) + line('M115 129V143', glow, 3.6) +
        [[73, 119], [127, 119], [73, 155], [127, 155]].map(function (p) { return fill(E(p[0], p[1], 2.2), dim(m, 0.42)) + fill(E(p[0] - 0.6, p[1] - 0.7, 1), '#ffffff'); }).join('');
      return tube('M84 152V172', dark, 12) + tube('M116 152V172', dark, 12) + joint(84, 160) + joint(116, 160) +
        boot(64, 167, 34, 19, a) + boot(102, 167, 34, 19, a) +
        chest +
        arm(tube('M70 128Q54 132 52 150', dark, 10) + joint(70, 128) + mitt(52, 155), 70, 128) +
        tube('M100 30V12', dark, 6) + soft(100, 11, 20, 20, a, 0.8) + orb(100, 11, 9.5, a, { hi: 1 }) +
        vol(R(41, 60, 20, 36, 9), a) + vol(R(139, 60, 20, 36, 9), a) + line('M46 68V88M154 68V88', dim(a, 0.4), 2.4, 0.7) +
        vol(R(51, 27, 98, 89, 36), m, { f: metal(m), rim: '#ffffff', in: soft(100, 118, 54, 16, dim(m, 0.6), 0.7) + line('M58 100Q100 122 142 100', dim(m, 0.4), 1.6, 0.6) }) +
        spec(77, 37, 22, 6, -8, 0.95) + spec(139, 52, 3.5, 10, -18, 0.7) +
        edged(R(61, 48, 78, 54, 23), lin([[0, '#0c0822'], [0.6, '#231c4e'], [1, '#423a80']]), dim(m, 0.5), 3) +
        fill('M66 66Q70 52 90 51L112 51Q92 58 66 80Z', '#ffffff', 0.13) +
        [83, 117].map(function (x) { return soft(x, 71, 19, 21, glow, 0.6) + g('mq-eye', fill(E(x, 71, 10, 13), lin([[0, lit(glow, 0.6)], [1, glow]])) + fill(E(x - 3, 65.5, 3.8), '#ffffff') + fill(E(x + 3.5, 77, 1.8), '#ffffff', 0.85)); }).join('') +
        line('M89 89Q100 97 111 89', glow, 9, 0.22) + line('M90 89Q100 96 110 89', glow, 4) +
        arm(tube('M130 128Q148 134 154 148', dark, 10) + joint(130, 128) + g('mq-weapon', wrench, 156, 148) + mitt(156, 151), 130, 128);
    },
    /* Ember, a fox */
    ember: function (s) {
      var fur = s.fur, tip = s.tip, vest = s.vest, scarf = s.scarf, paw = '#5a3022', tint = '#6a1038';
      var sword = vol('M148 141Q145 94 172 54Q182 100 162 142Z', s.blade, { f: lin([[0, '#ffffff'], [0.5, s.blade], [1, dim(s.blade, 0.3)]], 0, 0, 1, 0.3), rim: '#ffffff', edge: dim(s.blade, 0.45) }) +
        line('M167 76Q164 108 155 132', dim(s.blade, 0.3), 2.2, 0.8) + spec(160, 90, 2.8, 19, 14, 1) + sparkle(172, 56, 7) +
        tube('M155 152L153 167', '#8a4f2c', 7) + vol(R(136, 139, 40, 10, 5), '#ffc73a', { f: metal('#ffc73a'), rim: 0 }) + orb(153, 170, 5, '#ffc73a');
      var tail = 'M74 154Q28 184 17 144Q9 108 42 88L40 100L52 96Q40 120 56 127Q72 133 85 146Z';
      function fx(d, c, inner) { return vol(d, c, { tint: tint, in: inner }); }
      var headD = 'M100 29Q146 29 153 70Q158 82 173 90L156 92L164 100L146 99Q134 122 100 122Q66 122 54 99L36 100L44 92L27 90Q42 82 47 70Q54 29 100 29Z';
      return fx(tail, fur, fill('M0 74H56V108L42 102L40 116L30 110L24 128Q8 112 0 74Z', ball(tip, '#7a4a8a')) + line('M28 140Q34 160 56 160M48 128Q58 146 72 148', dim(fur, 0.3, tint), 2.2, 0.7) + line('M22 128Q22 146 34 156', lit(fur, 0.45), 2.4, 0.7)) +
        legs(fur, paw) +
        torso(fur, fill('M82 110Q84 150 100 170Q116 150 118 110Z', ball(tip, '#7a4a8a')) + fill('M62 112L85 118Q86 146 92 170H62Z', ball(vest)) + fill('M138 112L115 118Q114 146 108 170H138Z', ball(vest)) +
          line('M85 120Q86 146 92 168M115 120Q114 146 108 168', lit(vest, 0.55), 1.8, 0.9) + fill(E(89, 142, 2.6), '#ffd23a') + fill(E(111, 142, 2.6), '#ffd23a')) +
        armL(fur, paw, 58, 148) +
        [0, 1].map(function (k) {
          var e = fx('M51 70Q38 36 40 5Q68 10 89 35Z', fur) + fill('M53 56Q46 36 48 18Q62 24 75 38Z', lin([[0, dim(paw, 0.2)], [1, '#c06a50']])) + line('M56 54L58 40M60 52L67 42', tip, 2.2, 0.9) + fill('M40 5Q50 7 57 12L43 24Q40 14 40 5Z', paw);
          return k ? mirror(e) : e;
        }).join('') +
        fx(headD, fur, fill('M24 86Q50 74 70 76Q90 80 100 100Q110 80 130 76Q150 74 176 86L150 132H50Z', ball(tip, '#7a4a8a')) +
          soft(100, 45, 30, 20, lit(fur, 0.4), 0.55) + line('M92 38L96 50M100 34V48M108 38L104 50', dim(fur, 0.28, tint), 2.6, 0.7) + soft(100, 126, 46, 12, '#7a3a6a', 0.4)) +
        brow(70, 57, 80, 50, 90, 56, '#6a2a14', 4.5) + brow(110, 56, 120, 50, 130, 57, '#6a2a14', 4.5) +
        eyes(100, 74, 20, 11.5, 13.5, '#35a04a') +
        soft(100, 101, 22, 14, '#ffffff', 0.8) +
        edged('M91 92Q100 86 109 92Q106 101 100 102Q94 101 91 92Z', ball('#3a2240'), '#1c0c22', 1) + spec(96.5, 92, 3.6, 2, -15, 0.95) +
        line('M100 102V107', '#57162f', 2.2) + smile(100, 107, 11, 8) + blush(100, 97, 36) +
        line('M62 96L46 96M62 101L48 105M138 96L154 96M138 101L152 105', '#ffffff', 1.3, 0.75) +
        fx('M69 113Q100 130 131 113L133 126Q100 144 67 126Z', scarf, line('M74 124Q100 138 126 124', lit(scarf, 0.45), 2.4, 0.8) + soft(100, 114, 34, 9, '#1a0838', 0.5)) +
        fx('M111 130L129 127Q134 142 137 154L128 151L121 157Z', scarf) +
        armR(fur, paw, 154, 146, sword);
    },
    /* Arjun and Puff, a dragon rider */
    arjun: function (s) {
      var skin = TONES.peach, d = s.dragon, belly = s.belly, tunic = s.tunic, w = s.wing, hair = s.hair;
      var lance = tube('M146 118L176 46', '#9a5c33', 6) + vol('M168 43L189 12L191 49L178 56Z', '#cfd8f4', { f: metal('#cfd8f4'), rim: '#ffffff' }) + line('M189 14L176 50', '#8e99c4', 1.6, 0.8) +
        vol('M168 60Q152 48 136 54Q152 60 148 66Q156 70 162 78Z', s.flag) + orb(172, 51, 4.5, '#ffc73a') + sparkle(187, 16, 6);
      var wings = twin((function () {
        var p = 'M63 128Q34 78 5 90Q19 101 11 117Q27 111 30 131Q42 123 48 143Q58 136 69 147Z';
        var o = vol(p, w, { in: soft(62, 138, 34, 24, dim(w, 0.45), 0.8) + line('M62 128Q36 96 12 92M58 132Q36 110 14 116M58 138Q44 126 32 131', dim(w, 0.35), 2.2, 0.8) }) +
          line('M63 128Q35 80 6 90', dim(w, 0.22), 5) + line('M62 126Q36 82 8 90', lit(w, 0.5), 1.8, 0.8) + orb(33, 87, 4.5, lit(belly, 0.1));
        return o;
      })());
      function scales(path) { return line(path, dim(d, 0.3), 1.8, 0.7) + line(path, lit(d, 0.45), 1.2, 0.55, 'transform="translate(0 2)"'); }
      var puff = 'M100 90Q140 90 143 120Q168 132 157 152Q142 171 100 169Q58 171 43 152Q32 132 57 120Q60 90 100 90Z';
      return arm(wings[0], 64, 136) + arm(wings[1], 136, 136) +
        /* rider */
        vol('M80 72Q100 63 120 72L129 122H71Z', tunic, { in: line('M83 74L117 116', '#c9861a', 8) + line('M83 74L117 116', '#ffd24a', 5) + soft(100, 72, 28, 14, '#1a0838', 0.6) + soft(100, 104, 44, 14, '#1a0838', 0.5) }) +
        arm(tube('M82 84Q66 90 62 104', tunic, 11) + hand(61, 108, skin, 9), 82, 84) +
        ear(68, skin, 1).replace(/85/g, '85') +
        '<g transform="translate(0 -1)">' + vol('M100 11C122 11 135 26 135 45C135 66 118 77 100 77C82 77 65 66 65 45C65 26 78 11 100 11Z', skin, { tint: SKIN_TINT, in: soft(100, 22, 38, 14, dim(skin, 0.45, SKIN_TINT), 0.75) }) + '</g>' +
        hairVol('M63 47Q52 6 100 5Q140 3 139 47Q131 26 112 27Q92 38 80 27Q70 32 63 47Z', hair,
          strands(hair, 'M74 16Q86 8 102 9M70 28Q74 20 82 16M118 12Q130 18 134 28', 'M104 8Q98 20 86 28M124 14Q122 24 114 27')) +
        eyes(100, 47, 14, 8.5, 10, '#6a3a18') + grin(100, 61, 8, 8) + blush(100, 59, 24) +
        line('M66 29Q100 22 134 29', '#6a3818', 6) +
        [84, 116].map(function (x) { return edged(E(x, 27, 11, 9), metal('#ffc73a'), '#8a5200', 1.2) + edged(E(x, 27, 7.5, 6), ball('#8fe8ff'), '#2a6a90', 1) + spec(x - 2.5, 24.5, 3.5, 2.2, -30, 1); }).join('') +
        arm(tube('M118 84Q140 92 148 106', tunic, 11) + g('mq-weapon', lance, 150, 108) + hand(150, 109, skin, 9), 118, 84) +
        /* dragon */
        vol('M132 165Q176 185 184 146L197 151L186 124L169 144L178 148Q169 167 140 148Z', d, { in: scales('M150 164q6 6 12 1M164 163q6 3 10 -3') }) +
        vol(E(100, 154, 46, 30), d, { in: soft(100, 134, 54, 22, dim(d, 0.55), 0.7) }) +
        [72, 128].map(function (x) { return vol(E(x, 180, 18, 10), d) + fill(E(x - 8, 185, 3, 3.6), '#fff3d0') + fill(E(x, 187, 3, 3.6), '#fff3d0') + fill(E(x + 8, 185, 3, 3.6), '#fff3d0'); }).join('') +
        vol('M67 101Q58 92 54 77Q72 80 85 94Z', belly, { in: line('M60 86L68 84M66 93L74 91', dim(belly, 0.3, '#8a3a00'), 1.6) }) +
        vol('M133 101Q142 92 146 77Q128 80 115 94Z', belly, { in: line('M140 86L132 84M134 93L126 91', dim(belly, 0.3, '#8a3a00'), 1.6) }) +
        vol(puff, d, { in: soft(100, 90, 32, 14, '#0c2a40', 0.45) + scales('M80 100q5 6 10 0q5 6 10 0q5 6 10 0q5 6 10 0M90 107q5 6 10 0q5 6 10 0') + soft(64, 142, 16, 11, '#ff4f90', 0.5) + soft(136, 142, 16, 11, '#ff4f90', 0.5) }) +
        spec(73, 101, 11, 5.5, -32, 0.75) +
        vol(E(100, 147, 37, 18), belly, { tint: '#8a3a00', in: soft(100, 131, 34, 9, '#7a3a00', 0.35) }) +
        eyes(100, 116, 22, 12, 13.5, '#9a35b0') +
        fill(E(89, 141, 3.6, 4.4), dim(belly, 0.62, '#4a1400')) + fill(E(111, 141, 3.6, 4.4), dim(belly, 0.62, '#4a1400')) + smile(100, 152, 18, 11) +
        edged('M84 154L88.5 163L93.5 156Z', '#ffffff', '#b98a40', 1);
    },
    /* Zuri, an inventor */
    zuri: function (s) {
      var skin = TONES.deep, top = s.top, over = s.over, hair = s.hair, gear = s.gear, spark = s.spark;
      var teeth = '', i;
      for (i = 0; i < 16; i++) {
        var a = i * Math.PI / 8 + 0.2, rr = i % 2 ? 24 : 31;
        teeth += (i ? 'L' : 'M') + n(160 + Math.cos(a) * rr) + ' ' + n(90 + Math.sin(a) * rr) + 'L' + n(160 + Math.cos(a + 0.3) * rr) + ' ' + n(90 + Math.sin(a + 0.3) * rr);
      }
      var gizmo = '<g transform="translate(12 14)">' + tube('M154 148L158 112', '#8d93b4', 9) + vol(teeth + 'Z', gear, { f: metal(gear), rim: '#ffffff' }) +
        edged(E(160, 90, 16), lin([[0, '#100a28'], [1, '#3c3478']]), dim(gear, 0.5), 2.4) + soft(160, 90, 19, 19, spark, 0.85) + orb(160, 90, 7, spark, { hi: 1 }) +
        sparkle(184, 52, 11, spark) + sparkle(134, 112, 7, spark) + '</g>';
      var curls = 'M46 92Q20 84 34 62Q18 40 46 34Q46 7 76 17Q95 -4 116 13Q147 2 153 31Q183 36 168 60Q184 81 154 92Q151 113 131 100L69 100Q49 113 46 92Z';
      return legs(over, '#ee4b5a') +
        torso(top, fill('M84 130H116V149H136V172H64V149H84Z', ball(over)) + line('M86 134L79 112M114 134L121 112', over, 8) + line('M87 133H113', lit(over, 0.45), 1.4, 0.8, 'stroke-dasharray="3 3"') +
          edged(R(89, 146, 22, 14, 4), dim(over, 0.18), lit(over, 0.35), 1.2)) +
        orb(87, 134, 4, '#ffc73a') + orb(113, 134, 4, '#ffc73a') +
        armL(top, skin, 57, 148) +
        hairVol(curls, hair, spec(62, 32, 16, 10, -30, 0.26) + line('M42 56q-4 -12 9 -12q8 2 4 9M58 28q4 -12 15 -7q4 8 -4 10M96 12q12 -6 15 4q-2 8 -10 5M134 22q12 0 9 11q-6 6 -10 1M160 52q10 6 2 14q-8 2 -8 -5M160 80q4 12 -9 12M42 74q-6 10 4 15q8 0 7 -8', lit(hair, 0.32), 2.4, 0.7) +
          line('M50 60q10 2 8 12M76 22q10 0 8 12M124 18q-8 6 -2 14M148 46q-10 2 -8 12M150 72q-8 4 -4 14M52 86q8 -4 12 4', dim(hair, 0.4, '#05000a'), 2.6, 0.7)) +
        head(skin) +
        face(skin, '#8a48c8', smile(100, 101, 12, 11), '#24102c') +
        hairVol('M54 68Q56 29 100 29Q144 28 146 68Q138 56 128 56Q120 46 108 53Q94 42 82 52Q70 46 62 58Q56 60 54 68Z', hair, strands(hair, 'M66 42q8 -8 18 -6M104 36q10 -4 18 2', 'M92 36q2 8 -8 12M128 40q-2 10 6 14')) +
        vol('M50 50Q100 24 150 50L148 62Q100 39 52 62Z', s.band, { rim: 0, in: line('M54 54Q100 31 146 54', lit(s.band, 0.55), 1.6, 0.8) }) +
        [78, 122].map(function (x) { return edged(E(x, 39, 17, 14.5), metal(gear), dim(gear, 0.55), 1.6) + edged(E(x, 39, 11, 9.5), ball('#7fe6ff'), dim(gear, 0.6), 1.6) + spec(x - 4, 34.5, 5.5, 3.2, -30, 1) + line('M' + (x - 2) + ' 46Q' + (x + 5) + ' 45 ' + (x + 8) + ' 40', '#ffffff', 1.6, 0.7); }).join('') +
        armR(top, skin, 164, 148, gizmo);
    }
  };

  var HERO_LIST = [
    ['rosie', 'Sir Rosie', { steel: '#b9c5e8', trim: '#ffc02e', cape: '#e73a52', shield: '#2f7fe8', hair: '#6a3524' }],
    ['theo', 'Wizard Theo', { robe: '#4a68e0', trim: '#ffcb32', hair: '#e06a20', orb: '#3fd4f5' }],
    ['maya', 'Ranger Maya', { coat: '#46ad44', hair: '#4a2646', feather: '#ff8a2a', bow: '#c47c3c' }],
    ['bolt', 'Bolt the Robot', { metal: '#c3cae6', accent: '#ff8a22', glow: '#4ff2e2' }],
    ['ember', 'Ember Fox', { fur: '#f87c1e', tip: '#fff3e2', vest: '#3a85ea', scarf: '#2cbda0', blade: '#cfdcf8' }],
    ['arjun', 'Arjun and Puff', { dragon: '#2fbfa2', belly: '#ffe08a', wing: '#ff7fac', tunic: '#8f55e0', hair: '#33285c', flag: '#ee4b5a' }],
    ['zuri', 'Inventor Zuri', { top: '#ffc12e', over: '#3a85ea', hair: '#4a2a68', band: '#2cbda0', gear: '#c3cbe8', spark: '#4ff2e2' }]
  ];

  var SKIN_LIST = [
    ['rosie-emerald', 'Emerald Knight', 'rosie', 150, { steel: '#63d39a', cape: '#8f55e0', shield: '#8148d6' }],
    ['rosie-gold', 'Golden Knight', 'rosie', 500, { steel: '#ffc93c', trim: '#f4e9c8', cape: '#2f7fe8', shield: '#e73a52' }],
    ['theo-ember', 'Flame Robes', 'theo', 150, { robe: '#e23a38', hair: '#463560', orb: '#ff9a22' }],
    ['theo-midnight', 'Starry Night', 'theo', 400, { robe: '#3a2c80', trim: '#62e8dc', hair: '#d9dcf6', orb: '#ff7fd4' }],
    ['maya-snow', 'Snow Ranger', 'maya', 150, { coat: '#9fd4fa', feather: '#3a85ea', bow: '#d8e2fa' }],
    ['maya-sunset', 'Sunset Ranger', 'maya', 300, { coat: '#fa6a50', feather: '#ffd044', bow: '#ffc12e' }],
    ['bolt-mint', 'Mint Bolt', 'bolt', 150, { metal: '#94e6c2', accent: '#3a85ea', glow: '#fff06a' }],
    ['bolt-royal', 'Royal Bolt', 'bolt', 450, { metal: '#ffc93c', accent: '#8f55e0', glow: '#ff8ad8' }],
    ['ember-arctic', 'Arctic Fox', 'ember', 200, { fur: '#cfdcfa', tip: '#ffffff', vest: '#8f55e0', scarf: '#3a85ea', blade: '#8feaff' }],
    ['ember-shadow', 'Night Fox', 'ember', 400, { fur: '#62509e', tip: '#dfd2fa', vest: '#e73a52', scarf: '#ffc12e', blade: '#ffd044' }],
    ['arjun-ruby', 'Ruby Puff', 'arjun', 250, { dragon: '#ea4c50', wing: '#ffa62e', tunic: '#3a85ea', flag: '#ffc73a' }],
    ['arjun-sky', 'Sky Puff', 'arjun', 450, { dragon: '#55a4fa', belly: '#eef4ff', wing: '#b98cfa', tunic: '#ff8a22' }],
    ['zuri-bubblegum', 'Bubblegum Zuri', 'zuri', 200, { top: '#ff7fac', over: '#8f55e0', hair: '#cc3f8c', band: '#ffc12e' }],
    ['zuri-neon', 'Neon Zuri', 'zuri', 350, { top: '#3fe8d8', over: '#4a3a80', hair: '#3457c4', gear: '#ffc93c', spark: '#ff5fc8', band: '#ff8a22' }]
  ];

  var skins = SKIN_LIST.map(function (s) { return { id: s[0], name: s[1], heroId: s[2], price: s[3] }; });

  function merge(a, b) { var o = {}, k; for (k in a) o[k] = a[k]; for (k in b) o[k] = b[k]; return o; }
  var heroes = HERO_LIST.map(function (h) {
    return {
      id: h[0], name: h[1],
      svg: function (opts) {
        var colors = h[2];
        SKIN_LIST.forEach(function (s) { if (opts && s[0] === opts.skin && s[2] === h[0]) colors = merge(h[2], s[4]); });
        return sprite('mq-hero', h[1], function () { return HEROES[h[0]](colors); }, opts);
      }
    };
  });

  /* ================= MONSTERS ================= */
  var monsters = [];
  function monster(id, name, realm, boss, draw, shadow) {
    monsters.push({
      id: id, name: name, realm: realm, boss: boss,
      svg: function (opts) { return sprite('mq-monster' + (boss ? ' mq-boss' : ''), name, draw, opts, shadow); }
    });
  }
  function fit(k, inner) { return '<g transform="translate(' + n(100 * (1 - k)) + ' ' + n(190 * (1 - k)) + ') scale(' + k + ')">' + inner + '</g>'; }
  function foot(x, y, c) { return vol(E(x, y, 18, 10.5), c) + spec(x - 6, y - 5, 7, 3, -15, 0.5); }
  /* one leaf, pointing at angle a (degrees): each colour is drawn once, then copied */
  function leaf(x, y, len, a, c) {
    var key = 'leaf' + c;
    if (!K.seen[key]) {
      K.seen[key] = K.id + (++K.i);
      var f = lin([[0, lit(c, 0.38)], [0.5, c], [1, dim(c, 0.3, '#06304a')]], 0, 0, 0.4, 1);
      K.defs += '<g id="' + K.seen[key] + '"><path d="M0 0Q12 -13 30 0Q12 13 0 0Z" fill="' + f + '"/>' + line('M2 0Q15 -1.5 26 0', lit(c, 0.55), 1.3, 0.8) + '</g>';
    }
    return '<use href="#' + K.seen[key] + '" transform="translate(' + x + ' ' + y + ')rotate(' + a + ')scale(' + Math.round(len / 0.3) / 100 + ')"/>';
  }
  /* overlapping soft puffs that read as one fluffy cloud; puffs = [[x,y,r]...] */
  function fluff(puffs, c, shade, y1, y2, hi) {
    var base = span([[0, lit(c, 0.5)], [0.45, c], [1, shade]], 60, y1, 130, y2);
    var id = K.id + (++K.i);
    K.defs += '<path id="' + id + '" d="' + puffs.map(function (p) { return E(p[0], p[1], p[2]); }).join('') + '"/>';
    var s = '<use href="#' + id + '" fill="none" stroke="' + dim(shade, 0.3) + '" stroke-width="3" opacity="0.85"/><use href="#' + id + '" fill="' + base + '"/>';
    puffs.forEach(function (p) {
      s += soft(p[0] - p[2] * 0.22, p[1] - p[2] * 0.3, p[2] * 0.7, p[2] * 0.6, '#ffffff', hi === undefined ? 0.7 : hi);
    });
    return s;
  }

  /* ----- realm 1: sunny meadow ----- */
  monster('jellybop', 'Jellybop', 1, false, function () {
    var c = '#74d83a';
    var d = 'M100 54Q130 54 150 87Q180 128 179 158Q177 187 148 182Q132 193 112 184Q92 195 72 184Q44 191 28 176Q13 160 35 126Q61 54 100 54Z';
    return vol(d, c, { f: rad([[0, '#eaffb8'], [0.35, '#a4ee58'], [0.72, c], [0.92, '#35a838'], [1, '#2a8a3c']], 0.4, 0.34, 0.72), tint: '#063a50', rim: '#f2ffa0', edge: '#22743a',
        in: soft(112, 168, 62, 30, '#eaff7a', 0.8) + soft(100, 188, 80, 14, '#0c5a48', 0.5) +
          /* things floating inside the jelly */
          [[146, 148, 8], [158, 130, 4], [52, 158, 6], [62, 172, 3], [136, 170, 3.5]].map(function (p) { return fill(E(p[0], p[1], p[2]), '#e8ffc0', 0.45) + line(E(p[0], p[1], p[2]), '#f8ffe0', 1.2, 0.7) + fill(E(p[0] - p[2] * 0.35, p[1] - p[2] * 0.35, p[2] * 0.28), '#ffffff'); }).join('') }) +
      spec(68, 90, 9, 23, 32, 0.95) + fill(E(52, 122, 3.8, 4.6), '#ffffff', 0.9) + line('M162 140Q172 158 164 170', '#ffffff', 3, 0.55) +
      tube('M100 58Q97 40 106 28', '#3f9e36', 6) + leaf(105, 29, 40, -20, '#4fc23c') + leaf(104, 30, 24, -148, '#62cc40') +
      eyes(100, 116, 24, 16, 19, '#2f7a30') + grin(100, 143, 19, 20) + blush(100, 144, 48);
  }, [100, 186, 74, 10]);

  monster('grumbleshroom', 'Grumbleshroom', 1, false, function () {
    var stem = '#ffe4ba', cap = '#e8384a';
    var capD = 'M14 100Q18 22 100 20Q182 22 186 100Q186 117 164 116Q100 101 36 116Q14 117 14 100Z';
    var spots = [[56, 56, 17, 14, -25], [122, 45, 21, 15, 8], [166, 86, 12, 15, 38], [30, 98, 9, 10, -40], [96, 86, 11, 8, 0], [142, 74, 6, 5, 20]];
    return foot(74, 180, stem) + foot(126, 180, stem) +
      arm(tube('M64 138Q42 140 36 160', stem, 12, { tint: '#8a3a20' }) + orb(36, 162, 8, stem), 64, 138) + arm(tube('M136 138Q158 140 164 160', stem, 12, { tint: '#8a3a20' }) + orb(164, 162, 8, stem), 136, 138) +
      vol('M62 100H138Q155 181 100 181Q45 181 62 100Z', stem, { tint: '#8a3a20', in: soft(100, 108, 56, 30, '#6a2030', 0.7) + line('M66 150Q68 168 76 174M134 146Q134 166 124 176', dim(stem, 0.22, '#8a3a20'), 2.4, 0.8) }) +
      /* gills */
      fill('M36 112Q100 92 164 112Q150 128 100 126Q50 128 36 112Z', lin([[0, '#c98a70'], [1, '#f4cba8']])) +
      line('M46 112L58 123M62 108L72 124M80 105L86 125M100 104V126M120 105L114 125M138 108L128 124M154 112L142 123', '#9a5a50', 1.4, 0.65) +
      vol(capD, cap, { tint: '#4a0850', rim: '#ff9a8a', in: spots.map(function (p) { return '<g transform="rotate(' + p[4] + ' ' + p[0] + ' ' + p[1] + ')">' + edged(E(p[0], p[1], p[2], p[3]), ball('#fff0d4', '#c0506a'), '#c4405a', 1.2) + '</g>'; }).join('') + soft(150, 108, 70, 30, '#5a0838', 0.45) + soft(100, 118, 100, 12, '#5a0838', 0.5) }) +
      spec(52, 40, 22, 8, -34, 0.7) +
      eyes(100, 137, 20, 12, 13, '#8a421c') + grumpy(100, 122, 20) + line('M86 167Q100 156 114 167', '#6a1c30', 3.6) + blush(100, 158, 34);
  }, [100, 188, 58, 9]);

  monster('buzzlet', 'Buzzlet', 1, false, function () {
    var y = '#ffc81e', dk = '#3d2650';
    function wing(flip) {
      var d = 'M76 88Q6 86 8 56Q14 32 46 44Q72 54 82 82Z';
      var s = fill(d, lin([[0, '#ffffff', 0.92], [0.55, '#c4ecff', 0.7], [1, '#d9c8ff', 0.6]], 0, 0, 1, 1)) + line(d, '#6aa8d8', 1.6) +
        line('M76 86Q44 66 14 56M62 78Q46 56 34 46M54 74Q34 76 18 68', '#7ab8e0', 1.2, 0.85) + line('M14 52Q20 40 40 45', '#ffffff', 3, 0.9);
      return flip ? mirror(s) : s;
    }
    /* fuzzy outline */
    var pts = 34, d = '', i;
    for (i = 0; i <= pts; i++) {
      var a = i / pts * Math.PI * 2, b = (i - 0.5) / pts * Math.PI * 2;
      var p = n(100 + Math.cos(a) * 58) + ' ' + n(114 + Math.sin(a) * 54);
      d += i ? 'Q' + n(100 + Math.cos(b) * 65) + ' ' + n(114 + Math.sin(b) * 61) + ' ' + p : 'M' + p;
    }
    function stripe(dy) { return fill('M30 ' + (130 + dy) + 'Q100 ' + (148 + dy) + ' 170 ' + (130 + dy) + 'L170 ' + (142 + dy) + 'Q100 ' + (161 + dy) + ' 30 ' + (142 + dy) + 'Z', lin([[0, '#6a4a7a'], [0.4, dk], [1, '#1e1030']])); }
    return arm(wing(false), 72, 90) + arm(wing(true), 128, 90) +
      vol('M144 134Q168 140 184 151Q164 160 142 158Z', '#5a3a70') +
      line('M86 66Q84 36 70 30M114 66Q116 36 130 30', dk, 4.5) + orb(69, 30, 9, '#4a2c5e', { hi: 0.9 }) + orb(131, 30, 9, '#4a2c5e', { hi: 0.9 }) +
      vol(d, y, { tint: '#8a2a20', in: soft(84, 90, 44, 36, '#fff79a', 0.8) + stripe(-2) + stripe(21) + soft(138, 150, 50, 50, '#6a1040', 0.4) +
        line('M50 92l-4 6M60 80l-4 6M74 68l-3 6M140 82l4 6M148 96l4 6M58 126l-4 6M146 124l4 6', '#fff3a0', 2, 0.9) }) +
      spec(72, 76, 15, 8, -35, 0.7) +
      eyes(100, 103, 23, 15, 17, '#7a4418') + smile(100, 126, 10, 9) + blush(100, 124, 42) +
      tube('M80 166L74 179', dk, 6) + tube('M120 166L126 179', dk, 6);
  }, [100, 190, 38, 6]);

  monster('bramblet', 'Bramblet', 1, false, function () {
    var c = '#b4582e';
    function ring(r1, r2, count, off, col) {
      var s = '', i;
      for (i = 0; i < count; i++) {
        var a = (i + off) / count * Math.PI * 2;
        var cx = 100 + Math.cos(a) * r1, cy = 110 + Math.sin(a) * r1 * 0.94, tx = 100 + Math.cos(a) * r2, ty = 110 + Math.sin(a) * r2 * 0.94;
        var px = -Math.sin(a) * 13, py = Math.cos(a) * 13;
        var lightness = Math.max(0, -(Math.cos(a) + Math.sin(a)) * 0.2);
        s += edged('M' + n(cx + px) + ' ' + n(cy + py) + 'Q' + n((cx + tx) / 2 + px * 0.3) + ' ' + n((cy + ty) / 2 + py * 0.3) + ' ' + n(tx) + ' ' + n(ty) + 'Q' + n((cx + tx) / 2 - px * 0.5) + ' ' + n((cy + ty) / 2 - py * 0.5) + ' ' + n(cx - px) + ' ' + n(cy - py) + 'Z', lit(col, lightness), dim(c, 0.55), 1.2) +
          line('M' + n(cx + px * 0.2) + ' ' + n(cy + py * 0.2) + 'L' + n((cx + tx * 2) / 3) + ' ' + n((cy + ty * 2) / 3), '#ffd9a8', 1.6, 0.6) + fill(E(tx - Math.cos(a) * 4, ty - Math.sin(a) * 4, 2), '#ffe8c4', 0.9);
      }
      return s;
    }
    return foot(72, 176, '#c07a3c') + foot(128, 176, '#c07a3c') +
      ring(52, 88, 16, 0, dim(c, 0.18)) + ring(46, 72, 15, 0.5, c) +
      vol(E(100, 110, 58, 54), c, { in: line('M58 92q8 -10 18 -12M122 76q14 4 20 16M54 130q2 14 14 22M146 130q-2 14 -14 22M92 66q8 -4 16 0', lit(c, 0.4), 2.6, 0.7) }) +
      vol('M100 74Q124 70 140 90Q154 112 144 140Q132 162 100 162Q68 162 56 140Q46 112 60 90Q76 70 100 74Z', '#ffd598', { tint: '#8a3018', in: soft(100, 70, 46, 18, '#8a3a20', 0.55) }) +
      eyes(100, 108, 18, 12, 15, '#7a3c18') + orb(100, 130, 9, '#5a2c3a', { ry: 7, hi: 0.95 }) + smile(100, 141, 13, 10) + blush(100, 134, 33) +
      tube('M116 58Q122 50 122 46', '#3f8a30', 4) + leaf(121, 47, 38, -28, '#5cc446') + leaf(118, 50, 26, -88, '#4cae3c') +
      orb(120, 52, 9.5, '#f0345e', { hi: 1 }) + orb(132, 56, 7, '#d8286a', { hi: 0.9 });
  }, [100, 186, 68, 9]);

  monster('snailsworth', 'Snailsworth', 1, false, function () {
    var b = '#ffa8c4', sh = '#3da8e0';
    var spiral = 'M128 114Q141 108 143 120Q141 136 123 134Q104 130 107 110Q113 86 139 88Q166 94 167 121Q165 154 132 162Q94 162 82 132';
    return vol('M30 160Q28 132 56 130L90 160L172 164Q198 179 172 185L46 185Q28 181 30 160Z', b, { tint: '#7a1a60', in: soft(104, 186, 80, 12, '#7a1a60', 0.45) }) +
      line('M70 176Q110 180 166 175', '#ffffff', 2.6, 0.6) +
      vol(E(128, 112, 57, 58), sh, { tint: '#141870', rim: '#a8f0ff', in: line(spiral, dim(sh, 0.45, '#141870'), 7, 0.75) + line(spiral, lit(sh, 0.55), 2.4, 0.9, 'transform="translate(-2 -3)"') +
        line('M128 55Q134 68 133 86M172 80Q162 88 154 98M186 122Q174 120 166 122M164 160Q158 148 150 142M116 169Q118 160 119 160M84 80Q96 90 104 98', dim(sh, 0.3, '#141870'), 2.2, 0.7) + soft(84, 130, 26, 44, '#101858', 0.55) }) +
      spec(104, 74, 16, 9, -38, 0.85) + fill(E(92, 90, 3, 4), '#ffffff', 0.8) +
      arm(tube('M48 100L40 54', b, 8, { tint: '#7a1a60' }) + orb(40, 47, 17, b, { ry: 19, tint: '#7a1a60', hi: 0.2 }) + eye(40, 46, 13.5, 15.5, '#3a68c0'), 48, 100) +
      arm(tube('M72 100L82 56', b, 8, { tint: '#7a1a60' }) + orb(84, 49, 17, b, { ry: 19, tint: '#7a1a60', hi: 0.2 }) + eye(84, 48, 13.5, 15.5, '#3a68c0'), 72, 100) +
      vol('M24 122Q26 90 58 90Q92 92 90 126Q92 177 58 177Q26 171 24 122Z', b, { tint: '#7a1a60', in: soft(58, 180, 36, 16, '#ffe0ea', 0.8) }) +
      spec(42, 103, 11, 6, -35, 0.7) +
      grin(54, 134, 14, 15) + blush(56, 128, 24);
  }, [104, 186, 80, 9]);

  monster('old-mossbeard', 'Old Mossbeard', 1, true, function () {
    var bark = '#a8683a', lf = '#4cb840', moss = '#8fc832';
    function branchArm(dir) {
      var f = function (x) { return 100 + dir * x; };
      return arm(tube('M' + f(50) + ' 112Q' + f(82) + ' 108 ' + f(80) + ' 146', bark, 18, { tint: '#3a0c30' }) +
        tube('M' + f(80) + ' 146L' + f(92) + ' 162M' + f(80) + ' 146L' + f(76) + ' 167M' + f(80) + ' 146L' + f(62) + ' 160', bark, 6.5, { tint: '#3a0c30' }) +
        line('M' + f(62) + ' 108Q' + f(78) + ' 112 ' + f(78) + ' 134', dim(bark, 0.45), 2, 0.7) +
        leaf(f(80), 108, 24, dir > 0 ? -60 : -120, lf) + leaf(f(84), 110, 20, dir > 0 ? -5 : -175, '#63c63c') + leaf(f(76), 106, 18, -90, '#3fa83c'), f(50), 112);
    }
    var canopy = [[40, 44, 27], [70, 24, 30], [106, 18, 31], [140, 26, 29], [164, 46, 25], [58, 60, 24], [146, 62, 23], [102, 52, 32]];
    var leaves = '';
    [[16, 42, -160], [26, 22, -135], [50, 6, -110], [82, -4, -96], [124, -4, -80], [152, 8, -52], [176, 30, -28], [184, 50, 4], [168, 70, 40], [30, 66, 140], [14, 56, 170]].forEach(function (p, i) { leaves += leaf(p[0], p[1], 20, p[2], i % 2 ? '#62c83e' : '#3da440'); });
    [[62, 30, -140], [96, 12, -100], [132, 30, -50], [46, 52, 150], [150, 50, 20], [120, 56, 60], [80, 56, 110], [110, 34, -120]].forEach(function (p, i) { leaves += leaf(p[0], p[1], 17, p[2], i % 2 ? '#7ed648' : '#54bc3e'); });
    function moss2(d, strandsD) { return vol(d, moss, { tint: '#0a3a40', in: line(strandsD, dim(moss, 0.4, '#0a3a40'), 2.4, 0.7) + line(strandsD, lit(moss, 0.5), 1.8, 0.8, 'transform="translate(3 -2)"') }); }
    var trunk = 'M50 64Q100 50 150 64Q143 130 161 184Q100 197 39 184Q57 130 50 64Z';
    return fit(0.9, vol('M46 178Q30 180 22 193Q52 197 68 184L90 193L100 182L110 193L132 184Q148 197 178 193Q170 180 154 178Z', bark, { tint: '#3a0c30' }) +
      branchArm(-1) + branchArm(1) +
      vol(trunk, bark, { tint: '#3a0c30', f: lin([[0, '#c98a50'], [0.35, bark], [0.8, '#74401f'], [1, '#5a2c1c']], 0, 0.2, 1, 0.5), rim: '#d8a0e0', in:
        line('M60 70Q70 120 52 186M76 130Q74 160 80 190M124 130Q128 160 118 190M140 68Q132 120 150 186M100 160V194', dim(bark, 0.5, '#2a0820'), 3.4, 0.75) +
        line('M64 72Q74 120 57 184M80 132Q78 160 84 188M143 70Q136 120 153 182', lit(bark, 0.4), 1.6, 0.7) + edged(E(134, 150, 7, 10), '#5a2c1c', '#c98a50', 2) +
        soft(100, 60, 70, 34, '#0a2a20', 0.75) }) +
      canopy.map(function (p) { return edged(E(p[0], p[1], p[2], p[2] * 0.92), ball(lf, '#063050'), '#21662e', 1.4); }).join('') + leaves +
      [[150, 40, 6.5], [96, 20, 6], [40, 48, 5.5]].map(function (p) { return orb(p[0], p[1], p[2], '#f0345e', { hi: 1 }); }).join('') + orb(132, 14, 5, '#ffc81e', { hi: 1 }) +
      /* crown */
      vol('M76 19L71 -9L88 4L100 -16L112 4L129 -9L124 19Q100 14 76 19Z', '#ffc02e', { f: metal('#ffc02e'), rim: 0 }) + line('M78 13Q100 8 122 13', '#8a5000', 1.8, 0.7) +
      gem(100, 7, 5.5, 6.5, '#ee3a52') + orb(71, -9, 3.4, '#ffe27a') + orb(100, -16, 3.6, '#ffe27a') + orb(129, -9, 3.4, '#ffe27a') + sparkle(118, -2, 6) +
      eyes(100, 97, 23, 14.5, 16.5, '#d0621c', { white: '#fff4d0', lid: '#3a1808' }) +
      moss2('M54 80Q68 62 96 83L91 92Q84 84 78 90Q70 82 58 92Q60 84 54 80Z', 'M60 82L66 88M72 76L78 86M84 80L88 88') +
      moss2('M146 80Q132 62 104 83L109 92Q116 84 122 90Q130 82 142 92Q140 84 146 80Z', 'M140 82L134 88M128 76L122 86M116 80L112 88') +
      moss2('M58 122Q80 110 100 126Q120 110 142 122Q158 146 140 152Q142 168 128 164Q128 180 114 170Q106 192 94 174Q80 186 76 164Q60 172 62 152Q44 146 58 122Z',
        'M70 128Q66 140 70 152M84 130Q80 150 86 166M100 134Q98 156 102 172M116 130Q120 150 114 164M130 126Q136 140 130 154') +
      smile(100, 143, 14, 10, '#2a1408') +
      vol('M90 108Q100 99 110 108Q118 131 100 133Q82 131 90 108Z', '#bc7a46', { tint: '#3a0c30' }) + spec(95, 112, 4, 7, 15, 0.55) + blush(100, 115, 39) +
      leaf(152, 118, 16, 20, '#62c83e') + sparkle(30, 100, 6, '#eaff9a') + sparkle(176, 92, 5, '#eaff9a'));
  }, [100, 190, 80, 10]);

  /* ----- realm 2: crystal caverns ----- */
  monster('glimwing', 'Glimwing Bat', 2, false, function () {
    var b = '#8460e0', w = '#d665cc';
    function wing(flip) {
      var d = 'M72 92Q42 38 3 50Q18 71 7 108Q27 96 34 123Q50 110 73 133Z';
      var s = vol(d, w, { f: rad([[0, '#ffc0ee'], [0.5, w], [1, '#7a35a8']], 0.6, 0.55, 0.75), rim: '#9ff6ff', in: soft(70, 112, 30, 40, '#3a1070', 0.7) }) +
        tube('M72 94Q42 40 6 50', b, 5.5) + line('M44 58Q26 72 9 105M46 60Q36 88 34 120M48 60Q56 96 72 130', dim(b, 0.1), 2.6) +
        orb(46, 57, 5, b) + fill('M45 52L42 40L51 50Z', '#fff0d8');
      return flip ? mirror(s) : s;
    }
    function ears() {
      return [0, 1].map(function (k) {
        var s = vol('M62 76Q48 46 51 17Q76 30 94 56Z', b) + fill('M64 64Q57 48 58 33Q72 42 82 55Z', lin([[0, '#c23a98'], [1, '#ffb0e4']]));
        return k ? mirror(s) : s;
      }).join('');
    }
    return arm(wing(false), 72, 108) + arm(wing(true), 128, 108) + ears() +
      tube('M86 156V171M82 171H90', '#4a2a80', 5) + tube('M114 156V171M110 171H118', '#4a2a80', 5) +
      vol('M100 52Q150 54 150 106Q150 142 128 155L122 148L114 161L100 154L86 161L78 148L72 155Q50 142 50 106Q50 54 100 52Z', b, { rim: '#9ff6ff', in:
        soft(100, 156, 34, 30, '#d8c0ff', 0.75) + line('M62 98l-5 8M66 84l-5 7M136 84l5 7M140 100l5 8M86 140l4 7l4 -7M106 140l4 7l4 -7', lit(b, 0.45), 2.2, 0.85) }) +
      spec(75, 70, 13, 7, -36, 0.65) +
      soft(100, 58, 22, 22, '#6ff8e8', 0.8) + gem(100, 62, 10, 12, '#35d8c8') +
      eyes(100, 101, 21, 15, 18, '#d8338a') + grin(100, 127, 15, 15) +
      edged('M89 128L93.5 138L98 129.5Z', '#ffffff', '#9a70b0', 1) + edged('M102 129.5L106.5 138L111 128Z', '#ffffff', '#9a70b0', 1) + blush(100, 124, 36);
  }, [100, 190, 36, 6]);

  /* a chunk of rock drawn as flat facets */
  function facet(d, c, t) { return edged(d, t > 0 ? lit(c, t) : dim(c, -t), dim(c, 0.38), 0.8); }
  function speck(list, c) { return list.map(function (p, i) { return fill(E(p[0], p[1], 1.6 + i % 3 * 0.6), i % 2 ? dim(c, 0.4) : lit(c, 0.55), 0.85); }).join(''); }
  /* a six-sided crystal point standing at (x,y), leaning tilt */
  function shard(x, y, w, h, c, tilt) {
    var t = [x + tilt, y - h], a = [x - w + tilt * 0.72, y - h * 0.72], b = [x + w + tilt * 0.72, y - h * 0.72], m = [x - w * 0.15 + tilt * 0.66, y - h * 0.64];
    function p(list) { return 'M' + list.map(function (q) { return n(q[0]) + ' ' + n(q[1]); }).join('L') + 'Z'; }
    var bl = [x - w, y], br = [x + w, y], bm = [x - w * 0.15, y + w * 0.3];
    return fill(p([a, m, bm, bl]), lin([[0, lit(c, 0.55)], [1, c]])) + fill(p([m, b, br, bm]), lin([[0, c], [1, dim(c, 0.45)]])) +
      fill(p([a, t, m]), lit(c, 0.75)) + fill(p([t, b, m]), lit(c, 0.25)) + line(p([a, t, b, br, bm, bl]), dim(c, 0.45), 1.3, 0.85) +
      line('M' + n(m[0]) + ' ' + n(m[1]) + 'L' + n(bm[0]) + ' ' + n(bm[1]), '#ffffff', 1.2, 0.8);
  }

  monster('pebblepup', 'Pebblepup', 2, false, function () {
    var s = '#9a96bc';
    var body = 'M48 82L80 67L126 68L156 86L167 132L150 171L100 181L50 171L33 130Z';
    function paw(flip) {
      var o = facet('M40 118L12 130L12 156L32 165L47 148Z', s, -0.05) + facet('M40 118L12 130L26 140L46 130Z', s, 0.45) + facet('M12 130L26 140L32 165L12 156Z', s, 0.12) + facet('M26 140L46 130L47 148L32 165Z', s, -0.24);
      return flip ? mirror(o) : o;
    }
    return foot(70, 178, s) + foot(130, 178, s) +
      soft(100, 66, 70, 48, '#c58cff', 0.45) + shard(72, 90, 15, 60, '#e868c0', -12) + shard(130, 90, 17, 66, '#3fd8cc', 10) + shard(100, 84, 14, 64, '#a074ec', 2) +
      vol(body, s, { rim: '#b8fff0', in:
        facet('M48 82L80 67L92 92L60 104Z', s, 0.42) + facet('M80 67L126 68L112 90L92 92Z', s, 0.26) + facet('M126 68L156 86L140 104L112 90Z', s, 0.02) +
        facet('M48 82L60 104L46 132L33 130Z', s, 0.2) + facet('M156 86L167 132L148 134L140 104Z', s, -0.22) + facet('M33 130L46 132L62 162L50 171Z', s, -0.06) +
        facet('M167 132L150 171L134 162L148 134Z', s, -0.34) + facet('M50 171L62 162L100 168L100 181Z', s, -0.16) + facet('M100 168L134 162L150 171L100 181Z', s, -0.3) +
        soft(88, 108, 62, 52, lit(s, 0.45), 0.6) + speck([[58, 92], [70, 80], [146, 100], [152, 124], [54, 150], [140, 156], [116, 76], [76, 164]], s) +
        line('M146 108L133 116L141 129L134 136M52 147L67 151L72 160', dim(s, 0.5), 2.2, 0.8) + line('M147.5 110L135 117L142.5 129', '#ffffff', 1.2, 0.6) }) +
      arm(paw(false), 42, 124) + arm(paw(true), 158, 124) +
      eyes(100, 114, 23, 14, 16, '#1f98a8') + grin(100, 138, 17, 18) + edged(R(92, 139, 9, 8.5, 2.5), '#ffffff', '#8a86b0', 1) + blush(100, 138, 44) +
      sparkle(84, 34, 7, '#ffd0f0') + sparkle(146, 40, 8, '#b8fff4');
  }, [100, 188, 68, 9]);

  monster('wispling', 'Wispling', 2, false, function () {
    var c = '#55dcd8';
    var d = 'M100 14Q108 36 130 46Q161 64 159 108Q159 136 148 173Q134 156 122 171Q112 185 100 167Q86 185 74 167Q64 154 50 175Q41 138 41 108Q39 62 74 46Q96 36 100 14Z';
    function hand2(x) { return soft(x, 120, 26, 22, '#6ff8f0', 0.6) + vol(E(x, 120, 16, 13), c, { f: rad([[0, '#ffffff'], [0.5, '#a0fff2'], [1, '#2ea8c0']], 0.4, 0.34, 0.68), edge: '#1f7a98' }); }
    return soft(100, 104, 98, 100, '#54f0e4', 0.55) +
      arm(hand2(34), 52, 112) + arm(hand2(166), 148, 112) +
      vol(d, c, { f: rad([[0, '#ffffff'], [0.32, '#c4fff4'], [0.68, c], [0.9, '#2f9cc4'], [1, '#2a6ab0']], 0.46, 0.4, 0.66), rim: '#e8ffff', edge: '#22789c', in:
        soft(100, 172, 70, 36, '#5a48c8', 0.55) + line('M58 120Q56 148 62 160M142 118Q146 140 142 158M112 40Q134 54 144 74', '#ffffff', 3, 0.5) }) +
      spec(68, 76, 10, 20, 28, 0.85) + fill(E(60, 104, 3, 4), '#ffffff', 0.9) +
      eyes(100, 96, 22, 15, 20, '#6448d8', { lid: '#14486a' }) +
      edged(E(100, 130, 10, 12), lin([[0, '#0c2c4a'], [1, '#2a7a90']]), '#135070', 1.8) + fill(E(100, 137, 5.5, 3.5), '#ff8aa8', 0.9) + blush(100, 118, 40) +
      sparkle(24, 62, 12) + sparkle(178, 56, 9, '#ff9ee0') + sparkle(172, 162, 10) + fill(E(30, 160, 3), '#d8fffa') + fill(E(160, 24, 2.5), '#d8fffa') + fill(E(52, 30, 2), '#d8fffa');
  }, [100, 191, 40, 6]);

  monster('dusty-mole', 'Dusty Mole', 2, false, function () {
    var f = '#8e5c7e', nose2 = '#ff8aa4', helm = '#ffbe1e';
    var pick = tube('M158 150L170 88', '#a86c3c', 8) + vol('M130 91Q170 57 197 102Q170 82 132 101Z', '#b9c3e4', { f: metal('#b9c3e4'), rim: '#ffffff' }) + orb(168, 80, 6, '#8d96bc');
    function paw(x, y) {
      return orb(x, y, 17, nose2, { ry: 14, tint: '#7a1040', hi: 0.6 }) + [-9, 0, 9].map(function (dx) { return edged('M' + (x + dx - 3.5) + ' ' + (y + 9) + 'Q' + (x + dx) + ' ' + (y + 22) + ' ' + (x + dx + 3.5) + ' ' + (y + 9) + 'Z', '#fff0e4', '#b06a78', 1); }).join('');
    }
    var body = 'M100 48Q159 50 161 130Q167 185 100 183Q33 185 39 130Q41 50 100 48Z';
    return foot(70, 180, nose2) + foot(130, 180, nose2) +
      vol(body, f, { tint: '#220a48', rim: '#c8a8ff', in: soft(100, 160, 44, 34, '#f4d4d0', 0.95) + soft(100, 130, 42, 28, lit(f, 0.45), 0.6) + soft(100, 80, 62, 20, '#200830', 0.6) +
        line('M48 112l-5 8M52 98l-4 7M152 112l5 8M148 98l4 7M54 150l-3 8M146 150l3 8M90 168l3 6M108 168l-3 6', lit(f, 0.45), 2, 0.8) }) +
      vol('M47 83Q45 29 100 29Q155 29 153 83Z', helm, { tint: '#8a2a00', in: line('M76 34Q64 52 63 80M124 34Q136 52 137 80', dim(helm, 0.28, '#8a2a00'), 3, 0.8) }) +
      spec(70, 48, 14, 9, -40, 0.85) + vol(R(39, 73, 122, 14, 7), helm, { tint: '#8a2a00', in: line('M44 76H156', '#fff0a0', 2, 0.8) }) +
      fill('M86 50L20 -6L4 46Z', lin([[0, '#fff6a8', 0], [1, '#fff6a8', 0.6]], 0, 0, 1, 0.6)) +
      edged(E(100, 53, 19, 18), metal('#c3cbe8'), '#5a628c', 1.6) + soft(100, 53, 30, 30, '#fff6a0', 0.85) + edged(E(100, 53, 13, 12), rad([[0, '#ffffff'], [0.55, '#fff9b0'], [1, '#ffd23a']]), '#c89010', 1) +
      eyes(100, 106, 22, 11, 12, '#4a3490') +
      orb(100, 128, 19, nose2, { ry: 14, tint: '#7a1040', hi: 1 }) + fill(E(94, 132, 3, 2.4), '#9a2a50') + fill(E(106, 132, 3, 2.4), '#9a2a50') +
      smile(100, 148, 14, 9) + edged(R(93, 152, 14, 11, 3), '#ffffff', '#8a7090', 1) + line('M100 153V162', '#8a7090', 1.2) + blush(100, 132, 40) +
      line('M72 130L46 123M72 137L48 142M128 130L154 123M128 137L152 142', '#f4dcf0', 1.4, 0.85) +
      arm(paw(44, 147), 56, 130) +
      arm(g('mq-weapon', pick, 160, 148) + paw(158, 149), 146, 130);
  }, [100, 188, 66, 9]);

  monster('shellspark', 'Shellspark', 2, false, function () {
    var skin = '#6fd48c', shell = '#6a50bc';
    var shellD = 'M59 165Q54 75 122 75Q190 77 189 165Z';
    function leg(x, y, w, h) { return vol(E(x, y, w, h), skin, { tint: '#06384a' }) + [-8, 0, 8].map(function (dx) { return fill(E(x + dx, y + h - 3.5, 2.8, 2.6), '#f4ffe0'); }).join(''); }
    function plate(d, t) { return edged(d, t > 0 ? lit(shell, t) : dim(shell, -t), dim(shell, 0.55), 2.4) + line(d, lit(shell, 0.55), 1, 0.6, 'transform="translate(1.6 1.8)"'); }
    return leg(58, 176, 20, 12) + leg(160, 176, 20, 12) +
      vol('M176 150Q192 156 198 165Q188 170 174 171Z', skin, { tint: '#06384a' }) +
      soft(124, 62, 80, 52, '#8ff5ff', 0.42) + shard(94, 100, 13, 60, '#e868c0', -12) + shard(152, 100, 14, 58, '#a074ec', 14) + shard(122, 92, 17, 80, '#3fd8cc', 2) +
      vol(shellD, shell, { tint: '#160850', rim: '#b0a0ff', in:
        plate('M103 100L131 95L148 116L133 140L101 137L90 117Z', 0.14) + plate('M131 95L150 76L182 96L180 112L148 116Z', -0.08) + plate('M148 116L180 112L194 140L164 150L133 140Z', -0.22) +
        plate('M101 137L133 140L144 170L96 170Z', -0.12) + plate('M133 140L164 150L172 170L144 170Z', -0.3) + plate('M103 100L96 76L150 76L131 95Z', 0.22) + plate('M90 117L58 112L62 88L96 76L103 100Z', 0.2) +
        soft(104, 92, 52, 36, '#c8b8ff', 0.5) + soft(180, 160, 56, 52, '#140640', 0.6) }) +
      spec(84, 92, 13, 6, -42, 0.75) +
      vol(R(57, 155, 134, 19, 9.5), '#c490f8', { in: line('M66 160H180', '#f4e4ff', 2.2, 0.8) }) + [80, 108, 136, 164].map(function (x) { return fill(E(x, 165, 3.4), '#8a58d0') + fill(E(x - 1, 164, 1.3), '#f4e4ff'); }).join('') +
      leg(90, 178, 18, 11) +
      vol(E(54, 122, 45, 43), skin, { tint: '#06384a', in: soft(78, 152, 40, 30, '#0a5060', 0.4) + [[78, 92, 5], [88, 104, 3.4], [66, 86, 2.8]].map(function (p) { return fill(E(p[0], p[1], p[2]), dim(skin, 0.24, '#06384a'), 0.75); }).join('') }) +
      spec(34, 96, 13, 8, -40, 0.75) +
      eyes(52, 112, 19, 13, 16, '#3a68c0', { lx: -2 }) + smile(48, 139, 14, 10) + blush(52, 137, 31) + sparkle(160, 34, 8, '#d8fffa');
  }, [108, 188, 82, 9]);

  monster('geodra', 'Geodra the Crystal Dragon', 2, true, function () {
    var d = '#9256e4', belly = '#6ff0e4', w = '#e45cc0';
    var wings = twin((function () {
      var p = 'M66 98Q36 11 -3 21Q14 40 1 73Q20 65 18 101Q36 89 40 125Q54 110 73 133Z';
      var s = vol(p, w, { f: rad([[0, '#ffbce8'], [0.45, w], [1, '#6a2490']], 0.62, 0.55, 0.78), rim: '#a0f8ff', in: soft(68, 112, 36, 48, '#300c70', 0.75) }) +
        tube('M68 100Q40 16 0 22', d, 7, { tint: '#1a0650' }) + line('M36 36Q22 50 4 70M38 40Q26 66 19 97M42 42Q44 80 41 120', dim(d, 0.05), 3) + line('M36 38Q22 52 6 68M38 42Q28 66 21 94', '#ffb8ea', 1, 0.7) +
        orb(37, 35, 6.5, d) + edged('M33 30Q30 16 40 12Q38 22 43 31Z', '#fff0d0', '#a87a60', 1) + shard(1, 25, 4.5, 16, '#ffd23a', -6);
      return s;
    })());
    function scales(path) { return line(path, dim(d, 0.34), 2, 0.75) + line(path, lit(d, 0.45), 1.3, 0.6, 'transform="translate(0 2.2)"'); }
    function claws(x) { return [-11, 0, 11].map(function (dx) { return edged('M' + (x + dx - 4) + ' 185Q' + (x + dx - 1) + ' 197 ' + (x + dx + 4) + ' 186Z', '#fff2d8', '#a87a60', 1); }).join(''); }
    function horn(flip) {
      var s = vol('M60 49Q24 37 26 -1Q48 22 82 27Z', '#5fe4da', { f: lin([[0, '#ffffff'], [0.5, '#8ff5ea'], [1, '#2a9a98']], 0, 0, 1, 1), in: line('M34 22L44 17M40 34L54 26M52 43L66 31', '#1f7a86', 2, 0.7) });
      return flip ? mirror(s) : s;
    }
    var head = 'M100 19Q153 19 155 66Q177 84 163 105Q146 125 100 125Q54 125 37 105Q23 84 45 66Q47 19 100 19Z';
    return fit(0.93, soft(100, 96, 112, 100, '#b060ff', 0.34) + arm(wings[0], 70, 118) + arm(wings[1], 130, 118) +
      vol('M138 160Q182 198 191 148L176 151Q170 172 149 141Z', d, { tint: '#1a0650', in: scales('M156 168q8 6 16 0M172 168q8 -2 10 -10') }) + shard(186, 150, 11, 36, '#3fd8cc', 4) +
      vol('M58 118Q100 93 142 118Q167 187 100 187Q33 187 58 118Z', d, { tint: '#1a0650', rim: '#80f0ff', in: soft(100, 118, 62, 30, '#1c0650', 0.8) + scales('M52 144q7 8 14 0M56 160q7 8 14 0M134 144q7 8 14 0M130 160q7 8 14 0') }) +
      vol('M74 130Q100 115 126 130Q135 181 100 181Q65 181 74 130Z', belly, { tint: '#123a80', in: line('M68 142Q100 152 132 142M68 156Q100 167 132 156M72 169Q100 179 128 169', '#1f8a98', 2.6, 0.8) + line('M68 145Q100 155 132 145M68 159Q100 170 132 159', '#e8fffc', 1.6, 0.8) + soft(100, 122, 40, 18, '#1c0650', 0.55) }) +
      vol(E(58, 182, 23, 12.5), d, { tint: '#1a0650' }) + claws(58) + vol(E(142, 182, 23, 12.5), d, { tint: '#1a0650' }) + claws(142) +
      arm(tube('M66 134Q48 146 52 160', d, 14, { tint: '#1a0650' }) + orb(54, 163, 12, d), 66, 134) +
      arm(tube('M134 134Q152 146 148 160', d, 14, { tint: '#1a0650' }) + orb(146, 163, 12, d), 134, 134) +
      horn(false) + horn(true) +
      vol(head, d, { tint: '#1a0650', rim: '#90f4ff', in: soft(78, 40, 36, 24, '#e0b8ff', 0.55) + scales('M48 92q6 6 12 0M52 80q6 6 12 0M140 92q6 6 12 0M136 80q6 6 12 0M78 34q5 5 10 0M112 34q5 5 10 0') }) +
      spec(66, 37, 15, 7, -34, 0.6) +
      soft(100, 26, 30, 30, '#ff8ae0', 0.9) + gem(100, 27, 13, 19, '#f058c0') +
      eyes(100, 67, 24, 15, 17, '#f0a800', { white: '#fff6c8', lid: '#2a0850' }) + grumpy(100, 49, 24, '#3a1270') +
      vol(E(100, 103, 37, 18), lit(d, 0.14), { tint: '#1a0650', in: soft(100, 118, 44, 10, '#1c0650', 0.5) }) +
      fill(E(87, 96, 4.5, 3.4), '#2a0a58') + fill(E(113, 96, 4.5, 3.4), '#2a0a58') + soft(87, 90, 8, 5, '#ffffff', 0.5) +
      smile(100, 107, 24, 12, '#2a0850') +
      edged('M82 110L87 121L93 113Z', '#ffffff', '#8a70b0', 1) + edged('M118 110L113 121L107 113Z', '#ffffff', '#8a70b0', 1) + blush(100, 96, 44) +
      sparkle(24, 150, 11) + sparkle(182, 98, 9, '#8ff5ea') + sparkle(150, 14, 7, '#ffd0f0'));
  }, [100, 191, 76, 9]);

  /* ----- realm 3: sky citadel ----- */
  monster('puffle', 'Puffle', 3, false, function () {
    var c = '#e8eeff', sh = '#a3b4ee';
    var crown = 'M76 50L71 21L88 34L100 13L112 34L129 21L124 50Q100 43 76 50Z';
    function mitt(x) { return fluff([[x, 148, 14]], c, sh, 134, 164); }
    return fluff([[46, 146, 29], [46, 112, 28], [72, 88, 30], [108, 76, 36], [142, 92, 30], [162, 126, 28], [150, 152, 30], [116, 160, 34], [78, 160, 30], [102, 122, 52]], c, sh, 50, 196) +
      soft(100, 190, 66, 22, '#7a80d0', 0.45) +
      arm(mitt(24), 38, 140) + arm(mitt(176), 162, 140) +
      eyes(100, 112, 24, 15, 18, '#2f7ae0', { lid: '#2a2c6a' }) + grin(100, 140, 14, 15) + blush(100, 136, 44) +
      vol(crown, '#ffc02e', { f: metal('#ffc02e'), rim: 0 }) + line('M78 45Q100 39 122 45', '#8a5000', 1.6, 0.7) + gem(100, 37, 5, 6, '#3f8df0') + orb(71, 21, 3.4, '#ffe27a') + orb(100, 13, 3.6, '#ffe27a') + orb(129, 21, 3.4, '#ffe27a') +
      sparkle(160, 50, 9, '#fff6b0') + sparkle(34, 66, 7);
  }, [100, 191, 62, 7]);

  monster('drizzlegrump', 'Drizzlegrump', 3, false, function () {
    var c = '#8290c6', sh = '#46508c';
    function drop(x, y, h) {
      return edged('M' + x + ' ' + y + 'Q' + (x + 13) + ' ' + (y + h) + ' ' + x + ' ' + (y + h + 4) + 'Q' + (x - 13) + ' ' + (y + h) + ' ' + x + ' ' + y + 'Z', lin([[0, '#d0f4ff'], [0.5, '#5fc4ff'], [1, '#2a6ad8']]), '#2a5cb0', 1.2) + fill(E(x - 3, y + h - 2, 2, 3.2), '#ffffff');
    }
    return drop(58, 162, 15) + drop(100, 172, 17) + drop(144, 160, 15) +
      fluff([[40, 118, 30], [60, 86, 30], [92, 70, 34], [132, 74, 31], [162, 108, 29], [146, 134, 27], [112, 138, 30], [74, 136, 30], [102, 108, 48]], c, sh, 46, 172, 0.42) +
      soft(100, 160, 80, 22, '#1c1c50', 0.55) +
      eyes(100, 103, 24, 14, 15, '#e0a010', { white: '#fff6c8', lid: '#1c1440' }) + grumpy(100, 86, 24, '#241c50') + line('M84 138Q100 124 116 138', '#241c50', 3.8) + blush(100, 126, 46) +
      arm(soft(174, 148, 30, 40, '#ffe23a', 0.65) + edged('M168 110L192 112L178 133L193 134L163 171L171 142L157 141Z', lin([[0, '#fffbc0'], [0.5, '#ffd81e'], [1, '#ff9a10']]), '#c87000', 1.6) + line('M170 114L161 136', '#ffffff', 2.4, 0.9), 170, 116) +
      sparkle(30, 60, 7, '#cfe0ff');
  }, [100, 193, 46, 5]);

  monster('cogwhirl', 'Cogwhirl Owl', 3, false, function () {
    var brass = '#e8a428', blue = '#3c86ea', tint = '#6a1c10';
    function cog(x, y, r, teeth) {
      var d = '', i;
      for (i = 0; i < teeth * 4; i++) { var a = i / (teeth * 4) * Math.PI * 2, rr = (i % 4 < 2) ? r : r - 4.5; d += (i ? 'L' : 'M') + n(x + Math.cos(a) * rr) + ' ' + n(y + Math.sin(a) * rr); }
      return edged(d + 'Z', metal('#c3cbe8'), '#565e8c', 1.3);
    }
    function wing(flip) {
      var s = vol('M46 96Q8 104 14 144L24 138Q20 154 30 166L38 154Q42 164 50 164Q56 146 54 128Z', blue, { in: line('M24 126Q34 136 48 132M22 142Q34 152 50 146', lit(blue, 0.55), 2.4, 0.9) + line('M24 130Q34 140 48 136', dim(blue, 0.45), 2, 0.8) }) +
        orb(36, 110, 7.5, '#ffc83a', { hi: 1 }) + fill(E(36, 110, 2.6), '#8a4a00');
      return flip ? mirror(s) : s;
    }
    var body = 'M100 40Q165 42 163 112Q163 181 100 181Q37 181 37 112Q35 42 100 40Z';
    var feathers = '';
    [[84, 140], [100, 140], [116, 140], [76, 154], [92, 154], [108, 154], [124, 154], [84, 168], [100, 168], [116, 168]].forEach(function (p) { feathers += 'M' + (p[0] - 8) + ' ' + p[1] + 'q8 11 16 0'; });
    return tube('M100 46V22', '#a8b0d0', 7) + cog(100, 17, 15, 8) + orb(100, 17, 5.5, '#ffc83a') +
      tube('M80 176V188M72 189H90', '#c4761a', 5.5) + tube('M120 176V188M110 189H128', '#c4761a', 5.5) +
      vol('M53 61L41 24L84 43Z', brass, { tint: tint }) + vol('M147 61L159 24L116 43Z', brass, { tint: tint }) +
      vol(body, brass, { f: rad([[0, '#fff2a8'], [0.35, '#ffcc48'], [0.66, brass], [0.9, '#a86410'], [1, '#7a3c10']], 0.36, 0.3, 0.76), tint: tint, rim: '#ffe8b0', in: line('M42 130Q100 148 158 130', '#8a4a08', 2, 0.65) + line('M42 133Q100 151 158 133', '#fff0a0', 1.4, 0.7) }) +
      spec(64, 62, 13, 8, -40, 0.85) +
      [[48, 116], [152, 116], [58, 152], [142, 152], [100, 48]].map(function (p) { return orb(p[0], p[1], 3.2, '#ffd870', { hi: 1 }); }).join('') +
      vol(E(100, 154, 34, 25), '#ffecb8', { tint: tint, in: line(feathers, '#c48420', 2.2, 0.85) }) +
      arm(wing(false), 46, 104) + arm(wing(true), 154, 104) +
      [74, 126].map(function (x) { return cog(x, 90, 33, 12) + edged(E(x, 90, 26), metal(brass), '#7a4408', 1.4); }).join('') +
      eyes(100, 90, 26, 18, 19, '#e0701a') +
      edged('M89 108Q100 103 111 108Q106 122 100 129Q94 122 89 108Z', ball('#ff8a22', '#8a1c00'), '#a84400', 1.4) + spec(96, 110, 4, 3, -20, 0.8) +
      sparkle(160, 40, 8, '#fff6b0');
  }, [100, 190, 52, 7]);

  monster('kitewing', 'Zippy Kite', 3, false, function () {
    var red = '#f4485a', gold = '#ffc22a', blue = '#3584ea';
    function bow(x, y, c) {
      var s = vol('M' + x + ' ' + y + 'Q' + (x - 17) + ' ' + (y - 13) + ' ' + (x - 16) + ' ' + y + 'Q' + (x - 17) + ' ' + (y + 13) + ' ' + x + ' ' + y + 'Z', c) +
        vol('M' + x + ' ' + y + 'Q' + (x + 17) + ' ' + (y - 13) + ' ' + (x + 16) + ' ' + y + 'Q' + (x + 17) + ' ' + (y + 13) + ' ' + x + ' ' + y + 'Z', c);
      return s + orb(x, y, 4.5, lit(c, 0.2));
    }
    function panel(d, c) { return fill(d, rad([[0, lit(c, 0.42)], [0.55, c], [1, dim(c, 0.26)]], 0.4, 0.35, 0.75)); }
    var q = 'M100 16Q132 46 166 86Q132 122 100 158Q68 122 34 86Q68 46 100 16Z';
    return line('M100 156Q70 170 92 180Q120 190 96 198', '#6a5890', 2.6) + bow(90, 174, '#ff7fac') + bow(118, 192, '#ffc22a') +
      arm(tube('M48 90Q22 94 18 116', gold, 7) + orb(18, 121, 9.5, '#fff4e4', { hi: 0.9 }), 46, 90) +
      arm(tube('M152 90Q178 84 182 62', gold, 7) + orb(182, 57, 9.5, '#fff4e4', { hi: 0.9 }), 154, 90) +
      vol(q, red, { in: panel('M100 16V86H34Q68 46 100 16Z', red) + panel('M100 16Q132 46 166 86H100Z', gold) + panel('M100 86V158Q68 122 34 86Z', gold) + panel('M100 86H166Q132 122 100 158Z', blue) +
        line('M100 16V158M34 86Q100 72 166 86', '#8a4a20', 3.4) + line('M99 17V157M36 84.5Q100 71 164 84.5', '#f0c080', 1.2, 0.8) +
        line('M100 24L158 86L100 148L42 86Z', '#ffffff', 1.4, 0.65, 'stroke-dasharray="4 5"') + soft(134, 126, 52, 46, '#38105a', 0.38) }) +
      spec(70, 52, 7, 19, 45, 0.65) +
      eyes(100, 77, 20, 15, 18, '#3a68c0') + grin(100, 103, 16, 17) + blush(100, 101, 36) +
      orb(100, 17, 5, '#ffc83a') + line('M158 40Q172 44 180 40M22 58Q34 56 40 60', '#ffffff', 3, 0.8);
  }, [100, 194, 30, 5]);

  /* a bird wing built from separate feathers; left side, mirrored for the right */
  function featherWing(c, flip) {
    var s = '';
    [[8, 58, 66, 108], [10, 80, 66, 114], [17, 100, 67, 120], [31, 117, 68, 128], [46, 128, 70, 134]].forEach(function (f) {
      var dx = f[2] - f[0], dy = f[3] - f[1];
      var d = 'M' + f[2] + ' ' + (f[3] - 12) + 'Q' + n(f[0] + dx * 0.25) + ' ' + n(f[1] + dy * 0.05 - 9) + ' ' + f[0] + ' ' + f[1] + 'Q' + n(f[0] + dx * 0.15) + ' ' + n(f[1] + 22) + ' ' + f[2] + ' ' + (f[3] + 7) + 'Z';
      s += edged(d, lin([[0, lit(c, 0.55)], [0.45, c], [1, dim(c, 0.35)]], 0, 0, 0.5, 1), dim(c, 0.5), 1.3) + line('M' + f[2] + ' ' + (f[3] - 3) + 'Q' + n(f[0] + dx * 0.4) + ' ' + n(f[1] + dy * 0.35) + ' ' + (f[0] + 4) + ' ' + (f[1] + 3), lit(c, 0.6), 1.2, 0.8);
    });
    s += vol('M70 104Q46 66 14 58Q30 56 52 66Q68 80 78 106Z', lit(c, 0.2));
    return flip ? mirror(s) : s;
  }
  monster('goldie-gryphlet', 'Goldie Gryphlet', 3, false, function () {
    var fur = '#f8b822', hd = '#fff2de', w = '#3c86ea', tint = '#8a2a10';
    var headD = 'M100 34Q116 13 133 23Q122 30 127 40Q155 55 153 88Q167 101 148 108Q146 131 124 118Q112 139 100 122Q88 139 76 118Q54 131 52 108Q33 101 47 88Q45 36 100 34Z';
    function paw(x) { return vol(E(x, 180, 19, 11.5), fur, { tint: tint }) + line('M' + (x - 6) + ' 183v6M' + (x + 6) + ' 183v6', dim(fur, 0.45, tint), 2, 0.8); }
    return arm(featherWing(w, false), 68, 124) + arm(featherWing(w, true), 132, 124) +
      tube('M138 164Q184 176 178 134', fur, 8, { tint: tint }) + vol('M178 112Q196 122 190 140L184 136L178 145L172 136L166 140Q162 124 178 112Z', hd, { tint: '#8a6ab0' }) +
      vol(E(100, 148, 45, 37), fur, { tint: tint, in: soft(100, 148, 28, 30, '#ffee9a', 0.95) + soft(100, 112, 56, 28, '#8a2a10', 0.6) + line('M62 148q4 8 12 10M138 148q-4 8 -12 10', dim(fur, 0.3, tint), 2.2, 0.8) }) +
      paw(74) + paw(126) +
      vol(headD, hd, { tint: '#8a6ab0', rim: '#ffd890', in: soft(100, 122, 56, 22, '#9a80c0', 0.45) + line('M60 96q2 10 10 16M140 96q-2 10 -10 16M88 112q4 8 12 10q8 -2 12 -10M74 46q10 -8 22 -8', '#c4a8cc', 1.8, 0.85) }) +
      spec(72, 52, 12, 8, -35, 0.6) +
      eyes(100, 74, 23, 14, 17, '#2f7ae0') +
      edged('M84 94Q100 83 116 94Q114 109 100 121Q86 109 84 94Z', ball('#ff9a1e', '#8a1c00'), '#b05000', 1.5) + line('M87 100Q100 106 113 100', '#8a3400', 2) + spec(93, 92, 5.5, 3.4, -20, 0.85) +
      fill(E(94, 92, 1.6, 2.4), '#8a3400') + fill(E(106, 92, 1.6, 2.4), '#8a3400') + blush(100, 96, 37) +
      sparkle(176, 46, 8, '#fff6b0') + sparkle(30, 156, 6, '#fff6b0');
  }, [100, 189, 60, 8]);

  monster('thunder-titan', 'Thunder Titan', 3, true, function () {
    var c = '#d8e2ff', sh = '#8498dc', gold = '#ffbc28', armor = '#3478e0';
    var boltD = 'M177 20L200 21L185 68L202 69L167 141L174 92L159 91Z';
    var bolt = soft(180, 76, 40, 80, '#ffe23a', 0.55) + edged(boltD, lin([[0, '#ffffff'], [0.3, '#fff27a'], [0.7, '#ffcc10'], [1, '#ff8a00']]), '#c86c00', 1.8) + line('M181 26L167 86', '#ffffff', 3, 0.9) + sparkle(196, 26, 8) + sparkle(162, 122, 6, '#fff6a0');
    function pauldron(x, flip) {
      var s = vol(E(46, 98, 28, 23.5), gold, { tint: '#7a1c00', f: ball(gold, '#7a1c00'), in: line('M22 106Q46 118 70 106', '#8a4400', 2.4, 0.8) + line('M22 103Q46 115 70 103', '#fff0a0', 1.4, 0.8) }) + spec(36, 85, 11, 7, -30, 0.95) + gem(46, 100, 6, 7, '#3fd0f0');
      return flip ? mirror(s) : s;
    }
    var armorD = 'M48 90Q100 71 152 90L141 163Q100 180 59 163Z';
    return fit(0.92, soft(100, 92, 112, 108, '#fff0a0', 0.34) +
      fluff([[46, 176, 15], [66, 170, 20], [82, 178, 13]], c, sh, 150, 194) + fluff([[154, 176, 15], [134, 170, 20], [118, 178, 13]], c, sh, 150, 194) +
      vol(armorD, armor, { tint: '#10104a', f: lin([[0, '#9fd0ff'], [0.3, '#4c92f0'], [0.6, armor], [0.85, '#1c3f98'], [1, '#2a58b8']], 0, 0, 1, 0.75), rim: '#b8e0ff', in:
        line('M62 92Q70 130 62 164M138 92Q130 130 138 164', '#ffc22a', 3.4) + soft(100, 92, 56, 22, '#0c1448', 0.75) + fill(R(54, 146, 92, 14, 3), metal(gold)) +
        soft(100, 134, 28, 34, '#fff27a', 0.6) + edged('M107 104L85 139H100L91 165L120 127H105Z', lin([[0, '#fffbc0'], [1, '#ffb400']]), '#a86400', 1.4) }) +
      spec(70, 104, 6, 17, 18, 0.7) +
      arm(tube('M50 108Q26 116 24 144', '#a8bcf0', 22) + fluff([[18, 152, 16], [36, 162, 18], [24, 168, 14], [32, 146, 15]], c, sh, 130, 184) + vol(R(11, 128, 30, 14, 7), gold, { f: metal(gold) }), 50, 108) +
      pauldron(46, false) + pauldron(154, true) +
      fluff([[60, 80, 17], [62, 56, 19], [80, 40, 19], [102, 34, 20], [124, 42, 19], [140, 58, 19], [140, 80, 17], [122, 90, 18], [100, 92, 18], [78, 90, 18], [100, 62, 36]], c, sh, 20, 118) +
      vol('M64 40L54 2L82 20L100 -12L118 20L146 2L136 40Q100 27 64 40Z', gold, { f: metal(gold), rim: 0 }) + line('M68 33Q100 22 132 33', '#8a5000', 2.2, 0.8) +
      gem(100, 16, 7, 9, '#ee3a52') + gem(77, 27, 4, 5, '#3fd0f0') + gem(123, 27, 4, 5, '#3fd0f0') + orb(54, 2, 3.6, '#ffe27a') + orb(100, -12, 4, '#ffe27a') + orb(146, 2, 3.6, '#ffe27a') +
      eyes(100, 65, 21, 12, 14, '#eea000', { white: '#fff6c8', lid: '#2a3470' }) + grumpy(100, 50, 21, '#34478c') +
      fluff([[72, 90, 8], [81, 87, 10], [92, 85, 9], [128, 90, 8], [119, 87, 10], [108, 85, 9]], '#ffffff', '#b4c4f4', 74, 102) +
      smile(100, 98, 10, 9, '#2a3470') + blush(100, 80, 36) +
      arm(tube('M150 108Q172 114 174 130', '#a8bcf0', 22) + g('mq-weapon', bolt, 176, 132) + fluff([[168, 130, 16], [186, 138, 16], [172, 150, 17], [188, 154, 13]], c, sh, 112, 170), 150, 108));
  }, [100, 191, 80, 9]);

  /* ================= CHESTS ================= */
  var TIERS = {
    wood: { body: '#b8733c', band: '#8a92b4', gem: '#62d83a', trim: '#ffc02e', name: 'Wooden' },
    silver: { body: '#b9c8ee', band: '#3584ea', gem: '#3fe0d0', trim: '#ffc02e', name: 'Silver' },
    gold: { body: '#ffc226', band: '#e0364e', gem: '#a86cf0', trim: '#ffd23a', name: 'Gold' }
  };
  function coinShape(x, y, r) {
    return edged(E(x, y + 3.5, r, r * 0.8), '#b86e00', '#8a4a00', 1) + edged(E(x, y, r, r * 0.8), metal('#ffc624'), '#a86000', 1.2) +
      fill(E(x, y, r * 0.66, r * 0.52), lin([[0, '#d88c00'], [1, '#ffdc50']])) + fill(starPath(x, y, r * 0.42, r * 0.2), '#fff2a0') + spec(x - r * 0.42, y - r * 0.4, r * 0.32, r * 0.18, -25, 0.95);
  }
  function chest(state, tier, opts) {
    var t = TIERS[tier] || TIERS.wood, open = state === 'open', body, wood = !TIERS[tier] || tier === 'wood';
    begin();
    var bodyF = wood ? lin([[0, lit(t.body, 0.22)], [0.4, t.body], [1, dim(t.body, 0.42, '#3a0a20')]], 0, 0, 0.25, 1) : metal(t.body);
    var bandF = metal(t.band), trimF = metal(t.trim);
    function rivet(x, y) { return orb(x, y, 3.6, wood ? '#c9d0ea' : t.trim, { hi: 1 }); }
    function strap(d) { return edged(d, bandF, dim(t.band, 0.55), 1.4) + line(d, lit(t.band, 0.6), 1.2, 0.5, 'transform="translate(1.4 1.4)"'); }
    function detail(lid) {
      if (wood) {
        return lid ? line('M28 80Q100 62 172 80', dim(t.body, 0.5, '#3a0a20'), 2.6, 0.8) + line('M28 83Q100 65 172 83', lit(t.body, 0.3), 1.4, 0.7) + line('M70 56q14 -5 26 0M112 94q16 -4 28 2M76 92q10 -3 18 0', dim(t.body, 0.3), 1.6, 0.7) :
          line('M30 133H170M30 158H170', dim(t.body, 0.55, '#3a0a20'), 2.8, 0.85) + line('M30 136H170M30 161H170', lit(t.body, 0.3), 1.4, 0.7) + line('M68 122q12 -4 24 1q6 2 10 -1M106 148q14 4 26 0M70 171q10 -3 20 0M112 120q8 3 16 0', dim(t.body, 0.3), 1.6, 0.75) + edged(E(122, 172, 4, 2.6), dim(t.body, 0.35), dim(t.body, 0.5), 1);
      }
      return lid ? line('M40 92Q100 40 160 92', lit(t.body, 0.6), 2.4, 0.85) + line('M40 95Q100 44 160 95', dim(t.body, 0.3), 1.4, 0.7) :
        line(R(72, 124, 56, 48, 10), dim(t.body, 0.3), 2.4, 0.8) + line(R(73.6, 125.6, 56, 48, 10), lit(t.body, 0.65), 1.4, 0.8);
    }
    var base = vol(R(30, 104, 140, 80, 13), t.body, { f: bodyF, in: detail(false) + soft(100, 104, 90, 22, '#1a0828', 0.6) }) +
      strap(R(45, 103, 20, 82, 4)) + strap(R(135, 103, 20, 82, 4)) + strap(R(29, 172, 142, 13, 5)) +
      [[55, 130], [55, 160], [145, 130], [145, 160]].map(function (p) { return rivet(p[0], p[1]); }).join('');
    function rim() { return strap(R(24, 100, 152, 18, 8)) + line('M30 104H170', '#ffffff', 1.6, 0.6) + [36, 55, 145, 164].map(function (x) { return rivet(x, 109); }).join(''); }
    if (!open) {
      var lid = 'M28 108Q28 47 100 45Q172 47 172 108Z';
      body = base + vol(lid, t.body, { f: bodyF, in: detail(true) + soft(100, 108, 90, 14, '#1a0828', 0.45) }) +
        strap('M46 108V66Q54 58 65 54V108Z') + strap('M135 108V54Q146 58 154 66V108Z') + spec(78, 62, 26, 8, -14, wood ? 0.45 : 0.9) + rim() +
        rivet(55, 76) + rivet(145, 76) +
        soft(100, 138, 26, 10, '#1a0828', 0.55) + edged(R(80, 93, 40, 43, 11), trimF, dim(t.trim, 0.55, '#6a2000'), 1.6) + line(R(84, 97, 32, 35, 8), lit(t.trim, 0.6), 1.4, 0.8) +
        fill(E(100, 110, 6.5), '#3a1a10') + fill('M97 112L94 125H106L103 112Z', '#3a1a10');
      if (tier === 'gold') body += gem(100, 73, 13, 14, t.gem) + sparkle(36, 52, 12) + sparkle(168, 64, 9) + sparkle(130, 46, 6, '#fff6b0');
      else if (tier === 'silver') body += gem(100, 73, 11, 12, t.gem) + sparkle(36, 56, 10) + sparkle(166, 70, 6);
    } else {
      var rays = soft(100, 76, 98, 74, '#ffe870', 0.75);
      var rf = span([[0, '#fff8b0', 0], [1, '#fff6a0', 0.85]], 0, -16, 0, 100);
      [[12, 26, 10], [44, 0, 13], [100, -16, 15], [156, 0, 13], [188, 26, 10]].forEach(function (p) {
        rays += fill('M90 104L' + (p[0] - p[2]) + ' ' + p[1] + 'L' + (p[0] + p[2]) + ' ' + p[1] + 'L110 104Z', rf);
      });
      body = g('mq-rays', rays, 100, 108) +
        /* lid tipped back */
        vol('M34 76Q31 21 100 19Q169 21 166 76Z', t.body, { f: bodyF, in: line('M38 70Q100 56 162 70', dim(t.body, 0.4), 2.4, 0.7) + soft(100, 80, 76, 24, '#2a0830', 0.55) }) +
        strap('M47 76V35Q56 29 66 27V76Z') + strap('M134 76V27Q145 30 153 36V76Z') + spec(76, 33, 24, 7, -14, wood ? 0.4 : 0.85) +
        edged(R(30, 71, 140, 36, 9), lin([[0, '#1c0824'], [1, '#6a2a3a']]), dim(t.band, 0.5), 2) + soft(100, 98, 70, 30, '#ffe040', 0.95) +
        coinShape(52, 100, 14) + coinShape(146, 100, 14) + coinShape(74, 93, 15) + coinShape(126, 92, 15) + coinShape(100, 97, 17) + coinShape(63, 104, 11) + coinShape(137, 104, 11) +
        gem(100, 72, 16, 18, t.gem) + (tier !== 'wood' ? gem(66, 78, 10, 12, '#f058c0') : '') + (tier === 'gold' ? gem(137, 77, 11, 13, '#35d8c8') : '') +
        base + rim() +
        edged(R(83, 108, 34, 31, 9), trimF, dim(t.trim, 0.55, '#6a2000'), 1.6) + fill(E(100, 121, 5.5), '#3a1a10') + fill('M97.5 122L96 132H104L102.5 122Z', '#3a1a10') +
        sparkle(34, 56, 15) + sparkle(172, 48, 12) + sparkle(132, 40, 8, '#ffd23a') + sparkle(68, 30, 6, '#fff6b0');
    }
    var floor = '<ellipse class="mq-shadow" cx="100" cy="186" rx="98" ry="13" fill="' + rad([[0, '#120a30', 0.65], [0.6, '#120a30', 0.38], [1, '#120a30', 0]]) + '"/>';
    return '<svg xmlns="http://www.w3.org/2000/svg" class="mq-sprite mq-chest mq-chest-' + (open ? 'open' : 'closed') + '" viewBox="0 0 200 200"' + sizeAttr(opts && opts.size) +
      ROUND + ' overflow="visible" role="img" aria-label="' + t.name + ' chest, ' + (open ? 'open' : 'closed') + '">' + finish() + floor +
      '<g class="mq-body" style="transform-origin:100px 185px">' + body + '</g></svg>';
  }

  /* ================= BACKGROUNDS (1600 x 900, sliced to cover) ================= */
  /* a repeatable "random" so every drawing of a realm is the same */
  function rng(seed) { return function () { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }; }
  function sky(list) { return '<rect x="-80" y="-40" width="1760" height="980" fill="' + lin(list) + '"/>'; }
  /* a painted cloud: flat base, round tops, lit from the top left */
  function cloud(x, y, s, top, under, op) {
    var puffs = [[-78, -16, 30], [-40, -38, 42], [12, -52, 54], [62, -30, 40], [96, -12, 26]];
    var f = span([[0, top], [0.55, top], [1, under]], 0, y - 108 * s, 0, y + 6 * s);
    var out = fill(R(x - 108 * s, y - 24 * s, 230 * s, 30 * s, 15 * s), f);
    puffs.forEach(function (p) { out += fill(E(x + p[0] * s, y + p[1] * s, p[2] * s), f); });
    puffs.forEach(function (p) { out += soft(x + (p[0] - p[2] * 0.2) * s, y + (p[1] - p[2] * 0.34) * s, p[2] * 0.78 * s, p[2] * 0.62 * s, '#ffffff', 0.75); });
    return op === undefined ? out : '<g opacity="' + op + '">' + out + '</g>';
  }
  /* a ridge through points, smoothed, closed at the bottom of the picture */
  function ridge(pts) {
    var d = 'M-80 940V' + pts[0][1], i;
    for (i = 1; i < pts.length; i++) {
      var a = pts[i - 1], b = pts[i], mx = (a[0] + b[0]) / 2;
      d += 'C' + n(mx) + ' ' + a[1] + ' ' + n(mx) + ' ' + b[1] + ' ' + b[0] + ' ' + b[1];
    }
    return d + 'V940Z';
  }
  function crest(pts, color, w, op) { return line(ridge(pts).replace(/^M-80 940V/, 'M-80 ').replace(/V940Z$/, ''), color, w, op); }
  function hill(pts, list, y1, y2, edgeC) { return fill(ridge(pts), span(list, 0, y1, 0, y2)) + (edgeC ? crest(pts, edgeC, 4, 0.75) : ''); }
  /* a leafy tree: trunk and clumps of foliage, each clump its own lit ball */
  function tree(x, y, s, c, haze) {
    var leafC = c || '#3fae45';
    if (haze) leafC = mix(leafC, '#a9d8ee', haze);
    var out = soft(x + 20 * s, y + 2 * s, 74 * s, 15 * s, '#0c3a2a', haze ? 0.3 : 0.55) +
      fill('M' + n(x - 13 * s) + ' ' + n(y + 3 * s) + 'Q' + n(x - 7 * s) + ' ' + n(y - 40 * s) + ' ' + n(x - 8 * s) + ' ' + n(y - 92 * s) + 'H' + n(x + 8 * s) + 'Q' + n(x + 7 * s) + ' ' + n(y - 40 * s) + ' ' + n(x + 15 * s) + ' ' + n(y + 3 * s) + 'Z',
        lin([[0, mix('#c58a55', '#a9d8ee', haze || 0)], [1, mix('#5c321c', '#a9d8ee', haze || 0)]], 0, 0, 1, 0));
    var f = rad([[0, lit(leafC, 0.45)], [0.45, leafC], [1, dim(leafC, 0.48, '#06385a')]], 0.36, 0.3, 0.75);
    [[-36, -98, 36], [38, -100, 38], [0, -88, 42], [-22, -138, 40], [28, -140, 36], [2, -168, 34], [0, -122, 46]].forEach(function (p) { out += fill(E(x + p[0] * s, y + p[1] * s, p[2] * s, p[2] * 0.9 * s), f); });
    var r = rng(Math.abs(Math.round(x * 7 + y)) + 3), dots = '', dk = '', i;
    for (i = 0; i < 11; i++) {
      var lx = x + (r() - 0.55) * 100 * s, ly = y - (92 + r() * 90) * s;
      dots += 'M' + n(lx) + ' ' + n(ly) + 'q' + n(6 * s) + ' ' + n(-7 * s) + ' ' + n(12 * s) + ' 0';
      dk += 'M' + n(lx + 24 * s) + ' ' + n(ly + 24 * s) + 'q' + n(6 * s) + ' ' + n(6 * s) + ' ' + n(12 * s) + ' 0';
    }
    out += line(dots, lit(leafC, 0.55), n(3.4 * s), 0.7) + line(dk, dim(leafC, 0.45, '#06385a'), n(3.4 * s), 0.55);
    if (!haze && s > 0.7) [[-30, -112], [24, -92], [34, -146], [-8, -150]].forEach(function (p) { out += fill(E(x + p[0] * s, y + p[1] * s, 7.5 * s), ball('#f43c50')) + fill(E(x + (p[0] - 2.4) * s, y + (p[1] - 2.6) * s, 2 * s), '#ffffff', 0.85); });
    return out;
  }
  function blades(x0, x1, y, h, count, seed, c, wob) {
    var r = rng(seed), d = '', i;
    for (i = 0; i < count; i++) {
      var x = x0 + r() * (x1 - x0), hh = Math.round(h * (0.55 + r() * 0.7)), lean = Math.round((r() - 0.5) * hh * 0.8), yy = y + r() * (wob || 20);
      d += 'M' + Math.round(x - 4) + ' ' + Math.round(yy) + 'q2 ' + -Math.round(hh * 0.6) + ' ' + (4 + lean) + ' ' + -hh + 'q' + (1 - lean) + ' ' + Math.round(hh * 0.5) + ' ' + (4 - lean) + ' ' + hh + 'z';
    }
    return fill(d, c);
  }
  function flower(x, y, c, s) {
    s = s || 1;
    var out = soft(x + 4 * s, y + 25 * s, 17 * s, 6 * s, '#06301a', 0.45) + line('M' + x + ' ' + y + 'q' + n(-3 * s) + ' ' + n(12 * s) + ' 0 ' + n(25 * s), '#2c8c3c', n(4 * s));
    out += fill('M' + x + ' ' + n(y + 18 * s) + 'q' + n(14 * s) + ' ' + n(-12 * s) + ' ' + n(20 * s) + ' ' + n(-4 * s) + 'q' + n(-9 * s) + ' ' + n(11 * s) + ' ' + n(-20 * s) + ' ' + n(4 * s) + 'Z', '#48ae44');
    var f = rad([[0, dim(c, 0.2)], [0.5, c], [1, lit(c, 0.6)]]);
    [[0, -11], [11, -3], [7, 9], [-7, 9], [-11, -3]].forEach(function (p) { out += fill(E(x + p[0] * s, y + p[1] * 0.8 * s, 9.5 * s, 8 * s), f); });
    return out + fill(E(x, y, 6.5 * s, 5.5 * s), ball('#ffc81e', '#8a3a00')) + fill(E(x - 2 * s, y - 2 * s, 2 * s), '#fff6c0');
  }
  function rock(x, y, rx, ry, c) {
    var d = 'M' + (x - rx) + ' ' + y + 'Q' + n(x - rx * 0.95) + ' ' + n(y - ry) + ' ' + n(x - rx * 0.3) + ' ' + n(y - ry * 1.05) + 'Q' + n(x + rx * 0.5) + ' ' + n(y - ry * 1.15) + ' ' + n(x + rx * 0.85) + ' ' + n(y - ry * 0.45) + 'Q' + n(x + rx * 1.1) + ' ' + y + ' ' + (x + rx * 0.7) + ' ' + n(y + ry * 0.35) + 'Q' + x + ' ' + n(y + ry * 0.55) + ' ' + n(x - rx * 0.8) + ' ' + n(y + ry * 0.3) + 'Z';
    return soft(x + rx * 0.25, y + ry * 0.35, rx * 1.3, ry * 0.45, '#08202a', 0.55) + fill(d, lin([[0, lit(c, 0.45)], [0.45, c], [1, dim(c, 0.45)]], 0.1, 0, 0.7, 1)) +
      line('M' + n(x - rx * 0.3) + ' ' + n(y - ry * 1.02) + 'L' + n(x - rx * 0.05) + ' ' + n(y - ry * 0.3) + 'L' + n(x + rx * 0.6) + ' ' + n(y + ry * 0.2), dim(c, 0.35), 2.4, 0.6) +
      line('M' + n(x - rx * 0.82) + ' ' + n(y - ry * 0.4) + 'Q' + n(x - rx * 0.6) + ' ' + n(y - ry) + ' ' + n(x - rx * 0.1) + ' ' + n(y - ry), '#ffffff', 3, 0.55);
  }
  /* crystal cluster point for backgrounds */
  function crystal(x, y, w, h, c, tilt, glow) {
    var out = glow ? soft(x + tilt * 0.6, y - h * 0.55, w * 3.6, h * 0.8, c, glow) : '';
    return out + shard(x, y, w, h, c, tilt);
  }
  /* sun or lamp glow with slanting rays */
  function rays(cx, cy, list, len, color, op) {
    var f = grad('radialGradient', ' gradientUnits="userSpaceOnUse" cx="' + cx + '" cy="' + cy + '" r="' + len + '"', [[0, color, 1], [0.45, color, 0.55], [1, color, 0]]);
    var d = '';
    list.forEach(function (a) {
      var a1 = (a[0] - a[1]) * Math.PI / 180, a2 = (a[0] + a[1]) * Math.PI / 180;
      d += 'M' + cx + ' ' + cy + 'L' + n(cx + Math.cos(a1) * len) + ' ' + n(cy + Math.sin(a1) * len) + 'L' + n(cx + Math.cos(a2) * len) + ' ' + n(cy + Math.sin(a2) * len) + 'Z';
    });
    return fill(d, f, op);
  }

  var BG = {
    1: function () {
      var i, r;
      /* far: sky, sun, clouds */
      var l1 = sky([[0, '#2f86e0'], [0.35, '#5cb8f6'], [0.62, '#b4e6ff'], [0.75, '#fff0cc'], [1, '#e8fbd8']]) +
        soft(1080, 150, 420, 340, '#fff2b0', 0.85) + rays(1080, 150, [[62, 4], [84, 6], [108, 3], [128, 5], [150, 4], [30, 3], [10, 4]], 900, '#fffbe0', 0.5) +
        soft(1080, 150, 150, 150, '#fff6c0', 0.95) + fill(E(1080, 150, 66), rad([[0, '#ffffff'], [0.6, '#fff7b4'], [1, '#ffd94a']], 0.42, 0.4, 0.6)) +
        cloud(230, 230, 1.35, '#ffffff', '#a9cff4') + cloud(660, 130, 0.8, '#ffffff', '#b4d8f8', 0.95) + cloud(1400, 280, 1.15, '#ffffff', '#b0d2f4') + cloud(930, 360, 0.6, '#ffffff', '#cfe6fa', 0.8) + cloud(40, 90, 0.55, '#ffffff', '#b4d8f8', 0.85);
      /* mountains and far hills, hazy blue */
      var m = [[-80, 560], [60, 430], [190, 500], [330, 370], [470, 480], [610, 440], [760, 540], [900, 420], [1060, 510], [1230, 360], [1390, 470], [1530, 420], [1680, 500]];
      var peaks = 'M-80 940V' + m[0][1];
      for (i = 1; i < m.length; i++) peaks += 'Q' + n((m[i - 1][0] * 2 + m[i][0]) / 3) + ' ' + n(m[i - 1][1] * 0.35 + m[i][1] * 0.65 - 14) + ' ' + m[i][0] + ' ' + m[i][1];
      var l2 = fill(peaks + 'V940Z', span([[0, '#7da4dc'], [0.5, '#a3c8ea'], [1, '#d4efe8']], 0, 370, 0, 660)) +
        /* snow and sunlit sides */
        fill('M330 370L370 404L350 400L336 414L318 398L296 408Q314 386 330 370ZM1230 360L1274 398L1250 394L1234 410L1216 392L1190 404Q1212 378 1230 360Z', '#f4faff', 0.95) +
        fill('M330 370Q390 420 470 480Q410 500 380 560Q380 450 330 370ZM900 420Q970 460 1060 510Q990 520 940 580Q950 480 900 420ZM1230 360Q1300 420 1390 470Q1310 490 1290 580Q1300 440 1230 360Z', '#5f7ebe', 0.28) +
        hill([[-80, 590], [200, 520], [430, 590], [650, 530], [880, 600], [1110, 540], [1350, 590], [1680, 520]], [[0, '#8fd0a8'], [1, '#c8ecc0']], 520, 660, '#d4f4c8') +
        '<rect x="-80" y="500" width="1760" height="170" fill="' + lin([[0, '#eafaff', 0], [1, '#eafaff', 0.7]]) + '"/>';
      var far = '', pines = '', crowns = '';
      r = rng(11);
      for (i = 0; i < 46; i++) {
        var tx = Math.round(-40 + i * 37 + r() * 30), ty = Math.round(604 + Math.sin(i * 0.9) * 24 + r() * 18), ts = Math.round(13 + r() * 13);
        if (r() < 0.62) pines += 'M' + tx + ' ' + Math.round(ty - ts * 2.6) + 'q' + Math.round(ts * 0.3) + ' ' + ts + ' ' + Math.round(ts * 0.8) + ' ' + Math.round(ts * 2.5) + 'q' + -Math.round(ts * 0.8) + ' ' + Math.round(ts * 0.3) + ' ' + -Math.round(ts * 1.6) + ' 0q' + Math.round(ts * 0.5) + ' ' + -Math.round(ts * 1.4) + ' ' + Math.round(ts * 0.8) + ' ' + -Math.round(ts * 2.5) + 'z';
        else crowns += E(tx, ty - ts * 0.8, ts * 0.8, ts * 0.85);
      }
      far = fill(pines, lin([[0, '#63a894'], [1, '#3f8474']])) + fill(crowns, rad([[0, '#90cc9c'], [1, '#4f9880']], 0.36, 0.3, 0.75));
      l2 += far;
      /* middle hills with fields, windmill and trees */
      var mid = [[-80, 660], [160, 590], [420, 655], [650, 615], [880, 668], [1180, 585], [1440, 640], [1680, 600]];
      var l3 = hill(mid, [[0, '#8ad850'], [0.35, '#5cbc46'], [1, '#2f8c44']], 590, 790, '#c4f280') +
        /* sunlit field stripes */
        line('M480 672Q640 636 800 676M520 704Q660 676 780 708M1190 620Q1300 612 1420 660M1140 660Q1260 650 1380 692', '#b4ec6c', 12, 0.35) +
        line('M-40 690Q140 640 330 690M-40 716Q140 672 300 718', '#2f8c44', 9, 0.3) +
        /* windmill */
        soft(716, 672, 80, 15, '#0c3a2a', 0.55) +
        fill('M652 668L672 556H716L736 668Z', lin([[0, '#fffaea'], [0.55, '#f4e2bc'], [1, '#b8946c']], 0, 0, 1, 0)) +
        fill('M662 560Q694 504 726 560Q694 570 662 560Z', lin([[0, '#ff8468'], [1, '#b02c44']], 0, 0, 1, 0)) +
        fill(R(684, 628, 21, 40, 10), lin([[0, '#6a3a20'], [1, '#a86a3c']])) + fill(E(694, 594, 7, 9), '#5a86b8') + line('M660 640H728', '#c4a078', 2, 0.7) +
        [45, 135, 225, 315].map(function (a) {
          return '<g transform="rotate(' + a + ' 694 558)">' + line('M694 558H780', '#7a5034', 5) + fill('M708 558L712 539H778L782 558Z', lin([[0, '#ffffff'], [1, '#d8dcf0']])) + line('M724 540V557M740 540V557M756 540V557M710 549H780', '#a8a0b8', 1.6) + '</g>';
        }).join('') + fill(E(694, 558, 10), ball('#ffc02e', '#8a3a00')) +
        tree(130, 640, 0.95) + tree(300, 668, 0.6, '#54ba44') + tree(1420, 650, 1.05) + tree(1560, 640, 0.72, '#54ba44') + tree(1130, 625, 0.45, '#3fae45', 0.3) + tree(1190, 615, 0.35, '#3fae45', 0.35) + tree(500, 668, 0.4, '#3fae45', 0.25) + tree(920, 672, 0.34, '#3fae45', 0.3);
      r = rng(29);
      var tufts = '';
      for (i = 0; i < 34; i++) { var gx = r() * 1640 - 20, gy = 690 + r() * 50; tufts += 'M' + n(gx) + ' ' + n(gy) + 'l4 -11l4 11l5 -9l2 9'; }
      l3 += line(tufts, '#3c9c40', 2.4, 0.7);
      /* near ground */
      var near = [[-80, 752], [220, 718], [540, 742], [820, 752], [1120, 728], [1420, 712], [1680, 742]];
      var l4 = hill(near, [[0, '#8ce050'], [0.18, '#62c642'], [0.6, '#38a03c'], [1, '#1f7438']], 715, 920, '#d0fa88') +
        soft(360, 770, 420, 46, '#d4ff80', 0.55) + soft(1280, 760, 380, 46, '#d4ff80', 0.55) +
        /* winding path */
        fill('M470 940Q690 850 706 806Q704 772 770 750L850 750Q786 776 836 810Q930 870 1090 940Z', span([[0, '#d8b06c'], [0.4, '#f0d090'], [1, '#c89458']], 0, 750, 0, 940)) +
        line('M470 940Q690 850 706 806Q704 772 770 750', '#8a6a34', 6, 0.55) + line('M850 750Q786 776 836 810Q930 870 1090 940', '#fff0c0', 5, 0.7);
      r = rng(53);
      var peb = '', pebHi = '';
      for (i = 0; i < 22; i++) { var py = 770 + r() * 140, px = 780 + (r() - 0.5) * (80 + (py - 750) * 2) - 8, pr = 2 + (py - 750) / 34; peb += E(px, py, pr * 1.5, pr); pebHi += E(px - pr * 0.4, py - pr * 0.4, pr * 0.8, pr * 0.5); }
      l4 += fill(peb, '#b0844c', 0.4) + fill(pebHi, '#fff0c8', 0.45) +
        blades(-80, 640, 752, 24, 56, 7, '#48ae3a', 30) + blades(940, 1680, 744, 24, 56, 9, '#48ae3a', 30) +
        blades(-80, 520, 850, 42, 34, 17, '#64c844', 30) + blades(1080, 1680, 842, 42, 34, 19, '#64c844', 30) +
        flower(190, 826, '#ff7fac', 1.25) + flower(330, 780, '#ffffff', 0.9) + flower(560, 796, '#ff5a66', 1) + flower(100, 776, '#ffd23a', 0.7) + flower(470, 852, '#b98cff', 1.1) +
        flower(1090, 800, '#ffffff', 1) + flower(1320, 846, '#b98cff', 1.25) + flower(1440, 776, '#ff7fac', 0.85) + flower(1205, 772, '#ffd23a', 0.7) + flower(1010, 862, '#ff5a66', 0.95) +
        rock(92, 884, 96, 58, '#98a0bc') + rock(196, 900, 40, 26, '#a8aec6') + rock(1548, 792, 66, 42, '#98a0bc') +
        blades(-80, 300, 930, 98, 30, 23, '#1f7a38', 20) + blades(1300, 1680, 930, 98, 30, 27, '#1f7a38', 20) + blades(-80, 260, 940, 72, 18, 31, '#2f9440', 10) + blades(1360, 1680, 940, 72, 18, 37, '#2f9440', 10);
      return [l1, l2, l3, l4];
    },
    2: function () {
      var i, r = rng(5);
      var motes = '';
      for (i = 0; i < 60; i++) { var mxp = r() * 1600, myp = 80 + r() * 600; motes += E(mxp, myp, 1 + r() * 2.2); }
      var l1 = sky([[0, '#0e0828'], [0.4, '#221258'], [0.7, '#4a2a90'], [1, '#6c3cac']]) +
        /* light far down the tunnel */
        soft(800, 470, 620, 420, '#8a5cff', 0.8) + soft(800, 500, 360, 260, '#c890ff', 0.85) + soft(800, 520, 170, 150, '#f4d8ff', 0.95) +
        rays(800, -60, [[72, 3], [88, 5], [105, 2.5], [118, 3]], 900, '#c8b0ff', 0.35) + fill(motes, '#e8dcff', 0.7) +
        [[180, 190], [470, 150], [720, 260], [1020, 190], [1400, 300], [620, 410], [1010, 430], [300, 330], [1520, 130]].map(function (p, k) { return sparkle(p[0], p[1], k % 3 ? 8 : 14, k % 2 ? '#8ff5ea' : '#ffb8f0'); }).join('');
      /* distant rock arches and pillars, hazy */
      function pillar(x, w, c1, c2) {
        return fill('M' + (x - w) + ' 940Q' + (x - w * 0.5) + ' 700 ' + (x - w * 0.34) + ' 520Q' + (x - w * 0.3) + ' 300 ' + (x - w * 1.1) + ' -40H' + (x + w * 1.1) + 'Q' + (x + w * 0.2) + ' 300 ' + (x + w * 0.4) + ' 520Q' + (x + w * 0.45) + ' 700 ' + (x + w) + ' 940Z', lin([[0, c1], [1, c2]], 0, 0, 1, 0));
      }
      var l2 = '<g opacity="0.9">' + pillar(430, 74, '#6448b0', '#382278') + pillar(1190, 92, '#6448b0', '#382278') + pillar(640, 30, '#8464cc', '#54389c') + pillar(1000, 36, '#8464cc', '#54389c') + '</g>' +
        fill('M-80 940V-40H290L232 60L246 150L176 236L196 340L120 424L142 540L86 640L120 940ZM1680 940V-40H1310L1372 70L1350 170L1432 250L1404 362L1486 440L1462 552L1524 650L1470 940Z', span([[0, '#22125a'], [1, '#48289c']], 0, 0, 0, 700)) +
        line('M290 -40L232 60L246 150L176 236L196 340L120 424L142 540L86 640M1310 -40L1372 70L1350 170L1432 250L1404 362L1486 440L1462 552L1524 650', '#8a68d8', 5, 0.55) +
        line('M232 60L150 110M176 236L70 270M120 424L20 470M1372 70L1470 130M1432 250L1560 300M1486 440L1590 500', '#6a48b8', 4, 0.5) +
        fill('M-80 720L40 560L150 650L260 520L380 670L480 600L600 730ZM1000 730L1120 590L1220 660L1330 520L1460 660L1570 560L1680 660V760H1000Z', span([[0, '#6a48c0'], [1, '#2e1a6c']], 0, 520, 0, 760)) +
        '<rect x="-80" y="560" width="1760" height="200" fill="' + lin([[0, '#b880ff', 0], [1, '#b880ff', 0.45]]) + '"/>' +
        crystal(420, 700, 26, 150, '#8a6ce0', -18, 0.5) + crystal(470, 705, 18, 90, '#8a6ce0', 14) + crystal(1180, 700, 30, 175, '#7a78e8', 20, 0.5) + crystal(1130, 705, 18, 95, '#7a78e8', -12) +
        crystal(690, 640, 12, 70, '#a080e8', -8, 0.45) + crystal(930, 650, 14, 84, '#70a8e8', 10, 0.45);
      /* middle: stalactites, floor, big glowing crystals */
      function spike(x, len, w) {
        return fill('M' + (x - w) + ' -40Q' + n(x - w * 0.35) + ' ' + n(len * 0.45) + ' ' + x + ' ' + len + 'Q' + n(x + w * 0.45) + ' ' + n(len * 0.45) + ' ' + (x + w) + ' -40Z', lin([[0, '#4c3098'], [0.5, '#241458'], [1, '#160c38']], 0, 0, 1, 0)) +
          line('M' + n(x - w * 0.6) + ' 0Q' + n(x - w * 0.24) + ' ' + n(len * 0.45) + ' ' + n(x - 2) + ' ' + (len - 8), '#9a78e8', 3, 0.55);
      }
      var l3 = [[40, 260, 110], [180, 150, 70], [330, 300, 66], [450, 110, 60], [600, 190, 56], [720, 90, 50], [890, 130, 62], [1040, 230, 60], [1180, 140, 66], [1310, 280, 70], [1450, 180, 80], [1580, 300, 100], [800, 50, 120], [250, 80, 90], [1120, 70, 90]].map(function (p) { return spike(p[0], p[1], p[2]); }).join('') +
        hill([[-80, 690], [260, 705], [560, 726], [800, 700], [1100, 670], [1340, 715], [1680, 686]], [[0, '#6c44bc'], [0.5, '#4a2a90'], [1, '#241458']], 670, 860, '#b490ff') +
        soft(150, 690, 260, 90, '#ff70d0', 0.55) + soft(1470, 690, 270, 90, '#40e8e0', 0.55) +
        crystal(200, 730, 30, 160, '#a874ec', 24) + crystal(52, 730, 28, 140, '#38c8d8', -28) + crystal(120, 725, 44, 260, '#e860c0', -26, 0.6) + crystal(86, 744, 18, 80, '#f488d0', -16) +
        crystal(1380, 735, 30, 165, '#a874ec', -22) + crystal(1545, 735, 28, 145, '#e860c0', 28) + crystal(1462, 728, 46, 280, '#34ccd0', 28, 0.6) + crystal(1500, 748, 18, 80, '#5cdce0', 18);
      /* near floor with a still pool and glowing mushrooms */
      function shroom(x, y, s, c) {
        return soft(x, y - 24 * s, 64 * s, 54 * s, c, 0.6) + fill('M' + n(x - 7 * s) + ' ' + y + 'Q' + n(x - 2 * s) + ' ' + n(y - 20 * s) + ' ' + n(x - 5 * s) + ' ' + n(y - 32 * s) + 'H' + n(x + 5 * s) + 'Q' + n(x + 3 * s) + ' ' + n(y - 18 * s) + ' ' + n(x + 9 * s) + ' ' + y + 'Z', '#d8ccf4') +
          fill('M' + n(x - 30 * s) + ' ' + n(y - 27 * s) + 'Q' + n(x - 26 * s) + ' ' + n(y - 60 * s) + ' ' + x + ' ' + n(y - 60 * s) + 'Q' + n(x + 26 * s) + ' ' + n(y - 60 * s) + ' ' + n(x + 30 * s) + ' ' + n(y - 27 * s) + 'Q' + x + ' ' + n(y - 38 * s) + ' ' + n(x - 30 * s) + ' ' + n(y - 27 * s) + 'Z', rad([[0, '#ffffff'], [0.4, lit(c, 0.25)], [1, dim(c, 0.3)]], 0.38, 0.3, 0.72)) +
          fill(E(x - 10 * s, y - 48 * s, 5 * s, 3.5 * s) + E(x + 12 * s, y - 42 * s, 3.5 * s, 2.5 * s), '#ffffff', 0.85);
      }
      var l4 = hill([[-80, 758], [220, 728], [500, 754], [800, 772], [1100, 748], [1400, 728], [1680, 760]], [[0, '#7a50c8'], [0.25, '#54329c'], [1, '#1c0e48']], 730, 920, '#c8a4ff') +
        soft(360, 800, 330, 48, '#ff80d8', 0.35) + soft(1270, 796, 330, 48, '#60f0e8', 0.35) + soft(800, 790, 320, 40, '#d0a8ff', 0.5) +
        /* pool */
        fill(E(800, 868, 240, 42), lin([[0, '#1c1458'], [0.55, '#4858b8'], [1, '#80d8e8']])) + line(E(800, 868, 240, 42), '#2a1660', 7) + line('M590 884Q800 926 1010 884', '#c8b0ff', 3, 0.7) +
        line('M660 862H760M840 876H930M730 892H790', '#d8fffa', 3, 0.75) + soft(800, 862, 80, 14, '#f4d8ff', 0.7) +
        line('M180 850L260 838L300 868M1240 850L1320 872L1390 858M420 900L480 884L540 898', '#241254', 4, 0.8) + line('M181 854L260 842L298 871M1241 854L1319 876L1390 862', '#a880f0', 2, 0.55) +
        crystal(330, 808, 17, 78, '#38d0d0', -10, 0.55) + crystal(362, 812, 12, 46, '#5ce0e0', 10) + crystal(1280, 802, 18, 84, '#e860c0', 12, 0.55) + crystal(1248, 808, 12, 48, '#f488d0', -9) +
        shroom(470, 800, 0.9, '#40e8d8') + shroom(505, 812, 0.55, '#40e8d8') + shroom(1140, 796, 0.8, '#ff70c8') + shroom(1112, 808, 0.5, '#ff70c8') + shroom(230, 790, 0.6, '#a878ff') +
        rock(80, 912, 130, 80, '#46288a') + rock(1548, 916, 145, 86, '#46288a') + rock(560, 872, 36, 24, '#5c3ca8') + rock(1070, 846, 28, 19, '#5c3ca8') +
        crystal(196, 920, 22, 96, '#38c8d8', 18, 0.5) + crystal(1430, 924, 22, 104, '#e860c0', -18, 0.5);
      return [l1, l2, l3, l4];
    },
    3: function () {
      var i;
      /* far: golden-hour sky */
      var l1 = sky([[0, '#1c48b8'], [0.3, '#3c80e0'], [0.55, '#8cc4f8'], [0.72, '#ffd8b0'], [0.86, '#ffc888'], [1, '#ffe4a8']]) +
        soft(330, 150, 520, 400, '#fff0b0', 0.8) + rays(330, 150, [[-6, 4], [14, 6], [34, 3.5], [52, 7], [74, 4], [96, 5], [120, 3], [142, 4]], 1400, '#fff6c8', 0.55) +
        soft(330, 150, 130, 130, '#fffbe0', 0.95) + fill(E(330, 150, 44), '#fffdf0') +
        cloud(120, 330, 1.5, '#fff4e0', '#f0a898') + cloud(1340, 170, 1.7, '#fff4e4', '#d8a0c0') + cloud(1060, 390, 1.1, '#ffeccc', '#f0a488', 0.95) + cloud(540, 300, 0.75, '#fff4e4', '#d4b0dc', 0.9) +
        cloud(830, 110, 0.55, '#ffffff', '#b8c4f0', 0.8) + cloud(1540, 400, 0.9, '#fff0d8', '#e8a0a8') + cloud(330, 470, 1.2, '#ffe8c8', '#f0a080', 0.9) +
        sparkle(520, 110, 11) + sparkle(1120, 100, 9) + sparkle(1480, 280, 8);
      /* the citadel */
      var stone = lin([[0, '#fffaf0'], [0.3, '#ffeccc'], [0.7, '#e4b890'], [1, '#a87c94']], 0, 0, 1, 0);
      var gold = lin([[0, '#fff6b0'], [0.3, '#ffd040'], [0.65, '#e89018'], [1, '#a85410']], 0, 0, 1, 0);
      var blue = lin([[0, '#9cd4ff'], [0.3, '#3c88ea'], [0.7, '#2454b8'], [1, '#1c3080']], 0, 0, 1, 0);
      function windowArch(x, y, w) {
        var d = 'M' + (x - w) + ' ' + (y + w * 2.6) + 'V' + y + 'Q' + (x - w) + ' ' + (y - w * 1.4) + ' ' + x + ' ' + (y - w * 1.6) + 'Q' + (x + w) + ' ' + (y - w * 1.4) + ' ' + (x + w) + ' ' + y + 'V' + (y + w * 2.6) + 'Z';
        return edged(d, lin([[0, '#fff6a0'], [1, '#ff9a30']]), '#8a5a70', 2);
      }
      function tower(x, y, w, h, roof) {
        var t = y - h, out = fill(R(x - w / 2, t, w, h, 4), stone) +
          line('M' + (x - w / 2 + 3) + ' ' + n(t + h * 0.45) + 'H' + (x + w / 2 - 3), '#b88a90', 2.4, 0.7) +
          fill(R(x - w / 2 - 5, t - 4, w + 10, 13, 4), gold) + soft(x, t + 16, w * 0.6, 12, '#6a3a60', 0.55);
        out += fill('M' + (x - w * 0.74) + ' ' + t + 'Q' + (x - w * 0.12) + ' ' + n(t - w * 0.45) + ' ' + x + ' ' + n(t - w * 1.55) + 'Q' + (x + w * 0.12) + ' ' + n(t - w * 0.45) + ' ' + (x + w * 0.74) + ' ' + t + 'Q' + x + ' ' + (t + 9) + ' ' + (x - w * 0.74) + ' ' + t + 'Z', roof) +
          line('M' + (x - w * 0.42) + ' ' + (t - 5) + 'Q' + (x - w * 0.08) + ' ' + n(t - w * 0.5) + ' ' + (x - 1) + ' ' + n(t - w * 1.4), '#ffffff', 2.4, 0.75) +
          line('M' + x + ' ' + n(t - w * 1.55) + 'v-28', '#8a5a20', 3) + fill(E(x, t - w * 1.55 - 2, 5), gold) +
          fill('M' + x + ' ' + n(t - w * 1.55 - 30) + 'q18 -4 36 6q-18 2 -36 14Z', lin([[0, '#ff7a6a'], [1, '#c02448']])) +
          windowArch(x, t + 30, w * 0.13) + (h > 150 ? windowArch(x, t + h * 0.58, w * 0.11) : '');
        return out;
      }
      function island(cx, cy, w, depth, falls) {
        var d = 'M' + (cx - w) + ' ' + cy + 'Q' + n(cx - w * 0.9) + ' ' + n(cy + depth * 0.4) + ' ' + n(cx - w * 0.55) + ' ' + n(cy + depth * 0.42) + 'L' + n(cx - w * 0.4) + ' ' + n(cy + depth * 0.72) + 'L' + n(cx - w * 0.2) + ' ' + n(cy + depth * 0.6) + 'L' + cx + ' ' + (cy + depth) + 'L' + n(cx + w * 0.14) + ' ' + n(cy + depth * 0.64) + 'L' + n(cx + w * 0.42) + ' ' + n(cy + depth * 0.74) + 'L' + n(cx + w * 0.58) + ' ' + n(cy + depth * 0.4) + 'Q' + n(cx + w * 0.92) + ' ' + n(cy + depth * 0.36) + ' ' + (cx + w) + ' ' + cy + 'Z';
        var out = fill(d, lin([[0, '#f0bc84'], [0.4, '#b4785c'], [1, '#5c4478']], 0, 0, 0.75, 1)) +
          line('M' + n(cx - w * 0.6) + ' ' + n(cy + 16) + 'L' + n(cx - w * 0.4) + ' ' + n(cy + depth * 0.66) + 'M' + n(cx - w * 0.1) + ' ' + n(cy + 20) + 'L' + cx + ' ' + n(cy + depth * 0.9) + 'M' + n(cx + w * 0.4) + ' ' + n(cy + 18) + 'L' + n(cx + w * 0.42) + ' ' + n(cy + depth * 0.66), '#6a4466', 4, 0.5) +
          line('M' + n(cx - w * 0.68) + ' ' + n(cy + 16) + 'L' + n(cx - w * 0.5) + ' ' + n(cy + depth * 0.44), '#ffdca8', 4, 0.7);
        if (falls) {
          falls.forEach(function (fx) {
            out += fill('M' + (fx - 9) + ' ' + cy + 'Q' + (fx - 4) + ' ' + n(cy + depth) + ' ' + (fx - 22) + ' ' + n(cy + depth * 1.7) + 'H' + (fx + 20) + 'Q' + (fx + 6) + ' ' + n(cy + depth) + ' ' + (fx + 9) + ' ' + cy + 'Z', lin([[0, '#ffffff', 0.95], [0.5, '#bce4ff', 0.8], [1, '#bce4ff', 0]])) +
              line('M' + (fx - 2) + ' ' + (cy + 8) + 'V' + n(cy + depth * 0.9), '#ffffff', 2.4, 0.9) + soft(fx, cy + depth * 1.5, 34, 26, '#ffffff', 0.7);
          });
        }
        var grass = 'M' + (cx - w - 12) + ' ' + cy + 'Q' + (cx - w - 8) + ' ' + (cy - 18) + ' ' + (cx - w + 20) + ' ' + (cy - 17) + 'H' + (cx + w - 20) + 'Q' + (cx + w + 8) + ' ' + (cy - 18) + ' ' + (cx + w + 12) + ' ' + cy + 'Q' + n(cx + w * 0.7) + ' ' + (cy + 20) + ' ' + n(cx + w * 0.45) + ' ' + (cy + 8) + 'Q' + n(cx + w * 0.2) + ' ' + (cy + 24) + ' ' + cx + ' ' + (cy + 10) + 'Q' + n(cx - w * 0.3) + ' ' + (cy + 22) + ' ' + n(cx - w * 0.55) + ' ' + (cy + 7) + 'Q' + n(cx - w * 0.8) + ' ' + (cy + 18) + ' ' + (cx - w - 12) + ' ' + cy + 'Z';
        return out + fill(grass, lin([[0, '#c8f278'], [0.45, '#6cc450'], [1, '#2c7c50']]));
      }
      function bush(x, y, s) { return fill(E(x - 16 * s, y, 18 * s, 15 * s) + E(x + 14 * s, y + 2 * s, 17 * s, 13 * s) + E(x, y - 8 * s, 20 * s, 18 * s), rad([[0, '#b4ec70'], [0.5, '#4cac50'], [1, '#1c6450']], 0.35, 0.28, 0.75)); }
      var l2 = '<g opacity="0.72">' + island(150, 590, 90, 80) + tower(130, 578, 38, 70, blue) + tower(185, 578, 30, 45, gold) + island(1480, 560, 80, 70) + tower(1480, 548, 34, 62, gold) + '</g>' +
        soft(800, 380, 380, 300, '#fff4c8', 0.75) +
        island(800, 556, 252, 160, [640, 978]) +
        tower(660, 546, 62, 140, blue) + tower(940, 546, 62, 140, blue) + tower(728, 546, 56, 212, gold) + tower(872, 546, 56, 212, gold) + tower(800, 546, 94, 268, gold) +
        /* gatehouse */
        fill(R(636, 496, 328, 52, 8), stone) + fill(R(632, 490, 336, 13, 5), gold) +
        [652, 682, 712, 742, 858, 888, 918, 948].map(function (x) { return fill(R(x - 9, 476, 18, 18, 3), stone); }).join('') +
        fill('M752 548V486Q800 434 848 486V548Z', stone) + line('M752 486Q800 434 848 486', '#e89c1c', 8) + line('M754 483Q800 434 844 481', '#fff0a0', 2.4) +
        fill('M772 548V506Q800 470 828 506V548Z', lin([[0, '#ffd870'], [1, '#c0602c']])) + soft(800, 540, 46, 30, '#fff2a0', 0.9) + fill(E(800, 468, 9), ball('#3c88ea')) +
        bush(620, 540, 1.1) + bush(985, 542, 1) + bush(700, 550, 0.6) + bush(905, 550, 0.6) +
        island(262, 470, 108, 108, [230]) + tower(262, 460, 50, 92, gold) + bush(196, 458, 0.8) + bush(330, 460, 0.6) +
        island(1352, 432, 128, 118, [1420]) + tower(1318, 422, 46, 104, blue) + tower(1390, 422, 56, 74, gold) + bush(1262, 420, 0.8) + bush(1444, 420, 0.7) +
        line('M1080 300q10 -10 20 0q10 -10 20 0M1130 270q8 -8 16 0q8 -8 16 0M480 210q9 -9 18 0q9 -9 18 0', '#384880', 3, 0.7);
      /* sea of clouds */
      function sea(y, top, under, seed, step, rr) {
        var r = rng(seed), out = '', x;
        var f = span([[0, top], [1, under]], 0, y - rr * 1.2, 0, y + rr * 1.3);
        var puffs = [];
        for (x = -80; x < 1720; x += step) puffs.push([x + r() * 40, y + r() * 26, rr * (0.55 + r() * 0.75)]);
        puffs.forEach(function (p) { out += fill(E(p[0], p[1], p[2] * 1.15, p[2] * 0.7), f); });
        out += fill(R(-80, y + rr * 0.3, 1760, 940 - y, 0), span([[0, mix(top, under, 0.55), 0], [0.25, under, 0.85], [1, under, 1]], 0, y - rr * 0.2, 0, y + rr * 3));
        puffs.forEach(function (p) { out += soft(p[0] - p[2] * 0.22, p[1] - p[2] * 0.45, p[2] * 0.8, p[2] * 0.34, '#ffffff', 0.65); });
        return out;
      }
      var l3 = sea(668, '#fff0dc', '#c8a0d0', 41, 92, 72) + soft(520, 700, 320, 60, '#ffd8a0', 0.7) + soft(1220, 690, 300, 60, '#ffd8a0', 0.6) + sea(736, '#fffaf0', '#a8b4ec', 67, 98, 68);
      /* near: marble terrace and balustrade */
      var marble = lin([[0, '#fffaec'], [0.12, '#f8e4bc'], [0.5, '#e0b888'], [1, '#9c7088']]);
      var l4 = fill(R(-80, 778, 1760, 170, 0), marble);
      var slabs = '', veins = '', r = rng(83);
      for (i = -8; i <= 8; i++) slabs += 'M' + (800 + i * 108) + ' 800L' + (800 + i * 196) + ' 946';
      slabs += 'M-80 824H1680M-80 862H1680M-80 914H1680';
      for (i = 0; i < 26; i++) { var vx = r() * 1600, vy = 810 + r() * 120; veins += 'M' + n(vx) + ' ' + n(vy) + 'q' + n(20 + r() * 30) + ' ' + n(r() * 16 - 8) + ' ' + n(50 + r() * 50) + ' ' + n(r() * 24 - 12); }
      l4 += line(veins, '#ffffff', 3, 0.45) + line(slabs, '#a87c6c', 3, 0.6) + line('M-80 827H1680M-80 865H1680', '#fff6dc', 2, 0.7) +
        soft(800, 868, 420, 66, '#fff6c8', 0.75) +
        /* inlaid compass */
        line(E(800, 866, 150, 40), '#c88c28', 6, 0.85) + line(E(800, 866, 128, 33), '#3c74c8', 4, 0.7) + edged('M800 832L822 858L912 866L822 874L800 900L778 874L688 866L778 858Z', lin([[0, '#ffe890'], [1, '#d8901c']]), '#a86c10', 2) + fill(E(800, 866, 17, 8), '#3c74c8') +
        fill(R(-80, 770, 1760, 20, 0), lin([[0, '#fff4a8'], [0.4, '#f8c038'], [1, '#a86818']])) + line('M-80 773H1680', '#ffffff', 2.4, 0.8) + soft(800, 796, 900, 14, '#6a3c68', 0.5);
      /* rails at the sides, keeping the middle open */
      [[-80, 470], [1130, 1680]].forEach(function (span2) {
        for (var x = span2[0] + 30; x < span2[1] - 20; x += 46) l4 += fill('M' + (x - 7) + ' 772Q' + (x - 17) + ' 746 ' + (x - 6) + ' 724Q' + (x - 9) + ' 712 ' + (x - 9) + ' 706H' + (x + 9) + 'Q' + (x + 9) + ' 712 ' + (x + 6) + ' 724Q' + (x + 17) + ' 746 ' + (x + 7) + ' 772Z', stone);
        l4 += fill(R(span2[0], 694, span2[1] - span2[0], 18, 7), lin([[0, '#fffdf4'], [0.55, '#f4d8ac'], [1, '#a87890']])) + line('M' + (span2[0] + 6) + ' 697H' + (span2[1] - 6), '#ffffff', 2, 0.9);
      });
      [40, 470, 1130, 1560].forEach(function (x) {
        var big = x < 100 || x > 1500, top = big ? 560 : 660, w = big ? 36 : 22;
        l4 += soft(x + 12, 786, w * 2.2, 14, '#5c3060', 0.55) + fill(R(x - w, top, w * 2, 782 - top, 6), stone) + line('M' + (x - w * 0.4) + ' ' + (top + 20) + 'V770M' + (x + w * 0.2) + ' ' + (top + 20) + 'V770', '#c49c94', 3, 0.6) +
          fill(R(x - w - 12, top - 18, w * 2 + 24, 26, 9), gold) + fill(R(x - w - 8, 764, w * 2 + 16, 24, 8), gold) + soft(x, top - 46, w * 1.9, w * 1.9, '#80d8ff', 0.75) +
          fill(E(x, top - 42, w * 0.72), ball('#3c9cf0')) + spec(x - w * 0.24, top - 42 - w * 0.3, w * 0.24, w * 0.16, -30, 1);
      });
      return [l1, l2, l3, l4];
    }
  };
  function realmBackground(realm) {
    var r = BG[realm] ? realm : 1;
    begin();
    var layers = BG[r]().map(function (l, i) { return '<g class="mq-layer-' + (i + 1) + '">' + l + '</g>'; }).join('');
    return '<svg xmlns="http://www.w3.org/2000/svg" class="mq-bg mq-realm-' + r + '" viewBox="0 0 1600 900" width="100%" height="100%" preserveAspectRatio="xMidYMid slice"' + ROUND + ' aria-hidden="true">' +
      finish() + layers + '</svg>';
  }

  /* ================= ICONS (48 x 48) ================= */
  /* glossy body with a thin darker edge */
  function ig(d, c, o) {
    o = o || {};
    return edged(d, o.f || lin([[0, lit(c, 0.42)], [0.48, c], [1, dim(c, 0.3)]], 0.2, 0, 0.6, 1), dim(c, 0.55), o.w || 1.8);
  }
  /* a chunky stroke (a glyph or handle) with a dark edge and a soft top light */
  function thick(d, color, w) {
    color = color || '#ffffff'; w = w || 5;
    return line(d, dim(color === '#ffffff' ? '#8a90b8' : color, 0.6), w + 3.6) + line(d, color, w) + line(d, lit(color, 0.7), w * 0.3, 0.8, 'transform="translate(-0.6 -0.9)"');
  }
  function disc(c) {
    return ig(E(24, 24, 21.5), c, { f: ball(c) }) + line('M8 29Q13 42 24 42.5Q35 42 40 29', lit(c, 0.45), 2, 0.7) + spec(16, 12, 9, 5.5, -35, 0.7);
  }
  var HEART = 'M24 43C10 34 3.5 26 3.5 16.5C3.5 9.5 8.5 5.5 14 5.5C19 5.5 22.5 8.5 24 12C25.5 8.5 29 5.5 34 5.5C39.5 5.5 44.5 9.5 44.5 16.5C44.5 26 38 34 24 43Z';
  function goldStar() {
    var d = starPath(24, 26, 22.5, 11.8);
    return ig(d, '#ffbc1e', { f: lin([[0, '#fff6a0'], [0.45, '#ffc824'], [1, '#e87c0c']], 0.2, 0, 0.6, 1) }) +
      fill('M24 3.5L24 26L2.6 19L17.4 16.9Z', '#ffffff', 0.3) + fill('M24 26L37.2 44.2L24 37.8L10.8 44.2Z', '#a84800', 0.2) + fill(starPath(24, 26, 12, 6.3), lin([[0, '#fff4a0'], [1, '#ffb014']])) + spec(18, 18, 5, 3, -30, 0.95);
  }
  var ICONS = {
    coin: function () {
      return ig(E(24, 25.5, 20.5, 20.5), '#c87c00') + ig(E(24, 23, 20.5), '#ffc424', { f: metal('#ffc424') }) + fill(E(24, 23, 14.5), lin([[0, '#c87800'], [1, '#ffd84a']], 0.2, 0, 0.6, 1)) +
        fill(starPath(24, 24.4, 10, 4.8), '#a86000', 0.65) + fill(starPath(24, 23, 10, 4.8), lin([[0, '#fffbd0'], [1, '#ffd030']])) + spec(13, 12, 7, 3.6, -40, 0.95) + fill(starPath(38, 10, 5.5, 1, 4), '#ffffff');
    },
    gem: function () {
      var c = '#28d0e4', d = P('13,6 35,6 45.5,18 24,44 2.5,18');
      return fill(d, c) + fill(P('13,6 17,17 2.5,18'), lit(c, 0.35)) + fill(P('13,6 35,6 31,17 17,17'), lit(c, 0.7)) + fill(P('35,6 45.5,18 31,17'), c) +
        fill(P('2.5,18 17,17 24,44'), lit(c, 0.18)) + fill(P('17,17 31,17 24,44'), lin([[0, lit(c, 0.5)], [1, c]])) + fill(P('31,17 45.5,18 24,44'), dim(c, 0.32)) +
        line('M2.5 18L17 17L13 6M17 17H31L35 6M31 17L45.5 18M17 17L24 44L31 17', '#ffffff', 1, 0.75) + line(d, dim(c, 0.58), 1.8) + fill(starPath(14, 13, 6, 1, 4), '#ffffff');
    },
    heart: function () { return ig(HEART, '#ff2e56', { f: rad([[0, '#ff98ac'], [0.45, '#ff3a5c'], [1, '#c0103c']], 0.36, 0.3, 0.75) }) + line('M10 27Q16 34 24 39Q33 33 39 25', '#ff8ca8', 2, 0.65) + spec(14, 13.5, 7, 4.6, -35, 0.95) + fill(E(10.5, 21, 1.6, 2), '#ffffff', 0.85); },
    'heart-empty': function () { return ig(HEART, '#4c4274', { f: lin([[0, '#2c2450'], [1, '#6c6098']]) }) + line('M10 17Q10 11 16 10.5', '#b4aadc', 2.6, 0.8) + line('M14 30Q19 35 24 38', '#a89cd4', 1.6, 0.5); },
    star: goldStar,
    'star-empty': function () { var d = starPath(24, 26, 22.5, 11.8); return ig(d, '#54487c', { f: lin([[0, '#30285a'], [1, '#6a5e96']]) }) + line('M19 20L23 11', '#b4aadc', 2.4, 0.8) + line(starPath(24, 26.5, 12, 6.3), '#8478b0', 1.4, 0.7); },
    timer: function () {
      return thick('M24 9V6M19.5 4.5H28.5M37 11.5L40.5 15', '#ffc02e', 4) + ig(E(24, 27, 18), '#3584ea', { f: metal('#3c8cf0') }) + edged(E(24, 27, 12.5), rad([[0, '#ffffff'], [0.7, '#f4f6ff'], [1, '#bcc4ea']]), '#1c3c80', 1.4) +
        line('M24 16.5V18.5M34.5 27H32.5M24 37.5V35.5M13.5 27H15.5', '#8a90b8', 1.6) + line('M24 27V19', '#2a1c50', 3) + line('M24 27L30.5 30.5', '#ff3a5c', 2.6) + fill(E(24, 27, 2.4), '#2a1c50') + spec(15, 17, 7, 3.6, -40, 0.85);
    },
    flame: function () {
      return ig('M25 2.5C27 12 40.5 16 40.5 29C40.5 39 33 45.5 24 45.5C15 45.5 7.500 39 7.5 30C7.5 23 12 20 14 14.500C17 18 18 20 19 22C23 17 26.5 11 25 2.5Z', '#ff6a14', { f: lin([[0, '#ffb428'], [0.5, '#ff6c14'], [1, '#d8201c']]) }) +
        fill('M24 21C28 27 34 29 34 35.5C34 40 30 43.5 24 43.5C18 43.5 14 40 14 35.5C14 30 21 28 24 21Z', lin([[0, '#ffd420'], [1, '#fff6a0']])) + fill(E(24, 38.5, 4.5, 4.8), '#ffffff', 0.9) + spec(14, 28, 3, 7, 15, 0.7);
    },
    freeze: function () {
      var d = '', i, a, c, s;
      for (i = 0; i < 6; i++) {
        a = i * Math.PI / 3 - Math.PI / 2; c = Math.cos(a); s = Math.sin(a);
        d += 'M24 24L' + n(24 + c * 19) + ' ' + n(24 + s * 19);
        [a - 0.75, a + 0.75].forEach(function (b) { d += 'M' + n(24 + c * 11.5) + ' ' + n(24 + s * 11.5) + 'l' + n(Math.cos(b) * 6.5) + ' ' + n(Math.sin(b) * 6.5); });
      }
      return line(d, '#14508c', 7.4) + line(d, '#5cd0ff', 4.2) + line(d, '#e8fcff', 1.4, 0.95, 'transform="translate(-0.6 -0.8)"') + ig(P('24,16 31,20 31,28 24,32 17,28 17,20'), '#7cdcff') + spec(21.5, 20.5, 4, 2.6, -30, 1);
    },
    'double': function () { return disc('#9452e8') + thick('M9.5 18L20 30M20 18L9.5 30', '#ffffff', 4.6) + thick('M27 19.500Q28 15 33 15Q39 16 37 22L27.500 32H38.5', '#ffffff', 4.6); },
    life: function () { return ICONS.heart() + thick('M24 15.500V30M16.500 23H31.500', '#ffffff', 5); },
    skip: function () {
      var d = 'M5 11Q5 6.500 9 9L23 20V11Q23 6.500 27 9L44 22Q46.500 24 44 26L27 39Q23 41.500 23 37V28L9 39Q5 41.500 5 37Z';
      return ig(d, '#3cbc3c') + line('M8 13L20 22M26 13L40 23.500', '#ffffff', 2.4, 0.65);
    },
    hint: function () {
      return fill(E(24, 19, 22), rad([[0, '#fff6a0', 0.95], [1, '#fff6a0', 0]])) + ig('M24 3.500C15 3.500 8.500 10 8.500 18C8.500 24 13 26.500 16 31.500V35H32V31.500C35 26.500 39.500 24 39.500 18C39.500 10 33 3.500 24 3.500Z', '#ffcc20', { f: rad([[0, '#fffce0'], [0.45, '#ffdc3c'], [1, '#f09400']], 0.38, 0.32, 0.72) }) +
        line('M20 34V24L24 28L28 24V34', '#a86000', 2.2) + spec(16.500, 11.500, 5.500, 4, -40, 1) + ig(R(15.500, 33.500, 17, 11, 3.500), '#aab2d8', { f: metal('#aab2d8') }) + line('M16 37.500H32M16 41H32', '#565e8c', 1.4);
    },
    lock: function () {
      return thick('M15.500 22V15Q15.500 6 24 6Q32.500 6 32.500 15V22', '#b9c2e4', 4.6) + ig(R(8, 20, 32, 25, 8), '#ffbc20', { f: metal('#ffbc20') }) + line(R(11, 23, 26, 19, 6), '#fff6b0', 1.4, 0.8) +
        fill(E(24, 30, 4.2), '#5a2a08') + fill('M22 31L20.800 39H27.200L26 31Z', '#5a2a08') + spec(14, 25, 5, 2.600, -25, 0.9);
    },
    sound: function () { return ig('M5 17H13L25.500 6.500V41.500L13 31H5Q3.500 31 3.500 29V19Q3.500 17 5 17Z', '#3584ea') + line('M13 18V30M15 16.500L23 10', '#bfe0ff', 1.8, 0.85) + thick('M31 17Q35.500 24 31 31M37 11Q46 24 37 37', '#3c9cf4', 3.6); },
    mute: function () { return ig('M5 17H13L25.500 6.500V41.500L13 31H5Q3.500 31 3.500 29V19Q3.500 17 5 17Z', '#8a90b4') + line('M13 18V30M15 16.500L23 10', '#e0e4f8', 1.8, 0.85) + thick('M31 18L43 30M43 18L31 30', '#ff3a5c', 4.6); },
    music: function () { return thick('M18 36V11L40.500 6V31M18 18L40.500 13', '#b878ff', 4.4) + ig(E(12.500, 37, 8.500, 7), '#9452e8', { f: ball('#9452e8') }) + ig(E(35, 33, 8.500, 7), '#9452e8', { f: ball('#9452e8') }) + spec(10, 34.500, 3.400, 2, -25, 1) + spec(32.500, 30.500, 3.400, 2, -25, 1); },
    settings: function () {
      var d = '', i;
      for (i = 0; i < 32; i++) {
        var a = (i + 0.5) * Math.PI / 16 - Math.PI / 2, r = (i % 4 < 2) ? 22 : 16;
        d += (i ? 'L' : 'M') + n(24 + Math.cos(a) * r) + ' ' + n(24 + Math.sin(a) * r);
      }
      return ig(d + 'Z', '#b4bcdc', { f: metal('#b4bcdc') }) + line(E(24, 24, 11.500), '#6a729c', 2, 0.8) + ig(E(24, 24, 7), '#4a4278', { f: lin([[0, '#1c1640'], [1, '#6c629c']]) }) + spec(14, 13, 6, 3, -40, 0.9);
    },
    back: function () {
      var d = 'M4.500 22.500L20 8.500Q23 6.500 23 10V16H39Q44 16 44 21V27Q44 32 39 32H23V38Q23 41.500 20 39.500L4.500 25.500Q3 24 4.500 22.500Z';
      return ig(d, '#ffb81c') + line('M8 22.500L20 12M22 19H40', '#fff6b0', 2.2, 0.85);
    },
    play: function () { return disc('#34b844') + edged('M18 14Q18 11 21 12.500L36 22Q38.500 24 36 26L21 35.500Q18 37 18 34Z', lin([[0, '#ffffff'], [1, '#d4e8ff']]), '#14602c', 1.8); },
    duel: function () {
      var sword = function (flip) {
        return '<g transform="' + (flip ? 'translate(48 0) scale(-1 1) ' : '') + 'rotate(45 24 24)">' +
          ig('M20 7.500L24 0.500L28 7.500V32H20Z', '#c4ccec', { f: lin([[0, '#ffffff'], [0.48, '#e4eaff'], [0.52, '#98a2cc'], [1, '#c8d0ee']], 0, 0, 1, 0), w: 1.4 }) +
          ig(R(13, 31, 22, 6, 3), '#ffbc20', { w: 1.4 }) + ig(R(21, 36.500, 6, 9, 2), '#9a5c33', { w: 1.4 }) + ig(E(24, 46, 3.400), '#ffbc20', { w: 1.2 }) + '</g>';
      };
      return sword(false) + sword(true);
    },
    shop: function () {
      return ig(R(7.500, 19, 33, 26, 4), '#ffdc98') + fill(R(8.500, 20, 31, 6, 1), '#a8603c', 0.35) + ig(R(19.500, 28, 11, 17, 3), '#9a5c33') + fill(E(27.500, 37, 1.400), '#ffdc60') + fill(R(10.500, 29, 6.500, 7, 1.500), '#7cd0ff') + fill(R(32.500, 29, 5, 7, 1.500), '#7cd0ff') +
        ig('M7 4.500H41L45.500 17Q45.500 23.500 39 23.500Q34 23.500 32.500 19Q31.500 23.500 27 23.500H21Q16.500 23.500 15.500 19Q14 23.500 9 23.500Q2.500 23.500 2.500 17Z', '#f8344e') +
        fill('M17 5.500H24V22.500H21Q17 22 15.800 19ZM31 5.500H38L43.800 18Q42.500 22.500 38 22.500Q34 22 32.700 18Z', lin([[0, '#ffffff'], [1, '#d4d8f0']])) + line('M8 7H40', '#ffffff', 1.600, 0.6);
    },
    quest: function () {
      return ig(R(9, 7, 30, 35, 3), '#ffe0a4') + ig(R(4.500, 3.500, 39, 9, 4.500), '#c48038') + ig(R(4.500, 36.500, 39, 9, 4.500), '#c48038') + line('M15 21Q20 16 23 23T31 27', '#8e4c24', 2.800, 0.9, 'stroke-dasharray="3 5"') + thick('M29 26.500L35.500 33M35.500 26.500L29 33', '#ff3a5c', 3.600);
    },
    trophy: function () {
      return thick('M12 10H6.500Q5 22 16 24M36 10H41.500Q43 22 32 24', '#ffbc20', 3.600) + ig('M12 4.500H36V17Q36 30.500 24 30.500Q12 30.500 12 17Z', '#ffbc20', { f: metal('#ffbc20') }) + ig(R(20, 29.500, 8, 8, 1), '#e8980c') + ig(R(11.500, 36, 25, 9.500, 3), '#9a5c33') + fill(R(18, 39, 12, 4, 1.500), '#ffd45c') +
        fill(starPath(24, 16.500, 8, 3.800), lin([[0, '#ffffff'], [1, '#ffe890']])) + spec(16, 9.500, 3, 4.500, 15, 0.95);
    },
    chest: function () {
      return ig(R(5, 21, 38, 23, 4), '#b8733c') + ig('M5 22Q5 5.500 24 5.500Q43 5.500 43 22Z', '#c8854a') + ig(R(10.500, 8.500, 6, 35.500, 1.500), '#aab2d8', { f: metal('#aab2d8'), w: 1 }) + ig(R(31.500, 8.500, 6, 35.500, 1.500), '#aab2d8', { f: metal('#aab2d8'), w: 1 }) + line('M5 22H43', '#4c2010', 2.400) + ig(R(19, 17.500, 10, 13, 3), '#ffbc20', { f: metal('#ffbc20'), w: 1.400 }) + fill(E(24, 23.500, 2), '#5a2a08') + spec(19, 10.500, 6, 2.600, -12, 0.7);
    },
    check: function () { return disc('#2cac40') + thick('M13 25L21 33L35.500 16', '#ffffff', 6); },
    cross: function () { return disc('#e8304c') + thick('M15.500 15.500L32.500 32.500M32.500 15.500L15.500 32.500', '#ffffff', 6); },
    speaker: function () { return disc('#2f7ce4') + edged('M10 19H16L25 11V37L16 29H10Z', lin([[0, '#ffffff'], [1, '#d4e4ff']]), '#123c80', 1.600) + line('M30 18Q34 24 30 30M35.500 13Q42.500 24 35.500 35', '#ffffff', 3.400); }
  };
  function icon(name, opts) {
    if (!Object.prototype.hasOwnProperty.call(ICONS, name)) return '';
    begin();
    var body = ICONS[name]();
    return '<svg xmlns="http://www.w3.org/2000/svg" class="mq-icon mq-icon-' + name + '" viewBox="0 0 48 48"' + (opts && opts.size ? sizeAttr(opts.size) : ' width="1em" height="1em"') +
      ROUND + ' aria-hidden="true" focusable="false">' + finish() + body + '</svg>';
  }

  /* ================= ANIMATION CSS ================= */
  var css = [
    '.mq-sprite{display:block;overflow:visible}',
    /* each moving sprite gets its own layer, so the painted scene behind it is not redrawn every frame */
    '.is-idle .mq-sprite,.is-attack .mq-sprite,.is-hit .mq-sprite,.is-defeat .mq-sprite{will-change:transform}',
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
    /* backgrounds drift (in small steps, so a full painted scene is not redrawn every frame) */
    '.mq-bg{display:block;overflow:hidden}',
    '.mq-bg .mq-layer-1{animation:mq-drift1 26s steps(56) infinite alternate}',
    '.mq-bg .mq-layer-2{animation:mq-drift2 19s steps(40) infinite alternate}',
    '.mq-bg .mq-layer-3{animation:mq-drift3 23s steps(28) infinite alternate}',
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

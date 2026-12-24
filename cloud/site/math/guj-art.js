/* Math Quest, Gujarati world: pictures that have no good emoji. All original, drawn as inline SVG; no files.
 * window.MQGujArt.pics[name]() returns a new <svg> each time, with its own gradient ids. */
(function () {
'use strict';
let seq = 0, uid = '', defs = '', gi = 0;

/* ---------- colour and shape helpers ---------- */
const mix = (a, b, t) => '#' + [1, 3, 5].map(i => Math.round(parseInt(a.substr(i, 2), 16) * (1 - t) + parseInt(b.substr(i, 2), 16) * t).toString(16).padStart(2, '0')).join('');
const lit = (c, t) => mix(c, '#fffaec', t);
const dim = (c, t) => mix(c, '#2a0f55', t);
const grad = (tag, attrs, stops) => { const id = uid + (++gi); defs += `<${tag} id="${id}"${attrs}>${stops.map(s => `<stop offset="${s[0]}" stop-color="${s[1]}"${s[2] === undefined ? '' : ` stop-opacity="${s[2]}"`}/>`).join('')}</${tag}>`; return `url(#${id})`; };
const ball = c => grad('radialGradient', ' cx=".36" cy=".3" r=".8"', [[0, lit(c, .65)], [.4, lit(c, .08)], [.72, c], [1, dim(c, .28)]]);
const down = (c1, c2) => grad('linearGradient', ' x1="0" y1="0" x2="0" y2="1"', [[0, c1], [1, c2]]);
const across = c => grad('linearGradient', ' x1="0" y1="0" x2="1" y2="0"', [[0, dim(c, .15)], [.3, lit(c, .4)], [.6, c], [1, dim(c, .32)]]);
const path = (d, f, e, w, x) => `<path d="${d}" fill="${f}"${e ? ` stroke="${e}" stroke-width="${w || 2.2}"` : ''}${x ? ' ' + x : ''}/>`;
const line = (d, c, w, x) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}"${x ? ' ' + x : ''}/>`;
/* a shaded form in colour c, with its darker edge */
const vol = (d, c, w, x) => path(d, ball(c), dim(c, .48), w, x);
const oval = (cx, cy, rx, ry, f, e, w, rot) => `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${f}"${e ? ` stroke="${e}" stroke-width="${w || 2.2}"` : ''}${rot ? ` transform="rotate(${rot} ${cx} ${cy})"` : ''}/>`;
const orb = (cx, cy, rx, ry, c, rot, w) => oval(cx, cy, rx, ry, ball(c), dim(c, .48), w, rot);
const dot = (cx, cy, r, f) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${f}"/>`;
const shine = (cx, cy, rx, ry, rot, op) => `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="#fff" opacity="${op || .55}" transform="rotate(${rot || -35} ${cx} ${cy})"/>`;
const floor = (cx, cy, rx) => `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${rx / 7}" fill="#1e0a46" opacity=".18"/>`;
const eye = (x, y, r) => dot(x, y, r, '#1b1430') + dot(x - r * .3, y - r * .35, r * .38, '#fff');
const turn = (deg, cx, cy, inner) => `<g transform="rotate(${deg} ${cx} ${cy})">${inner}</g>`;
const ring = (n, fn, off) => Array.from({ length: n }, (_, i) => turn((off || 0) + i * 360 / n, 50, 50, fn(i))).join('');
const leaf = (x, y, len, deg) => turn(deg, x, y, vol(`M${x} ${y}q${len * .4} ${-len * .42} ${len} 0q${-len * .6} ${len * .42} ${-len} 0z`, '#3faa45', 1.8) + line(`M${x + 2} ${y}h${len * .7}`, '#d6f5a0', 1.3, 'opacity=".8"'));

const art = {
  lotus() {
    const petal = (deg, c, h, w) => turn(deg, 50, 72, vol(`M50 72C${50 - w} ${72 - h * .3} ${50 - w * .8} ${72 - h * .75} 50 ${72 - h}C${50 + w * .8} ${72 - h * .75} ${50 + w} ${72 - h * .3} 50 72z`, c, 2));
    return oval(50, 78, 44, 14, ball('#3faa45'), dim('#3faa45', .45)) + line('M50 78L14 80M50 78L80 86M50 78L28 89', '#b9ee8a', 1.6, 'opacity=".7"') +
      petal(-74, '#f2549a', 44, 15) + petal(74, '#f2549a', 44, 15) + petal(-42, '#ff72ae', 53, 17) + petal(42, '#ff72ae', 53, 17) +
      petal(-16, '#ff8fc2', 60, 17) + petal(16, '#ff8fc2', 60, 17) + petal(0, '#ffb3d6', 48, 18) +
      petal(-58, '#ff85bb', 30, 14) + petal(58, '#ff85bb', 30, 14) + petal(0, '#ffcfe4', 24, 20);
  },
  guava() {
    return floor(50, 91, 40) + line('M37 24q-2-10 5-16', '#7a5227', 4, 'stroke-linecap="round"') + leaf(40, 14, 28, -8) +
      vol('M37 21C45 21 46 31 55 37C68 45 68 66 58 77C46 90 20 90 11 75C3 61 9 45 22 37C30 31 29 21 37 21z', '#96cf3c') + shine(23, 50, 6, 11, 35) +
      orb(67, 66, 27, 26, '#a9d84a') + oval(67, 66, 22, 21, '#fff3d6') + oval(67, 66, 16, 15, ball('#ff7f93')) +
      [[60, 60], [68, 57], [75, 62], [76, 71], [69, 76], [60, 73], [57, 66], [67, 66]].map(p => oval(p[0], p[1], 2, 2.3, '#fff0b8', '#c98a3a', .9)).join('');
  },
  seed() {
    return floor(50, 92, 36) + leaf(52, 14, 30, -20) +
      vol('M50 14C74 8 92 28 90 52C88 76 70 91 50 91C30 91 12 76 10 52C8 28 26 8 50 14z', '#f2672e', 2.4) +
      oval(50, 53, 33, 33, grad('radialGradient', '', [[0, '#ffb629'], [.62, '#ffd34d'], [1, '#ffe89a']]), '#d9621c', 1.6) +
      oval(50, 54, 19, 25, ball('#9b5a2a'), '#512708', 2.6) +
      line('M42 38q-7 16 1 32M52 34q8 18 0 40M46 46q4 8 0 17', '#5d2f0d', 1.8, 'stroke-linecap="round" opacity=".75"') + shine(43, 41, 4, 8, 25) + shine(25, 32, 5, 11, 45);
  },
  heap() {
    let grains = '';
    const rows = [[30, 1], [40, 2], [50, 3], [60, 4], [70, 5], [79, 6]];
    rows.forEach((r, i) => { for (let j = 0; j < r[1]; j++) { const x = 50 + (j - (r[1] - 1) / 2) * 12.5 + (i % 2 ? 2 : -2), y = r[0] + (j % 2) * 3; grains += orb(x, y, 3.3, 5.6, j % 2 ? '#f7c945' : '#ffdc6b', (j * 37 + i * 23) % 70 - 35, 1.1); } });
    return floor(50, 88, 47) + vol('M4 86C18 80 33 40 43 23Q50 12 57 23C67 40 82 80 96 86Q50 95 4 86z', '#e9ab27', 2.4) + grains +
      [[8, 91, 70], [24, 93, -50], [80, 93, 40], [94, 90, -70], [50, 94, 85]].map(g => orb(g[0], g[1], 3, 5, '#ffd354', g[2], 1.1)).join('') + shine(35, 46, 3, 12, 28);
  },
  trunk() {
    const bark = '#a9652f';
    return floor(50, 92, 40) +
      orb(27, 21, 20, 16, '#43ad45') + orb(73, 21, 20, 16, '#43ad45') + orb(50, 14, 24, 14, '#59c24d') +
      path('M34 24Q50 34 66 24L64 70Q68 84 88 90Q74 93 64 87Q60 94 52 90Q44 95 38 87Q28 94 12 90Q33 83 36 70z', across(bark), '#4d2608', 2.6, 'stroke-linejoin="round"') +
      line('M42 34q4 14-1 28M55 32q-3 10 0 18M59 56q-5 12 0 24M46 68q-3 10-6 16', '#5b2f10', 2.6, 'stroke-linecap="round"') +
      oval(51, 58, 4.5, 7, '#6d3a15', '#4d2608', 1.8);
  },
  kite() {
    return line('M50 46C50 66 74 70 66 84S76 96 90 92', '#6b5a86', 1.8, 'stroke-linecap="round"') +
      path('M48 4L84 41L48 78L12 41z', down('#ff5468', '#d81f4a'), '#7a0f30', 2.6, 'stroke-linejoin="round"') +
      path('M48 4L84 41H12z', down('#ffe45c', '#ffae1f')) + path('M48 41L68 58L48 78L28 58z', down('#4fc3ff', '#2270e0')) +
      path('M48 4L84 41L48 78L12 41z', 'none', '#6a1140', 2.6, 'stroke-linejoin="round"') +
      line('M48 4V78', '#5a2a18', 2.6) + line('M13 41Q48 6 83 41', '#5a2a18', 2.6) +
      path('M48 74L62 94Q48 89 34 94z', down('#8e5ce8', '#5a2bb0'), '#3a1a72', 2.2, 'stroke-linejoin="round"') + shine(32, 30, 4, 10, 45);
  },
  pinwheel() {
    const cols = ['#ff4f63', '#ffc928', '#35b8ff', '#48c95a'];
    return path('M46 42h8l3 54q-7 4-12 0z', across('#c98a45'), '#6b3d12', 2) +
      cols.map((c, i) => turn(i * 90 + 12, 50, 41, vol('M50 41L50 3Q80 6 83 29Q68 26 50 41z', c, 2.2) + path('M50 41L60 12Q74 16 83 29Q68 26 50 41z', lit(c, .5), dim(c, .4), 1.4))).join('') +
      orb(50, 41, 7.5, 7.5, '#f4f0ff') + dot(50, 41, 2.6, '#6a3bb5');
  },
  top() {
    const body = 'M22 34C22 22 36 20 50 20S78 22 78 34C78 52 62 66 53 80H47C38 66 22 52 22 34z', clip = uid + 'c';
    defs += `<clipPath id="${clip}"><path d="${body}"/></clipPath>`;
    return floor(50, 94, 30) +
      path('M46 78H54L50 95z', across('#aab2c8'), '#4b516b', 1.8, 'stroke-linejoin="round"') +
      path('M43 8h14v15H43z', across('#d99a4e'), '#6b3d12', 2.2) + orb(50, 8, 8, 4.5, '#e8ac5e') +
      vol(body, '#e2334f') + `<g clip-path="url(#${clip})">` +
      path('M12 33Q50 46 88 33V43Q50 57 12 43z', down('#ffe45c', '#f5a81c')) + path('M12 48Q50 62 88 48V56Q50 71 12 56z', down('#41cf6a', '#178f47')) +
      path('M12 61Q50 74 88 61V67Q50 81 12 67z', down('#46b8ff', '#2169d8')) + '</g>' + path(body, 'none', '#6d0f2e', 2.6) + shine(34, 31, 5, 9, 45) +
      line('M57 12C86 8 96 30 82 46S80 76 94 80', '#fff3d0', 3.4, 'stroke-linecap="round"') + line('M57 12C86 8 96 30 82 46S80 76 94 80', '#a98a52', 1, 'stroke-dasharray="2 3"');
  },
  monk() {
    const skin = '#d99a66';
    return floor(50, 94, 36) +
      vol('M15 95C16 68 27 52 50 52S84 68 85 95Q50 99 15 95z', '#f4f1ea', 2.4) +
      line('M33 58C46 68 60 76 72 95M27 68Q34 80 33 95', '#a9a3bd', 2.2, 'stroke-linecap="round"') +
      orb(23, 33, 6, 8, skin) + orb(77, 33, 6, 8, skin) + orb(50, 31, 27, 27, skin) +
      path('M26 22Q33 5 50 5T74 22Q62 14 50 14T26 22z', '#8d7f86', null, 0, 'opacity=".45"') +
      line('M35 30q5-6 10 0M55 30q5-6 10 0', '#2a1430', 2.8, 'stroke-linecap="round"') + line('M40 42q10 9 20 0', '#8a2c3a', 3, 'stroke-linecap="round"') +
      dot(32, 40, 4.5, '#ff6f7d" opacity=".35') + dot(68, 40, 4.5, '#ff6f7d" opacity=".35') +
      path('M50 58C44 62 41 72 42 80Q50 85 58 80C59 72 56 62 50 58z', ball(skin), dim(skin, .48), 2) + line('M50 61V81', dim(skin, .45), 1.6) +
      path('M37 79Q50 86 63 79L65 87Q50 93 35 87z', '#e6e1f0', '#8b84a6', 1.8);
  },
  chariot() {
    const wheel = (cx, cy, r) => dot(cx, cy, r, '#4a2008') + dot(cx, cy, r - 2.6, ball('#ffc02e')) + dot(cx, cy, r - 7, '#7c2f10') +
      Array.from({ length: 8 }, (_, i) => turn(i * 45, cx, cy, line(`M${cx} ${cy}v${-(r - 6)}`, '#ffd45a', 3))).join('') + orb(cx, cy, 4.6, 4.6, '#ffcf45');
    const white = '#e9e6f4', legH = d => line(d, '#77719a', 6.6, 'stroke-linecap="round" stroke-linejoin="round"') + line(d, '#f4f2fb', 3.4, 'stroke-linecap="round" stroke-linejoin="round"');
    return floor(50, 93, 47) +
      /* the horse in front */
      line('M63 62Q54 66 55 80', '#8a5a2e', 5, 'stroke-linecap="round"') + legH('M66 70L62 80L64 90') + legH('M72 72L72 90') + legH('M82 70L84 90') + legH('M87 66L96 75L91 82') +
      vol('M62 62Q64 52 76 54L79 38Q81 28 88 28L98 45Q99 52 92 51L87 47Q89 62 88 68Q84 76 72 75Q62 73 62 62z', white, 2.2) +
      path('M83 30L83 19L90 28z', '#f4f2fb', '#77719a', 1.8, 'stroke-linejoin="round"') + line('M84 29Q74 36 76 55', '#8a5a2e', 5.5, 'stroke-linecap="round"') + eye(89, 37, 2.4) +
      line('M50 66L76 63', '#8a4a18', 3.6, 'stroke-linecap="round"') + line('M42 52Q70 46 94 47', '#e8324f', 1.8) +
      /* the chariot */
      path('M10 30V58M44 30V58', 'none', '#9a5a1e', 4) +
      vol('M3 33Q6 16 27 13Q48 16 51 33q-6 6-12 0q-6 6-12 0q-6 6-12 0q-6 6-12 0z', '#e8324f', 2.2) +
      path('M19 15Q27 3 35 15z', down('#ffe27a', '#eda311'), '#8a5a06', 1.6) + line('M27 9V1', '#6b3d12', 2) + path('M28 1L46 5L28 10z', '#ff8a1f', '#a14a05', 1.2) +
      vol('M2 46Q14 54 34 52L52 45Q59 54 53 66Q48 75 38 75H11Q2 66 2 46z', '#8c4fd6', 2.4) +
      line('M5 55Q28 62 55 53', '#ffd34d', 3.6, 'stroke-linecap="round"') +
      wheel(26, 74, 19);
  },
  shehnai() {
    return '<g transform="translate(8 1) scale(.9)">' + turn(40, 50, 50,
      line('M50 2v9', '#e9d9a0', 4.5, 'stroke-linecap="round"') + oval(50, 11, 7, 3, ball('#ffc83c'), '#8a5a06', 1.6) + path('M47 13h6v7h-6z', across('#e0a92e'), '#8a5a06', 1.4) +
      path('M45 19h10l8 55H37z', across('#8e3f22'), '#3f1505', 2.4, 'stroke-linejoin="round"') +
      [30, 40, 50, 60].map(y => oval(50, y, 3, 3.4, '#1d0a04', '#d49a6a', 1.1)).join('') +
      path('M43 20h14v5H43z', across('#ffc83c'), '#8a5a06', 1.4) +
      path('M37 72h26q2 13 17 21H20q15-8 17-21z', across('#ffbe2b'), '#80500a', 2.4, 'stroke-linejoin="round"') +
      oval(50, 93, 30, 6, '#ffdc6e', '#80500a', 2.2) + oval(50, 93.5, 22, 3.6, '#7a4a0c') + line('M37 73h26', '#fff0b0', 3)) + '</g>' +
      /* two music notes */
      [[82, 27], [84, 57]].map(p => oval(p[0], p[1], 6, 4.6, '#7c46d0', '#3d1a78', 1.4, -20) + line(`M${p[0] + 5.2} ${p[1] - 1}v-17q6 2 8 8`, '#5a2bb0', 2.8, 'stroke-linecap="round"')).join('');
  },
  hexagon() {
    const p = 'M28 12H72L94 50L72 88H28L6 50z';
    return floor(50, 95, 34) + path(p, grad('linearGradient', ' x1="0" y1="0" x2="1" y2="1"', [[0, '#7ff0e4'], [.5, '#1fbfd0'], [1, '#3560d8']]), '#1b2c7a', 4, 'stroke-linejoin="round"') +
      path('M34 23H66L81 50L66 77H34L19 50z', 'none', '#ffffff', 2.4, 'opacity=".55" stroke-linejoin="round"') + shine(34, 32, 5, 13, 40) +
      [[28, 12], [72, 12], [94, 50], [72, 88], [28, 88], [6, 50]].map(q => orb(q[0], q[1], 5, 5, '#ffc928', 0, 1.6)).join('');
  },
  wool() {
    return floor(48, 90, 40) + line('M66 76C76 92 92 74 96 90', '#e0306f', 5, 'stroke-linecap="round"') +
      orb(46, 48, 39, 39, '#ff5c97') +
      line('M14 30C36 36 62 58 70 80M10 46C30 52 48 66 52 86M22 19C46 28 74 46 82 66M36 11C56 18 76 30 84 44', '#b81e62', 2.8, 'stroke-linecap="round"') +
      line('M9 55C18 34 44 16 66 14M17 70C28 46 54 28 80 26M32 82C40 62 60 44 85 40', '#ffc2da', 2.8, 'stroke-linecap="round"') +
      line('M12 62Q4 80 22 90', '#ff5c97', 5, 'stroke-linecap="round"') + shine(27, 29, 6, 12, 45, .4);
  },
  sage() {
    const skin = '#cf8c55';
    return floor(50, 95, 38) +
      vol('M12 96C14 70 26 56 50 56S86 70 88 96Q50 100 12 96z', '#ff8b1f', 2.4) + line('M28 68Q40 82 38 96M72 68Q62 82 64 96', '#b8500a', 2.2) +
      orb(50, 13, 13, 11, '#e9e7f2') + line('M38 20q12 6 24 0', '#b9561a', 4, 'stroke-linecap="round"') +
      vol('M22 46C18 26 32 19 50 19S82 26 78 46Q72 60 50 60T22 46z', '#e9e7f2', 2) +
      orb(50, 39, 21, 20, skin) +
      line('M37 35q5-5 10 0M53 35q5-5 10 0', '#2a1430', 2.6, 'stroke-linecap="round"') + line('M36 29l11-2M64 29l-11-2', '#f4f2fa', 3.6, 'stroke-linecap="round"') +
      line('M50 22v8', '#e8262f', 3.2, 'stroke-linecap="round"') +
      vol('M29 44Q38 48 50 45Q62 48 71 44Q74 68 62 78Q58 90 50 90T38 78Q26 68 29 44z', '#f6f5fc', 2.2) +
      path('M50 47Q42 43 34 52Q43 57 50 52Q57 57 66 52Q58 43 50 47z', '#fff', '#9b95b8', 1.6) + orb(50, 45, 4.5, 4, skin, 0, 1.4) +
      line('M39 63q3 10 9 18M61 63q-3 10-9 18', '#b4aecb', 1.8, 'stroke-linecap="round"') + line('M45 57q5 4 10 0', '#8a2c3a', 2.4, 'stroke-linecap="round"');
  },
  anvil() {
    const steel = 'linear';
    const s = grad(steel + 'Gradient', ' x1="0" y1="0" x2="0" y2="1"', [[0, '#dfe5f5'], [.25, '#8f99b8'], [.6, '#565f82'], [1, '#333955']]);
    return floor(50, 94, 44) +
      path('M24 72H80L83 92Q52 98 21 92z', across('#a9662e'), '#4a2408', 2.4) + line('M36 78v13M52 80v14M70 78v13', '#6b380f', 2) +
      path('M2 28Q14 24 34 24H92Q96 24 95 30L92 40H76Q66 44 65 54Q66 62 78 66V74H26V66Q40 62 40 52Q38 44 28 43Q10 40 2 28z', s, '#1f2440', 2.8, 'stroke-linejoin="round"') +
      path('M34 24H92Q96 24 95 30H32z', '#eef2ff', '#1f2440', 1.6) + line('M8 29Q18 34 32 35', '#fff', 2.4, 'opacity=".7" stroke-linecap="round"') + line('M46 50Q46 60 36 67', '#fff', 2.4, 'opacity=".4" stroke-linecap="round"');
  },
  pillow() {
    const p = 'M8 24Q20 18 30 25Q50 17 70 25Q80 18 92 24Q96 32 89 40Q95 55 89 68Q97 78 92 84Q80 90 70 80Q50 88 30 80Q20 90 8 84Q3 78 11 68Q5 55 11 40Q4 32 8 24z', clip = uid + 'c';
    defs += `<clipPath id="${clip}"><path d="${p}"/></clipPath>`;
    return floor(50, 93, 42) + vol(p, '#6fb8ff', 2.6) + `<g clip-path="url(#${clip})">` +
      line('M27 0Q32 52 27 100M42 0Q45 52 42 100M58 0Q55 52 58 100M73 0Q68 52 73 100', '#ffffff', 5, 'opacity=".55"') + '</g>' +
      line('M13 29Q23 35 30 34M87 29Q77 35 70 34M13 79Q23 71 30 71M87 79Q77 71 70 71', '#2a67b8', 2.4, 'stroke-linecap="round"') +
      path(p, 'none', '#1e4f96', 2.6) + shine(32, 37, 14, 7, -15, .55);
  },
  howdah() {
    const grey = '#c9cddd', edge = '#8b90a8';
    const legE = x => path(`M${x} 74h12v20q-6 3-12 0z`, across(grey), edge, 1.8);
    return floor(50, 95, 46) + legE(18) + legE(33) + legE(55) +
      line('M13 74Q5 80 7 90', edge, 3, 'stroke-linecap="round"') +
      oval(42, 74, 32, 14, ball(grey), edge, 2) +
      path('M66 66Q73 57 84 61Q96 66 93 80Q91 87 95 92Q90 97 85 93Q80 85 82 79Q70 81 66 74z', ball(grey), edge, 2) +
      oval(69, 71, 8, 11, '#b9bed1', edge, 1.8, -12) + eye(83, 70, 2.3) + path('M82 80q3 8 10 8q-4-4-4-10z', '#fffaf0', '#a89a78', 1.1) +
      /* the seat, big and bright */
      path('M10 58H70L66 76Q59 84 53 76Q47 85 40 77Q33 85 27 76Q20 84 14 76z', down('#ff3d57', '#b80f3a'), '#6d0a26', 2.4, 'stroke-linejoin="round"') +
      line('M14 71Q20 78 27 70Q34 79 40 71Q47 79 53 70Q60 77 66 70', '#ffe14d', 3) +
      path('M14 26h5v24h-5zM61 26h5v24h-5z', '#ffc928', '#8a5a06', 1.4) +
      vol('M6 30Q9 8 40 5Q71 8 74 30q-8.5 7-17 0q-8.5 7-17 0q-8.5 7-17 0q-8.5 7-17 0z', '#ff2f86', 2.4) +
      line('M10 26Q40 16 70 26', '#ffe14d', 3.6) + orb(40, 5, 4.5, 4.5, '#ffd12e', 0, 1.4) +
      path('M11 43H69L66 61H14z', down('#fff06a', '#ffac0f'), '#8a5a06', 2.4, 'stroke-linejoin="round"') +
      [26, 40, 54].map(x => orb(x, 52, 4.6, 5, x === 40 ? '#e8263f' : '#1fb6ee', 0, 1.4)).join('');
  },
  donkey() {
    const c = '#9b93a8', ear = d => vol(d, c, 2.4);
    return ear('M36 34C22 28 12 12 15 2C27 4 40 16 46 30z') + ear('M64 34C78 28 88 12 85 2C73 4 60 16 54 30z') +
      path('M35 28C27 24 21 15 20 8C28 11 35 19 40 28zM65 28C73 24 79 15 80 8C72 11 65 19 60 28z', '#f2aebb') +
      vol('M50 20C70 20 78 34 75 52L72 66Q78 84 64 93Q50 99 36 93Q22 84 28 66L25 52C22 34 30 20 50 20z', c, 2.4) +
      path('M41 24L44 12L49 20L52 9L55 20L60 13L59 25Q50 30 41 24z', '#453350', '#2c1c3a', 1.6, 'stroke-linejoin="round"') +
      oval(50, 77, 23, 18, ball('#f3e9e0'), '#8b7b80', 2) +
      oval(41, 73, 3.4, 4.8, '#4b2c3c', null, 0, 20) + oval(59, 73, 3.4, 4.8, '#4b2c3c', null, 0, -20) + line('M40 85q10 7 20 0', '#7a3346', 2.8, 'stroke-linecap="round"') +
      oval(37, 48, 7.5, 8.5, '#f3e9e0') + oval(63, 48, 7.5, 8.5, '#f3e9e0') + eye(37.5, 49, 4.8) + eye(62.5, 49, 4.8);
  },
  pigeon() {
    const c = '#8f9fc4';
    return floor(50, 94, 34) + line('M44 74v17M60 74v17M44 91l-8 2M44 91l7 2M60 91l-8 2M60 91l7 2', '#e8567a', 4, 'stroke-linecap="round"') +
      path('M30 58L4 76L10 82L14 80L18 86L44 72z', down('#77809f', '#3f4666'), '#2c3150', 2, 'stroke-linejoin="round"') +
      vol('M62 12C78 10 86 24 82 36C90 54 82 72 64 78C44 84 26 74 24 62C28 50 44 44 54 40C54 26 52 14 62 12z', c, 2.4) +
      path('M55 36Q68 46 83 38Q88 50 84 56Q68 62 53 45z', grad('linearGradient', ' x1="0" y1="0" x2="1" y2="1"', [[0, '#3fd0a8'], [.55, '#5b8fd8'], [1, '#a05fd6']])) +
      vol('M58 52C66 62 52 74 34 76L14 74Q28 54 44 50Q52 48 58 52z', '#b7c3df', 2) +
      line('M32 62Q40 66 40 74M42 56Q52 62 50 71', '#39415f', 4.5, 'stroke-linecap="round"') +
      path('M80 22L97 29L81 33z', '#4a4f66', '#242842', 1.6, 'stroke-linejoin="round"') + oval(80, 22, 4.5, 3, '#f4f2ff', '#8d87a8', 1, 25) +
      dot(70, 23, 5.2, '#ff9a1f') + eye(70, 23, 3.2) + shine(63, 17, 3, 6, 55);
  },
  pomegranate() {
    const red = '#e0263f';
    return floor(50, 94, 38) +
      path('M38 26L30 5L43 13L50 2L57 13L70 5L62 26z', down('#f0614f', '#b01f30'), '#6d0a20', 2.4, 'stroke-linejoin="round"') +
      orb(50, 56, 40, 37, red) + shine(27, 40, 6, 13, 40) +
      path('M50 45C70 38 84 52 80 68C76 84 56 88 46 78C36 68 36 50 50 45z', '#ffe7c4', '#a8142f', 2.4) +
      [[53, 53], [64, 51], [73, 59], [47, 63], [58, 62], [69, 68], [52, 73], [62, 76], [73, 75], [62, 69]].map(p => orb(p[0], p[1] - 1, 5, 5.4, '#e81d4c', 0, .9) + dot(p[0] - 1.5, p[1] - 3, 1.3, '#fff')).join('');
  },
  papaya() {
    return floor(50, 95, 30) + turn(24, 50, 50,
      vol('M50 3C62 3 64 20 72 34C86 56 84 96 50 96S14 56 28 34C36 20 38 3 50 3z', '#8fbf2e', 2.6) +
      path('M50 9C58 9 59 24 66 36C78 56 78 90 50 90S22 56 34 36C41 24 42 9 50 9z', grad('radialGradient', ' cx=".5" cy=".62" r=".6"', [[0, '#ff7a1a'], [.7, '#ff9d2e'], [1, '#ffd35a']])) +
      oval(50, 62, 14, 24, '#d9560f') +
      [[46, 46], [55, 50], [44, 55], [52, 59], [59, 62], [42, 65], [50, 69], [57, 73], [45, 76], [51, 81], [56, 56], [50, 51]].map(p => orb(p[0], p[1], 3.6, 3.9, '#3a2b2e', 0, .8) + dot(p[0] - 1.2, p[1] - 1.4, 1, '#fff')).join('') +
      shine(35, 50, 3, 12, 12));
  },
  okra() {
    const pod = (deg, dx) => turn(deg, 50, 50, `<g transform="translate(${dx} 0)">` +
      vol('M38 24Q50 19 62 24Q63 56 53 92Q50 99 47 92Q37 56 38 24z', '#59ad33', 2.6) +
      line('M45 27Q43 58 49 90M55 27Q57 58 51 90', '#2f6f1c', 2.2, 'stroke-linecap="round"') + line('M50 27V84', '#c6ee85', 3, 'stroke-linecap="round" opacity=".85"') +
      path('M36 27Q38 17 45 16L46 5Q50 2 54 5L55 16Q62 17 64 27Q57 22 50 28Q43 22 36 27z', down('#a9c94a', '#5f8426'), '#2c4a10', 2, 'stroke-linejoin="round"') + '</g>');
    return floor(50, 93, 36) + pod(-30, -8) + pod(26, 9);
  },
  peas() {
    return turn(-28, 50, 50,
      path('M3 46Q50 6 97 46Q50 34 3 46z', down('#7fcf45', '#3f8f22'), '#22560f', 2.4, 'stroke-linejoin="round"') +
      path('M3 46Q50 30 97 46Q50 62 3 46z', '#2f6f1c') +
      [[22, 47, 11], [38, 45, 13.5], [56, 44, 14], [73, 45, 12], [86, 46, 7.5]].map(p => orb(p[0], p[1], p[2], p[2], '#8ed63f', 0, 2) + shine(p[0] - p[2] * .35, p[1] - p[2] * .4, p[2] * .25, p[2] * .18, -35, .8)).join('') +
      path('M3 46Q24 56 50 54T97 46Q76 82 46 80Q18 76 3 46z', down('#8fd94c', '#3c8c20'), '#22560f', 2.4, 'stroke-linejoin="round"') +
      line('M14 57Q48 76 82 60', '#d4f59c', 2.4, 'stroke-linecap="round" opacity=".8"') +
      line('M96 46q4-7-1-11M3 46l-2-6', '#3c8c20', 3.4, 'stroke-linecap="round"'));
  },
  marigold() {
    const layer = (n, r, size, c, off) => ring(n, () => orb(50, 50 - r, size, size * .9, c, 0, 1.3), off);
    return leaf(64, 74, 32, 30) + leaf(36, 74, 32, 150) +
      layer(14, 33, 10.5, '#f56f0c', 0) + dot(50, 50, 34, '#ef7a0c') + layer(11, 23, 10, '#ff920f', 12) +
      layer(8, 13, 9.5, '#ffab14', 0) + layer(5, 5, 7.5, '#ffc626', 20) + orb(50, 50, 6, 6, '#ffd23c', 0, 1.2);
  },
  plumeria() {
    const petal = grad('radialGradient', ' gradientUnits="userSpaceOnUse" cx="50" cy="50" r="42"', [[0, '#ffb000'], [.42, '#ffd21f'], [.62, '#ffee8a'], [.78, '#ffffff'], [1, '#f6f3ff']]);
    return leaf(60, 72, 36, 40) + leaf(40, 30, 36, 220) +
      ring(5, () => path('M50 52C30 46 24 24 36 11C45 2 62 4 68 15C76 30 66 44 50 52z', petal, '#a99a86', 2.2), 0) +
      ring(5, () => line('M50 49Q48 40 49 33', '#f59a00', 2.4, 'stroke-linecap="round"'), 4) + dot(50, 50, 5, '#e8790a');
  },
  jasmine() {
    const petal = (len, w, n, off) => Array.from({ length: n }, (_, i) => turn(off + i * 360 / n, 0, 0, path(`M0 0C${-w} ${-len * .35} ${-w * .9} ${-len * .85} 0 ${-len}C${w * .9} ${-len * .85} ${w} ${-len * .35} 0 0z`, down('#ffffff', '#eceaf8'), '#77719c', 1.5))).join('');
    const flower = (x, y, s) => `<g transform="translate(${x} ${y}) scale(${s})">` + petal(28, 8, 11, 0) + petal(18, 7, 9, 16) + petal(9, 5, 6, 0) + dot(0, 0, 2.4, '#f1f0d8') + '</g>';
    const bud = (x, y, deg) => turn(deg, x, y, path(`M${x} ${y}C${x - 9} ${y - 7} ${x - 6} ${y - 18} ${x} ${y - 22}C${x + 6} ${y - 18} ${x + 9} ${y - 7} ${x} ${y}z`, down('#ffffff', '#e9e7f4'), '#77719c', 1.8) + path(`M${x - 5} ${y - 4}L${x} ${y + 5}L${x + 5} ${y - 4}L${x} ${y}z`, '#3c9a3a', '#22601f', 1.2));
    return line('M14 94Q40 84 52 62M52 62Q66 54 76 36', '#2f8a36', 4, 'stroke-linecap="round"') +
      leaf(34, 86, 40, 4) + leaf(32, 78, 32, 200) + leaf(60, 60, 34, 26) +
      bud(79, 34, 28) + flower(36, 38, 1.15) + flower(69, 69, .9);
  },
  pumpkin() {
    const c = '#ff8a17', rib = (cx, rx, ry) => orb(cx, 58, rx, ry, c, 0, 2.2);
    return floor(50, 93, 42) + leaf(54, 22, 32, -14) +
      path('M45 28Q46 14 38 8L48 4Q58 12 56 28z', down('#8a9a3a', '#4f6a1e'), '#2c400c', 2.2, 'stroke-linejoin="round"') +
      rib(22, 18, 28) + rib(78, 18, 28) + rib(34, 19, 33) + rib(66, 19, 33) + rib(50, 18, 35) + shine(43, 39, 4, 11, 20) + shine(20, 46, 3, 8, 30);
  },
  sparrow() {
    const brown = '#a9672f';
    return line('M4 84Q40 78 96 82M70 80L86 70', '#6b3f18', 6.5, 'stroke-linecap="round"') + leaf(84, 70, 16, -40) +
      line('M46 68l-2 12M58 68l1 12M44 80l-5 3M44 80l4 4M59 80l-4 4M59 80l6 3', '#c9803f', 2.8, 'stroke-linecap="round"') +
      path('M32 54L4 36L8 33L12 35L15 31L42 45z', down('#8a5226', '#53290c'), '#3d1c06', 2, 'stroke-linejoin="round"') +
      vol('M66 18C82 16 90 30 86 42C88 60 74 72 54 72C36 72 24 60 27 46C32 36 44 34 50 30C54 22 58 19 66 18z', '#d8b58a', 2.4) +
      path('M52 30C54 20 62 16 70 18Q80 19 85 27Q74 24 68 28Q60 34 52 30z', ball('#8e4a20')) +
      oval(70, 40, 8, 7, '#fff6e6') + path('M76 41Q86 42 85 47Q82 58 72 60Q70 50 76 41z', '#2e1c18') +
      vol('M30 45C42 36 62 40 66 50C60 64 42 66 16 54C20 50 24 47 30 45z', brown, 2.2) +
      line('M30 50Q44 50 56 47M28 55Q42 58 54 55', '#4a2408', 2.6, 'stroke-linecap="round"') + line('M42 45Q52 44 60 47', '#fff0d0', 2.6, 'stroke-linecap="round"') +
      path('M84 29L97 33L85 40z', '#5a4636', '#2a1c12', 1.6, 'stroke-linejoin="round"') + eye(75, 31, 3.6);
  },
  hen() {
    const c = '#b8692c';
    return floor(50, 94, 38) + line('M42 78v13M58 78v13M42 91l-8 2M42 91l7 2M58 91l-8 2M58 91l7 2', '#f0a21a', 4, 'stroke-linecap="round"') +
      vol('M8 30Q22 34 30 46L20 58Q8 48 8 30z', '#8a4318', 2.2) +
      vol('M64 16C76 14 84 24 82 36C92 50 88 72 70 80C52 90 26 82 18 66C14 54 14 44 18 40Q34 52 52 44C54 30 54 18 64 16z', c, 2.4) +
      vol('M32 56C46 48 66 52 68 62C62 76 44 78 30 66z', '#cd8238', 2.2) + line('M38 64Q48 69 60 64M42 71Q49 73 55 71', '#7a3c10', 2.4, 'stroke-linecap="round"') +
      path('M61 18Q59 10 65 11Q68 6 72 11Q78 10 75 19Q68 15 61 18z', '#e8303c', '#8a0f20', 1.6, 'stroke-linejoin="round"') +
      path('M80 26L94 31L80 36z', down('#ffd23c', '#f09a10'), '#8a5a06', 1.6, 'stroke-linejoin="round"') + orb(79, 40, 3.6, 5, '#e8303c', 0, 1.4) + eye(71, 27, 3.6);
  },
  tap() {
    const brass = grad('linearGradient', ' x1="0" y1="0" x2="0" y2="1"', [[0, '#fff0a8'], [.35, '#ffc83c'], [.7, '#d9951a'], [1, '#9a620c']]), edge = '#6d4305';
    const p = d => path(d, brass, edge, 2.4, 'stroke-linejoin="round"');
    return p('M4 30h10v34H4z') + p('M12 37H58Q84 37 84 62V66H66V62Q66 55 56 55H12z') + p('M63 64h24v9H63z') +
      p('M36 24h12v15H36z') + p('M20 14Q20 9 26 10L42 16L58 10Q64 9 64 14V22Q64 27 58 26L42 22L26 26Q20 27 20 22z') + orb(42, 19, 7, 7, '#ffc83c', 0, 2) +
      line('M16 42H52', '#fffbe0', 3, 'stroke-linecap="round" opacity=".8"') +
      path('M75 76Q86 88 84 92Q82 98 75 98T66 92Q64 88 75 76z', ball('#35aef5'), '#12609f', 2) + shine(71, 90, 2.4, 4, 30, .85);
  },
  banyan() {
    const bark = '#a9713f';
    const root = (x, y) => line(`M${x} 46Q${x - 2} ${(46 + y) / 2} ${x} ${y}`, '#5a3510', 4.6, 'stroke-linecap="round"') + line(`M${x} 46Q${x - 2} ${(46 + y) / 2} ${x} ${y}`, '#c08a52', 2.2, 'stroke-linecap="round"');
    return floor(50, 93, 47) +
      path('M38 44H62L60 74Q64 86 78 91Q66 93 60 88Q55 94 50 89Q45 94 40 88Q32 93 22 91Q37 85 40 74z', across(bark), '#4d2a0a', 2.4, 'stroke-linejoin="round"') +
      line('M46 50q3 16-1 34M54 52q-3 14 1 32', '#6b3f18', 2, 'stroke-linecap="round"') +
      root(12, 89) + root(22, 74) + root(30, 90) + root(70, 90) + root(79, 72) + root(88, 88) +
      vol('M4 40C0 28 10 20 19 22C20 10 34 5 42 10C50 2 66 4 70 13C82 9 93 18 89 27C100 30 100 46 88 49Q80 56 70 50Q60 58 50 51Q40 58 30 50Q20 56 12 49Q6 48 4 40z', '#3fa53f', 2.4) +
      [[22, 30, 12, 8], [44, 20, 14, 9], [68, 25, 13, 8], [56, 38, 12, 7], [32, 40, 11, 6], [82, 40, 9, 6]].map(b => oval(b[0], b[1], b[2], b[3], ball('#62c24a'))).join('');
  },
  rotli() {
    const c = '#efc47c';
    return floor(50, 92, 44) + oval(50, 62, 47, 29, down('#f4f6ff', '#aab3d0'), '#5c648a', 2.4) + oval(50, 60, 40, 23, '#dfe4f4') +
      oval(50, 56, 40, 26, dim(c, .3)) + oval(50, 51, 40, 27, ball(c), '#8a5520', 2.4) +
      [[33, 42, 8, 5, -20], [62, 39, 6, 4, 25], [70, 55, 8, 5.5, -35], [46, 60, 9, 5, 10], [27, 58, 4.5, 3.5, 0], [52, 47, 4, 3, 40]].map(p => oval(p[0], p[1], p[2], p[3], '#b06a26" opacity=".5', null, 0, p[4]) + oval(p[0], p[1], p[2] * .5, p[3] * .5, '#7a3f10" opacity=".75', null, 0, p[4])).join('') +
      shine(32, 33, 10, 4, -22, .5) + line('M40 20q-6-6 0-11t0-8M58 21q-6-6 0-11t0-8', '#b9b3d6', 3.2, 'stroke-linecap="round" opacity=".8"');
  }
};

const pics = {};
Object.keys(art).forEach(name => {
  pics[name] = () => {
    uid = 'gja' + (++seq) + '-'; defs = ''; gi = 0;
    const body = art[name]();
    return `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" focusable="false" aria-hidden="true">${defs ? `<defs>${defs}</defs>` : ''}${body}</svg>`;
  };
});
window.MQGujArt = { pics };
})();

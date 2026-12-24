/* Gujarati world of Math Quest: the letters, numbers and words. No screen code. Works in the browser and in Node.
   g = Gujarati, t = how it sounds in English letters, e = meaning, p = picture (an emoji, or "art:name" drawn in guj-art.js).
   Order and method follow how Gujarati is taught at school: one picture-word for each letter, consonants (કક્કો) first. */
(function (root) {
'use strict';
const L = (g, t, w, wt, e, p) => ({ id: 'l:' + g, kind: 'letter', g, t, word: { g: w, t: wt, e, p } });
const CONSONANTS = [
  L('ક', 'ka', 'કમળ', 'kamal', 'lotus', 'art:lotus'), L('ખ', 'kha', 'ખટારો', 'khataaro', 'truck', '🚚'),
  L('ગ', 'ga', 'ગાય', 'gaay', 'cow', '🐄'), L('ઘ', 'gha', 'ઘર', 'ghar', 'house', '🏠'),
  L('ચ', 'cha', 'ચકલી', 'chakli', 'sparrow', 'art:sparrow'), L('છ', 'chha', 'છત્રી', 'chhatri', 'umbrella', '☂️'),
  L('જ', 'ja', 'જમરૂખ', 'jamrookh', 'guava', 'art:guava'), L('ઝ', 'jha', 'ઝભલું', 'jhabhlu', 'little dress', '👗'),
  L('ટ', 'Ta', 'ટામેટું', 'TaameTu', 'tomato', '🍅'), L('ઠ', 'Tha', 'ઠળિયો', 'ThaLiyo', 'fruit seed', 'art:seed'),
  L('ડ', 'Da', 'ડગલો', 'Daglo', 'coat', '🧥'), L('ઢ', 'Dha', 'ઢગલો', 'Dhaglo', 'heap', 'art:heap'),
  L('ણ', 'Na', 'બાણ', 'baaN', 'arrow', '🏹'), L('ત', 'ta', 'તડબૂચ', 'tadbooch', 'watermelon', '🍉'),
  L('થ', 'tha', 'થડ', 'thad', 'tree trunk', 'art:trunk'), L('દ', 'da', 'દડો', 'dado', 'ball', '⚽'),
  L('ધ', 'dha', 'ધજા', 'dhajaa', 'flag', '🚩'), L('ન', 'na', 'નગારું', 'nagaaru', 'drum', '🥁'),
  L('પ', 'pa', 'પતંગ', 'patang', 'kite', 'art:kite'), L('ફ', 'fa', 'ફરકડી', 'farakdi', 'pinwheel', 'art:pinwheel'),
  L('બ', 'ba', 'બતક', 'batak', 'duck', '🦆'), L('ભ', 'bha', 'ભમરડો', 'bhamardo', 'spinning top', 'art:top'),
  L('મ', 'ma', 'મગર', 'magar', 'crocodile', '🐊'), L('ય', 'ya', 'યતિ', 'yati', 'monk', 'art:monk'),
  L('ર', 'ra', 'રથ', 'rath', 'chariot', 'art:chariot'), L('લ', 'la', 'લીંબુ', 'leembu', 'lemon', '🍋'),
  L('વ', 'va', 'વડ', 'vad', 'banyan tree', 'art:banyan'), L('શ', 'sha', 'શરણાઈ', 'sharnaai', 'shehnai (a horn)', 'art:shehnai'),
  L('ષ', 'Sha', 'ષટ્કોણ', 'ShaTkoN', 'hexagon', 'art:hexagon'), L('સ', 'sa', 'સસલું', 'saslu', 'rabbit', '🐰'),
  L('હ', 'ha', 'હરણ', 'haran', 'deer', '🦌'), L('ળ', 'La', 'નળ', 'naL', 'water tap', 'art:tap'),
  L('ક્ષ', 'ksha', 'દ્રાક્ષ', 'draaksh', 'grapes', '🍇'), L('જ્ઞ', 'gna', 'યજ્ઞ', 'yagna', 'holy fire', '🔥')
];
const VOWELS = [
  L('અ', 'a', 'અજગર', 'ajgar', 'python', '🐍'), L('આ', 'aa', 'આગગાડી', 'aaggaadi', 'train', '🚂'),
  L('ઇ', 'i', 'ઇયળ', 'iyal', 'caterpillar', '🐛'), L('ઈ', 'ee', 'ઈંટ', 'eent', 'brick', '🧱'),
  L('ઉ', 'u', 'ઉંદર', 'undar', 'mouse', '🐭'), L('ઊ', 'oo', 'ઊન', 'oon', 'wool', 'art:wool'),
  L('ઋ', 'ru', 'ઋષિ', 'rushi', 'wise man', 'art:sage'), L('એ', 'e (ay)', 'એરણ', 'eran', 'anvil', 'art:anvil'),
  L('ઐ', 'ai', 'ઐરાવત', 'airaavat', 'white elephant from old stories', '🐘'), L('ઓ', 'o', 'ઓશીકું', 'osheeku', 'pillow', 'art:pillow'),
  L('ઔ', 'au', 'ઔષધ', 'aushadh', 'medicine', '💊'), L('અં', 'an', 'અંબાડી', 'ambaadi', 'seat on an elephant', 'art:howdah'),
  L('અઃ', 'ah', 'નમઃ', 'namah', 'a bow / respect', '🙏')
];
const NUMBERS = [['૦', 'શૂન્ય', 'shoonya'], ['૧', 'એક', 'ek'], ['૨', 'બે', 'be'], ['૩', 'ત્રણ', 'tran'], ['૪', 'ચાર', 'chaar'], ['૫', 'પાંચ', 'paanch'],
  ['૬', 'છ', 'chha'], ['૭', 'સાત', 'saat'], ['૮', 'આઠ', 'aath'], ['૯', 'નવ', 'nav'], ['૧૦', 'દસ', 'das']].map((x, n) => ({ id: 'n:' + n, kind: 'number', n, g: x[0], word: x[1], t: x[2], e: String(n) }));
/* barakhadi: the sign added to a letter, and the sound it makes */
const SIGNS = [['', 'a'], ['ા', 'aa'], ['િ', 'i'], ['ી', 'ee'], ['ુ', 'u'], ['ૂ', 'oo'], ['ે', 'e'], ['ૈ', 'ai'], ['ો', 'o'], ['ૌ', 'au'], ['ં', 'an'], ['ઃ', 'ah']].map(x => ({ m: x[0], s: x[1] }));
/* letters that take every sign in the normal way (રુ/રૂ and જી/જુ have special shapes, but the font draws those by itself) */
const BARA = ['ક', 'ખ', 'ગ', 'ઘ', 'ચ', 'છ', 'જ', 'ઝ', 'ટ', 'ઠ', 'ડ', 'ઢ', 'ત', 'થ', 'દ', 'ધ', 'ન', 'પ', 'ફ', 'બ', 'ભ', 'મ', 'ય', 'ર', 'લ', 'વ', 'શ', 'સ', 'હ'];
const T = (id, name, gu, icon, list) => ({ id, name, gu, icon, words: list.map(x => ({ id: 'w:' + x[0], kind: 'word', topic: id, g: x[0], t: x[1], e: x[2], p: x[3] || '' })) });
const TOPICS = [
  T('pets', 'Farm & home animals', 'પાલતુ પ્રાણી', '🐄', [['ગાય', 'gaay', 'cow', '🐄'], ['ભેંસ', 'bhens', 'buffalo', '🐃'], ['બકરી', 'bakri', 'goat', '🐐'], ['કૂતરો', 'kootro', 'dog', '🐕'], ['બિલાડી', 'bilaadi', 'cat', '🐈'], ['ઘોડો', 'ghodo', 'horse', '🐎'], ['ઊંટ', 'oont', 'camel', '🐪'], ['ઘેટું', 'ghetu', 'sheep', '🐑'], ['બળદ', 'balad', 'ox', '🐂'], ['હાથી', 'haathi', 'elephant', '🐘'], ['ગધેડું', 'gadhedu', 'donkey', 'art:donkey'], ['ભૂંડ', 'bhoond', 'pig', '🐖']]),
  T('wild', 'Wild animals', 'જંગલી પ્રાણી', '🦁', [['સિંહ', 'sinh', 'lion', '🦁'], ['વાઘ', 'vaagh', 'tiger', '🐅'], ['દીપડો', 'deepdo', 'leopard', '🐆'], ['વરુ', 'varu', 'wolf', '🐺'], ['રીંછ', 'reenchh', 'bear', '🐻'], ['વાંદરો', 'vaandro', 'monkey', '🐒'], ['શિયાળ', 'shiyaal', 'fox', '🦊'], ['હરણ', 'haran', 'deer', '🦌'], ['સસલું', 'saslu', 'rabbit', '🐰'], ['જિરાફ', 'jiraaf', 'giraffe', '🦒'], ['ગેંડો', 'gendo', 'rhino', '🦏']]),
  T('birds', 'Birds', 'પક્ષી', '🦚', [['મોર', 'mor', 'peacock', '🦚'], ['પોપટ', 'popat', 'parrot', '🦜'], ['ચકલી', 'chakli', 'sparrow', 'art:sparrow'], ['કૂકડો', 'kookdo', 'rooster', '🐓'], ['મરઘી', 'marghi', 'hen', 'art:hen'], ['બતક', 'batak', 'duck', '🦆'], ['હંસ', 'hans', 'swan', '🦢'], ['ગરુડ', 'garud', 'eagle', '🦅'], ['ઘુવડ', 'ghuvad', 'owl', '🦉'], ['કબૂતર', 'kabootar', 'pigeon', 'art:pigeon'], ['ફ્લેમિંગો', 'flamingo', 'flamingo', '🦩']]),
  T('fruit', 'Fruit & nuts', 'ફળ-મેવા', '🥭', [['કેરી', 'keri', 'mango', '🥭'], ['સફરજન', 'safarjan', 'apple', '🍎'], ['કેળું', 'kelu', 'banana', '🍌'], ['નારંગી', 'naarangi', 'orange', '🍊'], ['દ્રાક્ષ', 'draaksh', 'grapes', '🍇'], ['તડબૂચ', 'tadbooch', 'watermelon', '🍉'], ['અનેનાસ', 'anenaas', 'pineapple', '🍍'], ['સ્ટ્રોબેરી', 'stroberi', 'strawberry', '🍓'], ['ટેટી', 'teti', 'melon', '🍈'], ['દાડમ', 'daadam', 'pomegranate', 'art:pomegranate'], ['પપૈયું', 'papaiyu', 'papaya', 'art:papaya'], ['મગફળી', 'magfali', 'peanut', '🥜']]),
  T('veg', 'Vegetables', 'શાકભાજી', '🥕', [['બટાકો', 'bataako', 'potato', '🥔'], ['ટામેટું', 'taametu', 'tomato', '🍅'], ['ડુંગળી', 'dungli', 'onion', '🧅'], ['લસણ', 'lasan', 'garlic', '🧄'], ['રીંગણ', 'reengan', 'eggplant', '🍆'], ['ગાજર', 'gaajar', 'carrot', '🥕'], ['કાકડી', 'kaakdi', 'cucumber', '🥒'], ['મરચું', 'marchu', 'chili', '🌶️'], ['લીંબુ', 'leembu', 'lemon', '🍋'], ['કોળું', 'kolu', 'pumpkin', 'art:pumpkin'], ['ભીંડો', 'bhindo', 'okra', 'art:okra'], ['વટાણા', 'vataana', 'peas', 'art:peas']]),
  T('flowers', 'Flowers', 'ફૂલ', '🌹', [['ગુલાબ', 'gulaab', 'rose', '🌹'], ['કમળ', 'kamal', 'lotus', 'art:lotus'], ['સૂરજમુખી', 'soorajmukhi', 'sunflower', '🌻'], ['ટ્યૂલિપ', 'tyoolip', 'tulip', '🌷'], ['ગલગોટો', 'galgoto', 'marigold', 'art:marigold'], ['ચંપો', 'champo', 'plumeria', 'art:plumeria'], ['મોગરો', 'mogro', 'jasmine', 'art:jasmine']]),
  T('go', 'Things that go', 'વાહનો', '🛺', [['રિક્ષા', 'riksha', 'auto rickshaw', '🛺'], ['બસ', 'bas', 'bus', '🚌'], ['મોટર', 'motar', 'car', '🚗'], ['સાઇકલ', 'saaikal', 'bicycle', '🚲'], ['સ્કૂટર', 'skootar', 'scooter', '🛵'], ['મોટરસાઇકલ', 'motarsaaikal', 'motorcycle', '🏍️'], ['ખટારો', 'khataaro', 'truck', '🚚'], ['ટ્રૅક્ટર', 'trektar', 'tractor', '🚜'], ['ટ્રેન', 'tren', 'train', '🚆'], ['વિમાન', 'vimaan', 'airplane', '✈️'], ['હેલિકૉપ્ટર', 'helikoptar', 'helicopter', '🚁'], ['રૉકેટ', 'roket', 'rocket', '🚀']]),
  T('family', 'My family', 'પરિવાર', '👪', [['મમ્મી', 'mammi', 'mom', '👩'], ['પપ્પા', 'pappa', 'dad', '👨'], ['ભાઈ', 'bhaai', 'brother', '👦'], ['બહેન', 'bahen', 'sister', '👧'], ['દાદા', 'daada', "grandpa (dad's dad)", '👴'], ['દાદી', 'daadi', "grandma (dad's mom)", '👵']]),
  T('talk', 'Say hello', 'વાતચીત', '👋', [['નમસ્તે', 'namaste', 'hello', '🙏'], ['કેમ છો?', 'kem chho?', 'how are you?', '💬'], ['મજામાં', 'majaama', "I'm fine", '😊'], ['આભાર', 'aabhaar', 'thank you', '💐'], ['હા', 'haa', 'yes', '👍'], ['ના', 'naa', 'no', '👎'], ['આવજો', 'aavjo', 'goodbye', '👋']]),
  T('home', 'Food & home', 'ઘર અને ખોરાક', '🏠', [['પાણી', 'paani', 'water', '💧'], ['દૂધ', 'doodh', 'milk', '🥛'], ['ચા', 'chaa', 'tea', '☕'], ['ભાત', 'bhaat', 'rice', '🍚'], ['રોટલી', 'rotli', 'flatbread', 'art:rotli'], ['ઘર', 'ghar', 'house', '🏠'], ['ચોપડી', 'chopdi', 'book', '📕'], ['દડો', 'dado', 'ball', '⚽']])
];
const COLORS = [['લાલ', 'laal', 'red', '#e5293e'], ['પીળો', 'peelo', 'yellow', '#ffd21f'], ['લીલો', 'leelo', 'green', '#22a34a'], ['વાદળી', 'vaadli', 'blue', '#2f7df0'], ['કાળો', 'kaalo', 'black', '#1b1b1f'], ['સફેદ', 'safed', 'white', '#ffffff'], ['નારંગી', 'naarangi', 'orange', '#ff8a1f'], ['ગુલાબી', 'gulaabi', 'pink', '#ff77b5']].map(x => ({ id: 'c:' + x[2], kind: 'color', g: x[0], t: x[1], e: x[2], hex: x[3] }));

/* The path a child walks. Each step brings in a few new things. */
const step = (id, name, items) => ({ id, name, items });
const cut = (a, n, name, pre) => { const out = []; for (let i = 0; i < a.length; i += n) out.push(step(pre + (out.length + 1), name + ' ' + a[i].g + ' – ' + a[Math.min(i + n, a.length) - 1].g, a.slice(i, i + n))); return out; };
const WORLDS = [
  { id: 'letters', name: 'Letters', gu: 'કક્કો', icon: 'ક', steps: cut(CONSONANTS, 5, 'Letters', 'L') },
  { id: 'vowels', name: 'Vowels', gu: 'સ્વર', icon: 'અ', steps: cut(VOWELS, 5, 'Vowels', 'V') },
  { id: 'numbers', name: 'Numbers', gu: 'અંક', icon: '૧૨૩', steps: [step('N1', 'Numbers ૦ – ૫', NUMBERS.slice(0, 6)), step('N2', 'Numbers ૬ – ૧૦', NUMBERS.slice(6))] },
  { id: 'words', name: 'Words', gu: 'શબ્દો', icon: '🦚', steps: TOPICS.map(t => step('T:' + t.id, t.name, t.words)).concat([step('C1', 'Colors', COLORS)]) }
];
const STEPS = WORLDS.reduce((a, w) => a.concat(w.steps.map(s => Object.assign(s, { world: w.id }))), []);

/* split a word into the pieces a child sees as one letter: કમળ -> ક મ ળ, ચકલી -> ચ ક લી, દ્રાક્ષ -> દ્રા ક્ષ */
function pieces(word) {
  const out = [];
  for (const ch of word.replace(/[?\s]/g, '')) {
    const last = out.length - 1;
    if (last >= 0 && (/\p{M}/u.test(ch) || out[last].endsWith('\u0ACD'))) out[last] += ch; else out.push(ch);
  }
  return out;
}
const shuffle = (a, rng) => { a = a.slice(); rng = rng || Math.random; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
/* these sound or look so alike that a child could fairly pick either, so they are never offered against each other */
const ALIKE = [['શ', 'ષ'], ['ઇ', 'ઈ'], ['ઉ', 'ઊ'], ['અ', 'અઃ', 'અં'], ['ગાય', 'બળદ', 'ભેંસ'], ['મરઘી', 'કૂકડો'], ['ચકલી', 'કબૂતર']];
/* n wrong choices of the same kind that differ from the item in every way a child could see or hear */
function others(item, n, rng) {
  const all = item.kind === 'letter' ? (VOWELS.includes(item) ? VOWELS : CONSONANTS) : item.kind === 'number' ? NUMBERS : item.kind === 'color' ? COLORS : TOPICS.reduce((a, t) => a.concat(t.words), []);
  const same = x => x.id === item.id || x.g === item.g || x.t === item.t || x.e && x.e === item.e || (item.p && x.p === item.p) || x.t.toLowerCase() === item.t.toLowerCase() || (item.kind === 'letter' && (x.word.g.includes(item.g) || item.word.g.includes(x.g))) || ALIKE.some(a => a.includes(x.g) && a.includes(item.g));
  const near = item.kind === 'word' ? shuffle(all.filter(x => !same(x) && x.topic === item.topic), rng).concat(shuffle(all.filter(x => !same(x) && x.topic !== item.topic), rng)) : shuffle(all.filter(x => !same(x)), rng);
  const out = []; for (const x of near) { if (out.length === n) break; if (!out.some(o => o.g === x.g || (o.p && o.p === x.p))) out.push(x); }
  return out;
}
const api = { CONSONANTS, VOWELS, NUMBERS, SIGNS, BARA, TOPICS, COLORS, WORLDS, STEPS, pieces, shuffle, others };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.MQGujData = api;
})(typeof window !== 'undefined' ? window : globalThis);

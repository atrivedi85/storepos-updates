'use strict';
// Makes dist/helper.bundle.js: helper.js + ws-lite.js + terminal/poslink.js in ONE file (no other files needed next to it).
// Used by the GitHub workflow (hotel-cardhelper.yml) before packaging the .exe, and for the "node" zip.   node hotel-cardhelper/bundle.js
const fs = require('fs'), path = require('path');
const here = __dirname, rd = f => fs.readFileSync(path.join(here, f), 'utf8');
const mod = (name, src) => `__mods[${JSON.stringify(name)}] = function (module, exports, require) {\n${src}\n};\n`;
let helper = rd('helper.js').replace(/^#!.*\n/, '');
let out = `#!/usr/bin/env node\n'use strict';\n// Hotel Desk Card Helper, single-file build (made by hotel-cardhelper/bundle.js). Do not edit: change helper.js, ws-lite.js or terminal/poslink.js.\nconst __mods = {}, __cache = {}, __req = require;\nfunction __load(n) { if (__cache[n]) return __cache[n].exports; const m = { exports: {} }; __cache[n] = m; __mods[n](m, m.exports, r => r === '../terminal/poslink.js' || r === './poslink.js' ? __load('poslink') : r === './ws-lite.js' ? __load('ws-lite') : __req(r)); return m.exports; }\n`;
out += mod('poslink', fs.readFileSync(path.join(here, '..', 'terminal', 'poslink.js'), 'utf8').replace(/^'use strict';\n/, '')) + mod('ws-lite', rd('ws-lite.js').replace(/^'use strict';\n/, '')) + mod('helper', helper.replace(/^'use strict';\n/, '').replace(/if \(require\.main === module\)/, 'if (true)'));
out += `__load('helper');\n`;
fs.mkdirSync(path.join(here, 'dist'), { recursive: true }); fs.writeFileSync(path.join(here, 'dist', 'helper.bundle.js'), out); console.log('dist/helper.bundle.js', out.length, 'bytes');

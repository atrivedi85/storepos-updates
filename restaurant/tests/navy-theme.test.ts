/**
 * Restaurant Desk look: dark navy only, readable colours, finger-size targets.
 *
 * Reads the palette straight from globals.css and measures every text/background
 * pair the screens use, so a colour tweak that makes text faint fails here.
 *
 * Run: npm run test:navy-theme
 */
import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';

const ROOT = path.join(__dirname, '..');
const read = (file: string) => fs.readFileSync(path.join(ROOT, 'frontend/src', file), 'utf8');
const css = read('app/globals.css');

const colours = new Map(
  [...css.matchAll(/(--rd-[a-z-]+):\s*(#[0-9a-f]{6});/g)].map((m) => [m[1], m[2]] as const),
);

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function ratio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const colour = (name: string): string => {
  if (name.startsWith('#')) return name;
  const value = colours.get(`--rd-${name}`);
  assert.ok(value, `globals.css defines --rd-${name}`);
  return value;
};

const surfaces = ['navy-page', 'navy-panel', 'navy-raised', 'navy-pressed'];
const pairs: Array<[string, string]> = [
  ...surfaces.flatMap((bg): Array<[string, string]> =>
    ['text', 'text-muted', 'blue-text', 'green-text', 'red-text', 'amber'].map((fg) => [fg, bg]),
  ),
  ...['blue', 'blue-hover', 'blue-pressed', 'green', 'green-hover', 'red', 'red-hover'].map(
    (bg): [string, string] => ['#ffffff', bg],
  ),
  ['amber-ink', 'amber'],
  ['amber-ink', 'amber-hover'],
  ['text', 'blue-tint'],
  ['text-muted', 'blue-tint'],
  ['blue-text', 'blue-tint'],
  ['red-text', 'blue-tint'],
  ['green-text', 'green-tint'],
  ['red-text', 'red-tint'],
  ['amber', 'amber-tint'],
  ...['age-ok', 'age-warn', 'age-late'].flatMap((bg): Array<[string, string]> => [
    ['text', bg],
    ['text-muted', bg],
  ]),
  ['amber', 'age-warn'],
  ['red-text', 'age-late'],
];

for (const [fg, bg] of pairs) {
  const measured = ratio(colour(fg), colour(bg));
  assert.ok(measured >= 4.5, `${fg} on ${bg} is ${measured.toFixed(2)}:1, needs 4.5:1`);
}
console.log(`ok   ${pairs.length} text/background pairs measure at least 4.5:1`);

// Dark is the only look shipped, on all three surfaces, before any script runs.
const { DARK_ONLY } = require('../frontend/src/store/theme');
assert.equal(DARK_ONLY, true, 'the light/system choosers are off by default');
assert.match(read('app/layout.tsx'), /<html lang="en" className="dark"/);
assert.match(read('app/server-standalone/layout.tsx'), /className="dark h-full"/);
assert.match(
  read('components/layout/ThemeSync.tsx'),
  /const isDark =\s*DARK_ONLY === true \|\|/,
  'a stored light or system preference cannot switch the screens to light',
);
for (const file of [
  'components/settings/AppearanceSettingsTab.tsx',
  'components/kds/KdsHeader.tsx',
  'components/layout/Sidebar.tsx',
  'components/command-palette/catalog.ts',
]) {
  assert.match(read(file), /DARK_ONLY !== true/, `${file} hides its theme chooser`);
}
console.log('ok   dark is the only look and the choosers are hidden');

const touchTarget = css.match(/\.touch-target \{([^}]+)\}/)?.[1] ?? '';
assert.match(touchTarget, /min-height: 48px;\s*min-width: 48px;/, 'touch floor is 48px');
const { buttonVariants } = (() => {
  const Module = require('node:module');
  const frontendRequire = Module.createRequire(path.join(ROOT, 'frontend/package.json'));
  const original = Module._resolveFilename;
  const packages = new Map<string, string>(
    ['react', 'react/jsx-runtime', 'radix-ui', 'clsx', 'tailwind-merge', 'class-variance-authority'].map(
      (name) => [name, frontendRequire.resolve(name)],
    ),
  );
  Module._resolveFilename = function (request: string, ...rest: unknown[]) {
    const next = request.startsWith('@/')
      ? path.join(ROOT, 'frontend/src', request.slice(2))
      : (packages.get(request) ?? request);
    return original.call(this, next, ...rest);
  };
  try {
    return require('../frontend/src/components/ui/button');
  } finally {
    Module._resolveFilename = original;
  }
})();
assert.match(buttonVariants({ size: 'touch' }), /\bh-12\b/, 'touch size is 48px');
assert.match(buttonVariants({ size: 'xl' }), /\bh-14\b/, 'main action size is 56px');
assert.match(buttonVariants({ size: '2xl' }), /\bh-16\b/, 'largest action size is 64px');
console.log('ok   touch sizes: 48px floor, 56px and 64px main actions');

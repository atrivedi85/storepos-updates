import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const g = createRequire(import.meta.url)('../lib/googlesignin.js');

test('only Google sign-in pages count', () => {
  assert.equal(g.isGoogleSignIn('https://accounts.google.com/v3/signin/identifier?x=1'), true);
  assert.equal(g.isGoogleSignIn('https://accounts.youtube.com/a'), true);
  assert.equal(g.isGoogleSignIn('https://play.google.com/console'), false);
  assert.equal(g.isGoogleSignIn('https://accounts.google.com.evil.com/'), false);
  assert.equal(g.isGoogleSignIn('http://accounts.google.com/'), false);
  assert.equal(g.isGoogleSignIn('not a url'), false);
});

test('sign-in requests look like Firefox and drop Chrome-only hints', () => {
  const h = g.firefoxHeaders({ 'User-Agent': 'x Chrome/140', 'sec-ch-ua': '"Chromium"', 'Sec-CH-UA-Platform': 'Windows', Accept: 'text/html' });
  assert.equal(h['User-Agent'], g.FIREFOX_UA);
  assert.equal(h.Accept, 'text/html');
  assert.ok(!Object.keys(h).some(k => /^sec-ch-ua/i.test(k)));
  assert.equal(Object.keys(h).filter(k => k.toLowerCase() === 'user-agent').length, 1);
});

// Shared by the phone-layout test and the picture maker: index.html with the real shims swapped for the pretend one (fake-shim.js).
import fs from 'node:fs'; import path from 'node:path';
export function phoneHtml(repo, fake = {}) {
  const dir = path.join(repo, 'source/app'); let html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
  const shim = fs.readFileSync(path.join(repo, 'source/test/phone/fake-shim.js'), 'utf8');
  const a = '<script src="android-shim.js"></script>', b = '<script src="web-shim.js"></script>';
  if (!html.includes(a) || !html.includes(b)) throw new Error('index.html does not load the two shims where this test expects them');
  return html.replace(a, '').replace(b, '<script>window.__FAKE=' + JSON.stringify(fake) + ';</script><script>' + shim.replace(/<\/script>/g, '<\\/script>') + '</script>');
}

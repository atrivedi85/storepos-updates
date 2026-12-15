// Hotel Desk: the Home weather (cloud/src/hotel-weather.js). No network: the two government services are stand-ins here. Made-up address.
// Runs by itself:  node --no-warnings hotel/test/weather.test.mjs "$PWD"   (api.test.mjs runs it too)
import assert from 'node:assert/strict'; import path from 'node:path';
const repo = process.argv[2] || process.cwd(); const { weatherGet, wxKind } = await import(path.join(repo, 'cloud/src/hotel-weather.js'));
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };
const mk = cfg => { const kv = {}; return { cfg: () => cfg, kv: (k, d) => (k in kv ? JSON.parse(kv[k]) : d), setKv: (k, v) => { kv[k] = JSON.stringify(v); } }; };
const J = o => ({ ok: true, status: 200, json: async () => o });
const net = (o = {}) => { const calls = []; const f = async (url, init) => { calls.push(url); assert.match(init.headers['User-Agent'], /HotelDesk/);
  if (o.down) return { ok: false, status: 503, json: async () => ({}) };
  if (url.includes('geocoding.geo.census.gov')) return J({ result: { addressMatches: o.nomatch ? [] : [{ coordinates: { x: -87.5558, y: 37.9748 } }] } });
  if (url.includes('zippopotam.us')) return o.nozip ? { ok: false, status: 404, json: async () => ({}) } : J({ places: [{ latitude: '37.9900', longitude: '-87.5000' }] });
  if (url.includes('/points/')) return J({ properties: { forecast: 'https://api.weather.gov/gridpoints/PAH/1,2/forecast', forecastHourly: 'https://api.weather.gov/gridpoints/PAH/1,2/forecast/hourly', relativeLocation: { properties: { city: 'Sampletown', state: 'IN' } } } });
  if (url.endsWith('/forecast/hourly')) return J({ properties: { periods: [{ temperature: 41.6, temperatureUnit: 'F', shortForecast: o.text || 'Light Rain', isDaytime: o.day !== false, probabilityOfPrecipitation: { value: 70 } }] } });
  if (url.endsWith('/forecast')) return J({ properties: { periods: [{ isDaytime: true, temperature: 52 }, { isDaytime: false, temperature: 33 }, { isDaytime: true, temperature: 49 }] } });
  throw new Error('unexpected ' + url); }; f.calls = calls; return f; };
const CFG = { address: '100 Sample Street', city: 'Sampletown', state: 'IN', zip: '47700' }, T0 = 1e12;

await t('weather: no hotel address means no lookup; with an address it reads the place once and the forecast, and keeps it 30 minutes', async () => {
  let f = net(); assert.deepEqual(await weatherGet(mk({ address: '', city: 'Sampletown' }), f, T0), { ok: false, why: 'address' }); assert.equal(f.calls.length, 0);
  const core = mk({ ...CFG }); f = net(); const w = await weatherGet(core, f, T0);
  assert.deepEqual(w, { ok: true, temp: 42, unit: 'F', text: 'Light Rain', kind: 'rain', hi: 52, lo: 33, rain: 70, place: 'Sampletown, IN' }); assert.equal(f.calls.length, 4);
  assert.ok(f.calls[0].includes(encodeURIComponent('100 Sample Street, Sampletown, IN 47700'))); assert.ok(f.calls[1].endsWith('/points/37.9748,-87.5558'));
  f = net({ text: 'Sunny' }); assert.equal((await weatherGet(core, f, T0 + 29 * 60e3)).text, 'Light Rain'); assert.equal(f.calls.length, 0, 'inside 30 minutes nothing is asked again');
  const w2 = await weatherGet(core, f, T0 + 31 * 60e3); assert.equal(w2.kind, 'sunny'); assert.equal(f.calls.length, 2, 'later only the two forecasts are read again, not the place');
  core.cfg().address = '200 Other Road'; f = net(); await weatherGet(core, f, T0 + 32 * 60e3); assert.equal(f.calls.length, 4, 'a new address is looked up again');
});
await t('weather: an outage keeps the last forecast and does not hammer the service; an address that is not on the map says so', async () => {
  const core = mk({ ...CFG }); await weatherGet(core, net(), T0); let f = net({ down: true });
  assert.equal((await weatherGet(core, f, T0 + 40 * 60e3)).text, 'Light Rain'); assert.equal(f.calls.length, 2);
  f = net({ down: true }); assert.equal((await weatherGet(core, f, T0 + 42 * 60e3)).ok, true); assert.equal(f.calls.length, 0, 'waits 5 minutes before trying again');
  f = net({ down: true }); assert.deepEqual(await weatherGet(core, f, T0 + 7 * 3600e3), { ok: false, why: 'down' }, 'a forecast older than 6 hours is not shown');
  const c2 = mk({ ...CFG, zip: '' }); f = net({ nomatch: true }); assert.deepEqual(await weatherGet(c2, f, T0), { ok: false, why: 'notfound' }); assert.equal(f.calls.length, 1);
  const c4 = mk({ ...CFG }); f = net({ nomatch: true }); assert.equal((await weatherGet(c4, f, T0)).ok, true, 'a street the map does not know falls back to the ZIP code'); assert.ok(f.calls[1].endsWith('/us/47700')); assert.ok(f.calls[2].endsWith('/points/37.9900,-87.5000')); assert.equal(f.calls.length, 5);
  const c5 = mk({ ...CFG }); f = net({ nomatch: true, nozip: true }); assert.deepEqual(await weatherGet(c5, f, T0), { ok: false, why: 'notfound' });
  const c3 = mk({ ...CFG }); assert.deepEqual(await weatherGet(c3, net({ down: true }), T0), { ok: false, why: 'down' });
});
await t('weather: the forecast words pick the right picture, by day and by night', async () => {
  for (const [txt, day, k] of [['Sunny', true, 'sunny'], ['Clear', false, 'night'], ['Mostly Sunny', true, 'partly'], ['Partly Cloudy', false, 'partlynight'], ['Mostly Cloudy', true, 'cloudy'], ['Chance Rain Showers', true, 'rain'],
    ['Slight Chance Showers And Thunderstorms', true, 'storm'], ['Light Snow', false, 'snow'], ['Rain And Snow', true, 'snow'], ['Patchy Fog', true, 'fog'], ['Breezy', true, 'wind'], ['Sunny And Breezy', true, 'sunny'], ['', true, 'sunny']]) assert.equal(wxKind(txt, day), k, txt);
});
export const count = n; if (process.argv[1] && process.argv[1].endsWith('weather.test.mjs')) console.log('\nweather: ' + n + ' passed');

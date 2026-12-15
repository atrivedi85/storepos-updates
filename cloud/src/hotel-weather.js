// Hotel Desk Home: today's weather next to the hotel name (owner, Dec 14 2026).
// Where it comes from (both are free US government services, no key, no account):
//   1. the hotel's own address (Hotel Configuration > Property) -> map position, from the US Census geocoder
//      (when the street is not found there: the middle of the hotel's ZIP code, from the free zippopotam.us ZIP list)
//   2. the forecast for that position, from the National Weather Service (api.weather.gov). US hotels only.
// Nothing about guests is sent, only the hotel's street address. The answer is kept in this hotel's storage (kv 'weather')
// for 30 minutes, the position until the address changes. Network calls happen only in the task (hotel.js gives it fetch).
const UA = { 'User-Agent': 'HotelDesk (trivedipos.com)', Accept: 'application/geo+json, application/json' };
const KEEP = 30 * 60e3, RETRY = 5 * 60e3;
const addrOf = c => [c.address, c.city, [c.state, c.zip].filter(Boolean).join(' ')].map(x => String(x || '').trim()).filter(Boolean).join(', ');

// The forecast words -> one of our own picture names.
export function wxKind(text, day) {
  const t = String(text || '').toLowerCase();
  if (/thunder|t-storm|tstorm/.test(t)) return 'storm';
  if (/snow|flurr|blizzard|sleet|ice|freezing|wintry/.test(t)) return 'snow';
  if (/rain|shower|drizzle/.test(t)) return 'rain';
  if (/fog|haze|mist|smoke/.test(t)) return 'fog';
  if (/partly|mostly sunny|mostly clear|few clouds/.test(t)) return day ? 'partly' : 'partlynight';
  if (/cloud|overcast/.test(t)) return 'cloudy';
  if (/wind|breez|blust/.test(t) && !/sunny|clear/.test(t)) return 'wind';
  return day ? 'sunny' : 'night';
}

async function getJson(fetchFn, url) {
  const r = await fetchFn(url, { headers: UA }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json();
}

export async function weatherGet(core, fetchFn, nowMs) {
  const c = core.cfg(), addr = addrOf(c), t = nowMs || Date.now(); let w = core.kv('weather', null) || {};
  if (!c.address || !(c.city || c.zip)) return { ok: false, why: 'address' };
  if (w.addr !== addr) w = { addr };
  if (w.data && t - w.at < KEEP) return { ok: true, ...w.data };
  if (w.failAt && t - w.failAt < RETRY) return w.data ? { ok: true, ...w.data } : { ok: false, why: w.why || 'down' };
  try {
    if (!w.pos) {   // 1. the street address; 2. if that is not on the map (or the service is down), the middle of the ZIP code
      let miss = false;
      try { const g = await getJson(fetchFn, 'https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?benchmark=Public_AR_Current&format=json&address=' + encodeURIComponent(addr));
        const m = g && g.result && g.result.addressMatches && g.result.addressMatches[0];
        if (m && m.coordinates) w.pos = { lat: Number(m.coordinates.y).toFixed(4), lon: Number(m.coordinates.x).toFixed(4) }; else miss = true; } catch (e) { /* try the ZIP code */ }
      const zip = (/\b\d{5}\b/.exec(String(c.zip || '')) || [])[0];
      if (!w.pos && zip) { try { const z = await getJson(fetchFn, 'https://api.zippopotam.us/us/' + zip), pl = z && z.places && z.places[0];
        if (pl && isFinite(pl.latitude) && isFinite(pl.longitude)) w.pos = { lat: Number(pl.latitude).toFixed(4), lon: Number(pl.longitude).toFixed(4) }; else miss = true; } catch (e) { /* below */ } }
      if (!w.pos) { w.failAt = t; w.why = miss ? 'notfound' : 'down'; core.setKv('weather', w); return { ok: false, why: w.why }; }
    }
    if (!w.urls) {
      const p = await getJson(fetchFn, 'https://api.weather.gov/points/' + w.pos.lat + ',' + w.pos.lon), pr = (p && p.properties) || {};
      if (!pr.forecast || !pr.forecastHourly) throw new Error('no forecast for this place');
      const rl = (pr.relativeLocation && pr.relativeLocation.properties) || {};
      w.urls = { day: pr.forecast, hour: pr.forecastHourly }; w.place = [rl.city, rl.state].filter(Boolean).join(', ');
    }
    const [h, d] = await Promise.all([getJson(fetchFn, w.urls.hour), getJson(fetchFn, w.urls.day)]);
    const now = ((h.properties || {}).periods || [])[0], per = ((d.properties || {}).periods || []).slice(0, 3);
    if (!now) throw new Error('empty forecast');
    const dayP = per.find(x => x.isDaytime), nightP = per.find(x => !x.isDaytime), rain = now.probabilityOfPrecipitation && now.probabilityOfPrecipitation.value;
    w.data = { temp: Math.round(now.temperature), unit: now.temperatureUnit || 'F', text: String(now.shortForecast || '').slice(0, 60), kind: wxKind(now.shortForecast, now.isDaytime !== false),
      hi: dayP ? Math.round(dayP.temperature) : null, lo: nightP ? Math.round(nightP.temperature) : null, rain: rain > 0 ? Math.round(rain) : 0, place: w.place || '' };
    w.at = t; delete w.failAt; delete w.why; core.setKv('weather', w); return { ok: true, ...w.data };
  } catch (e) {
    w.failAt = t; w.why = 'down'; if (w.urls && !w.data) delete w.urls; core.setKv('weather', w);
    return w.data && t - w.at < 6 * 3600e3 ? { ok: true, ...w.data } : { ok: false, why: 'down' };   // a short outage keeps showing the last forecast (up to 6 hours old)
  }
}

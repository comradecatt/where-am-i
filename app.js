'use strict';

/* Where Am I — location + weather.
   Sources (free, no keys): browser Geolocation · OpenStreetMap Nominatim · FCC Census Area API ·
   Open-Meteo (forecast, air quality) · NWS alerts · Wikipedia / Wikidata / Wikimedia Commons ·
   Overpass (fallback only). */

/* ---------- helpers ---------- */
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* full or blocked */ } }
};
const fmtNum = n => Number(n).toLocaleString('en-US');

async function getJSON(url, opts = {}, timeout = 20000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  try {
    const r = await fetch(url, { ...opts, signal: ctrl.signal });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  } finally { clearTimeout(t); }
}

// Nominatim allows ~1 request/second, so queue calls.
let nomNext = 0;
async function nominatim(path) {
  const now = Date.now();
  const wait = Math.max(0, nomNext - now);
  nomNext = now + wait + 1100;
  if (wait) await sleep(wait);
  return getJSON('https://nominatim.openstreetmap.org/' + path + '&accept-language=en');
}

const sparql = q => getJSON('https://query.wikidata.org/sparql?format=json&query=' + encodeURIComponent(q), {}, 25000)
  .then(r => r.results.bindings);

/* ---------- reference data ---------- */
const STATES = {
  'Alabama': ['AL', '01', 'Montgomery'], 'Alaska': ['AK', '02', 'Juneau'], 'Arizona': ['AZ', '04', 'Phoenix'],
  'Arkansas': ['AR', '05', 'Little Rock'], 'California': ['CA', '06', 'Sacramento'], 'Colorado': ['CO', '08', 'Denver'],
  'Connecticut': ['CT', '09', 'Hartford'], 'Delaware': ['DE', '10', 'Dover'], 'District of Columbia': ['DC', '11', 'Washington'],
  'Florida': ['FL', '12', 'Tallahassee'], 'Georgia': ['GA', '13', 'Atlanta'], 'Hawaii': ['HI', '15', 'Honolulu'],
  'Idaho': ['ID', '16', 'Boise'], 'Illinois': ['IL', '17', 'Springfield'], 'Indiana': ['IN', '18', 'Indianapolis'],
  'Iowa': ['IA', '19', 'Des Moines'], 'Kansas': ['KS', '20', 'Topeka'], 'Kentucky': ['KY', '21', 'Frankfort'],
  'Louisiana': ['LA', '22', 'Baton Rouge'], 'Maine': ['ME', '23', 'Augusta'], 'Maryland': ['MD', '24', 'Annapolis'],
  'Massachusetts': ['MA', '25', 'Boston'], 'Michigan': ['MI', '26', 'Lansing'], 'Minnesota': ['MN', '27', 'Saint Paul'],
  'Mississippi': ['MS', '28', 'Jackson'], 'Missouri': ['MO', '29', 'Jefferson City'], 'Montana': ['MT', '30', 'Helena'],
  'Nebraska': ['NE', '31', 'Lincoln'], 'Nevada': ['NV', '32', 'Carson City'], 'New Hampshire': ['NH', '33', 'Concord'],
  'New Jersey': ['NJ', '34', 'Trenton'], 'New Mexico': ['NM', '35', 'Santa Fe'], 'New York': ['NY', '36', 'Albany'],
  'North Carolina': ['NC', '37', 'Raleigh'], 'North Dakota': ['ND', '38', 'Bismarck'], 'Ohio': ['OH', '39', 'Columbus'],
  'Oklahoma': ['OK', '40', 'Oklahoma City'], 'Oregon': ['OR', '41', 'Salem'], 'Pennsylvania': ['PA', '42', 'Harrisburg'],
  'Rhode Island': ['RI', '44', 'Providence'], 'South Carolina': ['SC', '45', 'Columbia'], 'South Dakota': ['SD', '46', 'Pierre'],
  'Tennessee': ['TN', '47', 'Nashville'], 'Texas': ['TX', '48', 'Austin'], 'Utah': ['UT', '49', 'Salt Lake City'],
  'Vermont': ['VT', '50', 'Montpelier'], 'Virginia': ['VA', '51', 'Richmond'], 'Washington': ['WA', '53', 'Olympia'],
  'West Virginia': ['WV', '54', 'Charleston'], 'Wisconsin': ['WI', '55', 'Madison'], 'Wyoming': ['WY', '56', 'Cheyenne'],
  'Puerto Rico': ['PR', '72', 'San Juan']
};
const FIPS_TO_ABBR = Object.fromEntries(Object.values(STATES).map(([a, f]) => [f, a]));

/* ---------- line-drawn weather icons ---------- */
const CLOUD_HI = '<path class="bg" d="M7.5 14.5h9a3.5 3.5 0 0 0 .3-7A5 5 0 0 0 7.2 8.6 3 3 0 0 0 7.5 14.5z"/>';
const CLOUD_LO = '<path class="bg" d="M9 20h9a3.5 3.5 0 0 0 .3-7A5 5 0 0 0 8.8 14.1 3 3 0 0 0 9 20z"/>';
const ICONS = {
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
  moon: '<path d="M19.5 14.6A8 8 0 0 1 9.4 4.5a8 8 0 1 0 10.1 10.1z"/>',
  cloud: '<path d="M7 19h10.5a4 4 0 0 0 .4-8A6 6 0 0 0 6.4 12.2 3.5 3.5 0 0 0 7 19z"/>',
  partly: '<circle cx="8" cy="8.5" r="3.2"/><path d="M8 2.3v1.4M1.8 8.5h1.4M3.6 4.1l1 1M12.4 4.1l-1 1M3.6 12.9l1-1"/>' + CLOUD_LO,
  'partly-night': '<path d="M11.6 10.2A4.6 4.6 0 0 1 5.8 4.4a4.6 4.6 0 1 0 5.8 5.8z"/>' + CLOUD_LO,
  fog: '<path d="M4 8h16M6 11.5h12M4 15h16M7 18.5h10"/>',
  drizzle: CLOUD_HI + '<path class="dot" d="M9 17.5v.01M13 17.5v.01M17 17.5v.01M11 20.5v.01M15 20.5v.01"/>',
  rain: CLOUD_HI + '<path d="M9.2 17l-1.2 3M13.2 17l-1.2 3M17.2 17l-1.2 3"/>',
  freezing: CLOUD_HI + '<path d="M9.2 17l-1.2 3M16.2 17l-1.2 3"/><path class="dot" d="M12.5 18.5v.01"/>',
  snow: CLOUD_HI + '<path d="M10 16.8v3.4M8.5 17.65l3 1.7M8.5 19.35l3-1.7M15.5 16.8v3.4M14 17.65l3 1.7M14 19.35l3-1.7"/>',
  storm: CLOUD_HI + '<path d="M12.8 15.5l-2.2 3.3h3l-2.2 3.4"/>'
};
const icon = (name, cls = '') => `<svg class="wi ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ICONS.cloud}</svg>`;

// WMO weather code → [description, day icon, night icon]
const WMO = {
  0: ['Clear', 'sun', 'moon'], 1: ['Mostly clear', 'sun', 'moon'], 2: ['Partly cloudy', 'partly', 'partly-night'], 3: ['Cloudy', 'cloud', 'cloud'],
  45: ['Fog', 'fog', 'fog'], 48: ['Freezing fog', 'fog', 'fog'],
  51: ['Light drizzle', 'drizzle', 'drizzle'], 53: ['Drizzle', 'drizzle', 'drizzle'], 55: ['Heavy drizzle', 'drizzle', 'drizzle'],
  56: ['Freezing drizzle', 'freezing', 'freezing'], 57: ['Freezing drizzle', 'freezing', 'freezing'],
  61: ['Light rain', 'rain', 'rain'], 63: ['Rain', 'rain', 'rain'], 65: ['Heavy rain', 'rain', 'rain'],
  66: ['Freezing rain', 'freezing', 'freezing'], 67: ['Freezing rain', 'freezing', 'freezing'],
  71: ['Light snow', 'snow', 'snow'], 73: ['Snow', 'snow', 'snow'], 75: ['Heavy snow', 'snow', 'snow'], 77: ['Snow grains', 'snow', 'snow'],
  80: ['Showers', 'rain', 'rain'], 81: ['Showers', 'rain', 'rain'], 82: ['Heavy showers', 'rain', 'rain'],
  85: ['Snow showers', 'snow', 'snow'], 86: ['Heavy snow showers', 'snow', 'snow'],
  95: ['Thunderstorms', 'storm', 'storm'], 96: ['Storms with hail', 'storm', 'storm'], 99: ['Storms with hail', 'storm', 'storm']
};
const wx = (code, day = 1) => {
  const w = WMO[code] || ['—', 'cloud', 'cloud'];
  return { text: w[0], icon: day ? w[1] : w[2] };
};

/* ---------- state ---------- */
const S = {
  unit: store.get('unit', 'F'),
  tab: store.get('tab', 'weather'),
  data: null,
  outlineView: null,
  calMonth: null,
  loadId: 0
};

/* ---------- units & formatting ---------- */
const T = f => (f == null || isNaN(f)) ? '--' : Math.round(S.unit === 'C' ? (f - 32) * 5 / 9 : f);
const deg = f => T(f) + '°';
const windFmt = mph => mph == null ? '--' : (S.unit === 'C' ? Math.round(mph * 1.609) + ' km/h' : Math.round(mph) + ' mph');
const precipFmt = inch => inch == null ? '--' : (S.unit === 'C' ? (inch * 25.4).toFixed(1) + ' mm' : inch.toFixed(2) + ' in');
const distFmt = km => {
  const v = S.unit === 'C' ? km : km / 1.609;
  return (v < 10 ? v.toFixed(1) : Math.round(v)) + (S.unit === 'C' ? ' km' : ' mi');
};
const areaFmt = km2 => S.unit === 'C' ? fmtNum(Math.round(km2 * 10) / 10) + ' km²' : fmtNum(Math.round(km2 / 2.58999 * 10) / 10) + ' sq mi';
const elevFmt = m => S.unit === 'C' ? fmtNum(Math.round(m)) + ' m' : fmtNum(Math.round(m * 3.28084)) + ' ft';

// Open-Meteo times are local strings like "2026-11-14T13:00".
const hourOf = s => +s.slice(11, 13);
const hourLabel = s => { const h = hourOf(s); return (h % 12 || 12) + (h < 12 ? 'a' : 'p'); };
const clockLabel = s => { const h = hourOf(s); return (h % 12 || 12) + ':' + s.slice(14, 16) + (h < 12 ? ' am' : ' pm'); };
const minutesOf = s => hourOf(s) * 60 + +s.slice(14, 16);
const dateObj = s => new Date(s.slice(0, 10) + 'T12:00:00');
const weekday = (s, today) => s.slice(0, 10) === today ? 'Today' : dateObj(s).toLocaleDateString('en-US', { weekday: 'short' });
const longDate = s => dateObj(s).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
const durFmt = sec => { const m = Math.round(sec / 60); return Math.floor(m / 60) + 'h ' + (m % 60) + 'm'; };

/* ---------- geo math ---------- */
function haversine(a, b, c, d) {
  const R = 6371, r = Math.PI / 180;
  const x = Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((d - b) * r / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
function bearing(a, b, c, d) {
  const r = Math.PI / 180;
  const y = Math.sin((d - b) * r) * Math.cos(c * r);
  const x = Math.cos(a * r) * Math.sin(c * r) - Math.sin(a * r) * Math.cos(c * r) * Math.cos((d - b) * r);
  return (Math.atan2(y, x) / r + 360) % 360;
}
const COMPASS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
const compass = b => COMPASS[Math.round(b / 22.5) % 16];
function dms(v, pos, neg) {
  const a = Math.abs(v), d = Math.floor(a), mf = (a - d) * 60, m = Math.floor(mf), s = Math.round((mf - m) * 60);
  return `${d}°${String(m).padStart(2, '0')}′${String(s).padStart(2, '0')}″${v >= 0 ? pos : neg}`;
}
function moonPhase(date = new Date()) {
  const syn = 29.530588853, ref = Date.UTC(2000, 0, 6, 18, 14);
  let age = ((date - ref) / 864e5) % syn; if (age < 0) age += syn;
  const illum = (1 - Math.cos(2 * Math.PI * age / syn)) / 2;
  const i = Math.floor(age / syn * 8 + 0.5) % 8;
  return {
    name: ['New moon', 'Waxing crescent', 'First quarter', 'Waxing gibbous', 'Full moon', 'Waning gibbous', 'Last quarter', 'Waning crescent'][i],
    age, illum: Math.round(illum * 100),
    nextFull: Math.round(((syn / 2 - age) + syn) % syn)
  };
}
// Small drawn moon: lit fraction shown with an ellipse terminator.
function moonSVG(age) {
  const syn = 29.530588853, p = age / syn; // 0 new, .5 full
  const r = 20, k = Math.cos(2 * Math.PI * p) * r; // terminator x-radius
  const waxing = p < 0.5;
  const sweepOuter = waxing ? 1 : 0;
  const sweepInner = k > 0 ? (waxing ? 0 : 1) : (waxing ? 1 : 0);
  const lit = `M24 4 A${r} ${r} 0 0 ${sweepOuter} 24 44 A${Math.abs(k)} ${r} 0 0 ${sweepInner} 24 4 Z`;
  return `<svg class="moon" viewBox="0 0 48 48"><circle cx="24" cy="24" r="${r}" class="moon-dark"/><path d="${lit}" class="moon-lit"/><circle cx="24" cy="24" r="${r}" fill="none" class="moon-edge"/></svg>`;
}

/* =========================================================
   DATA
   ========================================================= */
function locate() {
  return new Promise((res, rej) => {
    if (!navigator.geolocation) return rej({ code: 0, message: 'Location isn’t supported in this browser.' });
    navigator.geolocation.getCurrentPosition(p => res(p.coords), rej, { enableHighAccuracy: true, timeout: 20000, maximumAge: 60000 });
  });
}

let saveTimer;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { if (S.data?.source === 'gps') store.set('last', S.data); }, 400);
}

async function locateAndLoad() {
  spin(true);
  $('#locError').innerHTML = '';
  try {
    const c = await locate();
    load({ lat: c.latitude, lon: c.longitude, acc: c.accuracy, alt: c.altitude }, 'gps');
  } catch (e) {
    spin(false);
    showLocError(e);
  }
}

function showLocError(e) {
  const msg = e && e.code === 1
    ? 'Location access is off for this app. On iPhone, open <b>Settings › Privacy &amp; Security › Location Services › Safari Websites</b>, choose <b>While Using the App</b>, then try again.'
    : 'Couldn’t get your location' + (e?.message ? ` (${esc(e.message)})` : '') + '. Check that Location Services are on, or look up a place by name.';
  if (S.data) { toast('Couldn’t update your location. Showing the last one.'); return; }
  $('#locError').innerHTML = `<div class="notice"><p>${msg}</p>
    <div class="btn-row"><button class="btn" id="retryLoc">Try again</button><button class="btn ghost" id="errSearch">Look up a place</button></div></div>`;
  $('#retryLoc').onclick = locateAndLoad;
  $('#errSearch').onclick = () => openSheet('searchSheet');
  if (!S.data) {
    $('#heroTown').textContent = 'Somewhere';
    $('#heroLabel').textContent = 'Location unknown';
  }
}

function load(coords, source) {
  const id = ++S.loadId;
  const d = S.data = { coords, source, fetchedAt: Date.now() };
  S.outlineView = null; S.calMonth = null;
  $('#locError').innerHTML = '';
  renderAll();
  window.scrollTo(0, 0);

  const ok = () => id === S.loadId;
  const set = (k, v, ...renders) => {
    if (!ok()) return;
    d[k] = v;
    renders.forEach(f => { try { f(); } catch (err) { console.error(err); } });
    save();
  };
  const { lat, lon } = coords;

  loadWeather(lat, lon)
    .then(w => set('weather', w, renderWeather, renderCalendar, renderHeader, renderPlace))
    .catch(e => set('weatherErr', String(e.message || e), renderWeather, renderCalendar))
    .finally(() => ok() && spin(false));

  getJSON(`https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat}&longitude=${lon}&current=us_aqi,pm2_5&timezone=auto`)
    .then(a => set('aq', a.current, renderWeather)).catch(() => {});

  getJSON(`https://api.weather.gov/alerts/active?point=${lat.toFixed(4)},${lon.toFixed(4)}`, { headers: { Accept: 'application/geo+json' } })
    .then(a => set('alerts', (a.features || []).map(f => f.properties).map(p => ({
      event: p.event, headline: p.headline, severity: p.severity, description: p.description, instruction: p.instruction, ends: p.ends || p.expires
    })), renderWeather)).catch(() => {});

  loadPlace(lat, lon, set);

  loadTowns(lat, lon)
    .then(t => set('towns', t, renderNearby))
    .catch(e => set('townsErr', String(e.message || e), renderNearby));

  loadGallery(lat, lon)
    .then(g => set('gallery', g, renderNearby, renderPlace))
    .catch(() => set('gallery', [], renderNearby));
}

async function loadWeather(lat, lon) {
  const p = new URLSearchParams({
    latitude: lat, longitude: lon,
    current: 'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m,dew_point_2m,visibility,uv_index',
    hourly: 'temperature_2m,weather_code,precipitation_probability,precipitation,is_day',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,snowfall_sum,sunrise,sunset,uv_index_max,wind_speed_10m_max,wind_gusts_10m_max,daylight_duration',
    temperature_unit: 'fahrenheit', wind_speed_unit: 'mph', precipitation_unit: 'inch',
    timezone: 'auto', past_days: 31, forecast_days: 16
  });
  return getJSON('https://api.open-meteo.com/v1/forecast?' + p);
}

const TOWN_TYPES = ['city', 'town', 'village', 'hamlet', 'municipality', 'borough', 'suburb', 'city_district', 'locality', 'quarter', 'neighbourhood', 'township'];
const isPoly = g => g && /Polygon/.test(g.type);

async function loadPlace(lat, lon, set) {
  const q = `lat=${lat}&lon=${lon}&format=jsonv2`;
  const fccP = getJSON(`https://geo.fcc.gov/api/census/area?lat=${lat}&lon=${lon}&censusYear=2020&format=json`)
    .then(r => r.results?.[0] || null).catch(() => null);

  let rev = null;
  try { rev = await nominatim(`reverse?${q}&zoom=18&addressdetails=1`); } catch { /* fall back to FCC */ }
  const fcc = await fccP;
  const a = rev?.address || {};
  const townKey = ['city', 'town', 'village', 'hamlet', 'municipality'].find(k => a[k]);
  const place = {
    town: townKey ? a[townKey] : null,
    townType: townKey ? townKey[0].toUpperCase() + townKey.slice(1) : null,
    area: a.suburb || a.neighbourhood || a.quarter || null,
    county: a.county || fcc?.county_name || null,
    state: a.state || fcc?.state_name || null,
    country: a.country || null,
    countryCode: (a.country_code || (fcc ? 'us' : '')).toUpperCase(),
    postcode: a.postcode || null,
    road: a.road || null,
    house: a.house_number || null,
    countyFips: fcc?.county_fips || null,
    blockFips: fcc?.block_fips || null,
    stateCode: fcc?.state_code || (STATES[a.state]?.[0]) || null
  };
  if (!place.town && place.area) { place.town = place.area; place.townType = 'Area'; }
  set('place', place, renderHeader, renderWeather, renderPlace, renderNearby);

  const outlines = {};
  let townWikiP = Promise.resolve(null), countyWikiP = Promise.resolve(null);
  const near = s => !s?.coordinates || haversine(lat, lon, s.coordinates.lat, s.coordinates.lon) < 80;

  // Town outline
  try {
    const r = await nominatim(`reverse?${q}&zoom=10&polygon_geojson=1&polygon_threshold=0.0003&extratags=1`);
    if (r && TOWN_TYPES.includes(r.addresstype) && r.name) {
      if (isPoly(r.geojson)) outlines.town = { name: r.name, geo: r.geojson };
      if (!place.town || r.name === place.town || place.town.includes(r.name)) place.townQid = r.extratags?.wikidata;
    }
  } catch { /* no outline */ }
  if (place.town) {
    const titles = place.state ? [`${place.town}, ${place.state}`, place.town] : [place.town];
    townWikiP = wikiInfo(place.townQid, titles, near).catch(() => null);
  }
  set('outlines', { ...outlines }, renderPlace);

  // County outline
  try {
    const r = await nominatim(`reverse?${q}&zoom=8&polygon_geojson=1&polygon_threshold=0.0005&extratags=1`);
    if (r && (r.addresstype === 'county' || r.name === place.county)) {
      if (isPoly(r.geojson)) outlines.county = { name: r.name, geo: r.geojson };
      place.countyQid = r.extratags?.wikidata;
      if (!place.county) place.county = r.name;
    }
  } catch { /* no outline */ }
  if (place.county) {
    const titles = place.state ? [`${place.county}, ${place.state}`] : [place.county];
    countyWikiP = wikiInfo(place.countyQid, titles, near).catch(() => null);
  }
  set('outlines', { ...outlines }, renderPlace);

  // Neighboring counties (needs the county's Wikidata id)
  countyWikiP.then(cw => loadNeighbors(place.countyQid || cw?.qid, lat, lon, place))
    .then(n => set('neighbors', n, renderNearby))
    .catch(() => set('neighbors', [], renderNearby));

  // State outline (simplified more — it's large)
  try {
    const r = await nominatim(`reverse?${q}&zoom=5&polygon_geojson=1&polygon_threshold=0.004`);
    if (r && isPoly(r.geojson)) outlines.state = { name: r.name, geo: r.geojson };
  } catch { /* no outline */ }
  set('outlines', { ...outlines }, renderPlace);

  const [tw, cw] = await Promise.all([townWikiP, countyWikiP]);
  set('wiki', { town: tw, county: cw }, renderPlace);
}

/* ---------- Wikipedia / Wikidata ---------- */
function bestClaim(claims, p) {
  const arr = (claims[p] || []).filter(c => c.mainsnak?.datavalue && c.rank !== 'deprecated');
  if (!arr.length) return null;
  const pref = arr.filter(c => c.rank === 'preferred');
  const pool = pref.length ? pref : arr;
  const tOf = c => c.qualifiers?.P585?.[0]?.datavalue?.value?.time || '';
  return pool.slice().sort((x, y) => tOf(y).localeCompare(tOf(x)))[0];
}
const unitId = v => (v.unit || '').split('/').pop();
const toKm2 = v => ({ Q712226: 1, Q232291: 2.58999, Q35852: 0.01, Q25343: 1e-6, Q81292: 0.00404686 }[unitId(v)] ?? NaN) * +v.amount || null;
const toM = v => ({ Q11573: 1, Q3710: 0.3048 }[unitId(v)] ?? NaN) * +v.amount;
const commonsUrl = f => `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(f)}?width=1000`;
const commonsPage = f => `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(f.replace(/ /g, '_'))}`;

async function wikidataFacts(qid) {
  const out = { qid };
  const w = await getJSON(`https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${qid}&props=claims|sitelinks&sitefilter=enwiki&format=json&origin=*`);
  const ent = w.entities?.[qid];
  if (!ent) return out;
  const c = ent.claims || {};
  out.title = ent.sitelinks?.enwiki?.title || null;
  const pop = bestClaim(c, 'P1082');
  if (pop) {
    out.population = Math.round(+pop.mainsnak.datavalue.value.amount);
    out.popYear = (pop.qualifiers?.P585?.[0]?.datavalue?.value?.time || '').slice(1, 5);
  }
  const area = bestClaim(c, 'P2046'); if (area) out.areaKm2 = toKm2(area.mainsnak.datavalue.value);
  const el = bestClaim(c, 'P2044'); if (el) { const m = toM(el.mainsnak.datavalue.value); if (!isNaN(m)) out.elevM = m; }
  const inc = bestClaim(c, 'P571');
  if (inc) { const t = inc.mainsnak.datavalue.value.time; if (t[0] === '+') out.founded = t.slice(1, 5).replace(/^0+/, ''); }
  const img = bestClaim(c, 'P18');
  if (img) { out.image = commonsUrl(img.mainsnak.datavalue.value); out.imagePage = commonsPage(img.mainsnak.datavalue.value); out.imageName = img.mainsnak.datavalue.value.replace(/\.[a-z]+$/i, ''); }
  const nick = (c.P1449 || []).find(x => x.mainsnak?.datavalue?.value?.language === 'en');
  if (nick) out.nickname = nick.mainsnak.datavalue.value.text;
  const seat = bestClaim(c, 'P36');
  if (seat?.mainsnak.datavalue.value.id) {
    try {
      const sid = seat.mainsnak.datavalue.value.id;
      const l = await getJSON(`https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${sid}&props=labels&languages=en&format=json&origin=*`);
      out.seat = l.entities?.[sid]?.labels?.en?.value || null;
    } catch { /* ignore */ }
  }
  const web = bestClaim(c, 'P856'); if (web) out.website = web.mainsnak.datavalue.value;
  return out;
}

async function wikiSummary(title) {
  const s = await getJSON(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`);
  if (s.type === 'disambiguation') throw new Error('disambiguation');
  return s;
}

async function wikiInfo(qid, fallbackTitles, near) {
  let out = {};
  if (qid) { try { out = await wikidataFacts(qid); } catch { /* ignore */ } }
  let summary = null;
  if (out.title) { try { summary = await wikiSummary(out.title); } catch { /* ignore */ } }
  if (!summary) {
    for (const t of fallbackTitles || []) {
      try {
        const s = await wikiSummary(t);
        if (!near(s)) continue;
        summary = s;
        if (!qid && s.wikibase_item) { try { out = { ...(await wikidataFacts(s.wikibase_item)), ...out }; } catch { /* ignore */ } }
        break;
      } catch { /* next */ }
    }
  }
  if (summary) {
    out.title = summary.title;
    out.extract = summary.extract;
    out.url = summary.content_urls?.mobile?.page || summary.content_urls?.desktop?.page;
    if (!out.image) {
      const oi = summary.originalimage, th = summary.thumbnail;
      const pick = oi && oi.width <= 2400 && !/\.svg/i.test(oi.source) ? oi : th;
      if (pick && !/\.svg/i.test(pick.source)) { out.image = pick.source; out.imagePage = out.url; }
    }
  }
  return Object.keys(out).length ? out : null;
}

/* ---------- neighbors & nearby towns ---------- */
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
async function overpass(query) {
  let lastErr;
  for (const url of OVERPASS) {
    try {
      return await getJSON(url, { method: 'POST', body: 'data=' + encodeURIComponent(query), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }, 15000);
    } catch (e) { lastErr = e; }
  }
  throw lastErr;
}

async function loadNeighbors(qid, lat, lon, place) {
  // Primary: Wikidata "shares border with" (P47)
  if (qid) {
    const rows = await sparql(`SELECT ?n ?nLabel ?stLabel ?article WHERE {
      wd:${qid} wdt:P47 ?n .
      OPTIONAL { ?n wdt:P131 ?st . }
      OPTIONAL { ?article schema:about ?n ; schema:isPartOf <https://en.wikipedia.org/> . }
      SERVICE wikibase:label { bd:serviceParam wikibase:language "en". } }`);
    const seen = new Map();
    for (const r of rows) {
      const name = r.nLabel?.value;
      if (!name || /^Q\d+$/.test(name) || STATES[name] || /lake|river|united states/i.test(name)) continue;
      const st = STATES[r.stLabel?.value]?.[0] || null;
      const prev = seen.get(name);
      if (!prev || (!prev.state && st)) seen.set(name, { name, state: st || prev?.state || null, url: r.article?.value || prev?.url || null });
    }
    const list = [...seen.values()].sort((x, y) => x.name.localeCompare(y.name));
    if (list.length) return list;
  }
  // Fallback: OpenStreetMap boundaries sharing an edge with this county
  const r = await overpass(`[out:json][timeout:20];
is_in(${lat},${lon})->.a;
rel(pivot.a)["boundary"="administrative"]["admin_level"="6"]->.c;
way(r.c)->.w;
rel(bw.w)["boundary"="administrative"]["admin_level"="6"]->.n;
(.n; - .c;)->.n2;
.n2 out tags;`);
  return (r.elements || []).filter(e => e.tags?.name && e.tags.name !== place.county)
    .map(e => ({ name: e.tags.name, state: FIPS_TO_ABBR[e.tags['nist:state_fips']] || null, url: /^en:/.test(e.tags.wikipedia || '') ? 'https://en.wikipedia.org/wiki/' + encodeURIComponent(e.tags.wikipedia.slice(3).replace(/ /g, '_')) : null }))
    .sort((x, y) => x.name.localeCompare(y.name));
}

async function loadTowns(lat, lon) {
  let towns = [];
  // OpenStreetMap places, fetched in parallel and merged in when the server responds
  const osmP = overpass(`[out:json][timeout:12];node(around:60000,${lat},${lon})["place"~"^(city|town|village)$"];out body 300;`)
    .then(r => (r.elements || []).filter(e => e.tags?.name).map(e => ({
      name: e.tags.name, pop: parseInt(String(e.tags.population || '').replace(/\D/g, ''), 10) || null,
      km: haversine(lat, lon, e.lat, e.lon), brg: bearing(lat, lon, e.lat, e.lon), url: null
    }))).catch(() => []);
  try {
    const rows = await sparql(`SELECT DISTINCT ?p ?pLabel ?pop ?loc ?article WHERE {
      SERVICE wikibase:around { ?p wdt:P625 ?loc . bd:serviceParam wikibase:center "Point(${lon} ${lat})"^^geo:wktLiteral . bd:serviceParam wikibase:radius "60" . }
      VALUES ?type { wd:Q515 wd:Q3957 wd:Q532 wd:Q1093829 wd:Q15127012 wd:Q5119 wd:Q1549591 wd:Q200250 wd:Q747074 wd:Q484170 wd:Q262166 wd:Q2039348 }
      ?p wdt:P31 ?type .
      OPTIONAL { ?p wdt:P1082 ?pop . }
      OPTIONAL { ?article schema:about ?p ; schema:isPartOf <https://en.wikipedia.org/> . }
      SERVICE wikibase:label { bd:serviceParam wikibase:language "en". } } LIMIT 1500`);
    const by = new Map();
    for (const r of rows) {
      const name = r.pLabel?.value;
      if (!name || /^Q\d+$/.test(name) || /historic district|township/i.test(name)) continue;
      const m = /Point\(([-\d.]+) ([-\d.]+)\)/.exec(r.loc?.value || '');
      if (!m) continue;
      const plon = +m[1], plat = +m[2], pop = r.pop ? Math.round(+r.pop.value) : null;
      const prev = by.get(name);
      if (prev) { if (pop && (!prev.pop || pop > prev.pop)) prev.pop = pop; continue; }
      by.set(name, { name, pop, km: haversine(lat, lon, plat, plon), brg: bearing(lat, lon, plat, plon), url: r.article?.value || null });
    }
    towns = [...by.values()];
  } catch { /* use OSM only */ }
  const osm = await Promise.race([osmP, sleep(towns.length ? 6000 : 30000).then(() => [])]);
  const have = new Map(towns.map(t => [t.name.toLowerCase(), t]));
  for (const o of osm) {
    const k = o.name.toLowerCase(), prev = have.get(k);
    if (!prev) { have.set(k, o); towns.push(o); }
    else if (!prev.pop && o.pop) prev.pop = o.pop;
  }
  if (!towns.length) throw new Error('No nearby places found');
  return towns.sort((x, y) => x.km - y.km);
}

async function loadGallery(lat, lon) {
  const u = `https://en.wikipedia.org/w/api.php?action=query&format=json&origin=*&generator=geosearch&ggscoord=${lat}|${lon}&ggsradius=10000&ggslimit=50&prop=pageimages|coordinates|description&piprop=thumbnail&pithumbsize=600&pilimit=50`;
  const r = await getJSON(u);
  return Object.values(r.query?.pages || {})
    .filter(p => p.thumbnail && !/\.svg|map|flag|seal|logo|locator/i.test(p.thumbnail.source))
    .map(p => ({
      title: p.title, desc: p.description || '', img: p.thumbnail.source, id: p.pageid,
      km: p.coordinates ? haversine(lat, lon, p.coordinates[0].lat, p.coordinates[0].lon) : 99
    }))
    .sort((a, b) => a.km - b.km)
    .slice(0, 16);
}

/* =========================================================
   RENDERING
   ========================================================= */
function renderAll() { renderHeader(); renderWeather(); renderCalendar(); renderPlace(); renderNearby(); }
const placeName = p => p ? (p.town || p.county || p.state || p.country || 'Unknown place') : null;

function renderHeader() {
  const d = S.data, p = d?.place, w = d?.weather;
  const name = placeName(p);
  $('#tbTitle').innerHTML = name ? `${esc(name)}${w ? ` <span>${deg(w.current.temperature_2m)}</span>` : ''}` : '';
  $('#unitBtn').textContent = '°' + S.unit;
  document.title = name ? `${name} — Where Am I` : 'Where Am I';
  updateTopbar();
}

const nowIndex = w => Math.max(0, w.hourly.time.indexOf(w.current.time.slice(0, 13) + ':00'));
const todayIndex = w => Math.max(0, w.daily.time.indexOf(w.current.time.slice(0, 10)));

function renderWeather() {
  const d = S.data, w = d?.weather, p = d?.place;
  $('#heroLabel').textContent = d?.source === 'search' ? 'Looked-up place' : 'You are in';
  $('#heroTown').textContent = p ? placeName(p) : (d ? 'Locating…' : 'Finding you…');
  $('#heroSub').textContent = p ? [p.town ? p.county : null, p.state, p.countryCode !== 'US' ? p.country : null].filter(Boolean).join(' · ') : '';
  $('#heroCoords').textContent = d ? `${dms(d.coords.lat, 'N', 'S')}  ${dms(d.coords.lon, 'E', 'W')}` : '';

  if (!w) {
    $('#now').innerHTML = !d ? '' : d.weatherErr ? `<p class="muted">Couldn’t load the weather (${esc(d.weatherErr)}).</p>` : '<p class="loading">Loading weather</p>';
    for (const id of ['#hourly', '#daily', '#tiles', '#alerts', '#hourlySummary', '#updated']) $(id).innerHTML = '';
    return;
  }

  const c = w.current, ti = todayIndex(w), ni = nowIndex(w), dl = w.daily, h = w.hourly;
  const cw = wx(c.weather_code, c.is_day);
  $('#now').innerHTML = `
    <div class="now-temp" id="nowTemp" role="button" aria-label="Switch units">${T(c.temperature_2m)}<span>°${S.unit}</span></div>
    <div class="now-side">
      ${icon(cw.icon, 'lg')}
      <div class="now-cond">${cw.text}</div>
      <div class="now-hl">High ${deg(dl.temperature_2m_max[ti])} · Low ${deg(dl.temperature_2m_min[ti])}</div>
      <div class="now-hl">Feels like ${deg(c.apparent_temperature)}</div>
    </div>`;
  $('#nowTemp').onclick = toggleUnit;

  // Alerts
  $('#alerts').innerHTML = (d.alerts || []).map(a => `
    <details class="alert"><summary><b>${esc(a.event)}</b>
      <span>${a.ends ? 'Until ' + esc(new Date(a.ends).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' })) : esc(a.severity || '')}</span></summary>
      <p>${esc(a.headline || '')}\n\n${esc(a.description || '')}${a.instruction ? '\n\n' + esc(a.instruction) : ''}</p>
    </details>`).join('');

  // Hourly (next 24h, with sunrise/sunset slotted in)
  const items = [];
  const end = Math.min(ni + 25, h.time.length);
  const sunEvents = [];
  for (let k = ti; k < Math.min(ti + 3, dl.time.length); k++) sunEvents.push({ t: dl.sunrise[k], kind: 'Sunrise' }, { t: dl.sunset[k], kind: 'Sunset' });
  for (let i = ni; i < end; i++) {
    const t = h.time[i], hw = wx(h.weather_code[i], h.is_day[i]), pp = h.precipitation_probability[i];
    items.push(`<div class="hr${i === ni ? ' is-now' : ''}"><div class="t">${i === ni ? 'Now' : hourLabel(t)}</div>${icon(hw.icon)}
      <div class="v">${i === ni ? deg(c.temperature_2m) : deg(h.temperature_2m[i])}</div><div class="p">${pp >= 20 ? pp + '%' : ''}</div></div>`);
    const next = h.time[i + 1];
    sunEvents.filter(s => s.t && next && s.t > t && s.t < next && s.t > c.time).forEach(s => {
      items.push(`<div class="hr sun"><div class="t">${clockLabel(s.t).replace(' ', '')}</div>
        <svg class="wi" viewBox="0 0 24 24"><path d="M3 17h18M7 17a5 5 0 0 1 10 0M12 6v3M5.6 9.6l1.4 1.4M18.4 9.6l-1.4 1.4"/><path d="${s.kind === 'Sunrise' ? 'M9.5 21l2.5-2.5 2.5 2.5' : 'M9.5 19l2.5 2.5 2.5-2.5'}"/></svg>
        <div class="v">${s.kind}</div><div class="p"></div></div>`);
    });
  }
  $('#hourly').innerHTML = items.join('');

  let rainAt = -1;
  for (let i = ni; i < end; i++) if (h.precipitation_probability[i] >= 50) { rainAt = i; break; }
  let sum;
  if (rainAt === ni) sum = `${wx(h.weather_code[ni]).text} now.`;
  else if (rainAt > 0) sum = `${wx(h.weather_code[rainAt]).text} likely around ${hourLabel(h.time[rainAt]).replace('a', ' am').replace('p', ' pm')}.`;
  else sum = 'No rain in the next 24 hours.';
  if (c.wind_gusts_10m >= 20) sum += ` Gusts up to ${windFmt(c.wind_gusts_10m)}.`;
  $('#hourlySummary').textContent = sum;

  // 10-day
  const last = Math.min(ti + 10, dl.time.length);
  let lo = Infinity, hi = -Infinity;
  for (let i = ti; i < last; i++) { lo = Math.min(lo, dl.temperature_2m_min[i]); hi = Math.max(hi, dl.temperature_2m_max[i]); }
  const span = Math.max(1, hi - lo);
  const rows = [];
  for (let i = ti; i < last; i++) {
    const mn = dl.temperature_2m_min[i], mx = dl.temperature_2m_max[i], pp = dl.precipitation_probability_max[i];
    const left = (mn - lo) / span * 100, width = Math.max(3, (mx - mn) / span * 100);
    const dot = i === ti ? `<i class="nowdot" style="left:${Math.min(100, Math.max(0, (c.temperature_2m - lo) / span * 100))}%"></i>` : '';
    rows.push(`<button class="day" data-day="${dl.time[i]}"><span class="d">${weekday(dl.time[i], c.time.slice(0, 10))}</span>
      ${icon(wx(dl.weather_code[i]).icon)}<span class="pp">${pp >= 20 ? pp + '%' : ''}</span>
      <span class="lo">${deg(mn)}</span><span class="track"><span class="fillbar" style="left:${left}%;width:${width}%"></span>${dot}</span><span class="hi">${deg(mx)}</span></button>`);
  }
  $('#daily').innerHTML = rows.join('');

  renderTiles();
  $('#updated').textContent = `Updated ${new Date(d.fetchedAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}. Tap the temperature to switch °F / °C.`;
}

const uvCat = u => u < 3 ? 'Low' : u < 6 ? 'Moderate' : u < 8 ? 'High' : u < 11 ? 'Very high' : 'Extreme';
const aqiCat = a => a <= 50 ? 'Good' : a <= 100 ? 'Moderate' : a <= 150 ? 'Unhealthy for some' : a <= 200 ? 'Unhealthy' : a <= 300 ? 'Very unhealthy' : 'Hazardous';

function renderTiles() {
  const d = S.data, w = d.weather, c = w.current, dl = w.daily, ti = todayIndex(w), h = w.hourly, ni = nowIndex(w);
  const tiles = [];
  const tile = (label, body) => tiles.push(`<div class="tile"><div class="tile-h">${label}</div>${body}</div>`);
  const scale = pct => `<div class="scale"><i style="left:${Math.min(100, Math.max(0, pct))}%"></i></div>`;

  // Wind with compass
  const dir = c.wind_direction_10m ?? 0;
  tile('Wind', `<div class="wind">
    <svg class="compass" viewBox="0 0 100 100">
      <circle cx="50" cy="50" r="44" class="ring"/>
      ${Array.from({ length: 36 }, (_, i) => { const a = i * 10 * Math.PI / 180, r1 = i % 9 === 0 ? 37 : 40; return `<line x1="${50 + r1 * Math.sin(a)}" y1="${50 - r1 * Math.cos(a)}" x2="${50 + 44 * Math.sin(a)}" y2="${50 - 44 * Math.cos(a)}" class="tick"/>`; }).join('')}
      ${['N', 'E', 'S', 'W'].map((l, i) => `<text x="${50 + 29 * Math.sin(i * Math.PI / 2)}" y="${53.5 - 29 * Math.cos(i * Math.PI / 2)}" class="cl">${l}</text>`).join('')}
      <g transform="rotate(${dir + 180} 50 50)"><path d="M50 9 L54.5 20 L50 17.5 L45.5 20 Z" class="needle"/><line x1="50" y1="18" x2="50" y2="82" class="needle-line"/><circle cx="50" cy="83" r="2.6" class="needle-tail"/></g>
    </svg>
    <div><div class="tile-v">${windFmt(c.wind_speed_10m)}</div><div class="tile-s">From the ${compass(dir)}<br>Gusts ${windFmt(c.wind_gusts_10m)}</div></div></div>`);

  // Sun
  const sr = dl.sunrise[ti], ss = dl.sunset[ti];
  if (sr && ss) {
    const nowM = minutesOf(c.time), srM = minutesOf(sr), ssM = minutesOf(ss);
    const prog = Math.min(1, Math.max(0, (nowM - srM) / (ssM - srM)));
    const ang = Math.PI * (1 - prog), sx = 50 + 40 * Math.cos(ang), sy = 44 - 34 * Math.sin(ang);
    const up = nowM >= srM && nowM <= ssM;
    tile('Sun', `<svg class="sunarc" viewBox="0 0 100 50"><path d="M10 44 A40 34 0 0 1 90 44" class="arc"/><line x1="2" y1="44" x2="98" y2="44" class="horizon"/>
        ${up ? `<circle cx="${sx}" cy="${sy}" r="4.2" class="sundot"/>` : ''}</svg>
      <div class="sun-row"><div><small>Rise</small>${clockLabel(sr)}</div><div><small>Set</small>${clockLabel(ss)}</div></div>
      <div class="tile-s">${durFmt(dl.daylight_duration[ti])} of daylight</div>`);
  }

  tile('Feels like', `<div class="tile-v">${deg(c.apparent_temperature)}</div><div class="tile-s">${c.apparent_temperature - c.temperature_2m < -3 ? 'Wind makes it feel colder.' : c.apparent_temperature - c.temperature_2m > 3 ? 'Humidity makes it feel warmer.' : 'About the same as the air temperature.'}</div>`);

  const uv = c.uv_index ?? 0;
  tile('UV index', `<div class="tile-v">${Math.round(uv)} <small>${uvCat(uv)}</small></div>${scale(uv / 11 * 100)}<div class="tile-s">Peaks at ${Math.round(dl.uv_index_max[ti] ?? 0)} today.</div>`);

  let nextRain = null;
  for (let i = ni; i < Math.min(ni + 72, h.time.length); i++) if (h.precipitation[i] > 0.005 && h.precipitation_probability[i] >= 40) { nextRain = h.time[i]; break; }
  const today = c.time.slice(0, 10);
  tile('Precipitation', `<div class="tile-v">${precipFmt(dl.precipitation_sum[ti] ?? 0)}</div><div class="tile-s">${nextRain ? `Next expected ${weekday(nextRain, today) === 'Today' ? 'today' : weekday(nextRain, today)} around ${hourLabel(nextRain).replace('a', ' am').replace('p', ' pm')}.` : 'None expected in the next three days.'}${dl.snowfall_sum[ti] > 0 ? ` Snow: ${precipFmt(dl.snowfall_sum[ti])}.` : ''}</div>`);

  tile('Humidity', `<div class="tile-v">${Math.round(c.relative_humidity_2m)}%</div><div class="tile-s">Dew point ${deg(c.dew_point_2m)}.</div>`);

  if (d.aq && d.aq.us_aqi != null) {
    const a = d.aq.us_aqi;
    tile('Air quality', `<div class="tile-v">${Math.round(a)} <small>${aqiCat(a)}</small></div>${scale(a / 300 * 100)}<div class="tile-s">US AQI · PM2.5 ${Math.round(d.aq.pm2_5 ?? 0)} µg/m³</div>`);
  }

  const vis = (c.visibility ?? 0) / 1609.34;
  tile('Visibility', `<div class="tile-v">${S.unit === 'C' ? Math.round(vis * 1.609) + ' km' : Math.round(vis) + ' mi'}</div><div class="tile-s">${vis >= 6 ? 'Clear view.' : vis >= 2 ? 'Somewhat hazy.' : 'Poor visibility.'}</div>`);

  const inHg = (c.pressure_msl ?? 0) * 0.02953;
  tile('Pressure', `<div class="tile-v">${S.unit === 'C' ? Math.round(c.pressure_msl) + ' hPa' : inHg.toFixed(2) + ' inHg'}</div><div class="tile-s">${inHg < 29.8 ? 'Low — unsettled weather.' : inHg > 30.2 ? 'High — usually fair weather.' : 'Normal.'}</div>`);

  tile('Cloud cover', `<div class="tile-v">${Math.round(c.cloud_cover)}%</div><div class="tile-s">${c.cloud_cover < 20 ? 'Mostly clear sky.' : c.cloud_cover < 60 ? 'Some clouds.' : 'Mostly overcast.'}</div>`);

  const m = moonPhase();
  tile('Moon', `<div class="moon-row">${moonSVG(m.age)}<div><div class="tile-c">${m.name}</div><div class="tile-s">${m.illum}% lit<br>${m.nextFull === 0 ? 'Full tonight' : `Full in ${m.nextFull} day${m.nextFull === 1 ? '' : 's'}`}</div></div></div>`);

  $('#tiles').innerHTML = tiles.join('');
}

/* ---------- calendar ---------- */
function renderCalendar() {
  const w = S.data?.weather, el = $('#calendar'), st = $('#calStats');
  if (!w) {
    el.innerHTML = S.data?.weatherErr ? '<p class="muted">The calendar isn’t available right now.</p>' : (S.data ? '<p class="loading">Loading</p>' : '');
    st.innerHTML = '';
    return;
  }
  const dl = w.daily, today = w.current.time.slice(0, 10);
  const idx = Object.fromEntries(dl.time.map((t, i) => [t, i]));
  const months = [...new Set(dl.time.map(t => t.slice(0, 7)))];
  if (!S.calMonth || !months.includes(S.calMonth)) S.calMonth = today.slice(0, 7);
  const [y, m] = S.calMonth.split('-').map(Number);
  const startDow = new Date(y, m - 1, 1).getDay(), nDays = new Date(y, m, 0).getDate();
  const mi = months.indexOf(S.calMonth);
  const monthName = new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'long' });

  let cells = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(x => `<div class="cal-dow">${x}</div>`).join('');
  for (let i = 0; i < startDow; i++) cells += '<div class="cal-cell empty"></div>';
  for (let day = 1; day <= nDays; day++) {
    const ds = `${S.calMonth}-${String(day).padStart(2, '0')}`;
    const i = idx[ds];
    if (i == null) { cells += `<div class="cal-cell nodata"><span class="n">${day}</span></div>`; continue; }
    const cls = ds === today ? 'today' : ds < today ? 'past' : 'future';
    cells += `<button class="cal-cell ${cls}" data-day="${ds}"><span class="n">${day}</span>${icon(wx(dl.weather_code[i]).icon)}
      <span class="hl">${T(dl.temperature_2m_max[i])}<span>${T(dl.temperature_2m_min[i])}</span></span></button>`;
  }
  el.innerHTML = `<div class="cal-head"><h3>${monthName} <span>${y}</span></h3>
      <div class="cal-navs"><button class="cal-nav" id="calPrev" ${mi <= 0 ? 'disabled' : ''} aria-label="Previous month">‹</button><button class="cal-nav" id="calNext" ${mi >= months.length - 1 ? 'disabled' : ''} aria-label="Next month">›</button></div></div>
    <div class="cal-grid">${cells}</div>
    <p class="cal-note">Days before today show what happened; days after are the forecast, out to ${dateObj(dl.time[dl.time.length - 1]).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}. Tap any day for detail.</p>`;
  $('#calPrev').onclick = () => { S.calMonth = months[mi - 1]; renderCalendar(); };
  $('#calNext').onclick = () => { S.calMonth = months[mi + 1]; renderCalendar(); };

  const past = dl.time.map((t, i) => [t, i]).filter(([t]) => t.startsWith(S.calMonth) && t <= today);
  const ahead = dl.time.map((t, i) => [t, i]).filter(([t]) => t.startsWith(S.calMonth) && t > today);
  const rows = [];
  const short = t => dateObj(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  if (past.length) {
    const warm = past.reduce((a, b) => dl.temperature_2m_max[b[1]] > dl.temperature_2m_max[a[1]] ? b : a);
    const cold = past.reduce((a, b) => dl.temperature_2m_min[b[1]] < dl.temperature_2m_min[a[1]] ? b : a);
    const avgHi = past.reduce((s, [, i]) => s + dl.temperature_2m_max[i], 0) / past.length;
    const wet = past.filter(([, i]) => dl.precipitation_sum[i] >= 0.01).length;
    const tot = past.reduce((s, [, i]) => s + (dl.precipitation_sum[i] || 0), 0);
    const snow = past.reduce((s, [, i]) => s + (dl.snowfall_sum[i] || 0), 0);
    rows.push(['Warmest', `${deg(dl.temperature_2m_max[warm[1]])}, ${short(warm[0])}`], ['Coldest', `${deg(dl.temperature_2m_min[cold[1]])}, ${short(cold[0])}`],
      ['Average high', deg(avgHi)], ['Wet days', `${wet} of ${past.length}`], ['Total precipitation', precipFmt(tot)]);
    if (snow > 0) rows.push(['Total snowfall', precipFmt(snow)]);
  }
  if (ahead.length) rows.push(['Wet days ahead', `${ahead.filter(([, i]) => (dl.precipitation_probability_max[i] ?? 0) >= 50).length} of ${ahead.length} forecast`]);
  st.innerHTML = rows.length ? `<h2 class="sec">${monthName}${past.length ? ' so far' : ''}</h2><dl class="facts">${rows.map(([k, v]) => `<div class="fact"><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>` : '';
}

function openDay(ds) {
  const w = S.data?.weather; if (!w) return;
  const dl = w.daily, h = w.hourly, i = dl.time.indexOf(ds); if (i < 0) return;
  const today = w.current.time.slice(0, 10);
  const dw = wx(dl.weather_code[i]);
  const hrs = h.time.map((t, k) => [t, k]).filter(([t]) => t.startsWith(ds));
  let chart = '';
  if (hrs.length) {
    const temps = hrs.map(([, k]) => h.temperature_2m[k]);
    const mn = Math.min(...temps), mx = Math.max(...temps), sp = Math.max(1, mx - mn);
    const W = 340, H = 150, pl = 10, pr = 10, pt = 24, pb = 30;
    const X = j => pl + j / Math.max(1, hrs.length - 1) * (W - pl - pr);
    const Y = v => pt + (1 - (v - mn) / sp) * (H - pt - pb);
    const pts = temps.map((v, j) => `${X(j).toFixed(1)},${Y(v).toFixed(1)}`);
    const marks = hrs.map(([t], j) => j % 3 === 0 ? `<line x1="${X(j)}" y1="${pt - 6}" x2="${X(j)}" y2="${H - pb}" class="gl"/>
      <text x="${X(j)}" y="${H - 12}" class="ax">${hourLabel(t)}</text>
      <text x="${X(j)}" y="${Y(temps[j]) - 8}" class="lb">${T(temps[j])}°</text><circle cx="${X(j)}" cy="${Y(temps[j])}" r="2.4" class="pt"/>` : '').join('');
    chart = `<svg class="chart" viewBox="0 0 ${W} ${H}"><line x1="${pl}" y1="${H - pb}" x2="${W - pr}" y2="${H - pb}" class="base"/>${marks}
      <polyline points="${pts.join(' ')}" class="line"/></svg>`;
  }
  const facts = [
    ['High / low', `${deg(dl.temperature_2m_max[i])} / ${deg(dl.temperature_2m_min[i])}`],
    [ds <= today ? 'Precipitation' : 'Chance of rain', ds <= today ? precipFmt(dl.precipitation_sum[i] ?? 0) : `${dl.precipitation_probability_max[i] ?? 0}% · ${precipFmt(dl.precipitation_sum[i] ?? 0)}`],
    ...(dl.snowfall_sum[i] > 0 ? [['Snowfall', precipFmt(dl.snowfall_sum[i])]] : []),
    ['Wind', `${windFmt(dl.wind_speed_10m_max[i])}, gusts ${windFmt(dl.wind_gusts_10m_max[i])}`],
    ['UV index', `${Math.round(dl.uv_index_max[i] ?? 0)} · ${uvCat(dl.uv_index_max[i] ?? 0)}`],
    ['Sunrise', dl.sunrise[i] ? clockLabel(dl.sunrise[i]) : '--'],
    ['Sunset', dl.sunset[i] ? clockLabel(dl.sunset[i]) : '--'],
    ['Daylight', dl.daylight_duration[i] ? durFmt(dl.daylight_duration[i]) : '--'],
    ['Moon', moonPhase(new Date(ds + 'T21:00:00')).name]
  ];
  $('#dayBody').innerHTML = `<div class="day-hero">${icon(dw.icon, 'lg')}<div>
      <div class="eyebrow">${ds < today ? 'Recorded' : ds === today ? 'Today' : 'Forecast'}</div>
      <h3>${longDate(ds)}</h3><div class="muted">${dw.text} · ${deg(dl.temperature_2m_max[i])} / ${deg(dl.temperature_2m_min[i])}</div></div></div>
    ${chart ? `<h2 class="sec">Temperature by hour</h2>${chart}` : ''}
    <dl class="facts">${facts.map(([k, v]) => `<div class="fact"><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>`;
  openSheet('daySheet');
}

/* ---------- place ---------- */
function geoRings(g) {
  if (!g) return [];
  if (g.type === 'Polygon') return g.coordinates;
  if (g.type === 'MultiPolygon') return g.coordinates.flat(1);
  return [];
}
function outlineSVG(main, inner, pt) {
  const rings = geoRings(main), innerRings = geoRings(inner);
  let minLon = Infinity, maxLon = -Infinity, minLat = Infinity, maxLat = -Infinity;
  for (const r of rings) for (const [x, y] of r) { if (x < minLon) minLon = x; if (x > maxLon) maxLon = x; if (y < minLat) minLat = y; if (y > maxLat) maxLat = y; }
  if (!isFinite(minLon)) return { svg: '' };
  const k = Math.cos((minLat + maxLat) / 2 * Math.PI / 180);
  const w = (maxLon - minLon) * k || 1e-6, h = (maxLat - minLat) || 1e-6;
  const V = 320, pad = 28, s = (V - pad * 2) / Math.max(w, h);
  const ox = (V - w * s) / 2, oy = (V - h * s) / 2;
  const P = ([x, y]) => `${(ox + (x - minLon) * k * s).toFixed(1)} ${(oy + (maxLat - y) * s).toFixed(1)}`;
  const path = rs => rs.map(r => 'M' + r.map(P).join('L') + 'Z').join('');
  const [px, py] = P([pt.lon, pt.lat]).split(' ').map(Number);
  const inside = px >= 0 && px <= V && py >= 0 && py <= V;
  // graticule labels
  const wMi = w * 69.17, hMi = h * 69.17;
  const barMi = [0.5, 1, 2, 5, 10, 20, 50, 100, 200].find(b => b * s / 69.17 * (S.unit === 'C' ? 0.6214 : 1) > 40) || 200;
  const barPx = barMi * s / 69.17 * (S.unit === 'C' ? 0.6214 : 1);
  const svg = `<svg viewBox="0 0 ${V} ${V}" role="img" aria-label="Outline of ${esc(main.name || 'area')}">
    <defs><pattern id="hatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="5" class="hatch"/></pattern></defs>
    <rect x="6" y="6" width="${V - 12}" height="${V - 12}" class="frame"/>
    <path d="${path(rings)}" class="shape" fill-rule="evenodd"/>
    ${innerRings.length ? `<path d="${path(innerRings)}" class="inner" fill-rule="evenodd"/>` : ''}
    ${inside ? `<circle cx="${px}" cy="${py}" r="9" class="you-ring"/><circle cx="${px}" cy="${py}" r="4" class="you"/>` : ''}
    <g transform="translate(${V - 30} 34)"><path d="M0 -14 L5 4 L0 0 L-5 4 Z" class="north"/><text y="17" class="north-t">N</text></g>
    <g transform="translate(18 ${V - 22})"><line x1="0" y1="0" x2="${barPx}" y2="0" class="bar"/><line x1="0" y1="-4" x2="0" y2="4" class="bar"/><line x1="${barPx}" y1="-4" x2="${barPx}" y2="4" class="bar"/>
      <text x="${barPx + 6}" y="4" class="bar-t">${barMi} ${S.unit === 'C' ? 'km' : 'mi'}</text></g>
  </svg>`;
  return { svg, wMi, hMi };
}

function renderPlace() {
  const d = S.data, p = d?.place, wk = d?.wiki, o = d?.outlines || {};
  $('#placeTitle').textContent = p ? placeName(p) : 'This place';
  $('#placeSub').textContent = p ? [p.townType && p.town ? p.townType : null, p.town ? p.county : null, p.state].filter(Boolean).join(' · ') : '';

  // Photos
  const photos = [];
  if (wk?.town?.image) photos.push({ img: wk.town.image, cap: wk.town.imageName || p.town, page: wk.town.imagePage, of: p.town });
  if (wk?.county?.image) photos.push({ img: wk.county.image, cap: wk.county.imageName || p.county, page: wk.county.imagePage, of: p.county });
  if (!photos.length && wk && d?.gallery?.length) photos.push({ img: d.gallery[0].img, cap: d.gallery[0].title, page: `https://en.wikipedia.org/?curid=${d.gallery[0].id}`, of: 'Nearby' });
  const ph = $('#photos');
  ph.classList.toggle('multi', photos.length > 1);
  ph.innerHTML = photos.length ? photos.map((x, i) => `<figure class="photo"><img src="${esc(x.img)}" alt="${esc(x.cap)}" loading="lazy" referrerpolicy="no-referrer" onerror="this.closest('figure').remove()">
      <figcaption><span>${String(i + 1).padStart(2, '0')}</span> ${esc(x.of)} — ${esc(x.cap)}. ${x.page ? `<a href="${esc(x.page)}" target="_blank" rel="noopener">Wikimedia</a>` : ''}</figcaption></figure>`).join('')
    : (p && !wk ? '<figure class="photo placeholder"><p class="loading">Finding a photo</p></figure>' : '');

  // About
  const about = wk?.town?.extract ? wk.town : wk?.county?.extract ? wk.county : null;
  $('#about').innerHTML = !p ? ''
    : about ? `<p class="about">${esc(about.extract)}</p>${about.url ? `<a class="more" href="${esc(about.url)}" target="_blank" rel="noopener">Continue on Wikipedia →</a>` : ''}`
    : wk ? '' : `<p class="loading">Reading up on ${esc(placeName(p))}</p>`;

  // Outline
  const views = [['town', p?.town || 'Town'], ['county', 'County'], ['state', 'State']].filter(([k]) => o[k]);
  if (!views.find(([k]) => k === S.outlineView)) S.outlineView = views[0]?.[0] || null;
  $('#outlineSeg').innerHTML = views.length > 1 ? views.map(([k, label]) => `<button data-view="${k}" class="${k === S.outlineView ? 'on' : ''}">${esc(label)}</button>`).join('') : '';
  if (S.outlineView) {
    const main = o[S.outlineView];
    const inner = S.outlineView === 'county' ? o.town : S.outlineView === 'state' ? o.county : null;
    const r = outlineSVG(main.geo, inner?.geo, d.coords);
    $('#outline').innerHTML = r.svg;
    const f = v => S.unit === 'C' ? Math.round(v * 1.609) : (v >= 10 ? Math.round(v) : Math.round(v * 10) / 10);
    $('#outlineCap').innerHTML = `<b>${esc(main.name)}</b>, about ${f(r.wMi)} × ${f(r.hMi)} ${S.unit === 'C' ? 'km' : 'mi'}.${inner ? ` Shaded: ${esc(inner.name)}.` : ''} <span class="you-key"></span> You.`;
  } else {
    $('#outline').innerHTML = p && !wk ? '<p class="loading">Drawing</p>' : '<p class="muted">No outline available for this spot.</p>';
    $('#outlineCap').textContent = '';
  }

  // Facts
  const fx = $('#facts');
  if (!p) { fx.innerHTML = ''; return; }
  const w = d.weather, tw = wk?.town || {}, cw = wk?.county || {};
  const sec = (title, rows) => {
    rows = rows.filter(r => r && r[1] != null && r[1] !== '');
    return rows.length ? `<h2 class="sec">${title}</h2><dl class="facts">${rows.map(([k, v]) => `<div class="fact"><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>` : '';
  };
  const st = STATES[p.state];
  const { lat, lon, acc, alt } = d.coords;
  const tz = w?.timezone;
  let localTime = null;
  if (tz) { try { localTime = new Date().toLocaleTimeString('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' }); } catch { /* ignore */ } }
  const popFmt = x => x.population ? fmtNum(x.population) + (x.popYear ? ` <small>(${x.popYear})</small>` : '') : null;

  fx.innerHTML =
    sec('Right here', [
      ['Nearest address', esc([p.house, p.road].filter(Boolean).join(' ')) || null],
      ['Neighborhood', p.area && p.area !== p.town ? esc(p.area) : null],
      ['ZIP code', esc(p.postcode)],
      ['Elevation', alt != null ? elevFmt(alt) : w?.elevation != null ? elevFmt(w.elevation) : null],
      ['Latitude', `<span class="mono">${lat.toFixed(5)}</span>`],
      ['Longitude', `<span class="mono">${lon.toFixed(5)}</span>`],
      ['Accuracy', acc ? '± ' + (S.unit === 'C' ? Math.round(acc) + ' m' : fmtNum(Math.round(acc * 3.28084)) + ' ft') : null],
      ['Time zone', tz ? esc(tz.replace(/_/g, ' ')) : null],
      ['Local time', localTime],
      ['Maps', `<a href="https://maps.apple.com/?ll=${lat},${lon}" target="_blank" rel="noopener">Open in Apple Maps</a>`]
    ]) +
    (p.town ? sec(esc(p.town), [
      ['Type', p.townType ? esc(p.townType) : null],
      ['Population', popFmt(tw)],
      ['Area', tw.areaKm2 ? areaFmt(tw.areaKm2) : null],
      ['Density', tw.population && tw.areaKm2 ? (S.unit === 'C' ? fmtNum(Math.round(tw.population / tw.areaKm2)) + ' per km²' : fmtNum(Math.round(tw.population / (tw.areaKm2 / 2.58999))) + ' per sq mi') : null],
      ['Elevation', tw.elevM != null ? elevFmt(tw.elevM) : null],
      ['Founded', tw.founded ? esc(tw.founded) : null],
      ['Nickname', tw.nickname ? esc(tw.nickname) : null],
      ['Website', tw.website ? `<a href="${esc(tw.website)}" target="_blank" rel="noopener">${esc(tw.website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''))}</a>` : null]
    ]) : '') +
    (p.county ? sec(esc(p.county), [
      ['County seat', cw.seat ? esc(cw.seat) : null],
      ['Population', popFmt(cw)],
      ['Area', cw.areaKm2 ? areaFmt(cw.areaKm2) : null],
      ['Founded', cw.founded ? esc(cw.founded) : null],
      ['FIPS code', p.countyFips ? `<span class="mono">${esc(p.countyFips)}</span>` : null],
      ['Census block', p.blockFips ? `<span class="mono">${esc(p.blockFips)}</span>` : null]
    ]) : '') +
    (p.state ? sec(esc(p.state), [
      ['Postal code', st ? st[0] : null],
      ['Capital', st ? st[2] : null],
      ['Country', esc(p.country)]
    ]) : '');
}

/* ---------- nearby ---------- */
const arrowSVG = deg => `<svg class="arrow" viewBox="0 0 16 16" style="transform:rotate(${deg}deg)"><path d="M8 1.5 L12.5 14 L8 11 L3.5 14 Z"/></svg>`;
function renderNearby() {
  const d = S.data, p = d?.place;
  const loading = t => d ? `<p class="loading">${t}</p>` : '';

  // Neighboring counties
  const n = d?.neighbors;
  if (!n) $('#counties').innerHTML = loading('Finding neighbors');
  else {
    const here = p?.county ? `<li class="here">${esc(p.county)}<small>you are here</small></li>` : '';
    const list = n.map(c => {
      const other = c.state && c.state !== p?.stateCode ? `<small>${esc(c.state)}</small>` : '';
      return `<li>${c.url ? `<a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.name)}</a>` : esc(c.name)}${other}</li>`;
    }).join('');
    $('#counties').innerHTML = list ? `<ul class="neighbors">${here}${list}</ul>` : '<p class="muted">No neighboring counties found.</p>';
  }

  // Towns
  const t = d?.towns;
  if (!t) $('#places').innerHTML = d?.townsErr ? '<p class="muted">Couldn’t load nearby towns right now.</p>' : loading('Finding nearby towns');
  else {
    let list = t.filter(x => !(x.name === p?.town && x.km < 8) && x.km > 0.3);
    const sizable = list.filter(x => x.pop >= 1000);
    list = (sizable.length >= 8 ? sizable : list).slice(0, 15);
    $('#places').innerHTML = list.length ? `<ol class="towns">${list.map(x => `<li>
        ${arrowSVG(x.brg)}
        <div class="nm">${x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.name)}</a>` : esc(x.name)}<small>${x.pop ? 'Pop. ' + fmtNum(x.pop) : ''}</small></div>
        <div class="dist">${distFmt(x.km)}<small>${compass(x.brg)}</small></div></li>`).join('')}</ol>`
      : '<p class="muted">No towns found nearby.</p>';
  }

  // Gallery
  const g = d?.gallery;
  $('#gallery').innerHTML = !g ? loading('Finding landmarks') : g.length
    ? g.map(x => `<a class="g-item" href="https://en.wikipedia.org/?curid=${x.id}" target="_blank" rel="noopener"><img src="${esc(x.img)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.closest('a').remove()">
        <span class="cap">${esc(x.title)}</span><span class="sub">${distFmt(x.km)}${x.desc ? ' · ' + esc(x.desc) : ''}</span></a>`).join('')
    : '<p class="muted">No landmarks with photos nearby.</p>';
}

/* =========================================================
   UI
   ========================================================= */
function spin(on) { $('#locateBtn').classList.toggle('spin', !!on); }
let toastTimer;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), 2800);
}
function openSheet(id) {
  document.querySelectorAll('.sheet.on').forEach(s => s.classList.remove('on'));
  $('#' + id).classList.add('on'); $('#scrim').classList.add('on');
  if (id === 'searchSheet') setTimeout(() => $('#searchInput').focus(), 300);
}
function closeSheets() {
  document.querySelectorAll('.sheet.on').forEach(s => s.classList.remove('on'));
  $('#scrim').classList.remove('on');
}
function setTab(tab) {
  S.tab = tab; store.set('tab', tab);
  document.querySelectorAll('.tab').forEach(s => s.classList.toggle('active', s.dataset.tab === tab));
  document.querySelectorAll('.tabbar button').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  window.scrollTo(0, 0);
  updateTopbar();
}
function updateTopbar() {
  $('#topbar').classList.toggle('solid', window.scrollY > 8);
  $('#topbar').classList.toggle('show-title', window.scrollY > 120);
}
function toggleUnit() {
  S.unit = S.unit === 'F' ? 'C' : 'F';
  store.set('unit', S.unit);
  renderAll();
  toast(S.unit === 'F' ? 'Fahrenheit and miles' : 'Celsius and kilometers');
}

document.addEventListener('click', e => {
  const t = e.target.closest('[data-tab],[data-day],[data-view],[data-close]');
  if (!t) return;
  if (t.matches('.tabbar [data-tab]')) setTab(t.dataset.tab);
  else if (t.dataset.day) openDay(t.dataset.day);
  else if (t.dataset.view) { S.outlineView = t.dataset.view; renderPlace(); }
  else if (t.hasAttribute('data-close')) closeSheets();
});
$('#scrim').onclick = closeSheets;
$('#unitBtn').onclick = toggleUnit;
$('#locateBtn').onclick = locateAndLoad;
$('#searchBtn').onclick = () => openSheet('searchSheet');
$('#useGps').onclick = () => { closeSheets(); setTab('weather'); locateAndLoad(); };
window.addEventListener('scroll', updateTopbar, { passive: true });

$('#searchForm').onsubmit = async e => {
  e.preventDefault();
  const qv = $('#searchInput').value.trim();
  if (!qv) return;
  const box = $('#searchResults');
  box.innerHTML = '<p class="loading">Searching</p>';
  try {
    const r = await nominatim(`search?format=jsonv2&limit=8&addressdetails=1&q=${encodeURIComponent(qv)}`);
    box.innerHTML = r.length ? r.map(x => `<button class="result" data-lat="${x.lat}" data-lon="${x.lon}"><b>${esc(x.name || x.display_name.split(',')[0])}</b><span>${esc(x.display_name)}</span></button>`).join('')
      : '<p class="muted">No places found.</p>';
    box.querySelectorAll('.result').forEach(b => b.onclick = () => {
      closeSheets(); setTab('weather');
      load({ lat: +b.dataset.lat, lon: +b.dataset.lon }, 'search');
    });
  } catch {
    box.innerHTML = '<p class="muted">Search failed. Check your connection.</p>';
  }
};

// Block zooming: iOS Safari ignores user-scalable=no, so stop pinch and double-tap zoom directly.
['gesturestart', 'gesturechange', 'gestureend'].forEach(ev => document.addEventListener(ev, e => e.preventDefault(), { passive: false }));
document.addEventListener('touchmove', e => { if (e.touches.length > 1 || (e.scale && e.scale !== 1)) e.preventDefault(); }, { passive: false });
// Double-tap zoom is turned off by `touch-action` in style.css.

// Refresh when the app returns to the foreground after 10+ minutes.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && S.data?.source === 'gps' && Date.now() - S.data.fetchedAt > 10 * 60 * 1000) locateAndLoad();
});

(function start() {
  setTab(['weather', 'calendar', 'place', 'nearby'].includes(S.tab) ? S.tab : 'weather');
  const last = store.get('last', null);
  if (last?.coords && last.source === 'gps' && last.place) S.data = last;
  renderAll();
  locateAndLoad();
})();

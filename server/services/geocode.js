// District-level geocoding for postings via OpenStreetMap Nominatim (or a self-hosted instance).
// Usage policy: https://operations.osmfoundation.org/policies/nominatim/ — max 1 request/second,
// identify the application, cache results. One lookup per new district, then served from the cache.
import { db } from '../db.js';
import { config } from '../config.js';
import { sha256, sleep } from '../lib/util.js';

const env = (k, d = '') => process.env[k] ?? d;
const endpoint = () => env('GEOCODER_URL', 'https://nominatim.openstreetmap.org/search');
let last = 0;

/** Normalise "อ.เมืองเชียงใหม่" / "อำเภอเมือง" / "เขตบางรัก" into a search phrase. */
export function districtQuery(district, provinceName) {
  let d = String(district || '').trim().replace(/^(อ\.|อำเภอ)\s*/, 'อำเภอ').replace(/^(ข\.|เขต)\s*/, 'เขต');
  if (!d) return null;
  if (!/^(อำเภอ|เขต)/.test(d)) d = (provinceName === 'กรุงเทพมหานคร' ? 'เขต' : 'อำเภอ') + d;
  return `${d} ${provinceName ? (provinceName === 'กรุงเทพมหานคร' ? provinceName : `จังหวัด${provinceName}`) : ''}`.trim();
}

/** Returns { lat, lng, label } or null. Results (including misses) are cached. */
export async function geocode(query) {
  if (!query) return null;
  const query_hash = sha256(query);
  const hit = await db('geocode_cache').where({ query_hash }).first();
  if (hit) return hit.lat == null ? null : { lat: Number(hit.lat), lng: Number(hit.lng), label: hit.label };
  const wait = last + 1100 - Date.now();
  if (wait > 0) await sleep(wait);
  last = Date.now();
  let result = null;
  try {
    const url = `${endpoint()}?${new URLSearchParams({ q: query, format: 'jsonv2', countrycodes: 'th', limit: '1', 'accept-language': 'th' })}`;
    const res = await fetch(url, { headers: { 'User-Agent': config.scraper.userAgent, Accept: 'application/json' }, signal: AbortSignal.timeout(15_000) });
    if (res.ok) {
      const [first] = await res.json();
      // Only accept points inside Thailand's bounding box.
      if (first && first.lat >= 5 && first.lat <= 21 && first.lon >= 97 && first.lon <= 106) result = { lat: Number(first.lat), lng: Number(first.lon), label: String(first.display_name || '').slice(0, 255) };
    } else if (res.status === 429 || res.status >= 500) {
      return null; // transient: don't cache, try again next time
    }
  } catch { return null; }
  await db('geocode_cache').insert({ query_hash, query: query.slice(0, 255), lat: result?.lat ?? null, lng: result?.lng ?? null, label: result?.label ?? null }).onConflict('query_hash').ignore();
  return result;
}

/** Set a posting's coordinates: district point when found, otherwise the province centre. */
export async function locatePosting(id) {
  const p = await db('job_postings as j').leftJoin('provinces as v', 'v.code', 'j.province_code').where('j.id', id)
    .first('j.id', 'j.district', 'j.province_code', 'v.name_th as province_name', 'v.lat as plat', 'v.lng as plng');
  if (!p) return null;
  const q = districtQuery(p.district, p.province_name);
  const g = q ? await geocode(q) : null;
  const update = g ? { lat: g.lat, lng: g.lng, geo_source: 'district' }
    : p.plat != null ? { lat: p.plat, lng: p.plng, geo_source: 'province' } : { lat: null, lng: null, geo_source: null };
  await db('job_postings').where({ id }).update(update);
  return update;
}

/**
 * BoatTrack prototype server: serves the static site and shares one dataset
 * between every device via GET/PUT /api/state (plus read-only GET /api/public/schedules).
 *
 * Storage mode:
 *  - When SUPABASE_URL and SUPABASE_SECRET_KEY (or SUPABASE_SERVICE_ROLE_KEY) are set,
 *    persists every key to Supabase Postgres (`public.app_state`) via REST API (zero deps).
 *  - Otherwise falls back to local `data/state.json`.
 *
 * Run locally with `npm run dev`, or on Render with `node server.mjs`.
 */
import http from 'node:http';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { readFile, writeFile, mkdir } from 'node:fs/promises';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(ROOT, 'data');
const STATE_FILE = path.join(DATA_DIR, 'state.json');

// Optional local .env loader (does not overwrite env vars provided by Render/shell).
try {
  const envRaw = await readFile(path.join(ROOT, '.env'), 'utf8');
  for (const line of envRaw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const k = trimmed.slice(0, eq).trim();
    let v = trimmed.slice(eq + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    if (k && !(k in process.env)) process.env[k] = v;
  }
} catch {
  // No .env file present; fine.
}

const PORT = Number(process.env.PORT) || 5500;
const SUPABASE_URL = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
const SUPABASE_KEY = (
  process.env.SUPABASE_SECRET_KEY ||
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.SUPABASE_SERVICE_KEY ||
  ''
).trim();
const SUPABASE_TABLE = 'app_state';
const USE_SUPABASE = Boolean(SUPABASE_URL && SUPABASE_KEY);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json'
};

function supabaseHeaders(extra = {}) {
  const headers = { apikey: SUPABASE_KEY, ...extra };
  // Legacy service_role JWTs use Authorization: Bearer; modern sb_secret_ keys use apikey only.
  if (!SUPABASE_KEY.startsWith('sb_secret_')) {
    headers.Authorization = `Bearer ${SUPABASE_KEY}`;
  }
  return headers;
}

let state = {};
let supabaseStatus = USE_SUPABASE ? 'connecting' : 'disabled';
let supabaseError = null;

async function loadFromSupabase() {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${SUPABASE_TABLE}?select=key,value`, {
    headers: supabaseHeaders({ Accept: 'application/json' })
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Supabase GET ${res.status}: ${body.slice(0, 200)}`);
  }
  const rows = await res.json();
  const loaded = {};
  for (const row of rows || []) {
    if (row && typeof row.key === 'string' && typeof row.value === 'string') {
      loaded[row.key] = row.value;
    }
  }
  return loaded;
}

async function upsertToSupabase(key, value) {
  const url = `${SUPABASE_URL}/rest/v1/${SUPABASE_TABLE}?on_conflict=key`;
  const payload = JSON.stringify([{ key, value, updated_at: new Date().toISOString() }]);
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: supabaseHeaders({
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates,return=minimal'
        }),
        body: payload
      });
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new Error(`Supabase UPSERT ${res.status}: ${body.slice(0, 200)}`);
      }
      supabaseStatus = 'connected';
      supabaseError = null;
      return;
    } catch (err) {
      if (attempt >= 2) {
        supabaseStatus = 'error';
        supabaseError = err.message;
        throw err;
      }
      await new Promise(resolve => setTimeout(resolve, 250 * (attempt + 1)));
    }
  }
}

if (USE_SUPABASE) {
  try {
    state = await loadFromSupabase();
    supabaseStatus = 'connected';
  } catch (err) {
    supabaseStatus = 'error';
    supabaseError = err.message;
    console.error('Supabase initial load failed (check SUPABASE_URL, key, and supabase/schema.sql):', err.message);
    state = {};
  }
} else {
  try {
    state = JSON.parse(await readFile(STATE_FILE, 'utf8'));
  } catch {
    state = {};
  }
}

let writeQueue = Promise.resolve();
function persistState(changedKey, changedValue) {
  if (USE_SUPABASE) {
    writeQueue = writeQueue
      .then(() => upsertToSupabase(changedKey, changedValue))
      .catch(err => console.error(`Failed to save "${changedKey}" to Supabase:`, err.message));
    return;
  }

  const snapshot = JSON.stringify(state);
  writeQueue = writeQueue
    .then(async () => {
      await mkdir(DATA_DIR, { recursive: true });
      // Windows can transiently lock the file (AV/indexer); retry briefly.
      for (let attempt = 0; ; attempt++) {
        try {
          await writeFile(STATE_FILE, snapshot);
          return;
        } catch (err) {
          if (attempt >= 5) throw err;
          await new Promise(resolve => setTimeout(resolve, 50));
        }
      }
    })
    .catch(err => console.error('Failed to save state:', err.message));
}

function parseStateArray(key) {
  try {
    const parsed = JSON.parse(state[key] || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

// Privacy-safe public schedule projection: never exposes users, passengers,
// manifests, payments, bookings, or audit logs to unauthenticated viewers.
function buildPublicSchedules() {
  const activeBoats = parseStateArray('boats')
    .filter(b => b && b.registration_status === 'Verified' && b.boat_status === 'Active')
    .map(b => ({
      id: b.id,
      name: b.name,
      boat_type: b.boat_type,
      registration_status: b.registration_status,
      boat_status: b.boat_status
    }));
  const activeBoatIds = new Set(activeBoats.map(b => b.id));

  const routes = parseStateArray('routes').map(r => ({
    id: r.id,
    origin_terminal_id: r.origin_terminal_id,
    destination_terminal_id: r.destination_terminal_id,
    fare: r.fare
  }));

  const terminals = parseStateArray('terminals').map(t => ({
    id: t.id,
    name: t.name,
    location: t.location,
    lat: t.lat,
    lng: t.lng
  }));

  const trips = parseStateArray('trips')
    .filter(t => t && activeBoatIds.has(t.boat_id))
    .map(t => ({
      id: t.id,
      boat_id: t.boat_id,
      route_id: t.route_id,
      departure_time: t.departure_time,
      eta: t.eta,
      trip_status: t.trip_status,
      held_reason: t.held_reason || null,
      departing_announced: Boolean(t.departing_announced),
      departing_announced_at: t.departing_announced_at || null,
      updated_at: t.updated_at || null
    }));

  // Return recent GPS trail (last 15 min, up to 20 points per active boat) so
  // etaService.estimate() has >= 2 points to calculate live vessel speed and ETA.
  const gpsCutoffMs = Date.now() - 15 * 60 * 1000;
  const logsByBoat = new Map();
  for (const log of parseStateArray('gps_logs')) {
    if (!log || !activeBoatIds.has(log.boat_id)) continue;
    const recMs = Date.parse(log.recorded_at);
    if (!Number.isFinite(recMs) || recMs < gpsCutoffMs) continue;
    if (!logsByBoat.has(log.boat_id)) logsByBoat.set(log.boat_id, []);
    logsByBoat.get(log.boat_id).push({
      boat_id: log.boat_id,
      lat: log.lat,
      lng: log.lng,
      recorded_at: log.recorded_at,
      _ms: recMs
    });
  }
  const recentGpsLogs = [];
  for (const list of logsByBoat.values()) {
    list.sort((a, b) => a._ms - b._ms);
    for (const item of list.slice(-20)) {
      recentGpsLogs.push({
        boat_id: item.boat_id,
        lat: item.lat,
        lng: item.lng,
        recorded_at: item.recorded_at
      });
    }
  }

  return {
    trips,
    boats: activeBoats,
    routes,
    terminals,
    gps_logs: recentGpsLogs,
    server_time: new Date().toISOString()
  };
}

function sendJson(res, code, body) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function readBody(req, limit = 10 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', chunk => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error('Body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

const BLOCKED_PREFIXES = ['/data', '/supabase', '/scripts', '/tests'];
const BLOCKED_FILES = new Set(['/server.mjs', '/render.yaml', '/package.json', '/package-lock.json', '/opencode.json']);

function isBlockedPath(filePath) {
  if (BLOCKED_FILES.has(filePath)) return true;
  if (filePath.split('/').some(seg => seg.startsWith('.'))) return true;
  return BLOCKED_PREFIXES.some(prefix => filePath === prefix || filePath.startsWith(prefix + '/'));
}

const server = http.createServer(async (req, res) => {
  try {
    const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);

    if (urlPath === '/api/health') {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        return sendJson(res, 405, { error: 'Method not allowed' });
      }
      return sendJson(res, 200, {
        ok: true,
        storage: USE_SUPABASE ? 'supabase' : 'file',
        supabase_status: USE_SUPABASE ? supabaseStatus : null,
        ...(supabaseError ? { supabase_error: supabaseError } : {}),
        keys: Object.keys(state).length
      });
    }

    if (urlPath === '/api/public/schedules') {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        return sendJson(res, 405, { error: 'Method not allowed' });
      }
      return sendJson(res, 200, buildPublicSchedules());
    }

    if (urlPath === '/api/state') {
      if (req.method === 'GET') return sendJson(res, 200, state);
      if (req.method === 'PUT') {
        let parsed;
        try {
          parsed = JSON.parse(await readBody(req));
        } catch {
          return sendJson(res, 400, { error: 'Invalid JSON body' });
        }
        const { key, value } = parsed || {};
        if (typeof key !== 'string' || !/^[a-zA-Z0-9_]{1,64}$/.test(key) || typeof value !== 'string') {
          return sendJson(res, 400, { error: 'Expected { key: string, value: string }' });
        }
        state[key] = value;
        persistState(key, value);
        return sendJson(res, 200, { ok: true });
      }
      return sendJson(res, 405, { error: 'Method not allowed' });
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return sendJson(res, 405, { error: 'Method not allowed' });
    }

    const filePath = urlPath === '/' ? '/index.html' : urlPath;
    // Server source, sync store, dotfiles, and internal scripts are not web assets.
    if (isBlockedPath(filePath)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not found');
    }

    const abs = path.resolve(ROOT, '.' + filePath);
    if (abs !== ROOT && !abs.startsWith(ROOT + path.sep)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not found');
    }

    let fileBuffer;
    try {
      fileBuffer = await readFile(abs);
    } catch {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not found');
    }

    res.writeHead(200, {
      'Content-Type': MIME[path.extname(abs).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-store'
    });
    res.end(req.method === 'HEAD' ? undefined : fileBuffer);
  } catch {
    sendJson(res, 500, { error: 'Server error' });
  }
});

server.on('error', err => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${PORT} is in use. Stop the other server (e.g. live-server) and run again.`);
    process.exit(1);
  }
  throw err;
});

server.listen(PORT, () => {
  const storeLabel = USE_SUPABASE
    ? `Supabase (${supabaseStatus})`
    : 'local data/state.json';
  console.log(`BoatTrack running (shared data store: ${storeLabel})`);
  console.log(`  Local:   http://127.0.0.1:${PORT}/`);
  for (const nets of Object.values(os.networkInterfaces())) {
    for (const net of nets || []) {
      if (net.family === 'IPv4' && !net.internal) {
        console.log(`  Network: http://${net.address}:${PORT}/  (phone via LAN)`);
      }
    }
  }
});

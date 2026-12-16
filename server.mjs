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
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { readFile, writeFile, rename, unlink, stat, mkdir } from 'node:fs/promises';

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
let tmpCounter = 0;

function persistState(changedKey, changedValue) {
  let task;
  if (USE_SUPABASE) {
    task = writeQueue.then(() => upsertToSupabase(changedKey, changedValue));
  } else {
    const snapshot = JSON.stringify(state);
    task = writeQueue.then(async () => {
      await mkdir(DATA_DIR, { recursive: true });
      const tmpFile = path.join(DATA_DIR, `state.json.${process.pid}.${++tmpCounter}.tmp`);
      try {
        await writeFile(tmpFile, snapshot, 'utf8');
        // Windows can transiently lock the destination file (AV/indexer); retry rename briefly.
        for (let attempt = 0; ; attempt++) {
          try {
            await rename(tmpFile, STATE_FILE);
            return;
          } catch (err) {
            if (attempt >= 5) throw err;
            await new Promise(resolve => setTimeout(resolve, 50 * (attempt + 1)));
          }
        }
      } catch (err) {
        await unlink(tmpFile).catch(() => {});
        throw err;
      }
    });
  }
  // Keep writeQueue moving even if an individual write fails, while returning
  // the real promise so callers can await durability and report 503 on error.
  writeQueue = task.catch(err => {
    console.error(`Failed to save state ("${changedKey}"):`, err.message);
  });
  return task;
}

// ---- Server-side authentication & authorization for /api/state ----
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const sessions = new Map(); // token -> { token, user_id, role, full_name, expires_at }

const ALLOWED_STATE_KEYS = new Set([
  'users', 'passengers', 'boats', 'boat_documents', 'terminals',
  'routes', 'trips', 'manifests', 'payments', 'bookings',
  'etickets', 'gps_logs', 'alerts', 'settings',
  'crew_applications', 'crew_members', 'crew_attendance',
  'remittances', 'notifications', 'inspections', 'payment_gateway',
  'weather_records', 'risk_scans', 'departure_approvals', 'audit_logs',
  'seeded'
]);

const WRITE_ROLES_BY_KEY = {
  seeded: ['administrator'],
  settings: ['administrator'],
  routes: ['administrator'],
  terminals: ['administrator'],
  boats: ['administrator', 'port_manager', 'boat_owner'],
  boat_documents: ['administrator', 'port_manager', 'boat_owner'],
  trips: ['administrator', 'port_manager', 'crew'],
  departure_approvals: ['administrator', 'port_manager'],
  risk_scans: ['administrator', 'port_manager'],
  weather_records: ['administrator', 'port_manager'],
  crew_members: ['administrator', 'boat_owner', 'boat_operator', 'crew'],
  crew_applications: ['administrator', 'boat_operator'],
  crew_attendance: ['administrator', 'boat_operator'],
  manifests: ['administrator', 'receptionist'],
  remittances: ['administrator', 'receptionist'],
  payments: ['administrator', 'receptionist', 'passenger'],
  etickets: ['administrator', 'receptionist', 'passenger'],
  bookings: ['administrator', 'receptionist', 'passenger'],
  passengers: ['administrator', 'receptionist', 'passenger'],
  gps_logs: ['administrator', 'crew'],
  inspections: ['administrator', 'crew', 'port_manager'],
  alerts: ['administrator', 'crew', 'passenger'],
  notifications: ['administrator', 'port_manager', 'receptionist', 'boat_owner', 'boat_operator', 'crew', 'passenger'],
  audit_logs: ['administrator', 'port_manager', 'receptionist', 'boat_owner', 'boat_operator', 'crew', 'passenger'],
  payment_gateway: ['administrator', 'receptionist', 'passenger']
};

function hashPasswordNode(password, saltHex = null) {
  const saltBuf = saltHex ? Buffer.from(saltHex, 'hex') : crypto.randomBytes(16);
  const hashBuf = crypto.pbkdf2Sync(String(password), saltBuf, 100000, 32, 'sha256');
  return { hash: hashBuf.toString('hex'), salt: saltBuf.toString('hex') };
}

function verifyPasswordNode(password, storedHash, storedSalt) {
  if (!storedHash || typeof storedHash !== 'string') return false;
  let computed;
  if (!storedSalt) {
    computed = crypto.createHash('sha256').update(String(password)).digest('hex');
  } else {
    computed = hashPasswordNode(password, storedSalt).hash;
  }
  const a = Buffer.from(computed, 'utf8');
  const b = Buffer.from(storedHash, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function redactUser(user) {
  if (!user || typeof user !== 'object') return user;
  const { password, password_hash, password_salt, ...safe } = user;
  return { ...safe, has_password: Boolean(password_hash) };
}

function parseCookies(req) {
  const out = {};
  const header = req.headers?.cookie || '';
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const k = part.slice(0, eq).trim();
    const v = part.slice(eq + 1).trim();
    if (k) {
      try { out[k] = decodeURIComponent(v); } catch { out[k] = v; }
    }
  }
  return out;
}

function buildSessionCookie(req, token, maxAgeSec) {
  const isHttps = req.headers?.['x-forwarded-proto'] === 'https' || req.socket?.encrypted;
  const parts = [
    `bt_session=${encodeURIComponent(token)}`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    `Max-Age=${maxAgeSec}`
  ];
  if (isHttps) parts.push('Secure');
  return parts.join('; ');
}

function createServerSession(user) {
  const now = Date.now();
  for (const [tok, s] of sessions) {
    if (Date.parse(s.expires_at) <= now) sessions.delete(tok);
  }
  const token = crypto.randomBytes(32).toString('hex');
  const session = {
    token,
    user_id: user.id,
    role: user.role,
    full_name: user.full_name,
    expires_at: new Date(now + SESSION_TTL_MS).toISOString()
  };
  sessions.set(token, session);
  return session;
}

function getRequestSession(req) {
  let token = null;
  const authHeader = req.headers?.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7).trim();
  }
  if (!token) {
    const cookies = parseCookies(req);
    if (cookies.bt_session) token = cookies.bt_session;
  }
  if (!token) return null;
  const session = sessions.get(token);
  if (!session) return null;
  if (Date.parse(session.expires_at) <= Date.now()) {
    sessions.delete(token);
    return null;
  }
  const users = parseStateArray('users');
  const user = users.find(u => u && u.id === session.user_id);
  if (!user || user.status !== 'Active') {
    sessions.delete(token);
    return null;
  }
  session.role = user.role;
  session.full_name = user.full_name;
  return session;
}

function buildSanitizedState() {
  const out = {};
  for (const [key, raw] of Object.entries(state)) {
    if (key === 'session') continue;
    if (key === 'users') {
      const users = parseStateArray('users').map(redactUser);
      out.users = JSON.stringify(users);
    } else {
      out[key] = raw;
    }
  }
  return out;
}

function mergeUsersWrite(session, rawIncoming) {
  let incoming;
  try {
    incoming = JSON.parse(rawIncoming);
  } catch {
    return { error: 'Invalid users payload', status: 400 };
  }
  if (!Array.isArray(incoming)) {
    return { error: 'Users payload must be an array', status: 400 };
  }
  const existing = parseStateArray('users');
  const existingById = new Map(existing.filter(u => u && u.id).map(u => [u.id, u]));

  if (session.role === 'administrator') {
    const merged = incoming.map(u => {
      if (!u || typeof u !== 'object') return u;
      const { has_password, ...clean } = u;
      const prev = existingById.get(clean.id);
      if (prev && !clean.password_hash) {
        clean.password_hash = prev.password_hash;
        clean.password_salt = prev.password_salt;
      }
      clean.password = null;
      return clean;
    });
    return { value: JSON.stringify(merged) };
  }

  // Non-admin callers may only update their own full_name/contact, or
  // (for boat_owner / boat_operator) the contact of crew assigned to their own boats.
  if (incoming.length !== existing.length) {
    return { error: 'Forbidden: only administrators may add or remove users.', status: 403 };
  }
  const allowedCrewUserIds = new Set();
  if (session.role === 'boat_owner' || session.role === 'boat_operator') {
    const myBoatIds = new Set(
      parseStateArray('boats')
        .filter(b => b && (session.role === 'boat_owner' ? b.owner_id === session.user_id : b.operator_id === session.user_id))
        .map(b => b.id)
    );
    for (const cm of parseStateArray('crew_members')) {
      if (cm && cm.user_id && myBoatIds.has(cm.boat_id)) allowedCrewUserIds.add(cm.user_id);
    }
  }

  const protectedFields = ['role', 'status', 'email', 'username', 'must_change_password', 'cluster'];
  const merged = [];
  for (const item of incoming) {
    if (!item || !item.id || !existingById.has(item.id)) {
      return { error: 'Forbidden: cannot add or replace users.', status: 403 };
    }
    const prev = existingById.get(item.id);
    for (const f of protectedFields) {
      if ((item[f] ?? null) !== (prev[f] ?? null)) {
        return { error: 'Forbidden: cannot modify protected user fields.', status: 403 };
      }
    }
    if (item.password_hash && item.password_hash !== prev.password_hash) {
      return { error: 'Forbidden: use /api/auth/change-password to change passwords.', status: 403 };
    }
    const nameChanged = (item.full_name ?? null) !== (prev.full_name ?? null);
    const contactChanged = (item.contact ?? null) !== (prev.contact ?? null);
    if (nameChanged && item.id !== session.user_id) {
      return { error: 'Forbidden: you can only change your own name.', status: 403 };
    }
    if (contactChanged && item.id !== session.user_id && !allowedCrewUserIds.has(item.id)) {
      return { error: 'Forbidden: you cannot edit another user\'s contact.', status: 403 };
    }
    merged.push({
      ...prev,
      ...(item.id === session.user_id && item.full_name !== undefined ? { full_name: item.full_name } : {}),
      ...((item.id === session.user_id || allowedCrewUserIds.has(item.id)) && item.contact !== undefined ? { contact: item.contact } : {})
    });
  }
  return { value: JSON.stringify(merged) };
}

function appendServerAudit(session, action, targetType, targetId, details = {}) {
  const logs = parseStateArray('audit_logs');
  logs.push({
    id: 'audit_' + crypto.randomBytes(4).toString('hex'),
    user_id: session?.user_id || 'unknown',
    user_role: session?.role || 'unknown',
    user_name: session?.full_name || 'Unknown',
    action,
    target_type: targetType,
    target_id: targetId,
    details,
    timestamp: new Date().toISOString(),
    ip: 'local'
  });
  if (logs.length > 10000) logs.splice(0, logs.length - 10000);
  state.audit_logs = JSON.stringify(logs);
  return persistState('audit_logs', state.audit_logs);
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

function sendJson(res, code, body, req = null, extraHeaders = {}) {
  const payload = JSON.stringify(body);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store',
    ...extraHeaders
  });
  res.end(req?.method === 'HEAD' ? undefined : payload);
}

function readBody(req, limit = 10 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let settled = false;
    const chunks = [];
    req.on('data', chunk => {
      if (settled) return;
      size += chunk.length;
      if (size > limit) {
        settled = true;
        const err = new Error('Body too large');
        err.code = 'PAYLOAD_TOO_LARGE';
        req.resume();
        reject(err);
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!settled) {
        settled = true;
        resolve(Buffer.concat(chunks).toString('utf8'));
      }
    });
    req.on('error', err => {
      if (!settled) {
        settled = true;
        reject(err);
      }
    });
  });
}

const BLOCKED_PREFIXES = ['/data', '/supabase', '/scripts', '/tests', '/node_modules', '/test-results', '/playwright-report', '/docs'];
const BLOCKED_FILES = new Set([
  '/server.mjs', '/render.yaml', '/package.json', '/package-lock.json',
  '/opencode.json', '/readme.md', '/constraints.md',
  '/playwright.config.js', '/playwright.config.mjs', '/playwright.config.cjs'
]);

function isBlockedNormalizedPath(relPosixLower) {
  if (!relPosixLower || relPosixLower === '/') return true;
  if (BLOCKED_FILES.has(relPosixLower)) return true;
  if (relPosixLower.split('/').some(seg => seg.startsWith('.'))) return true;
  return BLOCKED_PREFIXES.some(prefix => relPosixLower === prefix || relPosixLower.startsWith(prefix + '/'));
}

async function readJsonBody(req, res) {
  let raw;
  try {
    raw = await readBody(req);
  } catch (err) {
    if (err?.code === 'PAYLOAD_TOO_LARGE') {
      sendJson(res, 413, { error: 'Request body too large' }, req, { Connection: 'close' });
      return null;
    }
    sendJson(res, 400, { error: 'Failed to read request body' }, req);
    return null;
  }
  try {
    return JSON.parse(raw);
  } catch {
    sendJson(res, 400, { error: 'Invalid JSON body' }, req);
    return null;
  }
}

const server = http.createServer(async (req, res) => {
  try {
    let urlPath;
    try {
      urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
    } catch {
      return sendJson(res, 400, { error: 'Malformed URL' }, req);
    }
    if (urlPath.includes('\0')) {
      return sendJson(res, 400, { error: 'Invalid URL' }, req);
    }

    if (urlPath === '/api/health') {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        return sendJson(res, 405, { error: 'Method not allowed' }, req);
      }
      return sendJson(res, 200, {
        ok: true,
        storage: USE_SUPABASE ? 'supabase' : 'file',
        supabase_status: USE_SUPABASE ? supabaseStatus : null,
        keys: Object.keys(state).length
      }, req);
    }

    if (urlPath === '/api/public/schedules') {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        return sendJson(res, 405, { error: 'Method not allowed' }, req);
      }
      return sendJson(res, 200, buildPublicSchedules(), req);
    }

    if (urlPath === '/api/auth/login') {
      if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' }, req);
      const body = await readJsonBody(req, res);
      if (!body) return;
      const identifier = String(body.identifier || '').trim().toLowerCase();
      const password = String(body.password ?? '');
      const users = parseStateArray('users');
      const user = users.find(u =>
        u && (
          String(u.email || '').trim().toLowerCase() === identifier ||
          String(u.username || '').trim().toLowerCase() === identifier
        )
      );
      if (!user) return sendJson(res, 401, { error: 'Invalid email/username or password.' }, req);
      if (user.status === 'Suspended') {
        return sendJson(res, 403, { error: 'Account is suspended. Please contact administrator.' }, req);
      }
      if (user.status !== 'Active') {
        return sendJson(res, 403, { error: 'Account is not active.' }, req);
      }
      if (!verifyPasswordNode(password, user.password_hash, user.password_salt)) {
        return sendJson(res, 401, { error: 'Invalid email/username or password.' }, req);
      }
      const session = createServerSession(user);
      try {
        await appendServerAudit(session, 'LOGIN', 'user', user.id, { identifier });
      } catch {
        // Non-fatal: login still succeeds if audit persistence transiently fails.
      }
      return sendJson(res, 200, { session }, req, {
        'Set-Cookie': buildSessionCookie(req, session.token, Math.floor(SESSION_TTL_MS / 1000))
      });
    }

    if (urlPath === '/api/auth/register') {
      if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' }, req);
      const body = await readJsonBody(req, res);
      if (!body) return;
      const fullName = String(body.full_name || '').trim();
      const email = String(body.email || '').trim();
      const username = String(body.username || '').trim();
      const rawPassword = String(body.password ?? body.password_hash ?? '');
      if (!fullName || !email || !username || !rawPassword) {
        return sendJson(res, 400, { error: 'Full name, email, username, and password are required.' }, req);
      }
      const users = parseStateArray('users');
      const emailLower = email.toLowerCase();
      const usernameLower = username.toLowerCase();
      if (users.some(u => u && String(u.email || '').trim().toLowerCase() === emailLower)) {
        return sendJson(res, 409, { error: 'Email is already registered.' }, req);
      }
      if (users.some(u => u && String(u.username || '').trim().toLowerCase() === usernameLower)) {
        return sendJson(res, 409, { error: 'Username is already taken.' }, req);
      }
      const { hash, salt } = hashPasswordNode(rawPassword);
      const newUser = {
        id: 'usr_' + crypto.randomBytes(4).toString('hex'),
        full_name: fullName,
        email,
        username,
        password: null,
        password_hash: hash,
        password_salt: salt,
        role: 'passenger',
        status: 'Active',
        created_at: new Date().toISOString()
      };
      const weightKg = Number(body.weight_kg);
      const resolvedWeight = Number.isFinite(weightKg) && weightKg > 0 ? weightKg : 65;
      const passengers = parseStateArray('passengers');
      const passenger = {
        id: 'psg_' + crypto.randomBytes(4).toString('hex'),
        user_id: newUser.id,
        full_name: newUser.full_name,
        weight_kg: resolvedWeight,
        created_at: new Date().toISOString()
      };
      passenger.qr_code = JSON.stringify({
        passenger_id: passenger.id,
        full_name: passenger.full_name,
        weight_kg: passenger.weight_kg
      });
      const prevUsers = state.users;
      const prevPassengers = state.passengers;
      users.push(newUser);
      passengers.push(passenger);
      state.users = JSON.stringify(users);
      state.passengers = JSON.stringify(passengers);
      try {
        await persistState('users', state.users);
        await persistState('passengers', state.passengers);
      } catch {
        if (prevUsers === undefined) delete state.users; else state.users = prevUsers;
        if (prevPassengers === undefined) delete state.passengers; else state.passengers = prevPassengers;
        return sendJson(res, 503, { error: 'Failed to save new account.' }, req);
      }
      return sendJson(res, 201, { user: redactUser(newUser), passenger }, req);
    }

    if (urlPath === '/api/auth/logout') {
      if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' }, req);
      const current = getRequestSession(req);
      if (current) sessions.delete(current.token);
      return sendJson(res, 200, { ok: true }, req, {
        'Set-Cookie': buildSessionCookie(req, '', 0)
      });
    }

    if (urlPath === '/api/auth/impersonate') {
      if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' }, req);
      const current = getRequestSession(req);
      if (!current) return sendJson(res, 401, { error: 'Unauthorized: login required.' }, req);
      if (current.role !== 'administrator') {
        return sendJson(res, 403, { error: 'Forbidden: administrator only.' }, req);
      }
      const body = await readJsonBody(req, res);
      if (!body) return;
      const users = parseStateArray('users');
      const target = users.find(u => u && u.id === body.userId);
      if (!target) return sendJson(res, 404, { error: 'User not found.' }, req);
      if (target.status !== 'Active') {
        return sendJson(res, 400, { error: 'Cannot impersonate an inactive or suspended user.' }, req);
      }
      const nextSession = createServerSession(target);
      sessions.delete(current.token);
      try {
        await appendServerAudit(current, 'IMPERSONATE', 'user', target.id, { targetRole: target.role });
      } catch {}
      return sendJson(res, 200, { session: nextSession }, req, {
        'Set-Cookie': buildSessionCookie(req, nextSession.token, Math.floor(SESSION_TTL_MS / 1000))
      });
    }

    if (urlPath === '/api/auth/change-password') {
      if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' }, req);
      const current = getRequestSession(req);
      if (!current) return sendJson(res, 401, { error: 'Unauthorized: login required.' }, req);
      const body = await readJsonBody(req, res);
      if (!body) return;
      const currentPassword = String(body.currentPassword ?? '');
      const newPassword = String(body.newPassword ?? '');
      const users = parseStateArray('users');
      const idx = users.findIndex(u => u && u.id === current.user_id);
      if (idx === -1) return sendJson(res, 404, { error: 'User not found.' }, req);
      const user = users[idx];
      if (!user.password_hash) {
        return sendJson(res, 400, { error: 'This account has no password on file. Contact the administrator.' }, req);
      }
      if (!verifyPasswordNode(currentPassword, user.password_hash, user.password_salt)) {
        return sendJson(res, 400, { error: 'Current password is incorrect.' }, req);
      }
      if (!newPassword || newPassword.length < 8 || !/[a-zA-Z]/.test(newPassword) || !/[0-9]/.test(newPassword)) {
        return sendJson(res, 400, { error: 'New password must be at least 8 characters long and contain at least one letter and one number.' }, req);
      }
      const { hash, salt } = hashPasswordNode(newPassword);
      const prevUsers = state.users;
      users[idx] = { ...user, password: null, password_hash: hash, password_salt: salt, must_change_password: false };
      state.users = JSON.stringify(users);
      try {
        await persistState('users', state.users);
      } catch {
        if (prevUsers === undefined) delete state.users; else state.users = prevUsers;
        return sendJson(res, 503, { error: 'Failed to save new password.' }, req);
      }
      try {
        await appendServerAudit(current, 'CHANGE_PASSWORD', 'user', user.id);
      } catch {}
      return sendJson(res, 200, { user: redactUser(users[idx]) }, req);
    }

    if (urlPath === '/api/state') {
      const session = getRequestSession(req);
      if (!session) {
        return sendJson(res, 401, { error: 'Unauthorized: login required.' }, req);
      }
      if (req.method === 'GET' || req.method === 'HEAD') {
        return sendJson(res, 200, buildSanitizedState(), req);
      }
      if (req.method === 'PUT') {
        const parsed = await readJsonBody(req, res);
        if (!parsed) return;
        const { key, value } = parsed || {};
        if (typeof key !== 'string' || !ALLOWED_STATE_KEYS.has(key) || typeof value !== 'string') {
          return sendJson(res, 400, { error: 'Expected valid { key: string, value: string }' }, req);
        }
        let valueToStore = value;
        if (key === 'users') {
          const result = mergeUsersWrite(session, value);
          if (result.error) return sendJson(res, result.status, { error: result.error }, req);
          valueToStore = result.value;
        } else {
          const allowedRoles = WRITE_ROLES_BY_KEY[key];
          if (allowedRoles && !allowedRoles.includes(session.role)) {
            return sendJson(res, 403, { error: `Forbidden: ${session.role} cannot write ${key}.` }, req);
          }
        }
        const hadKey = Object.prototype.hasOwnProperty.call(state, key);
        const prevVal = state[key];
        state[key] = valueToStore;
        try {
          await persistState(key, valueToStore);
        } catch {
          if (hadKey) state[key] = prevVal;
          else delete state[key];
          return sendJson(res, 503, { error: 'Failed to persist state.' }, req);
        }
        return sendJson(res, 200, { ok: true }, req);
      }
      return sendJson(res, 405, { error: 'Method not allowed' }, req);
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return sendJson(res, 405, { error: 'Method not allowed' }, req);
    }

    const filePath = urlPath === '/' ? '/index.html' : urlPath;
    const abs = path.resolve(ROOT, '.' + filePath);
    if (!abs.startsWith(ROOT + path.sep)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end(req.method === 'HEAD' ? undefined : 'Not found');
    }

    // Resolve first, then block server source, sync store, dotfiles, and internal folders case-insensitively.
    const relPosixLower = '/' + path.relative(ROOT, abs).split(path.sep).join('/').toLowerCase();
    if (isBlockedNormalizedPath(relPosixLower)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end(req.method === 'HEAD' ? undefined : 'Not found');
    }

    let fileBuffer;
    try {
      const info = await stat(abs);
      if (!info.isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end(req.method === 'HEAD' ? undefined : 'Not found');
      }
      fileBuffer = await readFile(abs);
    } catch {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end(req.method === 'HEAD' ? undefined : 'Not found');
    }

    res.writeHead(200, {
      'Content-Type': MIME[path.extname(abs).toLowerCase()] || 'application/octet-stream',
      'Content-Length': fileBuffer.length,
      'Cache-Control': 'no-store'
    });
    res.end(req.method === 'HEAD' ? undefined : fileBuffer);
  } catch {
    if (!res.headersSent) {
      sendJson(res, 500, { error: 'Server error' }, req);
    }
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

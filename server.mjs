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
const INTERNAL_STATE_KEYS = new Set(['_sessions', '_server_secret', 'session']);
const sessions = new Map(); // token -> { token, user_id, role, full_name, expires_at }

// Persisted signing secret for QR signatures (uses env var if set, otherwise persisted in state).
let SERVER_SIGNING_SECRET = (process.env.SESSION_SECRET || process.env.QR_SIGNING_SECRET || '').trim();
if (!SERVER_SIGNING_SECRET) {
  if (typeof state._server_secret === 'string' && state._server_secret.length >= 32) {
    SERVER_SIGNING_SECRET = state._server_secret;
  } else {
    SERVER_SIGNING_SECRET = crypto.randomBytes(32).toString('hex');
    state._server_secret = SERVER_SIGNING_SECRET;
    persistState('_server_secret', SERVER_SIGNING_SECRET).catch(() => {});
  }
}

// Hydrate persisted sessions on startup so Render restarts do not log everyone out.
(function loadPersistedSessions() {
  try {
    const raw = state._sessions;
    if (!raw) return;
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return;
    const now = Date.now();
    for (const s of list) {
      if (s && typeof s.token === 'string' && s.user_id && Date.parse(s.expires_at) > now) {
        sessions.set(s.token, s);
      }
    }
  } catch {
    // Ignore malformed persisted session payload.
  }
})();

function persistSessions() {
  const now = Date.now();
  const active = [];
  for (const [tok, s] of sessions) {
    if (Date.parse(s.expires_at) <= now) {
      sessions.delete(tok);
    } else {
      active.push(s);
    }
  }
  state._sessions = JSON.stringify(active);
  return persistState('_sessions', state._sessions);
}

// Sliding-window login rate limiter (10 failed attempts per 15 minutes per IP + identifier).
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_FAILURES = 10;
const loginFailures = new Map(); // key -> number[] timestamps

function getClientIp(req) {
  const fwd = String(req.headers?.['x-forwarded-for'] || '').split(',')[0].trim();
  return fwd || req.socket?.remoteAddress || 'unknown';
}

function checkLoginRateLimit(req, identifier) {
  const key = `${getClientIp(req)}|${identifier}`;
  const now = Date.now();
  const recent = (loginFailures.get(key) || []).filter(ts => now - ts < LOGIN_WINDOW_MS);
  if (recent.length > 0) loginFailures.set(key, recent);
  else loginFailures.delete(key);
  if (recent.length >= LOGIN_MAX_FAILURES) {
    const retryAfterSec = Math.max(1, Math.ceil((LOGIN_WINDOW_MS - (now - recent[0])) / 1000));
    return { blocked: true, retryAfterSec };
  }
  return { blocked: false, key };
}

function recordLoginFailure(key) {
  const now = Date.now();
  const recent = (loginFailures.get(key) || []).filter(ts => now - ts < LOGIN_WINDOW_MS);
  recent.push(now);
  loginFailures.set(key, recent);
  if (loginFailures.size > 5000) {
    for (const [k, list] of loginFailures) {
      if (!list.some(ts => now - ts < LOGIN_WINDOW_MS)) loginFailures.delete(k);
    }
  }
}

function clearLoginFailures(key) {
  loginFailures.delete(key);
}

const ALLOWED_STATE_KEYS = new Set([
  'users', 'passengers', 'boats', 'boat_documents', 'terminals',
  'routes', 'trips', 'manifests', 'payments', 'bookings',
  'etickets', 'gps_logs', 'alerts', 'settings',
  'crew_applications', 'crew_members', 'crew_attendance',
  'remittances', 'notifications', 'inspections', 'payment_gateway',
  'weather_records', 'risk_scans', 'departure_approvals', 'audit_logs',
  'password_reset_requests', 'seeded'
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
  etickets: ['administrator', 'receptionist'],
  bookings: ['administrator', 'receptionist', 'passenger'],
  passengers: ['administrator', 'receptionist', 'passenger'],
  gps_logs: ['administrator', 'crew'],
  inspections: ['administrator', 'crew', 'port_manager'],
  alerts: ['administrator', 'port_manager', 'crew', 'passenger'],
  notifications: ['administrator', 'port_manager', 'receptionist', 'boat_owner', 'boat_operator', 'crew', 'passenger'],
  audit_logs: ['administrator', 'port_manager', 'receptionist', 'boat_owner', 'boat_operator', 'crew', 'passenger'],
  password_reset_requests: ['administrator'],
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
  persistSessions().catch(() => {});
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

function computeQrSignature(passengerId, fullName, weightKg) {
  const msg = `${String(passengerId || '')}|${String(fullName || '')}|${Number(weightKg) || 65}`;
  return crypto.createHmac('sha256', SERVER_SIGNING_SECRET).update(msg).digest('hex').slice(0, 24);
}

function buildSignedQrPayload(passenger) {
  const weight = Number(passenger?.weight_kg);
  const resolvedWeight = Number.isFinite(weight) && weight > 0 ? weight : 65;
  return JSON.stringify({
    passenger_id: passenger.id,
    full_name: passenger.full_name || '',
    weight_kg: resolvedWeight,
    sig: computeQrSignature(passenger.id, passenger.full_name || '', resolvedWeight)
  });
}

function attachSignedQr(passenger) {
  if (!passenger || typeof passenger !== 'object' || !passenger.id) return passenger;
  return { ...passenger, qr_code: buildSignedQrPayload(passenger) };
}

function verifyPassengerQrPayload(rawPayload) {
  let data;
  try {
    data = typeof rawPayload === 'string' ? JSON.parse(rawPayload) : rawPayload;
  } catch {
    return { valid: false, error: 'QR payload is not valid JSON.' };
  }
  if (!data || typeof data.passenger_id !== 'string' || !data.passenger_id) {
    return { valid: false, error: 'QR payload is missing passenger_id.' };
  }
  const passengers = parseStateArray('passengers');
  const passenger = passengers.find(p => p && p.id === data.passenger_id);
  if (!passenger) {
    return { valid: false, error: 'Passenger ID not found in database.' };
  }
  if (typeof data.sig !== 'string' || !data.sig) {
    return { valid: false, error: 'QR code is missing a valid security signature.' };
  }
  const expectedSig = computeQrSignature(
    passenger.id,
    passenger.full_name || '',
    Number.isFinite(Number(passenger.weight_kg)) && Number(passenger.weight_kg) > 0 ? Number(passenger.weight_kg) : 65
  );
  const a = Buffer.from(data.sig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { valid: false, error: 'QR code signature is invalid or tampered.' };
  }
  return { valid: true, passenger_id: passenger.id, passenger: attachSignedQr(passenger) };
}

function getPassengerIdForUser(userId) {
  const psg = parseStateArray('passengers').find(p => p && p.user_id === userId);
  return psg ? psg.id : null;
}

function buildSanitizedState(session = null) {
  const out = {};
  const isPassenger = session?.role === 'passenger';
  const myPassengerId = isPassenger ? getPassengerIdForUser(session.user_id) : null;
  const myBookingIds = isPassenger
    ? new Set(
        parseStateArray('bookings')
          .filter(b => b && ((myPassengerId && b.passenger_id === myPassengerId) || b.user_id === session.user_id))
          .map(b => b.id)
      )
    : null;

  for (const [key, raw] of Object.entries(state)) {
    if (INTERNAL_STATE_KEYS.has(key)) continue;

    if (key === 'password_reset_requests' && session?.role !== 'administrator') {
      out.password_reset_requests = '[]';
      continue;
    }

    if (key === 'users') {
      const users = parseStateArray('users').map(redactUser);
      out.users = JSON.stringify(isPassenger ? users.filter(u => u && u.id === session.user_id) : users);
      continue;
    }

    if (key === 'passengers') {
      const passengers = parseStateArray('passengers').map(attachSignedQr);
      out.passengers = JSON.stringify(
        isPassenger ? passengers.filter(p => p && p.user_id === session.user_id) : passengers
      );
      continue;
    }

    if (isPassenger) {
      if (key === 'remittances' || key === 'boat_documents' || key === 'crew_applications' || key === 'crew_attendance') {
        out[key] = '[]';
        continue;
      }
      if (key === 'bookings') {
        const scoped = parseStateArray('bookings')
          .filter(b => b && (myBookingIds.has(b.id) || b.status === 'Approved' || b.status === 'Paid'))
          .map(b => {
            if (myBookingIds.has(b.id)) return b;
            // Anonymized seat/cargo capacity stub (zero PII) so book-trip.html computes remaining seats.
            return {
              id: b.id,
              trip_id: b.trip_id,
              status: b.status,
              booking_type: b.booking_type,
              passenger_count: b.passenger_count,
              cargo_weight_kg: b.cargo_weight_kg,
              _redacted: true
            };
          });
        out.bookings = JSON.stringify(scoped);
        continue;
      }
      if (key === 'manifests') {
        const scoped = parseStateArray('manifests').map(m => {
          if (!m) return m;
          const isMine = (myPassengerId && m.passenger_id === myPassengerId) || (m.booking_id && myBookingIds.has(m.booking_id));
          if (isMine) return m;
          return {
            id: m.id,
            trip_id: m.trip_id,
            booking_id: m.booking_id || null,
            _redacted: true
          };
        });
        out.manifests = JSON.stringify(scoped);
        continue;
      }
      if (key === 'payments') {
        const scoped = parseStateArray('payments').filter(p => p && myBookingIds.has(p.booking_id));
        out.payments = JSON.stringify(scoped);
        continue;
      }
      if (key === 'etickets') {
        const scoped = parseStateArray('etickets').filter(e => e && myBookingIds.has(e.booking_id));
        out.etickets = JSON.stringify(scoped);
        continue;
      }
      if (key === 'alerts') {
        const scoped = parseStateArray('alerts').filter(
          a => a && (a.user_id === session.user_id || (myPassengerId && a.passenger_id === myPassengerId))
        );
        out.alerts = JSON.stringify(scoped);
        continue;
      }
      if (key === 'notifications') {
        const scoped = parseStateArray('notifications').filter(
          n => n && (!n.user_id || n.user_id === session.user_id)
        );
        out.notifications = JSON.stringify(scoped);
        continue;
      }
      if (key === 'audit_logs') {
        const scoped = parseStateArray('audit_logs').filter(l => l && l.user_id === session.user_id);
        out.audit_logs = JSON.stringify(scoped);
        continue;
      }
    }

    out[key] = raw;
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
  // Supports both scoped subsets (e.g. passenger receiving only their own user) and full lists.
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
  const updatesById = new Map();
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
      return { error: "Forbidden: you cannot edit another user's contact.", status: 403 };
    }
    updatesById.set(item.id, {
      ...prev,
      ...(item.id === session.user_id && item.full_name !== undefined ? { full_name: item.full_name } : {}),
      ...((item.id === session.user_id || allowedCrewUserIds.has(item.id)) && item.contact !== undefined ? { contact: item.contact } : {})
    });
  }
  const merged = existing.map(prev => (prev && updatesById.has(prev.id) ? updatesById.get(prev.id) : prev));
  return { value: JSON.stringify(merged) };
}

function mergeAuditLogsWrite(session, rawIncoming) {
  let incoming;
  try {
    incoming = JSON.parse(rawIncoming);
  } catch {
    return { error: 'Invalid audit_logs payload', status: 400 };
  }
  if (!Array.isArray(incoming)) {
    return { error: 'audit_logs payload must be an array', status: 400 };
  }
  if (session.role === 'administrator') {
    return { value: JSON.stringify(incoming.slice(-10000)) };
  }
  // Non-admins are append-only: existing logs cannot be modified or deleted.
  const existing = parseStateArray('audit_logs');
  const existingIds = new Set(existing.filter(l => l && l.id).map(l => l.id));
  const merged = [...existing];
  for (const entry of incoming) {
    if (!entry || typeof entry !== 'object' || !entry.id || existingIds.has(entry.id)) continue;
    existingIds.add(entry.id);
    merged.push({
      ...entry,
      user_id: session.user_id,
      user_role: session.role,
      user_name: session.full_name
    });
  }
  if (merged.length > 10000) merged.splice(0, merged.length - 10000);
  return { value: JSON.stringify(merged) };
}

function mergePassengerScopedWrite(session, key, rawIncoming) {
  let incoming;
  try {
    incoming = JSON.parse(rawIncoming);
  } catch {
    return { error: `Invalid ${key} payload`, status: 400 };
  }
  if (!Array.isArray(incoming)) {
    return { error: `${key} payload must be an array`, status: 400 };
  }
  const existing = parseStateArray(key);
  const existingById = new Map(existing.filter(x => x && x.id).map(x => [x.id, x]));
  const myPassengerId = getPassengerIdForUser(session.user_id);

  if (key === 'passengers') {
    const updates = new Map();
    for (const item of incoming) {
      if (!item || !item.id || item._redacted) continue;
      const prev = existingById.get(item.id);
      if (!prev) {
        if (item.user_id !== session.user_id) {
          return { error: 'Forbidden: cannot create passenger profile for another user.', status: 403 };
        }
        updates.set(item.id, attachSignedQr(item));
      } else {
        if (prev.user_id !== session.user_id) continue;
        updates.set(item.id, attachSignedQr({
          ...prev,
          full_name: item.full_name ?? prev.full_name,
          weight_kg: item.weight_kg ?? prev.weight_kg,
          contact: item.contact ?? prev.contact
        }));
      }
    }
    const merged = existing.map(p => (p && updates.has(p.id) ? updates.get(p.id) : p));
    for (const [id, rec] of updates) {
      if (!existingById.has(id)) merged.push(rec);
    }
    return { value: JSON.stringify(merged) };
  }

  if (key === 'bookings') {
    const tripsById = new Map(parseStateArray('trips').filter(t => t && t.id).map(t => [t.id, t]));
    const manifestedBookingIds = new Set(
      parseStateArray('manifests').map(m => m && m.booking_id).filter(Boolean)
    );
    const parsePht = (val) => {
      const raw = String(val ?? '').trim();
      if (!raw) return NaN;
      return Date.parse(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(raw) ? raw + '+08:00' : raw);
    };

    const updates = new Map();
    for (const item of incoming) {
      if (!item || !item.id || item._redacted) continue;
      const prev = existingById.get(item.id);
      if (!prev) {
        if (myPassengerId && item.passenger_id !== myPassengerId) {
          return { error: 'Forbidden: cannot create booking for another passenger.', status: 403 };
        }
        const initialStatus = item.status || 'Reviewing';
        if (initialStatus !== 'Reviewing' && initialStatus !== 'Pending') {
          return { error: 'Forbidden: new passenger bookings must start in Reviewing status.', status: 403 };
        }
        updates.set(item.id, { ...item, status: initialStatus });
      } else {
        const ownsPrev = (myPassengerId && prev.passenger_id === myPassengerId) || prev.user_id === session.user_id;
        if (!ownsPrev) continue;
        if (item.passenger_id && item.passenger_id !== prev.passenger_id) {
          return { error: 'Forbidden: cannot reassign booking ownership.', status: 403 };
        }
        if (item.status !== prev.status) {
          const canCancelFrom = ['Reviewing', 'Pending', 'Approved', 'Paid'].includes(prev.status);
          if (item.status !== 'Cancelled' || !canCancelFrom) {
            return { error: `Forbidden: invalid booking status transition (${prev.status} -> ${item.status}).`, status: 403 };
          }
          if (manifestedBookingIds.has(prev.id)) {
            return { error: 'Forbidden: cannot cancel a booking that has already been boarded on the manifest.', status: 403 };
          }
          const trip = tripsById.get(prev.trip_id);
          if (trip && ['Departed', 'Arrived'].includes(trip.trip_status)) {
            return { error: `Forbidden: cannot cancel a booking on a ${trip.trip_status} trip.`, status: 403 };
          }
          if (prev.status === 'Paid' && trip?.departure_time) {
            const depMs = parsePht(trip.departure_time);
            if (Number.isFinite(depMs) && depMs <= Date.now()) {
              return { error: 'Forbidden: paid bookings can only be cancelled before departure.', status: 403 };
            }
          }
        }
        updates.set(item.id, {
          ...prev,
          ...item,
          passenger_id: prev.passenger_id,
          amount_due: prev.amount_due
        });
      }
    }
    const merged = existing.map(b => (b && updates.has(b.id) ? updates.get(b.id) : b));
    for (const [id, rec] of updates) {
      if (!existingById.has(id)) merged.push(rec);
    }
    return { value: JSON.stringify(merged) };
  }

  if (key === 'payments') {
    const myBookingsById = new Map(
      parseStateArray('bookings')
        .filter(b => b && ((myPassengerId && b.passenger_id === myPassengerId) || b.user_id === session.user_id))
        .map(b => [b.id, b])
    );
    const updates = new Map();
    for (const item of incoming) {
      if (!item || !item.id || item._redacted) continue;
      const booking = myBookingsById.get(item.booking_id);
      if (!booking) {
        if (existingById.has(item.id)) continue;
        return { error: "Forbidden: cannot write payments for another passenger's booking.", status: 403 };
      }
      const prev = existingById.get(item.id);
      if (!prev) {
        if (item.status !== 'Pending') {
          return { error: 'Forbidden: passenger GCash payment submissions must start in Pending status for Receptionist verification.', status: 403 };
        }
        if (booking.status !== 'Approved') {
          return { error: 'Forbidden: booking must be Approved before submitting GCash payment proof.', status: 403 };
        }
        if (item.receipt_data_url) {
          if (typeof item.receipt_data_url !== 'string' || !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(item.receipt_data_url) || item.receipt_data_url.length > 2 * 1024 * 1024) {
            return { error: 'Invalid payment receipt image format or size (JPG, PNG, WebP under 2MB required).', status: 400 };
          }
        }
        updates.set(item.id, {
          ...item,
          status: 'Pending',
          amount: booking.amount_due,
          verified_by: null,
          verified_at: null,
          remittance_id: null
        });
      } else {
        // Passengers may only transition an existing payment to Refunded when cancelling their booking.
        if (item.status !== prev.status) {
          const validPassengerRefund = item.status === 'Refunded' && (prev.status === 'Paid' || prev.status === 'Pending');
          if (!validPassengerRefund) {
            return { error: `Forbidden: passenger cannot change payment status (${prev.status} -> ${item.status}).`, status: 403 };
          }
        }
        updates.set(item.id, {
          ...prev,
          status: item.status === 'Refunded' ? 'Refunded' : prev.status
        });
      }
    }
    const merged = existing.map(r => (r && updates.has(r.id) ? updates.get(r.id) : r));
    for (const [id, rec] of updates) {
      if (!existingById.has(id)) merged.push(rec);
    }
    return { value: JSON.stringify(merged) };
  }

  if (key === 'alerts' || key === 'notifications') {
    const updates = new Map();
    for (const item of incoming) {
      if (!item || !item.id || item._redacted) continue;
      const prev = existingById.get(item.id);
      if (prev) {
        const ownsPrev = prev.user_id === session.user_id || (myPassengerId && prev.passenger_id === myPassengerId);
        if (!ownsPrev) continue;
      }
      if (key === 'alerts') {
        updates.set(item.id, { ...item, user_id: session.user_id });
      } else {
        updates.set(item.id, item);
      }
    }
    const merged = existing.map(r => (r && updates.has(r.id) ? updates.get(r.id) : r));
    for (const [id, rec] of updates) {
      if (!existingById.has(id)) merged.push(rec);
    }
    return { value: JSON.stringify(merged) };
  }

  return { value: rawIncoming };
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

function securityHeaders(req = null) {
  const headers = {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'microphone=(), payment=()'
  };
  const isHttps = req?.headers?.['x-forwarded-proto'] === 'https' || req?.socket?.encrypted;
  if (isHttps) {
    headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  }
  return headers;
}

function sendJson(res, code, body, req = null, extraHeaders = {}) {
  const payload = JSON.stringify(body);
  res.writeHead(code, {
    ...securityHeaders(req),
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
      const rateLimit = checkLoginRateLimit(req, identifier);
      if (rateLimit.blocked) {
        return sendJson(
          res,
          429,
          { error: 'Too many failed login attempts. Please wait before trying again.' },
          req,
          { 'Retry-After': String(rateLimit.retryAfterSec) }
        );
      }
      const users = parseStateArray('users');
      const user = users.find(u =>
        u && (
          String(u.email || '').trim().toLowerCase() === identifier ||
          String(u.username || '').trim().toLowerCase() === identifier
        )
      );
      if (!user) {
        recordLoginFailure(rateLimit.key);
        return sendJson(res, 401, { error: 'Invalid email/username or password.' }, req);
      }
      if (user.status === 'Suspended') {
        return sendJson(res, 403, { error: 'Account is suspended. Please contact administrator.' }, req);
      }
      if (user.status !== 'Active') {
        return sendJson(res, 403, { error: 'Account is not active.' }, req);
      }
      if (!verifyPasswordNode(password, user.password_hash, user.password_salt)) {
        recordLoginFailure(rateLimit.key);
        return sendJson(res, 401, { error: 'Invalid email/username or password.' }, req);
      }
      clearLoginFailures(rateLimit.key);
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
      if (fullName.length > 120 || email.length > 254 || username.length > 60) {
        return sendJson(res, 400, { error: 'One or more registration fields exceed maximum length.' }, req);
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return sendJson(res, 400, { error: 'Please enter a valid email address.' }, req);
      }
      if (rawPassword.length < 8 || !/[a-zA-Z]/.test(rawPassword) || !/[0-9]/.test(rawPassword)) {
        return sendJson(res, 400, { error: 'Password must be at least 8 characters long and contain at least one letter and one number.' }, req);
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
      passenger.qr_code = buildSignedQrPayload(passenger);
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
      if (current) {
        sessions.delete(current.token);
        persistSessions().catch(() => {});
      }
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
      sessions.delete(current.token);
      const nextSession = createServerSession(target);
      try {
        await appendServerAudit(current, 'IMPERSONATE', 'user', target.id, { targetRole: target.role });
      } catch {}
      return sendJson(res, 200, { session: nextSession }, req, {
        'Set-Cookie': buildSessionCookie(req, nextSession.token, Math.floor(SESSION_TTL_MS / 1000))
      });
    }

    if (urlPath === '/api/auth/forgot-password') {
      if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' }, req);
      const body = await readJsonBody(req, res);
      if (!body) return;
      const identifier = String(body.identifier || '').trim().toLowerCase();
      const note = String(body.note || '').trim().slice(0, 240);
      if (!identifier || identifier.length > 254) {
        return sendJson(res, 400, { error: 'Please enter your registered email or username.' }, req);
      }
      const rateLimit = checkLoginRateLimit(req, `reset|${identifier}`);
      if (rateLimit.blocked) {
        return sendJson(
          res,
          429,
          { error: 'Too many reset requests. Please wait a few minutes before trying again.' },
          req,
          { 'Retry-After': String(rateLimit.retryAfterSec) }
        );
      }
      recordLoginFailure(rateLimit.key);

      const safeMsg = 'If an active account matches that email or username, a password reset request has been sent to the Port Administrator.';
      const users = parseStateArray('users');
      const user = users.find(u =>
        u && u.status === 'Active' && (
          String(u.email || '').trim().toLowerCase() === identifier ||
          String(u.username || '').trim().toLowerCase() === identifier
        )
      );
      if (!user) {
        return sendJson(res, 200, { ok: true, message: safeMsg }, req);
      }
      const requests = parseStateArray('password_reset_requests');
      const existingPending = requests.find(r => r && r.user_id === user.id && r.status === 'Pending');
      if (existingPending) {
        if (note) existingPending.note = note;
        existingPending.requested_at = new Date().toISOString();
      } else {
        requests.push({
          id: 'pwr_' + crypto.randomBytes(4).toString('hex'),
          user_id: user.id,
          full_name: user.full_name,
          username: user.username,
          email: user.email,
          role: user.role,
          note: note || null,
          status: 'Pending',
          requested_at: new Date().toISOString()
        });
      }
      state.password_reset_requests = JSON.stringify(requests);
      try {
        await persistState('password_reset_requests', state.password_reset_requests);
        await appendServerAudit(
          { user_id: user.id, role: user.role, full_name: user.full_name },
          'PASSWORD_RESET_REQUEST',
          'user',
          user.id,
          { identifier, note: note || undefined }
        );
      } catch {}
      return sendJson(res, 200, { ok: true, message: safeMsg }, req);
    }

    if (urlPath === '/api/auth/admin-reset-password') {
      if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' }, req);
      const current = getRequestSession(req);
      if (!current) return sendJson(res, 401, { error: 'Unauthorized: login required.' }, req);
      if (current.role !== 'administrator') {
        return sendJson(res, 403, { error: 'Forbidden: administrator only.' }, req);
      }
      const body = await readJsonBody(req, res);
      if (!body) return;
      const userId = String(body.userId || '').trim();
      const requestId = body.requestId ? String(body.requestId).trim() : null;
      const users = parseStateArray('users');
      const idx = users.findIndex(u => u && u.id === userId);
      if (idx === -1) return sendJson(res, 404, { error: 'User not found.' }, req);
      if (users[idx].status !== 'Active') {
        return sendJson(res, 400, { error: 'Cannot issue a temporary password for a suspended or inactive account. Activate the account first.' }, req);
      }

      const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
      const digits = '23456789';
      const alphabet = letters + digits;
      const pick = (pool) => pool[crypto.randomInt(pool.length)];
      const part1 = pick(letters) + pick(digits) + pick(alphabet) + pick(alphabet);
      const part2 = pick(digits) + pick(letters) + pick(alphabet) + pick(alphabet);
      const tempPassword = `BT-${part1}-${part2}`;

      const { hash, salt } = hashPasswordNode(tempPassword);
      const prevUsers = state.users;
      const prevReqs = state.password_reset_requests;
      users[idx] = {
        ...users[idx],
        password: null,
        password_hash: hash,
        password_salt: salt,
        must_change_password: true
      };
      state.users = JSON.stringify(users);

      const requests = parseStateArray('password_reset_requests');
      const nowIso = new Date().toISOString();
      let reqChanged = false;
      for (const r of requests) {
        if (!r || r.status !== 'Pending') continue;
        if (r.user_id === userId || (requestId && r.id === requestId)) {
          r.status = 'Completed';
          r.resolved_by = current.user_id;
          r.resolved_at = nowIso;
          reqChanged = true;
        }
      }
      if (reqChanged) state.password_reset_requests = JSON.stringify(requests);

      try {
        await persistState('users', state.users);
        if (reqChanged) await persistState('password_reset_requests', state.password_reset_requests);
      } catch {
        if (prevUsers === undefined) delete state.users; else state.users = prevUsers;
        if (prevReqs === undefined) delete state.password_reset_requests; else state.password_reset_requests = prevReqs;
        return sendJson(res, 503, { error: 'Failed to save temporary password.' }, req);
      }
      try {
        await appendServerAudit(current, 'PASSWORD_RESET_ISSUED', 'user', userId, {
          target_username: users[idx].username,
          request_id: requestId || undefined
        });
      } catch {}
      return sendJson(res, 200, {
        ok: true,
        temporary_password: tempPassword,
        user: redactUser(users[idx])
      }, req);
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

    if (urlPath === '/api/qr/verify') {
      if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' }, req);
      const session = getRequestSession(req);
      if (!session) return sendJson(res, 401, { error: 'Unauthorized: login required.' }, req);
      if (!['administrator', 'receptionist', 'crew'].includes(session.role)) {
        return sendJson(res, 403, { error: 'Forbidden: staff role required to verify QR codes.' }, req);
      }
      const body = await readJsonBody(req, res);
      if (!body) return;
      const result = verifyPassengerQrPayload(body.payload);
      if (!result.valid) {
        return sendJson(res, 400, { valid: false, error: result.error }, req);
      }
      return sendJson(res, 200, { valid: true, passenger_id: result.passenger_id, passenger: result.passenger }, req);
    }

    if (urlPath === '/api/state') {
      const session = getRequestSession(req);
      if (!session) {
        return sendJson(res, 401, { error: 'Unauthorized: login required.' }, req);
      }
      if (req.method === 'GET' || req.method === 'HEAD') {
        return sendJson(res, 200, buildSanitizedState(session), req);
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
        } else if (key === 'audit_logs') {
          const result = mergeAuditLogsWrite(session, value);
          if (result.error) return sendJson(res, result.status, { error: result.error }, req);
          valueToStore = result.value;
        } else {
          const allowedRoles = WRITE_ROLES_BY_KEY[key];
          if (allowedRoles && !allowedRoles.includes(session.role)) {
            return sendJson(res, 403, { error: `Forbidden: ${session.role} cannot write ${key}.` }, req);
          }
          if (session.role === 'passenger' && ['passengers', 'bookings', 'payments', 'etickets', 'alerts', 'notifications'].includes(key)) {
            const result = mergePassengerScopedWrite(session, key, value);
            if (result.error) return sendJson(res, result.status, { error: result.error }, req);
            valueToStore = result.value;
          } else if (key === 'passengers') {
            try {
              const arr = JSON.parse(value);
              if (Array.isArray(arr)) valueToStore = JSON.stringify(arr.map(attachSignedQr));
            } catch {}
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
        const scoped = buildSanitizedState(session);
        return sendJson(res, 200, { ok: true, synced_value: scoped[key] ?? valueToStore }, req);
      }
      return sendJson(res, 405, { error: 'Method not allowed' }, req);
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return sendJson(res, 405, { error: 'Method not allowed' }, req);
    }

    const filePath = urlPath === '/'
      ? '/index.html'
      : (urlPath === '/favicon.ico' ? '/assets/favicon-32.png' : urlPath);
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
      ...securityHeaders(req),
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

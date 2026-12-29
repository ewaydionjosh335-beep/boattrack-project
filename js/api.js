/**
 * BoatTrack Data Access Layer (API simulation using localStorage)
 * FUTURE: Replace internal implementations with fetch() calls to Node/Express/Prisma backend.
 */

// localStorage is per-origin: http://localhost:5500 and http://127.0.0.1:5500 keep
// separate copies of the demo data, so a password/account saved in one looks "lost"
// when the other is opened. Canonicalise to 127.0.0.1 so every tab shares one store.
if (typeof location !== 'undefined' && location.hostname === 'localhost') {
  location.replace(location.href.replace('//localhost', '//127.0.0.1'));
}

const STORAGE_KEYS = [
  'users', 'passengers', 'boats', 'boat_documents', 'terminals',
  'routes', 'trips', 'manifests', 'payments', 'bookings',
  'etickets', 'gps_logs', 'alerts', 'settings', 'session',
  'crew_applications', 'crew_members', 'crew_attendance',
  'remittances', 'notifications', 'inspections', 'payment_gateway',
  'weather_records', 'risk_scans', 'departure_approvals', 'audit_logs',
  'password_reset_requests'
];

const NAIVE_ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/;

function parsePhtMs(value) {
  if (value instanceof Date) return value.getTime();
  const raw = String(value ?? '').trim();
  if (!raw) return NaN;
  return Date.parse(NAIVE_ISO_RE.test(raw) ? raw + '+08:00' : raw);
}

function uiLocalDateStr(d = new Date()) {
  const ms = parsePhtMs(d);
  if (!Number.isFinite(ms)) return '';
  const pht = new Date(ms + 8 * 60 * 60 * 1000);
  return `${pht.getUTCFullYear()}-${String(pht.getUTCMonth() + 1).padStart(2, '0')}-${String(pht.getUTCDate()).padStart(2, '0')}`;
}

function hasHttpOrigin() {
  return typeof location !== 'undefined' && /^https?:/.test(location.protocol);
}

function getValidLocalSession() {
  try {
    const s = JSON.parse(localStorage.getItem('session') || 'null');
    if (!s || !s.user_id) return null;
    if (s.expires_at && Date.parse(s.expires_at) <= Date.now()) return null;
    return s;
  } catch {
    return null;
  }
}

function syncHeaders(extra = {}) {
  // Authentication is carried exclusively by the HttpOnly bt_session cookie
  // via credentials: 'same-origin'; never place session tokens in JS/headers.
  return { ...extra };
}

export function ensureCSRFToken() {
  return "prototype-csrf-disabled";
}

// Web Crypto's SubtleCrypto only exists in secure contexts (HTTPS or
// localhost). Phones open the demo over plain HTTP on the LAN, where
// crypto.subtle is undefined and login/registration would crash. These pure-JS
// fallbacks produce identical SHA-256 / PBKDF2-HMAC-SHA256 values, so accounts
// created on one device verify on every device regardless of origin.
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
]);

function bytesToHex(bytes) {
  return Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
}

function sha256Bytes(bytes) {
  const len = bytes.length;
  const paddedLen = Math.ceil((len + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[len] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(len / 0x20000000));
  view.setUint32(paddedLen - 4, (len << 3) >>> 0);

  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
  const w = new Uint32Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));

  for (let off = 0; off < paddedLen; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0;
      d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  [h0, h1, h2, h3, h4, h5, h6, h7].forEach((v, i) => outView.setUint32(i * 4, v));
  return out;
}

function hmacSha256(keyBytes, msgBytes) {
  const blockSize = 64;
  const key = keyBytes.length > blockSize ? sha256Bytes(keyBytes) : keyBytes;
  const paddedKey = new Uint8Array(blockSize);
  paddedKey.set(key);
  const inner = new Uint8Array(blockSize + msgBytes.length);
  for (let i = 0; i < blockSize; i++) inner[i] = paddedKey[i] ^ 0x36;
  inner.set(msgBytes, blockSize);
  const outer = new Uint8Array(blockSize + 32);
  for (let i = 0; i < blockSize; i++) outer[i] = paddedKey[i] ^ 0x5c;
  outer.set(sha256Bytes(inner), blockSize);
  return sha256Bytes(outer);
}

function pbkdf2Sha256Hex(passwordBytes, saltBytes, iterations) {
  const hLen = 32;
  const salted = new Uint8Array(saltBytes.length + 4);
  salted.set(saltBytes);
  new DataView(salted.buffer).setUint32(saltBytes.length, 1);
  let u = hmacSha256(passwordBytes, salted);
  const t = u.slice();
  for (let i = 1; i < iterations; i++) {
    u = hmacSha256(passwordBytes, u);
    for (let j = 0; j < hLen; j++) t[j] ^= u[j];
  }
  return bytesToHex(t);
}

async function hashPasswordServerSide(password, salt = null) {
  const encoder = new TextEncoder();
  const saltBytes = salt ? new Uint8Array(salt.match(/.{2}/g).map(b => parseInt(b, 16))) : crypto.getRandomValues(new Uint8Array(16));
  let hashHex;
  if (crypto.subtle) {
    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      encoder.encode(password),
      'PBKDF2',
      false,
      ['deriveBits']
    );
    const derivedBits = await crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt: saltBytes,
        iterations: 100000,
        hash: 'SHA-256'
      },
      keyMaterial,
      256
    );
    hashHex = bytesToHex(new Uint8Array(derivedBits));
  } else {
    hashHex = pbkdf2Sha256Hex(encoder.encode(password), saltBytes, 100000);
  }
  return { hash: hashHex, salt: bytesToHex(saltBytes) };
}

async function verifyPasswordServerSide(password, storedHash, storedSalt) {
  if (!storedSalt) {
    // Backward compatibility: old SHA-256 hash without salt
    const msgBuffer = new TextEncoder().encode(password);
    let hashHex;
    if (crypto.subtle) {
      const hashBuffer = await crypto.subtle.digest('SHA-256', msgBuffer);
      hashHex = bytesToHex(new Uint8Array(hashBuffer));
    } else {
      hashHex = bytesToHex(sha256Bytes(msgBuffer));
    }
    return hashHex === storedHash;
  }
  const { hash } = await hashPasswordServerSide(password, storedSalt);
  return hash === storedHash;
}

function logAuditAction(session, action, targetType, targetId, details = {}) {
  const logs = api._get('audit_logs') || [];
  logs.push({
    id: 'audit_' + Math.random().toString(36).substring(2, 9),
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
  api._set('audit_logs', logs);
}

// ---- Shared-state sync (optional prototype backend, see server.mjs) ----
// When server.mjs serves the site, GET/PUT /api/state keeps data/state.json as
// one dataset shared by every device; localStorage stays as each browser's
// cache. Without the server (e.g. plain live-server) everything works exactly
// as before, per device. 'session' is user+device-local and never synced.
//
// A whole-key PUT is last-write-wins, so one stale tab used to erase another
// device's edits to a different record. Each device keeps its last synced copy
// of every key (__syncBase.<key>) and merges three ways before writing:
// records changed only on one side pass through, records deleted locally stay
// deleted, and same-record conflicts go to the last writer.
const SYNC_URL = '/api/state';
const SYNC_EXCLUDED = new Set(['session']);
const SYNC_BASE_PREFIX = '__syncBase.';
const syncQueues = new Map();   // key -> latest { raw, overwrite } awaiting a flush
const syncRunning = new Set();  // keys with an in-flight flush
let syncWriteSeq = 0;           // bumped after each successful PUT

function syncBaseGet(key) {
  return localStorage.getItem(SYNC_BASE_PREFIX + key);
}

function syncBaseSet(key, raw) {
  if (raw == null) localStorage.removeItem(SYNC_BASE_PREFIX + key);
  else localStorage.setItem(SYNC_BASE_PREFIX + key, raw);
}

function syncIsPending(key) {
  return syncQueues.has(key) || syncRunning.has(key);
}

function syncParse(raw) {
  try { return JSON.parse(raw); } catch { return undefined; }
}

function syncMergeArrays(base, local, server) {
  const index = arr => new Map((arr || []).filter(x => x && x.id).map(x => [x.id, x]));
  const baseById = base ? index(base) : null;
  const localById = index(local);
  const out = [];
  const seen = new Set();

  for (const record of server) {
    if (!record || !record.id) { out.push(record); continue; }
    seen.add(record.id);
    if (!baseById || !baseById.has(record.id)) { out.push(record); continue; }
    const baseRecord = baseById.get(record.id);
    const localRecord = localById.get(record.id);
    if (!localRecord) continue; // deleted here -> deletion wins
    const localChanged = JSON.stringify(localRecord) !== JSON.stringify(baseRecord);
    const serverChanged = JSON.stringify(record) !== JSON.stringify(baseRecord);
    if (!localChanged) out.push(record);
    else out.push(localRecord); // local add/edit; both-changed -> last writer
  }
  for (const record of local) {
    if (!record || !record.id || seen.has(record.id)) continue;
    // Present in the base but gone from the server means another device
    // deleted it; a stale copy here must not bring it back.
    if (baseById && baseById.has(record.id)) continue;
    out.push(record);
  }
  return out;
}

function syncMergeValues(baseRaw, localRaw, serverRaw) {
  if (localRaw == null) return serverRaw;
  if (serverRaw == null) return localRaw;
  if (localRaw === serverRaw) return localRaw;
  const local = syncParse(localRaw);
  const server = syncParse(serverRaw);
  if (local === undefined || server === undefined) return localRaw;
  if (Array.isArray(local) && Array.isArray(server)) {
    const base = baseRaw == null ? null : syncParse(baseRaw);
    return JSON.stringify(syncMergeArrays(Array.isArray(base) ? base : null, local, server));
  }
  if (baseRaw == null) return serverRaw; // first contact: server wins
  if (localRaw === baseRaw) return serverRaw; // only the server changed
  if (serverRaw === baseRaw) return localRaw; // only this device changed
  return localRaw; // both changed: last writer wins
}

function syncPush(key, rawValue) {
  if (SYNC_EXCLUDED.has(key)) return;
  // A forced reseed/wipe (dev-tools) clears localStorage (including the local
  // session copy) before replacing the shared dataset; the browser still sends
  // the HttpOnly session cookie via credentials:'same-origin' so server auth holds.
  const forceUntil = Number(localStorage.getItem('__syncForceSeed') || 0);
  const overwrite = Date.now() < forceUntil;
  if (!hasHttpOrigin() || (!overwrite && !getValidLocalSession())) return;
  syncQueues.set(key, { raw: rawValue, overwrite });
  syncFlush(key);
}

async function syncFetchState() {
  if (!hasHttpOrigin() || !getValidLocalSession()) return null;
  const ctrl = new AbortController();
  // 8s allows mobile data and waking free-tier cloud servers (e.g. Render) to respond.
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch(SYNC_URL, {
      cache: 'no-store',
      credentials: 'same-origin',
      headers: syncHeaders(),
      signal: ctrl.signal
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function syncFlushOne(key, raw, overwrite) {
  // Force reseed: replace the server copy outright.
  if (overwrite) {
    try {
      const res = await fetch(SYNC_URL, {
        method: 'PUT',
        credentials: 'same-origin',
        headers: syncHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ key, value: raw })
      });
      if (res.ok) {
        syncBaseSet(key, raw);
        syncWriteSeq++;
      }
    } catch {}
    return;
  }

  const serverState = await syncFetchState();
  if (serverState && typeof serverState[key] === 'string') {
    raw = syncMergeValues(syncBaseGet(key), raw, serverState[key]);
  }

  // GET-then-PUT still races another device's PUT in the gap. Verify the write
  // and, if it was clobbered, merge again from the same base and retry so each
  // device's independent edits survive. The early verify passes when the other
  // device's PUT is merely slower, so confirm again after a short settle window
  // before letting the base advance past values we wrote.
  const settle = (ms) => new Promise(resolve => setTimeout(resolve, ms));
  for (let attempt = 0; attempt < 6; attempt++) {
    const baseBefore = syncBaseGet(key);
    let serverSynced = null;
    try {
      const res = await fetch(SYNC_URL, {
        method: 'PUT',
        credentials: 'same-origin',
        headers: syncHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ key, value: raw })
      });
      if (!res.ok) return;
      const body = await res.json().catch(() => null);
      if (body && typeof body.synced_value === 'string') {
        serverSynced = body.synced_value;
      }
    } catch {
      return; // No backend reachable - stay on pure localStorage.
    }
    if (serverSynced !== null) raw = serverSynced;
    syncWriteSeq++;

    let check = null;
    let stable = false;
    for (let confirm = 0; confirm < 2; confirm++) {
      await settle(120);
      check = await syncFetchState();
      if (!check) return; // cannot verify; leave the base untouched
      if (check[key] !== raw) break; // clobbered - merge from the old base again
      stable = confirm === 1;
    }
    if (stable) {
      // The shared copy now matches what this device wrote; only then may the
      // local cache and merge base advance (both may include server updates).
      // A newer local write queued during the settle window wins over this
      // older value, so only refresh the cache when nothing else is waiting.
      if (!syncQueues.has(key)) localStorage.setItem(key, raw);
      syncBaseSet(key, raw);
      return;
    }
    raw = syncMergeValues(baseBefore, raw, check[key]);
  }
}

async function syncFlush(key) {
  if (syncRunning.has(key)) return;
  syncRunning.add(key);
  try {
    while (syncQueues.has(key)) {
      const { raw, overwrite } = syncQueues.get(key);
      syncQueues.delete(key);
      await syncFlushOne(key, raw, overwrite);
    }
  } finally {
    syncRunning.delete(key);
  }
}

function syncApplyState(serverState, seqAtFetch) {
  if (!serverState || typeof serverState !== 'object') return;
  // A PUT landed while this GET was in flight; its response predates the
  // write, so applying it could revert fresh data. Next poll will be clean.
  if (seqAtFetch !== syncWriteSeq) return;
  for (const [key, raw] of Object.entries(serverState)) {
    if (SYNC_EXCLUDED.has(key) || typeof raw !== 'string') continue;
    if (syncIsPending(key)) continue;
    const local = localStorage.getItem(key);
    if (local === raw) { syncBaseSet(key, raw); continue; }
    if (local === null) {
      localStorage.setItem(key, raw);
      syncBaseSet(key, raw);
      continue;
    }
    const merged = syncMergeValues(syncBaseGet(key), local, raw);
    if (merged !== local) localStorage.setItem(key, merged);
    if (merged === raw) {
      syncBaseSet(key, raw);
    } else {
      // Keep the merged value on screen and make the guarded push carry it to
      // the server; the base is only advanced once that PUT succeeds.
      syncPush(key, merged);
    }
  }
  // Upload anything the server has never seen (first contact).
  for (const key of STORAGE_KEYS) {
    if (SYNC_EXCLUDED.has(key) || key in serverState) continue;
    const local = localStorage.getItem(key);
    if (local !== null) syncPush(key, local);
  }
}

async function syncHydrate() {
  // Never poll private /api/state without an authenticated session.
  if (!getValidLocalSession()) return;
  // A forced reseed is replacing the shared dataset; polling now would pull
  // the records it is wiping back into localStorage.
  if (Date.now() < Number(localStorage.getItem('__syncForceSeed') || 0)) return;
  const seqAtFetch = syncWriteSeq;
  const serverState = await syncFetchState();
  if (serverState) syncApplyState(serverState, seqAtFetch);
}

if (typeof window !== 'undefined') {
  if (getValidLocalSession()) {
    await syncHydrate();
  }
  const syncTimer = setInterval(syncHydrate, 4000);
  if (typeof syncTimer === 'object' && syncTimer?.unref) syncTimer.unref();
}

export const api = {
  _storageKeys: [...STORAGE_KEYS],

  async _flushSync() {
    const deadline = Date.now() + 5000;
    while ((syncRunning.size > 0 || syncQueues.size > 0) && Date.now() < deadline) {
      await new Promise(r => setTimeout(r, 20));
    }
  },

  // Helper for reading/writing storage
  _get(key) {
    const data = localStorage.getItem(key);
    return data ? JSON.parse(data) : null;
  },

  _set(key, val) {
    const raw = JSON.stringify(val);
    localStorage.setItem(key, raw);
    if (typeof window !== 'undefined') syncPush(key, raw);
  },

  qr: {
    async verify(payload) {
      let parsed;
      try {
        parsed = typeof payload === 'string' ? JSON.parse(payload) : payload;
      } catch {
        throw new Error('QR payload is not valid JSON.');
      }
      if (!parsed || typeof parsed.passenger_id !== 'string' || !parsed.passenger_id) {
        throw new Error('QR payload is missing passenger_id.');
      }
      if (hasHttpOrigin() && getValidLocalSession()) {
        const res = await fetch('/api/qr/verify', {
          method: 'POST',
          credentials: 'same-origin',
          headers: syncHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ payload: typeof payload === 'string' ? payload : JSON.stringify(payload) })
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok || !body.valid) {
          throw new Error(body.error || 'QR code signature verification failed.');
        }
        return body;
      }
      const passengers = api._get('passengers') || [];
      const found = passengers.find(p => p && p.id === parsed.passenger_id);
      if (!found) throw new Error('Passenger ID not found in database.');
      return { valid: true, passenger_id: found.id, passenger: found };
    }
  },

  _broadcastAlertsChanged() {
    try {
      const channel = new BroadcastChannel("sos-alerts");
      channel.postMessage("alerts-changed");
      channel.close();
    } catch (e) {
      // BroadcastChannel not supported (e.g., in some test environments)
    }
  },

  // Keep the role-specific record in sync with its user account. Admins create and
  // edit users directly, so without this a new passenger has no passengers row and
  // a new crew member has no crew_members row.
  _ensureRoleRecord(user, extra = {}) {
    if (user.role === 'passenger') {
      const passengers = api._get('passengers') || [];
      let passenger = passengers.find(p => p.user_id === user.id);
      if (passenger) {
        passenger.full_name = user.full_name;
      } else {
        passenger = {
          id: 'psg_' + Math.random().toString(36).substring(2, 9),
          user_id: user.id,
          full_name: user.full_name,
          weight_kg: extra.weight_kg || 65,
          created_at: new Date().toISOString()
        };
        passenger.qr_code = JSON.stringify({
          passenger_id: passenger.id,
          full_name: passenger.full_name,
          weight_kg: passenger.weight_kg
        });
        passengers.push(passenger);
      }
      api._set('passengers', passengers);
      return passenger;
    }

    if (user.role === 'crew') {
      const members = api._get('crew_members') || [];
      let member = members.find(m => m.user_id === user.id);
      if (member) {
        member.full_name = user.full_name;
      } else {
        member = {
          id: 'cm_' + Math.random().toString(36).substring(2, 9),
          user_id: user.id,
          boat_id: extra.boat_id || null,
          full_name: user.full_name,
          role: 'Crew',
          status: 'Active',
          created_at: new Date().toISOString()
        };
        members.push(member);
      }
      api._set('crew_members', members);
      return member;
    }

    return null;
  },

  _nextDailyTicketNo(prefixCode, storageKey) {
    // FUTURE: Backend sequence generation (bucketed by PHT business day)
    const dateStr = uiLocalDateStr().replace(/-/g, '');
    const prefix = `${prefixCode}-${dateStr}-`;
    const records = api._get(storageKey) || [];
    let maxSeq = 0;
    for (const r of records) {
      if (r.ticket_no && r.ticket_no.startsWith(prefix)) {
        const parts = r.ticket_no.split('-');
        const seq = parseInt(parts[parts.length - 1], 10);
        if (!isNaN(seq) && seq > maxSeq) maxSeq = seq;
      }
    }
    return `${prefix}${String(maxSeq + 1).padStart(4, '0')}`;
  },

  // Ticket Number Generator Helper (unique and sequential per day, e.g., BT-20261017-0001)
  generateTicketNo() {
    return api._nextDailyTicketNo('BT', 'manifests');
  },

  // E-Ticket Number Generator Helper (unique and sequential per day, e.g., ET-20261017-0001)
  generateEticketNo() {
    return api._nextDailyTicketNo('ET', 'etickets');
  },

  // Amount Due Calculation Helper
  _resolveDiscountRate(tripId, discountType = 'Adult') {
    const discountKey = {
      'Senior': 'senior',
      'Senior Citizen': 'senior',
      'PWD': 'pwd',
      'Student': 'student'
    }[discountType];
    if (!discountKey) return 0;

    const settings = api._get('settings') || {};
    const trips = api._get('trips') || [];
    const routes = api._get('routes') || [];
    const boats = api._get('boats') || [];
    const trip = trips.find(t => t.id === tripId);
    const route = trip ? routes.find(r => r.id === trip.route_id) : null;
    const boat = trip ? boats.find(b => b.id === trip.boat_id) : null;

    // Priority: boat override > route override > global settings
    if (boat?.discount_rates && boat.discount_rates[discountKey] !== undefined) {
      return boat.discount_rates[discountKey];
    }
    if (route?.discount_rates && route.discount_rates[discountKey] !== undefined) {
      return route.discount_rates[discountKey];
    }
    const globalKey = {
      'senior': 'discount_rate_senior',
      'pwd': 'discount_rate_pwd',
      'student': 'discount_rate_student'
    }[discountKey];
    return globalKey ? (settings[globalKey] ?? 20) : 0;
  },

  _calculateAmountDue(tripId, bookingType, passengerCount, cargoWeightKg, discountType = 'Adult') {
    const settings = api._get('settings') || { cargo_rate_per_kg: 2.00 };
    const ratePerKg = settings.cargo_rate_per_kg !== undefined ? settings.cargo_rate_per_kg : 2.00;

    if (bookingType === 'Cargo') {
      const weight = parseFloat(cargoWeightKg) || 0;
      return parseFloat((weight * ratePerKg).toFixed(2));
    } else {
      if (!tripId) return 0;
      const trips = api._get('trips') || [];
      const routes = api._get('routes') || [];
      const trip = trips.find(t => t.id === tripId);
      if (!trip) return 0;
      let fare = 100.00;
      const route = routes.find(r => r.id === trip.route_id);
      if (route && route.fare) {
        fare = parseFloat(route.fare);
      }
      const count = parseInt(passengerCount, 10) || 1;
      const discountRate = api._resolveDiscountRate(tripId, discountType);
      return parseFloat((fare * count * (100 - discountRate) / 100).toFixed(2));
    }
  },

  // --- Auth & Session ---
  auth: {
    async login(identifier, passwordHash) {
      const cleanId = String(identifier || '').trim();
      if (hasHttpOrigin() && typeof fetch === 'function') {
        try {
          const res = await fetch('/api/auth/login', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ identifier: cleanId, password: passwordHash })
          });
          if (res.ok) {
            const data = await res.json().catch(() => null);
            if (data && data.session && data.session.user_id) {
              localStorage.setItem('session', JSON.stringify(data.session));
              await syncHydrate();
              return data.session;
            }
          } else if (res.status === 400 || res.status === 401 || res.status === 403 || res.status === 429) {
            const errData = await res.json().catch(() => ({}));
            throw new Error(errData.error || 'Invalid email/username or password.');
          }
        } catch (err) {
          if (err && err.name !== 'TypeError' && !/fetch/i.test(err.message)) throw err;
        }
      }

      const idLower = cleanId.toLowerCase();
      const users = api._get('users') || [];
      const user = users.find(u =>
        String(u.email || '').trim().toLowerCase() === idLower ||
        String(u.username || '').trim().toLowerCase() === idLower
      );

      if (!user) throw new Error('Invalid email/username or password.');
      if (user.status === 'Suspended') throw new Error('Account is suspended. Please contact administrator.');
      if (user.status !== 'Active') throw new Error('Account is not active.');

      const valid = await verifyPasswordServerSide(passwordHash, user.password_hash, user.password_salt);
      if (!valid) {
        throw new Error('Invalid email/username or password.');
      }

      const session = {
        token: 'mock_jwt_token_' + Math.random().toString(36).substring(2),
        user_id: user.id,
        role: user.role,
        full_name: user.full_name,
        expires_at: new Date(Date.now() + 86400000).toISOString()
      };
      api._set('session', session);
      logAuditAction(session, 'LOGIN', 'user', user.id, { identifier: cleanId });
      return session;
    },

    async logout() {
      if (hasHttpOrigin() && typeof fetch === 'function') {
        try {
          await fetch('/api/auth/logout', {
            method: 'POST',
            credentials: 'same-origin',
            headers: syncHeaders()
          });
        } catch {}
      }
      localStorage.removeItem('session');
      return true;
    },

    async impersonate(userId, csrfToken) {
      const session = api._requireRole('administrator');
      api._requireCSRF(csrfToken);
      if (hasHttpOrigin() && typeof fetch === 'function') {
        try {
          const res = await fetch('/api/auth/impersonate', {
            method: 'POST',
            credentials: 'same-origin',
            headers: syncHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({ userId })
          });
          if (res.ok) {
            const data = await res.json().catch(() => null);
            if (data && data.session && data.session.user_id) {
              localStorage.setItem('session', JSON.stringify(data.session));
              await syncHydrate();
              return data.session;
            }
          } else if (res.status === 400 || res.status === 401 || res.status === 403 || res.status === 404) {
            const errData = await res.json().catch(() => ({}));
            throw new Error(errData.error || 'Impersonation failed.');
          }
        } catch (err) {
          if (err && err.name !== 'TypeError' && !/fetch/i.test(err.message)) throw err;
        }
      }
      const users = api._get('users') || [];
      const user = users.find(u => u.id === userId);
      if (!user) throw new Error('User not found.');
      const newSession = {
        token: 'mock_jwt_token_' + Math.random().toString(36).substring(2),
        user_id: user.id,
        role: user.role,
        full_name: user.full_name,
        expires_at: new Date(Date.now() + 86400000).toISOString()
      };
      api._set('session', newSession);
      logAuditAction(session, 'IMPERSONATE', 'user', userId, { targetRole: user.role });
      return newSession;
    },

    async getSession() {
      // FUTURE: GET /api/auth/session
      const session = api._get('session');
      if (!session) return null;
      if (new Date(session.expires_at) < new Date()) {
        localStorage.removeItem('session');
        return null;
      }
      const user = (api._get('users') || []).find(u => u.id === session.user_id);
      if (!user || user.status !== 'Active') {
        localStorage.removeItem('session');
        return null;
      }
      if (session.role !== user.role || session.full_name !== user.full_name) {
        session.role = user.role;
        session.full_name = user.full_name;
        api._set('session', session);
      }
      return session;
    },

    async registerUser(userData) {
      const email = String(userData.email || '').trim();
      const username = String(userData.username || '').trim();
      if (hasHttpOrigin() && typeof fetch === 'function') {
        try {
          const res = await fetch('/api/auth/register', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              full_name: userData.full_name,
              email,
              username,
              password: userData.password ?? userData.password_hash,
              weight_kg: userData.weight_kg
            })
          });
          if (res.ok) {
            const data = await res.json().catch(() => null);
            if (data && data.user) return data;
          } else if (res.status === 400 || res.status === 409 || res.status === 429 || res.status === 503) {
            const errData = await res.json().catch(() => ({}));
            throw new Error(errData.error || 'Registration failed.');
          }
        } catch (err) {
          if (err && err.name !== 'TypeError' && !/fetch/i.test(err.message)) throw err;
        }
      }

      const users = api._get('users') || [];
      const emailLower = email.toLowerCase();
      const usernameLower = username.toLowerCase();
      if (users.some(u => String(u.email || '').trim().toLowerCase() === emailLower)) throw new Error('Email is already registered.');
      if (users.some(u => String(u.username || '').trim().toLowerCase() === usernameLower)) throw new Error('Username is already taken.');

      const { hash, salt } = await hashPasswordServerSide(userData.password ?? userData.password_hash);
      const newUser = {
        id: 'usr_' + Math.random().toString(36).substring(2, 9),
        full_name: userData.full_name,
        email,
        username,
        password: null,
        password_hash: hash,
        password_salt: salt,
        role: 'passenger',
        status: 'Active',
        created_at: new Date().toISOString()
      };
      users.push(newUser);
      api._set('users', users);

      const linked = api._ensureRoleRecord(newUser, userData);
      return linked && newUser.role === 'passenger'
        ? { user: newUser, passenger: linked }
        : { user: newUser };
    }
  },

  // --- Users & Accounts ---
  users: {
    async list() {
      // FUTURE: GET /api/users
      return api._get('users') || [];
    },
    async updateSelf(data) {
      // Self-service profile edit: no role guard, but only the caller's own
      // whitelisted fields can ever be written.
      const session = api._getSession();
      if (!session) throw new Error('Unauthorized: login required.');
      const users = api._get('users') || [];
      const idx = users.findIndex(u => u.id === session.user_id);
      if (idx === -1) throw new Error('User not found.');

      const changes = {};
      ['full_name', 'contact'].forEach(key => {
        if (key in data) changes[key] = data[key];
      });
      users[idx] = { ...users[idx], ...changes };
      api._set('users', users);
      logAuditAction(session, 'UPDATE_SELF', 'user', session.user_id, { changes });
      return users[idx];
    },
    async changePassword(currentPassword, newPassword) {
      // Self-service password change. Verify against the server when running
      // behind server.mjs (where password hashes stay server-side), or fall
      // back to local PBKDF2 verification in offline/test mode.
      const session = api._getSession();
      if (!session) throw new Error('Unauthorized: login required.');
      if (hasHttpOrigin() && typeof fetch === 'function') {
        try {
          const res = await fetch('/api/auth/change-password', {
            method: 'POST',
            credentials: 'same-origin',
            headers: syncHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({ currentPassword, newPassword })
          });
          if (res.ok) {
            const data = await res.json().catch(() => null);
            if (data && data.user) {
              const localUsers = api._get('users') || [];
              const lIdx = localUsers.findIndex(u => u.id === data.user.id);
              if (lIdx !== -1) {
                localUsers[lIdx] = { ...localUsers[lIdx], ...data.user, must_change_password: false };
                localStorage.setItem('users', JSON.stringify(localUsers));
              }
              return data.user;
            }
          } else if (res.status === 400 || res.status === 401 || res.status === 403 || res.status === 404 || res.status === 503) {
            const errData = await res.json().catch(() => ({}));
            throw new Error(errData.error || 'Failed to change password.');
          }
        } catch (err) {
          if (err && err.name !== 'TypeError' && !/fetch/i.test(err.message)) throw err;
        }
      }
      const users = api._get('users') || [];
      const idx = users.findIndex(u => u.id === session.user_id);
      if (idx === -1) throw new Error('User not found.');
      const user = users[idx];
      if (!user.password_hash) throw new Error('This account has no password on file. Contact the administrator.');

      const valid = await verifyPasswordServerSide(currentPassword, user.password_hash, user.password_salt);
      if (!valid) throw new Error('Current password is incorrect.');
      if (!newPassword || newPassword.length < 8 || !/[a-zA-Z]/.test(newPassword) || !/[0-9]/.test(newPassword)) {
        throw new Error('New password must be at least 8 characters long and contain at least one letter and one number.');
      }

      const { hash, salt } = await hashPasswordServerSide(newPassword);
      users[idx] = {
        ...user,
        password: null,
        password_hash: hash,
        password_salt: salt,
        must_change_password: false
      };
      api._set('users', users);
      logAuditAction(session, 'CHANGE_PASSWORD', 'user', user.id);
      return users[idx];
    },
    async generateUniqueEmail(baseName) {
      // FUTURE: POST /api/users/generate-email (atomic)
      const users = api._get('users') || [];
      const cleanBase = (baseName || 'crew').toLowerCase().replace(/[^a-z0-9]/g, '');
      // Timestamp + random suffix avoids two tabs generating the same address.
      const suffix = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
      let email = `${cleanBase}_${suffix}@boattrack.local`;
      let counter = 1;
      while (users.some(u => String(u.email || '').trim().toLowerCase() === email.toLowerCase())) {
        email = `${cleanBase}_${suffix}${counter++}@boattrack.local`;
      }
      return email;
    },
    async generateUniqueUsername(baseName) {
      // FUTURE: POST /api/users/generate-username (atomic)
      const users = api._get('users') || [];
      const cleanBase = (baseName || 'crew').toLowerCase().replace(/[^a-z0-9]/g, '');
      // Timestamp + random suffix avoids two tabs generating the same username.
      const suffix = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
      let username = `crew_${cleanBase}_${suffix}`;
      let counter = 1;
      while (users.some(u => String(u.username || '').trim().toLowerCase() === username.toLowerCase())) {
        username = `crew_${cleanBase}_${suffix}${counter++}`;
      }
      return username;
    },
    async create(data, csrfToken) {
      // FUTURE: POST /api/users
      const session = api._requireRole('administrator');
      api._requireCSRF(csrfToken);
      const users = api._get('users') || [];
      const email = data.email !== undefined && data.email !== null ? String(data.email).trim() : '';
      const username = data.username !== undefined && data.username !== null ? String(data.username).trim() : '';
      if (email && users.some(u => String(u.email || '').trim().toLowerCase() === email.toLowerCase())) throw new Error('Email already exists.');
      if (username && users.some(u => String(u.username || '').trim().toLowerCase() === username.toLowerCase())) throw new Error('Username already exists.');

      const { hash, salt } = await hashPasswordServerSide(data.password_hash);
      const newUser = {
        id: 'usr_' + Math.random().toString(36).substring(2, 9),
        full_name: data.full_name,
        email: email || data.email,
        username: username || data.username,
        password: null,
        password_hash: hash,
        password_salt: salt,
        role: data.role,
        status: data.status || 'Active',
        cluster: data.cluster || null,
        must_change_password: data.must_change_password || false,
        created_at: new Date().toISOString()
      };
      users.push(newUser);
      api._set('users', users);
      api._ensureRoleRecord(newUser, data);
      logAuditAction(session, 'CREATE', 'user', newUser.id, { role: newUser.role, email: newUser.email });
      return newUser;
    },
    async update(id, data, csrfToken) {
      // FUTURE: PUT /api/users/:id
      const session = api._requireRole('administrator');
      api._requireCSRF(csrfToken);
      const users = api._get('users') || [];
      const idx = users.findIndex(u => u.id === id);
      if (idx === -1) throw new Error('User not found.');
      if (data.email && users.some(u => u.id !== id && String(u.email || '').trim().toLowerCase() === String(data.email).trim().toLowerCase())) throw new Error('Email already exists.');
      if (data.username && users.some(u => u.id !== id && String(u.username || '').trim().toLowerCase() === String(data.username).trim().toLowerCase())) throw new Error('Username already exists.');

      if (data.status === 'Suspended' && session && session.user_id === id) {
        throw new Error('You cannot suspend your own account.');
      }
      const activeAdmins = users.filter(u => u.role === 'administrator' && u.status === 'Active');
      const losingAdmin = users[idx].role === 'administrator' &&
        ((data.role && data.role !== 'administrator') || data.status === 'Suspended');
      if (losingAdmin && activeAdmins.length <= 1) {
        throw new Error('Cannot remove or suspend the last active administrator.');
      }

      const oldData = { ...users[idx] };
      if (data.password_hash) {
        const { hash, salt } = await hashPasswordServerSide(data.password_hash);
        data.password_hash = hash;
        data.password_salt = salt;
      }
      users[idx] = { ...users[idx], ...data, password: null };
      api._set('users', users);
      api._ensureRoleRecord(users[idx], data);
      logAuditAction(session, 'UPDATE', 'user', id, { changes: data, previous: oldData });
      return users[idx];
    },
    async delete(id, csrfToken) {
      // FUTURE: DELETE /api/users/:id
      const session = api._requireRole('administrator');
      api._requireCSRF(csrfToken);
      const users = api._get('users') || [];
      const user = users.find(u => u.id === id);
      if (!user) return false;

      if (session && session.user_id === id) {
        throw new Error('You cannot delete your own account.');
      }
      const activeAdmins = users.filter(u => u.role === 'administrator' && u.status === 'Active');
      if (user.role === 'administrator' && activeAdmins.length <= 1) {
        throw new Error('Cannot delete the last active administrator.');
      }

      // Detach the account from operational records, keeping history intact.
      const boats = api._get('boats') || [];
      let boatsChanged = false;
      boats.forEach(b => {
        if (b.owner_id === id) { b.owner_id = null; boatsChanged = true; }
        if (b.operator_id === id) { b.operator_id = null; boatsChanged = true; }
      });
      if (boatsChanged) api._set('boats', boats);

      const crewMembers = api._get('crew_members') || [];
      const crewIds = crewMembers.filter(m => m.user_id === id).map(m => m.id);
      if (crewIds.length) {
        api._set('crew_members', crewMembers.filter(m => m.user_id !== id));

        const attendance = api._get('crew_attendance') || [];
        const keptAttendance = attendance.filter(a => !crewIds.includes(a.crew_member_id));
        if (keptAttendance.length !== attendance.length) api._set('crew_attendance', keptAttendance);

        const linkedApps = api._get('crew_applications') || [];
        let linkedAppsChanged = false;
        linkedApps.forEach(a => {
          if (crewIds.includes(a.crew_member_id)) { a.crew_member_id = null; linkedAppsChanged = true; }
        });
        if (linkedAppsChanged) api._set('crew_applications', linkedApps);

        const crewRemittances = api._get('remittances') || [];
        let crewRemittancesChanged = false;
        crewRemittances.forEach(r => {
          if (crewIds.includes(r.received_by_crew_id)) { r.received_by_crew_id = null; crewRemittancesChanged = true; }
        });
        if (crewRemittancesChanged) api._set('remittances', crewRemittances);
      }

      const apps = api._get('crew_applications') || [];
      const keptApps = apps.filter(a => a.applicant_user_id !== id);
      if (keptApps.length !== apps.length) api._set('crew_applications', keptApps);

      const alerts = api._get('alerts') || [];
      let alertsChanged = false;
      alerts.forEach(a => {
        if (a.sent_by_user_id === id) { a.sent_by_user_id = null; alertsChanged = true; }
        if (a.acknowledged_by === id) { a.acknowledged_by = null; alertsChanged = true; }
      });
      if (alertsChanged) api._set('alerts', alerts);

      const payments = api._get('payments') || [];
      let paymentsChanged = false;
      payments.forEach(p => {
        if (p.recorded_by === id) { p.recorded_by = null; paymentsChanged = true; }
      });
      if (paymentsChanged) api._set('payments', payments);

      const remittances = api._get('remittances') || [];
      let remittancesChanged = false;
      remittances.forEach(r => {
        if (r.recorded_by === id) { r.recorded_by = null; remittancesChanged = true; }
      });
      if (remittancesChanged) api._set('remittances', remittances);

      // Keep passenger booking history; just detach the deleted login.
      const passengers = api._get('passengers') || [];
      let passengersChanged = false;
      passengers.forEach(p => {
        if (p.user_id === id) { p.user_id = null; passengersChanged = true; }
      });
      if (passengersChanged) api._set('passengers', passengers);

      const notifications = api._get('notifications') || [];
      const keptNotifs = notifications.filter(n => n.user_id !== id);
      if (keptNotifs.length !== notifications.length) api._set('notifications', keptNotifs);

      // Clean up trips created by this user - nullify created_by
      const trips = api._get('trips') || [];
      let tripsChanged = false;
      trips.forEach(t => {
        if (t.created_by === id) { t.created_by = null; tripsChanged = true; }
      });
      if (tripsChanged) api._set('trips', trips);

      api._set('users', users.filter(u => u.id !== id));
      logAuditAction(session, 'DELETE', 'user', id, { email: user.email, role: user.role });
      return true;
    }
  },

  // --- Passengers ---
  passengers: {
    async list() {
      // FUTURE: GET /api/passengers
      return api._get('passengers') || [];
    },
    async getByUserId(userId) {
      // FUTURE: GET /api/passengers?user_id=:userId
      const passengers = api._get('passengers') || [];
      return passengers.find(p => p.user_id === userId);
    },
    async create(data) {
      // FUTURE: POST /api/passengers
      const session = api._requireAnyRole(['receptionist']);
      const full_name = String(data?.full_name ?? '').trim();
      if (!full_name) throw new Error('Full name is required.');
      if (full_name.length > 80) throw new Error('Full name must be 80 characters or fewer.');
      const weight_kg = Number(data?.weight_kg);
      if (!Number.isFinite(weight_kg) || weight_kg < 1 || weight_kg > 300) {
        throw new Error('Weight must be between 1 and 300 kg.');
      }
      const passengers = api._get('passengers') || [];
      const id = 'psg_' + Math.random().toString(36).substring(2, 9);
      const qr_code = JSON.stringify({ passenger_id: id, full_name, weight_kg });
      const newPassenger = {
        id,
        user_id: null,
        full_name,
        weight_kg,
        qr_code,
        created_at: new Date().toISOString()
      };
      passengers.push(newPassenger);
      api._set('passengers', passengers);
      logAuditAction(session, 'CREATE', 'passenger', id, { full_name, weight_kg });
      return newPassenger;
    },
    async update(id, data, sessionArg) {
      // FUTURE: PUT /api/passengers/:id
      const session = api._requireAnyRole(['passenger', 'receptionist']);
      const passengers = api._get('passengers') || [];
      const idx = passengers.findIndex(p => p.id === id);
      if (idx === -1) throw new Error('Passenger not found.');
      if (session.role === 'passenger' && passengers[idx].user_id !== session.user_id) {
        throw new Error('Forbidden: you can only update your own passenger profile.');
      }
      const oldData = { ...passengers[idx] };

      const changes = {};
      if ('full_name' in data) {
        const name = String(data.full_name ?? '').trim();
        if (!name) throw new Error('Full name is required.');
        changes.full_name = name;
      }
      if ('weight_kg' in data) {
        const w = Number(data.weight_kg);
        if (!Number.isFinite(w) || w <= 0 || w > 300) {
          throw new Error('Weight must be between 1 and 300 kg.');
        }
        changes.weight_kg = w;
      }

      passengers[idx] = { ...passengers[idx], ...changes };

      // Regenerate QR payload when identity or weight changes so the QR
      // code always reflects the current passenger record for receptionist scans.
      if (changes.full_name || changes.weight_kg !== undefined) {
        passengers[idx].qr_code = JSON.stringify({
          passenger_id: passengers[idx].id,
          full_name: passengers[idx].full_name,
          weight_kg: passengers[idx].weight_kg || 65
        });
      }

      api._set('passengers', passengers);
      logAuditAction(session || sessionArg, 'UPDATE', 'passenger', id, { changes, previous: oldData });
      return passengers[idx];
    }
  },

  // --- Boats ---
  boats: {
    async list() {
      // FUTURE: GET /api/boats
      return api._get('boats') || [];
    },
    async listByOwner(ownerId) {
      // FUTURE: GET /api/boats?owner_id=:id
      const boats = api._get('boats') || [];
      return boats.filter(b => b.owner_id === ownerId);
    },
    async get(id) {
      // FUTURE: GET /api/boats/:id
      const boats = api._get('boats') || [];
      return boats.find(b => b.id === id);
    },
    async create(data, csrfToken) {
      // FUTURE: POST /api/boats
      const session = api._requireAnyRole(['administrator', 'boat_owner']);
      api._requireCSRF(csrfToken);
      const boats = api._get('boats') || [];
      // Default only when missing or not a number — a legitimate 0 (cargo-only
      // boats) must not be silently replaced by the default.
      const toCount = (v, fallback) => {
        const n = parseInt(v);
        return Number.isFinite(n) ? n : fallback;
      };
      const passengerCapacity = toCount(data.passenger_capacity, 20);
      const maxLoadKg = toCount(data.max_load_kg, 2000);
      const cargoCapacity = toCount(data.cargo_capacity, Math.min(500, maxLoadKg));
      const name = String(data.name ?? '').trim();
      if (!name) {
        throw new Error('Boat name is required.');
      }
      // Two boats with the same name cannot be told apart in trip, manifest
      // and verification screens, so keep names unique.
      if (boats.some(b => String(b.name || '').trim().toLowerCase() === name.toLowerCase())) {
        throw new Error(`A boat named "${name}" already exists.`);
      }
      // Approval requires a positive passenger capacity; reject here so a
      // submission that can never be approved is never created.
      if (passengerCapacity <= 0) {
        throw new Error('Passenger capacity must be greater than 0.');
      }
      if (cargoCapacity < 0) {
        throw new Error('Cargo capacity must be 0 or greater.');
      }
      if (cargoCapacity > maxLoadKg) {
        throw new Error(`Cargo capacity (${cargoCapacity} kg) cannot exceed maximum load (${maxLoadKg} kg).`);
      }
      const avgPassengerWeightKg = 65; // DEFAULT_PASSENGER_WEIGHT_KG from loadService
      const minRequiredLoadKg = passengerCapacity * avgPassengerWeightKg;
      if (maxLoadKg < minRequiredLoadKg) {
        throw new Error(`Max load (${maxLoadKg} kg) must be at least passenger capacity (${passengerCapacity}) × avg weight (${avgPassengerWeightKg} kg) = ${minRequiredLoadKg} kg.`);
      }
      // Owners may only register boats for themselves, and every admin-controlled
      // field (verification, operator, terminal, discounts) stays admin-only.
      const isOwner = session.role === 'boat_owner';
      const newBoat = {
        id: 'boat_' + Math.random().toString(36).substring(2, 9),
        name,
        owner_id: isOwner ? session.user_id : (data.owner_id || null),
        operator_id: isOwner ? null : (data.operator_id || null),
        boat_type: data.boat_type || 'Normal',
        registration_type: isOwner ? null : (data.registration_type || null),
        registration_status: isOwner ? 'Pending' : (data.registration_status || 'Pending'),
        verified_by: isOwner ? null : (data.verified_by || null),
        remarks: isOwner ? '' : (data.remarks || ''),
        passenger_capacity: passengerCapacity,
        cargo_capacity: cargoCapacity,
        max_load_kg: maxLoadKg,
        boat_status: isOwner ? 'Active' : (data.boat_status || 'Active'),
        submitted_at: isOwner ? new Date().toISOString() : (data.submitted_at || null),
        resubmission_count: isOwner ? 0 : (parseInt(data.resubmission_count) || 0),
        home_terminal_id: isOwner ? null : (data.home_terminal_id || null),
        discount_rates: isOwner ? null : (data.discount_rates || null),
        created_at: new Date().toISOString()
      };
      boats.push(newBoat);
      api._set('boats', boats);
      logAuditAction(session, 'CREATE', 'boat', newBoat.id, { name: newBoat.name, owner_id: newBoat.owner_id });
      return newBoat;
    },
    async verify(id, data, csrfToken) {
      // FUTURE: PATCH /api/boats/:id/verify
      const session = api._requireRole('administrator');
      api._requireCSRF(csrfToken);
      const boats = api._get('boats') || [];
      const idx = boats.findIndex(b => b.id === id);
      if (idx === -1) throw new Error('Boat not found.');

      if (data.registration_status === 'Rejected' && !String(data.remarks || '').trim()) {
        throw new Error('A reason is required when rejecting a boat registration.');
      }

      if (data.registration_status === 'Verified') {
        const docs = (api._get('boat_documents') || []).filter(d => d.boat_id === id);
        if (docs.length === 0) throw new Error('Cannot approve a boat with no submitted documents.');

        // Validate required fields for approval
        const boat = boats[idx];
        if (!boat.boat_type || boat.boat_type.trim() === '') {
          throw new Error('Boat type is required before approval.');
        }
        if (!boat.passenger_capacity || boat.passenger_capacity <= 0) {
          throw new Error('Passenger capacity must be greater than 0.');
        }
        if (!boat.max_load_kg || boat.max_load_kg <= 0) {
          throw new Error('Maximum load (kg) must be greater than 0.');
        }
        const regType = data.registration_type || boat.registration_type;
        if (!regType || regType.trim() === '') {
          throw new Error('Registration type (Franchised/Licensed) is required before approval.');
        }

        const operatorId = data.operator_id !== undefined ? data.operator_id : boats[idx].operator_id;
        const operator = (api._get('users') || []).find(u => u.id === operatorId);
        if (!operator || operator.role !== 'boat_operator' || operator.status !== 'Active') {
          throw new Error('Assign an active boat operator before approving.');
        }
      }

      const oldData = { ...boats[idx] };
      boats[idx] = {
        ...boats[idx],
        registration_status: data.registration_status,
        registration_type: data.registration_type || boats[idx].registration_type,
        verified_by: data.verified_by,
        remarks: data.remarks || '',
        operator_id: data.operator_id !== undefined ? data.operator_id : boats[idx].operator_id,
        // Approving must not silently lift an existing suspension.
        boat_status: data.registration_status === 'Verified' && boats[idx].boat_status !== 'Suspended'
          ? 'Active'
          : boats[idx].boat_status
      };
      api._set('boats', boats);
      // Tell the owner their registration moved — the operator and passengers
      // get notified elsewhere; the owner is the one who submitted it.
      const notifs = api._get('notifications') || [];
      if (data.registration_status === 'Verified') {
        notifs.push({ id: 'notif_' + Math.random().toString(36).substring(2, 9), user_id: boats[idx].owner_id, type: 'Boat', message: `Your boat ${boats[idx].name} has been verified and approved.`, link: '/owner/my-boats.html', is_read: false, created_at: new Date().toISOString() });
      } else if (data.registration_status === 'Rejected') {
        notifs.push({ id: 'notif_' + Math.random().toString(36).substring(2, 9), user_id: boats[idx].owner_id, type: 'Boat', message: `Your boat ${boats[idx].name} registration was rejected: ${data.remarks || 'no reason provided'}.`, link: '/owner/my-boats.html', is_read: false, created_at: new Date().toISOString() });
      }
      api._set('notifications', notifs);
      logAuditAction(session, 'VERIFY', 'boat', id, { newStatus: data.registration_status, changes: data, previous: oldData });
      return boats[idx];
    },
    async updateStatus(id, boat_status, reason = null, csrfToken) {
      // FUTURE: PATCH /api/boats/:id/status
      // Both the port manager (port operations) and the administrator
      // (fleet/safety oversight) may suspend or reactivate a boat.
      const session = api._requireAnyRole(['administrator', 'port_manager']);
      api._requireCSRF(csrfToken);
      const boats = api._get('boats') || [];
      const idx = boats.findIndex(b => b.id === id);
      if (idx === -1) throw new Error('Boat not found.');
      const oldStatus = boats[idx].boat_status;
      boats[idx].boat_status = boat_status;
      api._set('boats', boats);

      const trips = api._get('trips') || [];
      const manifests = api._get('manifests') || [];
      const passengers = api._get('passengers') || [];
      const notifs = api._get('notifications') || [];
      let tripsChanged = false;
      let notified = false;

      const notify = (userId, message, link) => {
        if (!userId) return;
        notifs.push({ id: 'notif_' + Math.random().toString(36).substring(2, 9), user_id: userId, type: 'Trip', message, link, is_read: false, created_at: new Date().toISOString() });
        notified = true;
      };

      if (boat_status === 'Suspended') {
        const holdReason = reason || 'Boat suspended';
        trips.forEach(t => {
          // Clear any live departure announcement on a suspended boat.
          if (t.boat_id === id && t.departing_announced) {
            t.departing_announced = false;
            t.departing_announced_at = null;
            t.updated_at = new Date().toISOString();
            tripsChanged = true;
          }
          // Only trips that were actually scheduled (not already manually held) are
          // marked as suspension-held, so reactivation releases only these.
          // A manually held trip keeps its manual hold_reason and stays Held.
          if (t.boat_id === id && t.trip_status === 'Scheduled' && !t.held_reason) {
            t.trip_status = 'Held';
            t.held_reason = holdReason;
            // Marker so reactivation releases only trips this suspension held.
            t.held_by_boat_suspension = true;
            t.departing_announced = false;
            t.departing_announced_at = null;
            t.updated_at = new Date().toISOString();
            t.approval_revision = (t.approval_revision || 0) + 1;
            tripsChanged = true;

            manifests.filter(m => m.trip_id === t.id).forEach(m => {
              const p = passengers.find(x => x.id === m.passenger_id);
              notify(p && p.user_id, `Your trip on ${boats[idx].name} has been placed on hold because the boat was suspended. Reason: ${holdReason}`, '/passenger/my-trips.html');
            });
            notify(boats[idx].operator_id, `Trip ${t.id} on ${boats[idx].name} has been placed on hold because the boat was suspended. Reason: ${holdReason}`, '/operator/trips.html');
          }
        });
        notify(boats[idx].owner_id, `Your boat ${boats[idx].name} has been suspended. Reason: ${holdReason}`, '/owner/my-boats.html');
      } else if (boat_status === 'Active') {
        // Reactivating releases only trips this suspension held (held_by_boat_suspension=true).
        // Manually held trips (held_by_boat_suspension=false) stay Held for the manager to review.
        // This preserves manual hold reasons even if suspension/reactivation occurs.
        trips.forEach(t => {
          if (t.boat_id === id && t.trip_status === 'Held' && t.held_by_boat_suspension) {
            t.trip_status = 'Scheduled';
            t.held_reason = null;
            t.held_by_boat_suspension = false;
            t.updated_at = new Date().toISOString();
            t.approval_revision = (t.approval_revision || 0) + 1;
            tripsChanged = true;

            manifests.filter(m => m.trip_id === t.id).forEach(m => {
              const p = passengers.find(x => x.id === m.passenger_id);
              notify(p && p.user_id, `Your trip on ${boats[idx].name} is scheduled again now that the boat is active.`, '/passenger/my-trips.html');
            });
            notify(boats[idx].operator_id, `Trip ${t.id} on ${boats[idx].name} is scheduled again — the boat is active.`, '/operator/trips.html');
          }
        });
        notify(boats[idx].owner_id, `Your boat ${boats[idx].name} is active again — it can operate now.`, '/owner/my-boats.html');
      }

      if (tripsChanged) api._set('trips', trips);
      if (notified) api._set('notifications', notifs);
      logAuditAction(session, 'UPDATE_STATUS', 'boat', id, { oldStatus, newStatus: boat_status, reason });
      return boats[idx];
    },
    async update(id, data, csrfToken) {
      // FUTURE: PUT /api/boats/:id
      const session = api._requireAnyRole(['administrator', 'boat_owner']);
      api._requireCSRF(csrfToken);
      const boats = api._get('boats') || [];
      const idx = boats.findIndex(b => b.id === id);
      if (idx === -1) throw new Error('Boat not found.');
      const oldData = { ...boats[idx] };

      if (session.role === 'boat_owner') {
        if (boats[idx].owner_id !== session.user_id) {
          throw new Error('Forbidden: you can only edit your own boats.');
        }
        if (!['Pending', 'Rejected'].includes(boats[idx].registration_status)) {
          throw new Error('Verified boats are locked for editing.');
        }

        const name = data.name !== undefined ? String(data.name).trim() : boats[idx].name;
        if (!name) throw new Error('Boat name is required.');
        if (boats.some((b, i) => i !== idx && String(b.name || '').trim().toLowerCase() === name.toLowerCase())) {
          throw new Error(`A boat named "${name}" already exists.`);
        }
        const passengerCapacity = data.passenger_capacity !== undefined ? parseInt(data.passenger_capacity) : boats[idx].passenger_capacity;
        const cargoCapacity = data.cargo_capacity !== undefined ? parseInt(data.cargo_capacity) : boats[idx].cargo_capacity;
        const maxLoadKg = data.max_load_kg !== undefined ? parseInt(data.max_load_kg) : boats[idx].max_load_kg;
        if (!Number.isFinite(passengerCapacity) || passengerCapacity <= 0) {
          throw new Error('Passenger capacity must be greater than 0.');
        }
        if (!Number.isFinite(cargoCapacity) || cargoCapacity < 0) {
          throw new Error('Cargo capacity must be 0 or greater.');
        }
        if (!Number.isFinite(maxLoadKg) || maxLoadKg <= 0) {
          throw new Error('Maximum load (kg) must be greater than 0.');
        }
        if (cargoCapacity > maxLoadKg) {
          throw new Error(`Cargo capacity (${cargoCapacity} kg) cannot exceed maximum load (${maxLoadKg} kg).`);
        }
        const avgPassengerWeightKg = 65;
        const minRequiredLoadKg = passengerCapacity * avgPassengerWeightKg;
        if (maxLoadKg < minRequiredLoadKg) {
          throw new Error(`Max load (${maxLoadKg} kg) must be at least passenger capacity (${passengerCapacity}) × avg weight (${avgPassengerWeightKg} kg) = ${minRequiredLoadKg} kg.`);
        }

        const wasRejected = boats[idx].registration_status === 'Rejected';
        boats[idx] = {
          ...boats[idx],
          name,
          boat_type: data.boat_type !== undefined ? data.boat_type : boats[idx].boat_type,
          passenger_capacity: passengerCapacity,
          cargo_capacity: cargoCapacity,
          max_load_kg: maxLoadKg,
          registration_status: 'Pending',
          // Keep the admin's rejection remarks; the owner's resubmission is the response.
          resubmission_count: wasRejected ? (boats[idx].resubmission_count || 0) + 1 : (boats[idx].resubmission_count || 0),
          submitted_at: new Date().toISOString()
        };
        api._set('boats', boats);
        logAuditAction(session, 'UPDATE', 'boat', id, { changes: data, previous: oldData });
        return boats[idx];
      }

      if (data.name !== undefined) {
        const adminName = String(data.name).trim();
        if (!adminName) throw new Error('Boat name is required.');
        if (boats.some((b, i) => i !== idx && String(b.name || '').trim().toLowerCase() === adminName.toLowerCase())) {
          throw new Error(`A boat named "${adminName}" already exists.`);
        }
        data.name = adminName;
      }
      const passengerCapacity = data.passenger_capacity !== undefined ? parseInt(data.passenger_capacity) : boats[idx].passenger_capacity;
      const maxLoadKg = data.max_load_kg !== undefined ? parseInt(data.max_load_kg) : boats[idx].max_load_kg;
      const avgPassengerWeightKg = 65;
      const minRequiredLoadKg = passengerCapacity * avgPassengerWeightKg;
      if (maxLoadKg < minRequiredLoadKg) {
        throw new Error(`Max load (${maxLoadKg} kg) must be at least passenger capacity (${passengerCapacity}) × avg weight (${avgPassengerWeightKg} kg) = ${minRequiredLoadKg} kg.`);
      }
      boats[idx] = {
        ...boats[idx],
        ...data,
        passenger_capacity: data.passenger_capacity !== undefined ? parseInt(data.passenger_capacity) : boats[idx].passenger_capacity,
        cargo_capacity: data.cargo_capacity !== undefined ? parseInt(data.cargo_capacity) : boats[idx].cargo_capacity,
        max_load_kg: data.max_load_kg !== undefined ? parseInt(data.max_load_kg) : boats[idx].max_load_kg,
        home_terminal_id: data.home_terminal_id !== undefined ? data.home_terminal_id : boats[idx].home_terminal_id,
        discount_rates: data.discount_rates !== undefined ? data.discount_rates : boats[idx].discount_rates,
        resubmission_count: data.resubmission_count !== undefined ? parseInt(data.resubmission_count) : (boats[idx].resubmission_count || 0)
      };
      api._set('boats', boats);
      logAuditAction(session, 'UPDATE', 'boat', id, { changes: data, previous: oldData });
      return boats[idx];
    }
  },

  // --- Boat Documents ---
  boatDocuments: {
    async listByBoat(boatId) {
      // FUTURE: GET /api/boats/:boatId/documents
      const docs = api._get('boat_documents') || [];
      return docs.filter(d => d.boat_id === boatId);
    },
    async create(data) {
      // FUTURE: POST /api/boats/:boatId/documents
      const session = api._requireAnyRole(['administrator', 'boat_owner']);
      const boat = (api._get('boats') || []).find(b => b.id === data.boat_id);
      if (session.role === 'boat_owner') {
        if (!boat || boat.owner_id !== session.user_id) {
          throw new Error('Forbidden: you can only attach documents to your own boats.');
        }
        if (!['Pending', 'Rejected'].includes(boat.registration_status)) {
          throw new Error('Verified boats are locked for editing.');
        }
      }
      const docs = api._get('boat_documents') || [];
      if (docs.filter(d => d.boat_id === data.boat_id).length >= 6) {
        throw new Error('Maximum of 6 documents per boat allowed.');
      }
      if (data.data_url !== undefined && data.data_url !== null && data.data_url !== '') {
        const rawUrl = String(data.data_url);
        const match = /^data:(image\/jpeg|image\/png|image\/webp|application\/pdf);base64,([A-Za-z0-9+/=\s]*)$/i.exec(rawUrl);
        if (!match) {
          throw new Error('Unsupported document file type. Only JPG, PNG, WebP, and PDF are allowed.');
        }
        const b64 = match[2].replace(/\s+/g, '');
        const padding = b64.endsWith('==') ? 2 : (b64.endsWith('=') ? 1 : 0);
        const byteSize = Math.floor((b64.length * 3) / 4) - padding;
        if (byteSize > 1024 * 1024) {
          throw new Error('Document file exceeds the 1 MB size limit.');
        }
      }
      const newDoc = {
        id: 'doc_' + Math.random().toString(36).substring(2, 9),
        boat_id: data.boat_id,
        doc_type: data.doc_type || 'Permit',
        file_name: data.file_name,
        // Keep the uploaded evidence instead of discarding it — the file name
        // alone is not reviewable during verification.
        data_url: data.data_url || null,
        uploaded_at: new Date().toISOString()
      };
      docs.push(newDoc);
      api._set('boat_documents', docs);
      logAuditAction(session, 'CREATE', 'boat_document', newDoc.id, { boat_id: newDoc.boat_id, file_name: newDoc.file_name });
      return newDoc;
    },
    async delete(id, csrfToken) {
      // FUTURE: DELETE /api/boats/:boatId/documents/:id
      const session = api._requireAnyRole(['administrator', 'boat_owner']);
      api._requireCSRF(csrfToken);
      const docs = api._get('boat_documents') || [];
      const idx = docs.findIndex(d => d.id === id);
      if (idx === -1) throw new Error('Document not found.');
      const doc = docs[idx];

      if (session.role === 'boat_owner') {
        const boat = (api._get('boats') || []).find(b => b.id === doc.boat_id);
        if (!boat || boat.owner_id !== session.user_id) {
          throw new Error('Forbidden: you can only remove documents from your own boats.');
        }
        if (!['Pending', 'Rejected'].includes(boat.registration_status)) {
          throw new Error('Verified boats are locked for editing.');
        }
      }

      docs.splice(idx, 1);
      api._set('boat_documents', docs);
      logAuditAction(session, 'DELETE', 'boat_document', id, { boat_id: doc.boat_id, file_name: doc.file_name });
      return true;
    }
  },

  // --- Terminals ---
  terminals: {
    // Missing coordinates are allowed, but partial or out-of-range ones break Leaflet.
    // Returns null to indicate "don't update coordinates", or {lat, lng} if both provided and valid.
    _coords(lat, lng) {
      const hasLat = lat !== undefined && lat !== null && String(lat).trim() !== '';
      const hasLng = lng !== undefined && lng !== null && String(lng).trim() !== '';
      if (!hasLat && !hasLng) return { lat: null, lng: null }; // Explicitly clear both
      if (!hasLat || !hasLng) return null; // Partial - don't update
      const latNum = parseFloat(lat);
      const lngNum = parseFloat(lng);
      if (!Number.isFinite(latNum) || latNum < -90 || latNum > 90) {
        throw new Error('Latitude must be a number between -90 and 90.');
      }
      if (!Number.isFinite(lngNum) || lngNum < -180 || lngNum > 180) {
        throw new Error('Longitude must be a number between -180 and 180.');
      }
      return { lat: latNum, lng: lngNum };
    },
    async list() {
      // FUTURE: GET /api/terminals
      return api._get('terminals') || [];
    },
    async listBoats(terminalId) {
      // FUTURE: GET /api/terminals/:id/boats
      const boats = api._get('boats') || [];
      return boats.filter(b => b.home_terminal_id === terminalId);
    },
    async create(data, csrfToken) {
      // FUTURE: POST /api/terminals
      const session = api._requireRole('administrator');
      api._requireCSRF(csrfToken);
      const terminals = api._get('terminals') || [];
      const coords = api.terminals._coords(data.lat, data.lng);
      const newTerm = {
        id: 'term_' + Math.random().toString(36).substring(2, 9),
        name: data.name,
        location: data.location,
        coast_guard_personnel: data.coast_guard_personnel || 'PCG Officer',
        lat: coords?.lat ?? null,
        lng: coords?.lng ?? null
      };
      terminals.push(newTerm);
      api._set('terminals', terminals);
      logAuditAction(session, 'CREATE', 'terminal', newTerm.id, { name: newTerm.name, location: newTerm.location });
      return newTerm;
    },
    async update(id, data, csrfToken) {
      // FUTURE: PUT /api/terminals/:id
      const session = api._requireRole('administrator');
      api._requireCSRF(csrfToken);
      const terminals = api._get('terminals') || [];
      const idx = terminals.findIndex(t => t.id === id);
      if (idx === -1) throw new Error('Terminal not found.');
      const oldData = { ...terminals[idx] };
      if (data.lat !== undefined || data.lng !== undefined) {
        const coords = api.terminals._coords(data.lat, data.lng);
        if (coords) {
          data = { ...data, lat: coords.lat, lng: coords.lng };
        } else {
          // Partial coordinates provided - don't update them
          delete data.lat;
          delete data.lng;
        }
      }
      terminals[idx] = { ...terminals[idx], ...data };
      api._set('terminals', terminals);
      logAuditAction(session, 'UPDATE', 'terminal', id, { changes: data, previous: oldData });
      return terminals[idx];
    },
    async delete(id, csrfToken) {
      // FUTURE: DELETE /api/terminals/:id
      const session = api._requireRole('administrator');
      api._requireCSRF(csrfToken);
      const routes = api._get('routes') || [];
      const routeIds = routes
        .filter(r => r.origin_terminal_id === id || r.destination_terminal_id === id)
        .map(r => r.id);
      if (routeIds.length > 0) {
        throw new Error('Cannot delete terminal associated with active routes.');
      }
      const trips = api._get('trips') || [];
      if (trips.some(t => routeIds.includes(t.route_id))) {
        throw new Error('Cannot delete terminal: trips are using routes that reference it.');
      }
      const manifests = api._get('manifests') || [];
      const tripIds = trips.filter(t => routeIds.includes(t.route_id)).map(t => t.id);
      if (manifests.some(m => tripIds.includes(m.trip_id))) {
        throw new Error('Cannot delete terminal: manifests exist for trips using routes that reference it.');
      }
      const boats = api._get('boats') || [];
      if (boats.some(b => b.home_terminal_id === id)) {
        throw new Error('Cannot delete terminal: boats are assigned to it.');
      }
      let terminals = api._get('terminals') || [];
      const deletedTerm = terminals.find(t => t.id === id);
      terminals = terminals.filter(t => t.id !== id);
      api._set('terminals', terminals);
      logAuditAction(session, 'DELETE', 'terminal', id, { name: deletedTerm?.name });
      return true;
    }
  },

  // --- Routes ---
  routes: {
    async list() {
      // FUTURE: GET /api/routes
      return api._get('routes') || [];
    },
    async create(data, csrfToken) {
      // FUTURE: POST /api/routes
      const session = api._requireRole('administrator');
      api._requireCSRF(csrfToken);
      if (data.origin_terminal_id === data.destination_terminal_id) {
        throw new Error('Origin and destination terminals must be different.');
      }
      const terminals = api._get('terminals') || [];
      const originTerm = terminals.find(t => t.id === data.origin_terminal_id);
      const destTerm = terminals.find(t => t.id === data.destination_terminal_id);
      if (!originTerm) throw new Error('Origin terminal not found.');
      if (!destTerm) throw new Error('Destination terminal not found.');
      const routes = api._get('routes') || [];
      if (routes.some(r =>
        (r.origin_terminal_id === data.origin_terminal_id && r.destination_terminal_id === data.destination_terminal_id) ||
        (r.origin_terminal_id === data.destination_terminal_id && r.destination_terminal_id === data.origin_terminal_id)
      )) {
        throw new Error('Route already exists (including reverse direction).');
      }
      const fare = data.fare !== undefined && data.fare !== '' ? parseFloat(data.fare) : 100.00;
      if (!Number.isFinite(fare) || fare <= 0) {
        throw new Error('Fare must be a positive number.');
      }
      const validRouteTypes = ['Passenger', 'Cargo', 'Mixed'];
      const routeType = data.route_type || 'Passenger';
      if (!validRouteTypes.includes(routeType)) {
        throw new Error('Route type must be Passenger, Cargo, or Mixed.');
      }
      const estDuration = data.est_duration_min !== undefined && data.est_duration_min !== ''
        ? parseInt(data.est_duration_min, 10)
        : 30;
      if (!Number.isFinite(estDuration) || estDuration <= 0) {
        throw new Error('Estimated duration must be a positive number of minutes.');
      }
      const discountRates = data.discount_rates ?? null;
      if (discountRates !== null && discountRates !== undefined) {
        const validKeys = ['senior', 'pwd', 'student'];
        for (const key of Object.keys(discountRates)) {
          if (!validKeys.includes(key)) {
            throw new Error(`Invalid discount key: ${key}. Valid keys: senior, pwd, student`);
          }
          const val = discountRates[key];
          if (typeof val !== 'number' || !Number.isFinite(val) || val < 0 || val > 100) {
            throw new Error(`Discount rate for ${key} must be a number between 0 and 100.`);
          }
        }
      }
      const newRoute = {
        id: 'rte_' + Math.random().toString(36).substring(2, 9),
        origin_terminal_id: data.origin_terminal_id,
        destination_terminal_id: data.destination_terminal_id,
        route_type: routeType,
        fare,
        est_duration_min: estDuration,
        discount_rates: discountRates
      };
      routes.push(newRoute);
      api._set('routes', routes);
      logAuditAction(session, 'CREATE', 'route', newRoute.id, { origin: newRoute.origin_terminal_id, destination: newRoute.destination_terminal_id, fare: newRoute.fare });
      return newRoute;
    },
    async update(id, data, csrfToken) {
      // FUTURE: PUT /api/routes/:id
      const session = api._requireRole('administrator');
      api._requireCSRF(csrfToken);
      const routes = api._get('routes') || [];
      const idx = routes.findIndex(r => r.id === id);
      if (idx === -1) throw new Error('Route not found.');
      const oldData = { ...routes[idx] };
      const origin = data.origin_terminal_id !== undefined ? data.origin_terminal_id : routes[idx].origin_terminal_id;
      const destination = data.destination_terminal_id !== undefined ? data.destination_terminal_id : routes[idx].destination_terminal_id;
      if (origin === destination) {
        throw new Error('Origin and destination terminals must be different.');
      }
      // Validate terminals exist
      const terminals = api._get('terminals') || [];
      if (!terminals.find(t => t.id === origin)) throw new Error('Origin terminal not found.');
      if (!terminals.find(t => t.id === destination)) throw new Error('Destination terminal not found.');
      if (routes.some(r =>
        r.id !== id && (
          (r.origin_terminal_id === origin && r.destination_terminal_id === destination) ||
          (r.origin_terminal_id === destination && r.destination_terminal_id === origin)
        )
      )) {
        throw new Error('Route already exists (including reverse direction).');
      }
      const fare = data.fare !== undefined ? parseFloat(data.fare) : routes[idx].fare;
      if (!Number.isFinite(fare) || fare <= 0) throw new Error('Fare must be a positive number.');
      const validRouteTypes = ['Passenger', 'Cargo', 'Mixed'];
      const routeType = data.route_type !== undefined ? data.route_type : routes[idx].route_type;
      if (!validRouteTypes.includes(routeType)) {
        throw new Error('Route type must be Passenger, Cargo, or Mixed.');
      }
      // If route_type is changing, validate against existing trips' boats
      if (data.route_type !== undefined && data.route_type !== routes[idx].route_type) {
        const trips = api._get('trips') || [];
        const boats = api._get('boats') || [];
        const affectedTrips = trips.filter(t => t.route_id === id && t.trip_status !== 'Cancelled' && t.trip_status !== 'Arrived' && t.trip_status !== 'Held');
        for (const trip of affectedTrips) {
          const boat = boats.find(b => b.id === trip.boat_id);
          if (boat) {
            const boatType = boat.boat_type || 'Normal';
            // Cargo boats can only go on Cargo or Mixed routes
            if (boatType === 'Cargo' && routeType === 'Passenger') {
              throw new Error(`Cannot change route to Passenger-only: trip ${trip.id} uses cargo boat "${boat.name}".`);
            }
            // Passenger-only boats (Normal) cannot go on Cargo-only routes
            if (boatType === 'Normal' && routeType === 'Cargo') {
              throw new Error(`Cannot change route to Cargo-only: trip ${trip.id} uses passenger boat "${boat.name}".`);
            }
            // Fast craft typically for passenger routes
            if (boatType === 'Fast Craft' && routeType === 'Cargo') {
              throw new Error(`Cannot change route to Cargo-only: trip ${trip.id} uses fast craft "${boat.name}".`);
            }
          }
        }
      }
      // Validate discount_rates if provided
      const discountRates = data.discount_rates !== undefined ? data.discount_rates : routes[idx].discount_rates;
      if (discountRates !== null && discountRates !== undefined) {
        const validKeys = ['senior', 'pwd', 'student'];
        for (const key of Object.keys(discountRates)) {
          if (!validKeys.includes(key)) {
            throw new Error(`Invalid discount key: ${key}. Valid keys: senior, pwd, student`);
          }
          const val = discountRates[key];
          if (typeof val !== 'number' || val < 0 || val > 100) {
            throw new Error(`Discount rate for ${key} must be a number between 0 and 100.`);
          }
        }
      }
      routes[idx] = { ...routes[idx], ...data, origin_terminal_id: origin, destination_terminal_id: destination, route_type: routeType, discount_rates: discountRates || {}, fare };
      api._set('routes', routes);
      logAuditAction(session, 'UPDATE', 'route', id, { changes: data, previous: oldData });
      return routes[idx];
    },
    async delete(id, csrfToken) {
      // FUTURE: DELETE /api/routes/:id
      const session = api._requireRole('administrator');
      api._requireCSRF(csrfToken);
      const trips = api._get('trips') || [];
      if (trips.some(t => t.route_id === id)) {
        throw new Error('Cannot delete route: trips are still using it.');
      }
      let routes = api._get('routes') || [];
      const deletedRoute = routes.find(r => r.id === id);
      routes = routes.filter(r => r.id !== id);
      api._set('routes', routes);
      logAuditAction(session, 'DELETE', 'route', id, { origin: deletedRoute?.origin_terminal_id, destination: deletedRoute?.destination_terminal_id });
      return true;
    }
  },

  // --- Trips ---
  _assertBoatActive(boatId, action) {
    const boat = (api._get('boats') || []).find(b => b.id === boatId);
    if (!boat) throw new Error('Boat not found.');
    if (boat.boat_status === 'Active') return boat;
    const held = (api._get('trips') || []).find(t => t.boat_id === boatId && t.held_by_boat_suspension && t.held_reason);
    const reason = held ? ` Reason: ${held.held_reason}.` : '';
    throw new Error(`Boat "${boat.name}" is ${boat.boat_status}. Reactivate it before ${action}.${reason}`);
  },

  _validateTrip(boatId, departureTime, excludeTripId = null) {
    const boats = api._get('boats') || [];
    const boat = boats.find(b => b.id === boatId);
    if (!boat) throw new Error('Boat not found.');
    if (boat.registration_status !== 'Verified' || boat.boat_status !== 'Active') {
      throw new Error('Cannot assign an unverified or suspended boat to a trip.');
    }

    const newTime = parsePhtMs(departureTime);
    if (!Number.isFinite(newTime)) throw new Error('Invalid departure time.');
    // No trips scheduled in the past (matching booking validation).
    if (newTime < Date.now()) throw new Error('Cannot schedule a trip in the past.');

    const trips = api._get('trips') || [];
    for (const t of trips) {
      if (excludeTripId && t.id === excludeTripId) continue;
      // Include Held trips in conflict check: a held trip may be released later,
      // creating a conflict if a new trip is scheduled too close.
      if (t.boat_id === boatId && t.trip_status !== 'Cancelled' && t.trip_status !== 'Arrived') {
        const existingTime = parsePhtMs(t.departure_time);
        if (Number.isFinite(existingTime) && Math.abs(newTime - existingTime) < 60 * 60 * 1000) {
          throw new Error(`Conflict: Same boat cannot have two trips within 60 minutes (${t.departure_time}).`);
        }
      }
    }
  },

  _validateBoatRouteCompatibility(boatId, routeId) {
    const boats = api._get('boats') || [];
    const routes = api._get('routes') || [];
    const boat = boats.find(b => b.id === boatId);
    const route = routes.find(r => r.id === routeId);
    if (!boat || !route) return; // Will be caught by other validation

    const boatType = boat.boat_type || 'Normal';
    const routeType = route.route_type || 'Passenger';

    // Cargo boats can only go on Cargo or Mixed routes
    if (boatType === 'Cargo' && routeType === 'Passenger') {
      throw new Error(`Cargo boat "${boat.name}" cannot be assigned to a Passenger-only route.`);
    }
    // Passenger-only boats (Normal) cannot go on Cargo-only routes
    if (boatType === 'Normal' && routeType === 'Cargo') {
      throw new Error(`Passenger boat "${boat.name}" cannot be assigned to a Cargo-only route.`);
    }
    // Fast craft typically for passenger routes
    if (boatType === 'Fast Craft' && routeType === 'Cargo') {
      throw new Error(`Fast Craft "${boat.name}" cannot be assigned to a Cargo-only route.`);
    }
},
  // Shared Haversine distance (km) and scheduled route travel time (minutes)
  // so api._estimateRouteEta and etaService.estimateRouteMinutes never drift.
  _haversineKm(lat1, lng1, lat2, lng2) {
    const R = 6371;
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLng = (lng2 - lng1) * Math.PI / 180;
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  },

  _estimateRouteMinutes(origin, dest) {
    if (!origin || !dest) return 45;
    const lat1 = Number(origin.lat), lng1 = Number(origin.lng);
    const lat2 = Number(dest.lat), lng2 = Number(dest.lng);
    if (![lat1, lng1, lat2, lng2].every(Number.isFinite)) return 45;
    const km = api._haversineKm(lat1, lng1, lat2, lng2);
    if (km <= 0.1) return 45;
    return Math.max(15, Math.round((km / 15) * 60 + 5));
  },

  // Compute a realistic scheduled arrival timestamp (Asia/Manila naive ISO) from
  // route terminal coordinates (~15 km/h bangka cruising speed + 5 min buffer).
  _estimateRouteEta(departureTime, routeId) {
    if (!departureTime) return departureTime;
    const depMs = parsePhtMs(departureTime);
    if (!Number.isFinite(depMs)) return departureTime;

    let mins = 45;
    const route = (api._get('routes') || []).find(r => r.id === routeId);
    if (route) {
      const terminals = api._get('terminals') || [];
      const origin = terminals.find(t => t.id === route.origin_terminal_id);
      const dest = terminals.find(t => t.id === route.destination_terminal_id);
      mins = api._estimateRouteMinutes(origin, dest);
    }

    const pht = new Date(depMs + mins * 60000 + 8 * 60 * 60 * 1000);
    const pad = (n) => String(n).padStart(2, '0');
    return `${pht.getUTCFullYear()}-${pad(pht.getUTCMonth() + 1)}-${pad(pht.getUTCDate())}T${pad(pht.getUTCHours())}:${pad(pht.getUTCMinutes())}:${pad(pht.getUTCSeconds())}`;
  },

  // --- Trips ---
  trips: {
    async list() {
      // FUTURE: GET /api/trips
      return api._get('trips') || [];
    },
    async create(data, csrfToken) {
      // FUTURE: POST /api/trips
      const session = api._requireRole('port_manager');
      api._requireCSRF(csrfToken);
      api._validateTrip(data.boat_id, data.departure_time);
      api._validateBoatRouteCompatibility(data.boat_id, data.route_id);
      const boats = api._get('boats') || [];
      const boat = boats.find(b => b.id === data.boat_id);
      const requiredPassengers = (data.required_passengers === undefined || data.required_passengers === null || data.required_passengers === '')
        ? 10
        : parseInt(data.required_passengers, 10);
      if (!Number.isFinite(requiredPassengers) || requiredPassengers < 1) {
        throw new Error('Required passengers must be at least 1.');
      }
      if (boat && requiredPassengers > boat.passenger_capacity) {
        throw new Error(`Required passengers (${requiredPassengers}) exceeds boat capacity (${boat.passenger_capacity}).`);
      }
      const trips = api._get('trips') || [];
      const resolvedEta = (data.eta && data.eta !== data.departure_time)
        ? data.eta
        : api._estimateRouteEta(data.departure_time, data.route_id);
      const newTrip = {
        id: 'trp_' + Math.random().toString(36).substring(2, 9),
        boat_id: data.boat_id,
        route_id: data.route_id,
        departure_time: data.departure_time,
        required_passengers: requiredPassengers,
        eta: resolvedEta,
        trip_status: data.trip_status || 'Scheduled',
        held_reason: data.held_reason || null,
        crew_member_ids: data.crew_member_ids || [],
        created_by: data.created_by || null,
        created_at: data.created_at || new Date().toISOString(),
        updated_at: data.updated_at || new Date().toISOString()
      };
      trips.push(newTrip);
      api._set('trips', trips);
      logAuditAction(session, 'CREATE', 'trip', newTrip.id, { boat_id: newTrip.boat_id, route_id: newTrip.route_id, departure_time: newTrip.departure_time });
      return newTrip;
    },
    async updateStatus(id, trip_status, held_reason = null, csrfToken) {
      // FUTURE: PATCH /api/trips/:id/status
      const session = api._requireRole('port_manager');
      api._requireCSRF(csrfToken);
      const trips = api._get('trips') || [];
      const idx = trips.findIndex(t => t.id === id);
      if (idx === -1) throw new Error('Trip not found.');
      
      const trip = trips[idx];
      const previousStatus = trip.trip_status;
      const previousHeldReason = trip.held_reason;

      // Suspension is a hard stop for releasing a held trip or departing. Checked
      // in the shared transition so every caller (pages, markDeparted) is covered.
      if (trip_status === 'Scheduled' || trip_status === 'Departed') {
        api._assertBoatActive(trip.boat_id, trip_status === 'Departed' ? 'departing' : 'releasing the trip');
      }

      // Departure requires a valid coast guard approval for the current schedule
      // revision (a hold or schedule edit bumps approval_revision and invalidates
      // the old clearance). Centralized here so updateStatus and markDeparted share
      // a single source of truth.
      if (trip_status === 'Departed') {
        const approvals = api._get('departure_approvals') || [];
        const latest = approvals
          .filter(a => a.trip_id === id)
          .sort((a, b) => new Date(b.recorded_at) - new Date(a.recorded_at))[0];
        if (!latest || latest.decision !== 'Approved') {
          throw new Error('Departure approval required.');
        }
        if ((latest.trip_revision || 0) !== (trip.approval_revision || 0)) {
          throw new Error('Departure approval is no longer valid. Get a new coast guard approval.');
        }
      }

      trip.trip_status = trip_status;
      if (held_reason !== undefined) {
        trip.held_reason = held_reason;
      }
      // A hold invalidates any earlier coast guard clearance.
      if (trip_status === 'Held') {
        trip.approval_revision = (trip.approval_revision || 0) + 1;
        trip.departing_announced = false;
        trip.departing_announced_at = null;
      }
      if (trip_status === 'Cancelled' || trip_status === 'Delayed') {
        trip.departing_announced = false;
        trip.departing_announced_at = null;
      }
      if (trip_status === 'Departed') {
        trip.departed_at = new Date().toISOString();
        const manifests = api._get('manifests') || [];
        const passengers = api._get('passengers') || [];
        const notifs = api._get('notifications') || [];
        manifests.filter(m => m.trip_id === id).forEach(m => {
          const p = passengers.find(x => x.id === m.passenger_id);
          if (p && p.user_id) notifs.push({ id: 'notif_' + Math.random().toString(36).substring(2, 9), user_id: p.user_id, type: 'Trip', message: 'Your trip has departed.', link: '/passenger/my-trips.html', is_read: false, created_at: new Date().toISOString() });
        });
        api._set('notifications', notifs);
      } else if (trip_status === 'Arrived') {
        const departedAt = trip.departed_at ? new Date(trip.departed_at).getTime() : 0;
        if (departedAt && Date.now() - departedAt < 10000) {
          throw new Error('Trip cannot arrive immediately after departure. Please allow transit time.');
        }
        trip.arrived_at = new Date().toISOString();
        trip.departing_announced = false;
        trip.departing_announced_at = null;
      } else if (trip_status === 'Scheduled') {
        // Trip released from hold - notify with previous hold reason
        if (previousStatus === 'Held') {
          // Releasing from hold does NOT increment approval_revision;
          // the hold already invalidated prior approval.
          // A new approval is required for departure.
          const manifests = api._get('manifests') || [];
          const passengers = api._get('passengers') || [];
          const notifs = api._get('notifications') || [];
          const reason = previousHeldReason || 'No reason provided';
          manifests.filter(m => m.trip_id === id).forEach(m => {
            const p = passengers.find(x => x.id === m.passenger_id);
            if (p && p.user_id) notifs.push({ id: 'notif_' + Math.random().toString(36).substring(2, 9), user_id: p.user_id, type: 'Trip', message: 'Your trip has been released from hold. Reason for hold: ' + reason, link: '/passenger/my-trips.html', is_read: false, created_at: new Date().toISOString() });
          });
          api._set('notifications', notifs);
        }
        trip.held_reason = null;
      }
      // Notify on hold
      if (trip_status === 'Held' && previousStatus !== 'Held') {
        const manifests = api._get('manifests') || [];
        const passengers = api._get('passengers') || [];
        const notifs = api._get('notifications') || [];
        const reason = held_reason || 'No reason provided';
        manifests.filter(m => m.trip_id === id).forEach(m => {
          const p = passengers.find(x => x.id === m.passenger_id);
          if (p && p.user_id) notifs.push({ id: 'notif_' + Math.random().toString(36).substring(2, 9), user_id: p.user_id, type: 'Trip', message: 'Your trip has been placed on hold. Reason: ' + reason, link: '/passenger/my-trips.html', is_read: false, created_at: new Date().toISOString() });
        });
        // Also notify boat operator/crew if possible
        const boats = api._get('boats') || [];
        const boat = boats.find(b => b.id === trip.boat_id);
        if (boat && boat.operator_id) {
          const users = api._get('users') || [];
          const operator = users.find(u => u.id === boat.operator_id);
          if (operator) {
            notifs.push({ id: 'notif_' + Math.random().toString(36).substring(2, 9), user_id: operator.id, type: 'Trip', message: 'Trip ' + trip.id + ' has been placed on hold. Reason: ' + reason, link: '/operator/trips.html', is_read: false, created_at: new Date().toISOString() });
          }
        }
        api._set('notifications', notifs);
      }
      trip.updated_at = new Date().toISOString();
      api._set('trips', trips);
      logAuditAction(session, 'UPDATE_STATUS', 'trip', id, { oldStatus: previousStatus, newStatus: trip_status, held_reason });
      return trip;
    },
    async update(id, data, csrfToken) {
      // FUTURE: PUT /api/trips/:id
      const session = api._requireRole('port_manager');
      api._requireCSRF(csrfToken);
      const trips = api._get('trips') || [];
      const idx = trips.findIndex(t => t.id === id);
      if (idx === -1) throw new Error('Trip not found.');

      const oldData = { ...trips[idx] };
      const targetBoatId = data.boat_id !== undefined ? data.boat_id : trips[idx].boat_id;
      const targetRouteId = data.route_id !== undefined ? data.route_id : trips[idx].route_id;
      const targetDepartureTime = data.departure_time !== undefined ? data.departure_time : trips[idx].departure_time;

      const boatChanged = data.boat_id !== undefined && data.boat_id !== trips[idx].boat_id;
      const routeChanged = data.route_id !== undefined && data.route_id !== trips[idx].route_id;
      if (boatChanged || routeChanged) {
        const manifests = api._get('manifests') || [];
        if (manifests.some(m => m.trip_id === id)) {
          throw new Error('Cannot change boat or route because manifest entries already exist for this trip.');
        }
        const bookings = api._get('bookings') || [];
        if (bookings.some(b => b.trip_id === id && !['Rejected', 'Cancelled'].includes(b.status))) {
          throw new Error('Cannot change boat or route because active bookings already exist for this trip.');
        }
      }

      if (data.boat_id !== undefined || data.departure_time !== undefined) {
        api._validateTrip(targetBoatId, targetDepartureTime, id);
      }
      // Validate boat-route compatibility if either changes
      if (data.boat_id !== undefined || data.route_id !== undefined) {
        api._validateBoatRouteCompatibility(targetBoatId, targetRouteId);
      }
      // Validate required_passengers against boat capacity
      if (data.required_passengers !== undefined) {
        const boats = api._get('boats') || [];
        const boat = boats.find(b => b.id === targetBoatId);
        const requiredPassengers = parseInt(data.required_passengers, 10);
        if (!Number.isFinite(requiredPassengers) || requiredPassengers < 1) {
          throw new Error('Required passengers must be at least 1.');
        }
        if (boat && requiredPassengers > boat.passenger_capacity) {
          throw new Error(`Required passengers (${requiredPassengers}) exceeds boat capacity (${boat.passenger_capacity}).`);
        }
        data = { ...data, required_passengers: requiredPassengers };
      }

      const scheduleChanged =
        (data.boat_id !== undefined && data.boat_id !== trips[idx].boat_id) ||
        (data.route_id !== undefined && data.route_id !== trips[idx].route_id) ||
        (data.departure_time !== undefined && data.departure_time !== trips[idx].departure_time);
      if (scheduleChanged) trips[idx].approval_revision = (trips[idx].approval_revision || 0) + 1;

      // Validate crew members belong to the boat if provided
      if (data.crew_member_ids !== undefined) {
        const crewMembers = api._get('crew_members') || [];
        const validCrewIds = crewMembers
          .filter(m => m.boat_id === targetBoatId && m.status === 'Active')
          .map(m => m.id);
        const invalidIds = data.crew_member_ids.filter(id => !validCrewIds.includes(id));
        if (invalidIds.length > 0) {
          throw new Error(`Invalid crew member(s) for this boat: ${invalidIds.join(', ')}`);
        }
      }

      const merged = { ...trips[idx], ...data, updated_at: new Date().toISOString() };
      const etaMissingOrSame = !merged.eta || merged.eta === merged.departure_time;
      if (data.eta === undefined && (data.departure_time !== undefined || data.route_id !== undefined || etaMissingOrSame)) {
        merged.eta = api._estimateRouteEta(merged.departure_time, merged.route_id);
      }
      trips[idx] = merged;
      api._set('trips', trips);
      logAuditAction(session, 'UPDATE', 'trip', id, { changes: data, previous: oldData });
      return trips[idx];
    },
    async delete(id, csrfToken) {
      // FUTURE: DELETE /api/trips/:id
      const session = api._requireRole('port_manager');
      api._requireCSRF(csrfToken);
      const trips = api._get('trips') || [];
      const idx = trips.findIndex(t => t.id === id);
      if (idx === -1) throw new Error('Trip not found.');
      if (trips[idx].trip_status !== 'Scheduled' && trips[idx].trip_status !== 'Held') {
        throw new Error('Cannot delete a trip that has already departed or arrived.');
      }
      const manifests = api._get('manifests') || [];
      const manifestIds = manifests.filter(m => m.trip_id === id).map(m => m.id);
      if (manifests.some(m => m.trip_id === id)) {
        throw new Error('Cannot delete trip: manifest entries already exist.');
      }
      // Deleting would orphan the passengers who booked it and the coast guard record.
      const bookings = api._get('bookings') || [];
      const bookingIds = bookings.filter(b => b.trip_id === id).map(b => b.id);
      if (bookings.some(b => b.trip_id === id)) {
        throw new Error('Cannot delete trip: passengers already have bookings for it.');
      }
      const payments = api._get('payments') || [];
      if (payments.some(p => (p.booking_id && bookingIds.includes(p.booking_id)) || (p.manifest_id && manifestIds.includes(p.manifest_id)))) {
        throw new Error('Cannot delete trip: payment records exist for bookings or manifest entries.');
      }
      const etickets = api._get('etickets') || [];
      if (etickets.some(e => e.booking_id && bookingIds.includes(e.booking_id))) {
        throw new Error('Cannot delete trip: e-tickets have been issued for bookings.');
      }
      const approvals = api._get('departure_approvals') || [];
      if (approvals.some(a => a.trip_id === id)) {
        throw new Error('Cannot delete trip: it has departure approval records.');
      }
      // Delete associated inspections and risk scans to avoid orphaned records
      const inspections = api._get('inspections') || [];
      const filteredInspections = inspections.filter(i => i.trip_id !== id);
      if (filteredInspections.length !== inspections.length) {
        api._set('inspections', filteredInspections);
      }
      const riskScans = api._get('risk_scans') || [];
      const filteredRiskScans = riskScans.filter(s => s.trip_id !== id);
      if (filteredRiskScans.length !== riskScans.length) {
        api._set('risk_scans', filteredRiskScans);
      }
      const deletedTrip = trips[idx];
      trips.splice(idx, 1);
      api._set('trips', trips);
      logAuditAction(session, 'DELETE', 'trip', id, { boat_id: deletedTrip.boat_id, route_id: deletedTrip.route_id, departure_time: deletedTrip.departure_time });
      return true;
    },
    async markDeparted(id) {
      api._requireRole('port_manager');
      const trips = api._get('trips') || [];
      const idx = trips.findIndex(t => t.id === id);
      if (idx === -1) throw new Error('Trip not found.');
      if (trips[idx].trip_status !== 'Scheduled') throw new Error('Trip must be Scheduled.');
      // Departure approval validation and the Scheduled -> Departed transition are
      // centralized in updateStatus; markDeparted is a thin wrapper.
      return api.trips.updateStatus(id, 'Departed');
    },
    async markArrived(id) {
      const session = api._requireRole('port_manager');
      const trips = api._get('trips') || [];
      const idx = trips.findIndex(t=>t.id===id);
      if (idx === -1) throw new Error('Trip not found.');
      if (trips[idx].trip_status !== 'Departed') throw new Error('Trip must be Departed.');
      const departedAt = trips[idx].departed_at ? new Date(trips[idx].departed_at).getTime() : 0;
      if (departedAt && Date.now() - departedAt < 10 * 1000) {
        throw new Error('Trip cannot arrive immediately after departure. Please allow transit time.');
      }
      trips[idx].trip_status = 'Arrived';
      trips[idx].arrived_at = new Date().toISOString();
      trips[idx].departing_announced = false;
      trips[idx].departing_announced_at = null;
      trips[idx].updated_at = new Date().toISOString();
      api._set('trips', trips);
      logAuditAction(session, 'UPDATE_STATUS', 'trip', id, { oldStatus: 'Departed', newStatus: 'Arrived' });
      return trips[idx];
    },
    // Crew-triggered "Departing Now" announcement for the public Live Departure Board.
    // Toggles `departing_announced` on the crew's active trip today (PHT) so the RTL
    // departure banner only appears after the crew explicitly initiates departure.
    async setDepartingAnnouncement(active = true) {
      const session = api._requireRole('crew');
      api._assertCrewActive();
      const member = (api._get('crew_members') || []).find(m => m.user_id === session.user_id);
      if (!member || !member.boat_id) throw new Error('No vessel is assigned to your crew account.');
      if (active) {
        api._assertBoatActive(member.boat_id, 'announcing departure');
      }

      const trips = api._get('trips') || [];
      const today = uiLocalDateStr();
      const blocked = new Set(['Cancelled', 'Delayed', 'Held', 'Arrived']);

      if (!active) {
        let changed = false;
        const nowIso = new Date().toISOString();
        trips.forEach(t => {
          if (t.boat_id === member.boat_id && t.departing_announced) {
            t.departing_announced = false;
            t.departing_announced_at = null;
            t.updated_at = nowIso;
            changed = true;
          }
        });
        if (changed) {
          api._set('trips', trips);
          logAuditAction(session, 'STOP_DEPARTING_ANNOUNCEMENT', 'boat', member.boat_id);
        }
        return { active: false, trip: null };
      }

      const todaysTrips = trips
        .filter(t => t.boat_id === member.boat_id && t.departure_time && uiLocalDateStr(t.departure_time) === today)
        .filter(t => !blocked.has(t.trip_status))
        .sort((a, b) => {
          // Prefer Scheduled trips first (next upcoming departure), then Departed.
          const aSched = a.trip_status === 'Scheduled' ? 0 : 1;
          const bSched = b.trip_status === 'Scheduled' ? 0 : 1;
          if (aSched !== bSched) return aSched - bSched;
          return parsePhtMs(a.departure_time) - parsePhtMs(b.departure_time);
        });

      const target = todaysTrips[0];
      if (!target) {
        throw new Error('No active trip scheduled for your vessel today.');
      }

      const nowIso = new Date().toISOString();
      trips.forEach(t => {
        if (t.boat_id === member.boat_id && t.id !== target.id && t.departing_announced) {
          t.departing_announced = false;
          t.departing_announced_at = null;
          t.updated_at = nowIso;
        }
      });
      target.departing_announced = true;
      target.departing_announced_at = nowIso;
      target.updated_at = nowIso;
      api._set('trips', trips);
      logAuditAction(session, 'ANNOUNCE_DEPARTING', 'trip', target.id, { boat_id: member.boat_id });
      return { active: true, trip: target };
    }
  },

  // --- Manifests ---
  manifests: {
    async list() {
      // FUTURE: GET /api/manifests
      return api._get('manifests') || [];
    },
    async listByTrip(tripId) {
      // FUTURE: GET /api/manifests?trip_id=:tripId
      const manifests = api._get('manifests') || [];
      return manifests.filter(m => m.trip_id === tripId);
    },
    async create(data) {
      // FUTURE: POST /api/manifests
      const session = api._requireAnyRole(['receptionist']);
      const manifests = api._get('manifests') || [];
      const trips = api._get('trips') || [];
      const trip = trips.find(t => t.id === data.trip_id);
      if (!trip) throw new Error('Trip not found.');
      if (['Cancelled', 'Departed', 'Arrived'].includes(trip.trip_status)) {
        throw new Error(`Cannot board passengers on a ${trip.trip_status} trip.`);
      }

      // Require booking_id unless explicitly marked as walk-in
      const isWalkIn = data.is_walk_in === true;
      if (!isWalkIn && !data.booking_id) {
        throw new Error('booking_id is required for non-walk-in manifests. Use is_walk_in: true for walk-in passengers.');
      }

      // If booking_id provided, validate it matches the trip and still has unboarded seats
      if (data.booking_id) {
        const bookings = api._get('bookings') || [];
        const booking = bookings.find(b => b.id === data.booking_id);
        if (!booking) throw new Error('Booking not found.');
        if (booking.trip_id !== data.trip_id) {
          throw new Error('Booking does not belong to this trip.');
        }
        if (booking.status !== 'Approved' && booking.status !== 'Paid') {
          throw new Error('Booking must be approved or paid to create manifest.');
        }
        const expectedSeats = booking.booking_type === 'Cargo' ? 0 : Math.max(1, parseInt(booking.passenger_count, 10) || 1);
        const alreadyBoarded = manifests.filter(m => m.booking_id === booking.id).length;
        if (expectedSeats > 0 && alreadyBoarded >= expectedSeats) {
          throw new Error('All passengers on this booking have already been boarded.');
        }
      }

      const newMan = {
        id: 'mnf_' + Math.random().toString(36).substring(2, 9),
        trip_id: data.trip_id,
        passenger_id: data.passenger_id,
        ticket_no: data.ticket_no || api.generateTicketNo(),
        discount_type: data.discount_type || 'None',
        id_verified: data.id_verified !== undefined ? Boolean(data.id_verified) : false,
        fare: (data.fare === undefined || data.fare === null) ? 100.00 : (parseFloat(data.fare) || 0),
        baggage_weight_kg: parseFloat(data.baggage_weight_kg) || 0.0,
        booking_id: data.booking_id || null,
        is_walk_in: isWalkIn,
        recorded_by: data.recorded_by || session.user_id || null,
        created_at: data.created_at || new Date().toISOString()
      };
      manifests.push(newMan);
      api._set('manifests', manifests);
      logAuditAction(session, 'CREATE', 'manifest', newMan.id, { trip_id: newMan.trip_id, passenger_id: newMan.passenger_id, booking_id: newMan.booking_id });
      return newMan;
    },
    async update(id, data) {
      // FUTURE: PUT /api/manifests/:id
      const session = api._requireAnyRole(['receptionist']);
      const manifests = api._get('manifests') || [];
      const idx = manifests.findIndex(m => m.id === id);
      if (idx === -1) throw new Error('Manifest entry not found.');
      const oldData = { ...manifests[idx] };
      manifests[idx] = { ...manifests[idx], ...data };
      api._set('manifests', manifests);
      logAuditAction(session, 'UPDATE', 'manifest', id, { changes: data, previous: oldData });
      return manifests[idx];
    },
    async delete(id) {
      // FUTURE: DELETE /api/manifests/:id
      const session = api._requireAnyRole(['receptionist']);
      let manifests = api._get('manifests') || [];
      manifests = manifests.filter(m => m.id !== id);
      api._set('manifests', manifests);
      logAuditAction(session, 'DELETE', 'manifest', id);
      return true;
    }
  },

  // --- Payments ---
  payments: {
    async list() {
      // FUTURE: GET /api/payments
      return api._get('payments') || [];
    },
    async get(id) {
      // FUTURE: GET /api/payments/:id
      const payments = api._get('payments') || [];
      return payments.find(p => p.id === id);
    },
    async listByBoat(boatId) {
      // FUTURE: GET /api/payments?boat_id=:boatId
      const payments = api._get('payments') || [];
      return payments.filter(p => p.boat_id === boatId);
    },
    async listByManifest(manifestId) {
      // FUTURE: GET /api/payments?manifest_id=:manifestId
      const payments = api._get('payments') || [];
      return payments.filter(p => p.manifest_id === manifestId);
    },
    async listByBooking(bookingId) {
      // FUTURE: GET /api/payments?booking_id=:bookingId
      const payments = api._get('payments') || [];
      return payments.filter(p => p.booking_id === bookingId);
    },
    async create(data) {
      // FUTURE: POST /api/payments
      const session = api._requireAnyRole(['receptionist', 'passenger']);
      const method = data.method || 'GCash';
      if (!['Cash', 'GCash'].includes(method)) {
        throw new Error('Invalid payment method.');
      }
      const status = data.status || 'Pending';
      if (!['Pending', 'Paid', 'Failed', 'Refunded'].includes(status)) {
        throw new Error('Invalid payment status.');
      }
      const amount = parseFloat(data.amount);
      if (data.amount !== undefined && (!Number.isFinite(amount) || amount < 0)) {
        throw new Error('Payment amount must be 0 or greater.');
      }
      if (session.role === 'passenger') {
        if (!data.booking_id) {
          throw new Error('Forbidden: passengers can only submit payments for a booking.');
        }
        const booking = (api._get('bookings') || []).find(b => b.id === data.booking_id);
        if (!booking) throw new Error('Booking not found.');
        const passengers = api._get('passengers') || [];
        const ownPsg = passengers.find(p => p.user_id === session.user_id);
        const bookPsg = passengers.find(p => p.id === booking.passenger_id);
        if ((bookPsg && bookPsg.user_id && bookPsg.user_id !== session.user_id) ||
            (ownPsg && booking.passenger_id && booking.passenger_id !== ownPsg.id)) {
          throw new Error('Forbidden: you can only pay for your own bookings.');
        }
        if (booking.status !== 'Approved') {
          throw new Error('Booking must be Approved before payment.');
        }
        const trip = (api._get('trips') || []).find(t => t.id === booking.trip_id);
        if (trip && ['Cancelled', 'Departed', 'Arrived'].includes(trip.trip_status)) {
          throw new Error(`Cannot pay for a booking on a ${trip.trip_status} trip.`);
        }
      }
      const payments = api._get('payments') || [];
      const newPay = {
        id: 'pay_' + Math.random().toString(36).substring(2, 9),
        manifest_id: data.manifest_id || null,
        booking_id: data.booking_id || null,
        boat_id: data.boat_id || null,
        method, // Cash | GCash
        amount: Number.isFinite(amount) ? amount : 0.0,
        status, // Pending | Paid | Failed | Refunded
        reference_no: data.reference_no || null,
        sender_mobile: data.sender_mobile || null,
        receipt_data_url: data.receipt_data_url || null,
        receipt_file_name: data.receipt_file_name || null,
        rejection_reason: data.rejection_reason || null,
        verified_by: data.verified_by || null,
        verified_at: data.verified_at || null,
        recorded_by: data.recorded_by || (session.role === 'receptionist' || session.role === 'administrator' ? session.user_id : null),
        remittance_id: session.role === 'passenger' ? null : (data.remittance_id || null), // null until remitted
        created_at: data.created_at || new Date().toISOString()
      };
      payments.push(newPay);
      api._set('payments', payments);
      logAuditAction(session, 'CREATE', 'payment', newPay.id, { booking_id: newPay.booking_id, manifest_id: newPay.manifest_id, amount: newPay.amount, status: newPay.status, reference_no: newPay.reference_no });
      return newPay;
    },
    async verifyProof(paymentId) {
      const session = api._requireAnyRole(['receptionist']);
      const payments = api._get('payments') || [];
      const idx = payments.findIndex(p => p.id === paymentId);
      if (idx === -1) throw new Error('Payment record not found.');
      const pay = payments[idx];
      if (pay.status === 'Paid') return pay;
      if (pay.status !== 'Pending') {
        throw new Error(`Only Pending payment proofs can be verified (current: ${pay.status}).`);
      }

      const bookings = api._get('bookings') || [];
      const bIdx = pay.booking_id ? bookings.findIndex(b => b.id === pay.booking_id) : -1;
      const booking = bIdx >= 0 ? bookings[bIdx] : null;
      if (booking && ['Cancelled', 'Rejected'].includes(booking.status)) {
        throw new Error(`Cannot verify payment for a ${booking.status} booking.`);
      }

      const nowIso = new Date().toISOString();
      payments[idx] = {
        ...pay,
        status: 'Paid',
        verified_by: session.user_id,
        verified_at: nowIso,
        recorded_by: session.user_id,
        rejection_reason: null
      };
      api._set('payments', payments);

      let eticket = null;
      if (booking) {
        if (booking.status !== 'Paid') {
          bookings[bIdx] = { ...booking, status: 'Paid', updated_at: nowIso };
          api._set('bookings', bookings);
        }
        const passengers = api._get('passengers') || [];
        const psg = passengers.find(p => p.id === booking.passenger_id);
        const existingTickets = api._get('etickets') || [];
        eticket = existingTickets.find(e => e.booking_id === booking.id);
        if (!eticket) {
          eticket = await api.etickets.create({
            booking_id: booking.id,
            ticket_no: api.generateEticketNo(),
            passenger_name: psg ? psg.full_name : 'Passenger',
            gcash_ref: pay.reference_no || null
          });
        }
        if (psg && psg.user_id) {
          await api.notifications.create({
            user_id: psg.user_id,
            type: 'Payment',
            message: `Your GCash payment (Ref: ${pay.reference_no || 'N/A'}) for booking ${booking.id} has been verified! Your official E-Ticket is ready.`,
            link: `/passenger/eticket.html?booking_id=${encodeURIComponent(booking.id)}`
          });
        }
      }

      logAuditAction(session, 'VERIFY_PAYMENT', 'payment', paymentId, {
        booking_id: pay.booking_id,
        reference_no: pay.reference_no,
        amount: pay.amount
      });
      return { payment: payments[idx], eticket };
    },
    async rejectProof(paymentId, reason) {
      const session = api._requireAnyRole(['receptionist']);
      const cleanReason = String(reason || '').trim();
      if (!cleanReason) throw new Error('Please provide a reason for rejecting this payment proof.');
      const payments = api._get('payments') || [];
      const idx = payments.findIndex(p => p.id === paymentId);
      if (idx === -1) throw new Error('Payment record not found.');
      const pay = payments[idx];
      if (pay.status !== 'Pending') {
        throw new Error(`Only Pending payment proofs can be rejected (current: ${pay.status}).`);
      }

      const nowIso = new Date().toISOString();
      payments[idx] = {
        ...pay,
        status: 'Failed',
        rejection_reason: cleanReason,
        verified_by: session.user_id,
        verified_at: nowIso
      };
      api._set('payments', payments);

      if (pay.booking_id) {
        const booking = (api._get('bookings') || []).find(b => b.id === pay.booking_id);
        const psg = booking ? (api._get('passengers') || []).find(p => p.id === booking.passenger_id) : null;
        if (psg && psg.user_id) {
          await api.notifications.create({
            user_id: psg.user_id,
            type: 'Payment',
            message: `Your GCash payment proof for booking ${booking.id} was rejected: ${cleanReason}. Please submit a valid receipt.`,
            link: `/passenger/payment.html?booking_id=${encodeURIComponent(booking.id)}`
          });
        }
      }

      logAuditAction(session, 'REJECT_PAYMENT', 'payment', paymentId, {
        booking_id: pay.booking_id,
        reference_no: pay.reference_no,
        reason: cleanReason
      });
      return payments[idx];
    },
    async update(id, data) {
      // FUTURE: PUT /api/payments/:id
      const session = api._requireAnyRole(['receptionist']);
      const payments = api._get('payments') || [];
      const idx = payments.findIndex(p => p.id === id);
      if (idx === -1) throw new Error('Payment not found.');
      if (data.remittance_id && payments[idx].remittance_id && payments[idx].remittance_id !== data.remittance_id) {
        throw new Error('Payment has already been remitted.');
      }
      const oldData = { ...payments[idx] };
      payments[idx] = { ...payments[idx], ...data };
      api._set('payments', payments);
      logAuditAction(session, 'UPDATE', 'payment', id, { changes: data, previous: oldData });
      return payments[idx];
    },
    async delete(id) {
      // FUTURE: DELETE /api/payments/:id
      const session = api._requireAnyRole(['receptionist']);
      let payments = api._get('payments') || [];
      payments = payments.filter(p => p.id !== id);
      api._set('payments', payments);
      logAuditAction(session, 'DELETE', 'payment', id);
      return true;
    }
  },

  // --- Remittances ---
  remittances: {
    async list() {
      // FUTURE: GET /api/remittances
      return api._get('remittances') || [];
    },
    async get(id) {
      // FUTURE: GET /api/remittances/:id
      const remittances = api._get('remittances') || [];
      return remittances.find(r => r.id === id);
    },
    async create(data) {
      // FUTURE: POST /api/remittances
      const session = api._requireAnyRole(['receptionist']);
      const totalAmount = parseFloat(data.total_amount);
      if (data.total_amount !== undefined && (!Number.isFinite(totalAmount) || totalAmount < 0)) {
        throw new Error('Remittance total amount must be 0 or greater.');
      }
      const remittances = api._get('remittances') || [];
      const newRem = {
        id: 'rem_' + Math.random().toString(36).substring(2, 9),
        boat_id: data.boat_id || null,
        date: data.date || uiLocalDateStr(),
        total_amount: Number.isFinite(totalAmount) ? totalAmount : 0.0,
        received_by_crew_id: data.received_by_crew_id || null,
        recorded_by: data.recorded_by || session.user_id || null,
        remitted_at: data.remitted_at || new Date().toISOString(),
        created_at: data.created_at || new Date().toISOString()
      };
      remittances.push(newRem);
      api._set('remittances', remittances);
      logAuditAction(session, 'CREATE', 'remittance', newRem.id, { boat_id: newRem.boat_id, total_amount: newRem.total_amount });
      return newRem;
    },
    async update(id, data) {
      // FUTURE: PUT /api/remittances/:id
      const session = api._requireAnyRole(['receptionist']);
      const remittances = api._get('remittances') || [];
      const idx = remittances.findIndex(r => r.id === id);
      if (idx === -1) throw new Error('Remittance not found.');
      const oldData = { ...remittances[idx] };
      remittances[idx] = { ...remittances[idx], ...data };
      api._set('remittances', remittances);
      logAuditAction(session, 'UPDATE', 'remittance', id, { changes: data, previous: oldData });
      return remittances[idx];
    },
    async delete(id) {
      // FUTURE: DELETE /api/remittances/:id
      const session = api._requireAnyRole(['receptionist']);
      let remittances = api._get('remittances') || [];
      remittances = remittances.filter(r => r.id !== id);
      api._set('remittances', remittances);
      logAuditAction(session, 'DELETE', 'remittance', id);
      return true;
    }
  },

  // --- Bookings ---
  bookings: {
    // Public wrapper around the internal fare calculator so frontend pages
    // are not coupled to underscore-prefixed internals.
    calculateAmountDue(tripId, bookingType, passengerCount, cargoWeightKg, discountType = 'Adult') {
      return api._calculateAmountDue(tripId, bookingType, passengerCount, cargoWeightKg, discountType);
    },

    resolveDiscountRate(tripId, discountType = 'Adult') {
      return api._resolveDiscountRate(tripId, discountType);
    },

    async list() {
      // FUTURE: GET /api/bookings
      return api._get('bookings') || [];
    },
    // Payment moves a booking from 'Approved' to 'Paid'; both are approved records.
    isApproved(booking) {
      return !!booking && (booking.status === 'Approved' || booking.status === 'Paid');
    },
    async create(data) {
      // FUTURE: POST /api/bookings
      const session = api._requireAnyRole(['passenger', 'receptionist']);
      const trips = api._get('trips') || [];
      const trip = trips.find(t => t.id === data.trip_id);
      if (!trip) throw new Error('Trip not found.');
      // Cancelled, Departed, and Arrived trips cannot be booked.
      if (trip.trip_status === 'Cancelled' || trip.trip_status === 'Departed' || trip.trip_status === 'Arrived') {
        throw new Error('Trip is no longer available for booking.');
      }
      if (trip.boat_id) {
        const boat = (api._get('boats') || []).find(b => b.id === trip.boat_id);
        if (!boat || boat.registration_status !== 'Verified' || boat.boat_status !== 'Active') {
          throw new Error('This vessel is currently unavailable for booking.');
        }
      }
      const depMs = parsePhtMs(trip.departure_time);
      if (!Number.isFinite(depMs) || depMs < Date.now()) throw new Error('Cannot book past trips.');
      const routes = api._get('routes') || [];
      if (!routes.some(r => r.id === trip.route_id)) {
        throw new Error('This trip has no valid route. Please contact the operator.');
      }

      let passengerId = data.passenger_id || null;
      if (session.role === 'passenger') {
        const passengers = api._get('passengers') || [];
        const ownPsg = passengers.find(p => p.user_id === session.user_id);
        if (ownPsg) {
          if (passengerId && passengerId !== ownPsg.id) {
            throw new Error('Forbidden: you can only create bookings for yourself.');
          }
          passengerId = ownPsg.id;
        }
      }

      const bookingType = data.booking_type || 'Passenger';
      if (!['Passenger', 'Cargo'].includes(bookingType)) {
        throw new Error('Invalid booking type.');
      }

      const bookings = api._get('bookings') || [];
      const duplicate = bookings.find(b => b.passenger_id === passengerId && b.trip_id === data.trip_id && b.booking_type === bookingType && (b.status === 'Reviewing' || b.status === 'Approved' || b.status === 'Paid'));
      if (duplicate) throw new Error('You already have an open booking for this trip.');

      let passengerCount;
      if (bookingType === 'Cargo') {
        passengerCount = 0;
      } else if (data.passenger_count === undefined || data.passenger_count === null || data.passenger_count === '') {
        passengerCount = 1;
      } else {
        passengerCount = parseInt(data.passenger_count, 10);
        if (!Number.isFinite(passengerCount) || passengerCount < 1) {
          throw new Error('Passenger count must be at least 1.');
        }
      }

      const cargoWeightKg = (data.cargo_weight_kg === undefined || data.cargo_weight_kg === null || data.cargo_weight_kg === '')
        ? 0
        : parseFloat(data.cargo_weight_kg);
      if (!Number.isFinite(cargoWeightKg) || cargoWeightKg < 0) {
        throw new Error('Cargo weight must be 0 or greater.');
      }
      if (bookingType === 'Cargo' && cargoWeightKg <= 0) {
        throw new Error('Cargo weight must be greater than 0 kg for Cargo bookings.');
      }

      const discountType = data.discount_type || 'Adult';
      const amountDue = api._calculateAmountDue(data.trip_id, bookingType, passengerCount, cargoWeightKg, discountType);

      const newBook = {
        id: 'bok_' + Math.random().toString(36).substring(2, 9),
        passenger_id: passengerId,
        trip_id: data.trip_id,
        booking_type: bookingType,
        passenger_count: passengerCount,
        cargo_weight_kg: cargoWeightKg,
        discount_type: discountType,
        cargo_area_sqm: parseFloat(data.cargo_area_sqm) || 0,
        cargo_crowding: data.cargo_crowding || 'Low',
        cargo_description: data.cargo_description ? String(data.cargo_description).trim() : '',
        notes: data.notes || '',
        status: session.role === 'passenger' ? 'Reviewing' : (data.status || 'Reviewing'),
        amount_due: amountDue,
        reviewed_by: session.role === 'passenger' ? null : (data.reviewed_by || null),
        reviewed_at: session.role === 'passenger' ? null : (data.reviewed_at || null),
        review_remarks: session.role === 'passenger' ? '' : (data.review_remarks || ''),
        created_at: data.created_at || new Date().toISOString(),
        updated_at: data.updated_at || new Date().toISOString()
      };
      bookings.push(newBook);
      api._set('bookings', bookings);
      return newBook;
    },
    async updateStatus(id, status) {
      // FUTURE: PATCH /api/bookings/:id/status
      const session = api._requireAnyRole(['passenger', 'receptionist']);
      const VALID_STATUSES = ['Reviewing', 'Approved', 'Paid', 'Rejected', 'Cancelled'];
      if (!VALID_STATUSES.includes(status)) {
        throw new Error(`Invalid booking status: ${status}`);
      }
      const bookings = api._get('bookings') || [];
      const idx = bookings.findIndex(b => b.id === id);
      if (idx === -1) throw new Error('Booking not found.');
      const booking = bookings[idx];
      const prevStatus = booking.status;

      if (session.role === 'passenger') {
        const passengers = api._get('passengers') || [];
        const ownPsg = passengers.find(p => p.user_id === session.user_id);
        const bookPsg = passengers.find(p => p.id === booking.passenger_id);
        if ((bookPsg && bookPsg.user_id && bookPsg.user_id !== session.user_id) ||
            (ownPsg && booking.passenger_id && booking.passenger_id !== ownPsg.id)) {
          throw new Error('Forbidden: you can only modify your own bookings.');
        }
        const allowedForPassenger =
          (status === 'Cancelled' && ['Reviewing', 'Approved', 'Paid'].includes(prevStatus)) ||
          (status === 'Paid' && prevStatus === 'Approved');
        if (!allowedForPassenger) {
          throw new Error(`Forbidden: passengers cannot change booking status from ${prevStatus} to ${status}.`);
        }
        const trip = (api._get('trips') || []).find(t => t.id === booking.trip_id);
        if (status === 'Cancelled') {
          if (trip && ['Departed', 'Arrived'].includes(trip.trip_status)) {
            throw new Error(`Cannot cancel a booking for a trip that has already ${trip.trip_status.toLowerCase()}.`);
          }
          const isManifested = (api._get('manifests') || []).some(m => m.booking_id === booking.id);
          if (isManifested) {
            throw new Error('Cannot cancel a booking that has already been boarded on the manifest.');
          }
        }
        if (status === 'Paid' && trip && ['Cancelled', 'Departed', 'Arrived'].includes(trip.trip_status)) {
          throw new Error(`Cannot pay for a booking on a ${trip.trip_status} trip.`);
        }
      } else {
        if ((prevStatus === 'Cancelled' || prevStatus === 'Rejected') && status !== prevStatus) {
          throw new Error(`Cannot change booking status from ${prevStatus} to ${status}.`);
        }
        if (status === 'Paid' && prevStatus !== 'Approved' && prevStatus !== 'Paid') {
          throw new Error('Booking must be Approved before it can be marked Paid.');
        }
      }

      bookings[idx].status = status;
      bookings[idx].updated_at = new Date().toISOString();
      api._set('bookings', bookings);

      // A paid booking that gets cancelled must not leave money marked as
      // collected; flag its payment as Refunded so totals stop counting it.
      if (status === 'Cancelled') {
        if (typeof window !== 'undefined' && hasHttpOrigin() && getValidLocalSession()) {
          const deadline = Date.now() + 5000;
          while (syncIsPending('bookings') && Date.now() < deadline) {
            await new Promise(r => setTimeout(r, 20));
          }
        }
        const payments = api._get('payments') || [];
        let changed = false;
        for (const p of payments) {
          if (p.booking_id === id && p.status === 'Paid') {
            p.status = 'Refunded';
            p.refunded_at = new Date().toISOString();
            changed = true;
          }
        }
        if (changed) api._set('payments', payments);
      }
      logAuditAction(session, 'UPDATE_STATUS', 'booking', id, { oldStatus: prevStatus, newStatus: status });
      return bookings[idx];
    },
    async updateReview(id, data) {
      // FUTURE: PATCH /api/bookings/:id/review
      const session = api._requireAnyRole(['receptionist']);
      const bookings = api._get('bookings') || [];
      const idx = bookings.findIndex(b => b.id === id);
      if (idx === -1) throw new Error('Booking not found.');
      if (['Cancelled', 'Paid'].includes(bookings[idx].status)) {
        throw new Error(`Cannot review a booking that is already ${bookings[idx].status}.`);
      }

      const newStatus = data.status || bookings[idx].status;
      if (!['Reviewing', 'Approved', 'Rejected'].includes(newStatus)) {
        throw new Error(`Invalid review status: ${newStatus}`);
      }
      if (newStatus === 'Approved') {
        const booking = bookings[idx];
        const trips = api._get('trips') || [];
        const trip = trips.find(t => t.id === booking.trip_id);
        if (!trip) throw new Error('Cannot approve: trip not found.');
        if (trip.trip_status !== 'Scheduled') {
          throw new Error(`Cannot approve booking: trip is ${trip.trip_status}.`);
        }
        const boats = api._get('boats') || [];
        const boat = trip.boat_id ? boats.find(b => b.id === trip.boat_id) : null;
        if (trip.boat_id && (!boat || boat.registration_status !== 'Verified' || boat.boat_status !== 'Active')) {
          throw new Error('Cannot approve booking: assigned boat is not Verified and Active.');
        }
        if (boat) {
          const manifests = api._get('manifests') || [];
          const passengers = api._get('passengers') || [];
          const tripManifests = manifests.filter(m => m.trip_id === trip.id);
          const otherBookings = bookings.filter(b => b.id !== booking.id && b.trip_id === trip.id && (b.status === 'Approved' || b.status === 'Paid'));

          let manifestPaxWeight = 0;
          let manifestBagWeight = 0;
          const manifestedByBooking = new Map();
          for (const m of tripManifests) {
            if (m.booking_id) {
              manifestedByBooking.set(m.booking_id, (manifestedByBooking.get(m.booking_id) || 0) + 1);
            }
            const mp = passengers.find(p => p.id === m.passenger_id);
            const mw = Number(mp?.weight_kg);
            manifestPaxWeight += (Number.isFinite(mw) && mw > 0) ? mw : 65;
            const bw = Number(m.baggage_weight_kg);
            manifestBagWeight += (Number.isFinite(bw) && bw > 0) ? bw : 0;
          }

          let currentCargoKg = 0;
          let extraBookedPax = 0;
          let unmanifestedPaxWeight = 0;
          for (const b of otherBookings) {
            if (b.booking_type === 'Cargo') {
              const cw = Number(b.cargo_weight_kg);
              if (Number.isFinite(cw) && cw > 0) currentCargoKg += cw;
            } else {
              const booked = Math.max(1, parseInt(b.passenger_count, 10) || 1);
              const boarded = manifestedByBooking.get(b.id) || 0;
              const rem = Math.max(0, booked - boarded);
              extraBookedPax += rem;
              if (rem > 0) {
                const bp = passengers.find(p => p.id === b.passenger_id);
                const bw = Number(bp?.weight_kg);
                unmanifestedPaxWeight += rem * ((Number.isFinite(bw) && bw > 0) ? bw : 65);
              }
            }
          }

          const currentLoadKg = manifestPaxWeight + manifestBagWeight + currentCargoKg;
          const maxLoadKg = Number(boat.max_load_kg);

          if (booking.booking_type === 'Cargo') {
            const cargoKg = Number(booking.cargo_weight_kg) || 0;
            const cargoCap = Number(boat.cargo_capacity);
            if (Number.isFinite(cargoCap) && cargoCap > 0 && currentCargoKg + cargoKg > cargoCap) {
              throw new Error(`Cannot approve: cargo weight exceeds boat cargo capacity (${(currentCargoKg + cargoKg).toFixed(1)} / ${cargoCap} kg).`);
            }
            if (Number.isFinite(maxLoadKg) && maxLoadKg > 0 && currentLoadKg + cargoKg > maxLoadKg) {
              throw new Error(`Cannot approve: total load exceeds vessel max load (${(currentLoadKg + cargoKg).toFixed(1)} / ${maxLoadKg} kg).`);
            }
          } else {
            const paxCount = Math.max(1, parseInt(booking.passenger_count, 10) || 1);
            const currentPax = tripManifests.length + extraBookedPax;
            const paxCap = Number(boat.passenger_capacity);
            if (Number.isFinite(paxCap) && paxCap > 0 && currentPax + paxCount > paxCap) {
              throw new Error(`Cannot approve: passenger count exceeds boat capacity (${currentPax + paxCount} / ${paxCap}).`);
            }
            const psg = passengers.find(p => p.id === booking.passenger_id);
            const unitWeight = (Number.isFinite(Number(psg?.weight_kg)) && Number(psg?.weight_kg) > 0) ? Number(psg.weight_kg) : 65;
            const projectedLoad = currentLoadKg + unmanifestedPaxWeight + paxCount * unitWeight;
            if (Number.isFinite(maxLoadKg) && maxLoadKg > 0 && projectedLoad > maxLoadKg) {
              throw new Error(`Cannot approve: projected vessel load exceeds max load (${projectedLoad.toFixed(1)} / ${maxLoadKg} kg).`);
            }
          }
        }
      }
      const amountDue = api._calculateAmountDue(
        bookings[idx].trip_id,
        bookings[idx].booking_type,
        bookings[idx].passenger_count,
        bookings[idx].cargo_weight_kg,
        bookings[idx].discount_type
      );

      bookings[idx] = {
        ...bookings[idx],
        status: newStatus,
        amount_due: amountDue,
        reviewed_by: data.reviewed_by || session.user_id || bookings[idx].reviewed_by,
        reviewed_at: data.reviewed_at || new Date().toISOString(),
        review_remarks: data.review_remarks !== undefined ? data.review_remarks : bookings[idx].review_remarks,
        updated_at: new Date().toISOString()
      };
      api._set('bookings', bookings);
      logAuditAction(session, 'REVIEW', 'booking', id, { status: newStatus, amount_due: amountDue });

      // Create notification for passenger if user_id exists
      const passengers = api._get('passengers') || [];
      const passenger = passengers.find(p => p.id === bookings[idx].passenger_id);
      if (passenger && passenger.user_id) {
        let msg = '';
        if (newStatus === 'Approved') {
          msg = `Your booking for Trip ${bookings[idx].trip_id} has been approved. Amount Due: ₱${amountDue.toFixed(2)}. Please proceed to payment.`;
        } else if (newStatus === 'Rejected') {
          msg = `Your booking for Trip ${bookings[idx].trip_id} has been rejected. Remarks: ${bookings[idx].review_remarks}`;
        }
        if (msg) {
          const notifs = api._get('notifications') || [];
          notifs.push({
            id: 'notif_' + Math.random().toString(36).substring(2, 9),
            user_id: passenger.user_id,
            type: 'Booking',
            message: msg,
            link: '/passenger/my-bookings.html',
            is_read: false,
            created_at: new Date().toISOString()
          });
          api._set('notifications', notifs);
        }
      }

      return bookings[idx];
    }
  },

  // --- E-Tickets ---
  etickets: {
    async list() {
      // FUTURE: GET /api/etickets
      return api._get('etickets') || [];
    },
    async create(data) {
      // FUTURE: POST /api/etickets
      const session = api._requireAnyRole(['passenger', 'receptionist']);
      if (session.role === 'passenger' && data.booking_id) {
        const booking = (api._get('bookings') || []).find(b => b.id === data.booking_id);
        if (!booking) throw new Error('Booking not found.');
        const passengers = api._get('passengers') || [];
        const ownPsg = passengers.find(p => p.user_id === session.user_id);
        const bookPsg = passengers.find(p => p.id === booking.passenger_id);
        if ((bookPsg && bookPsg.user_id && bookPsg.user_id !== session.user_id) ||
            (ownPsg && booking.passenger_id && booking.passenger_id !== ownPsg.id)) {
          throw new Error('Forbidden: you can only issue e-tickets for your own bookings.');
        }
        if (booking.status !== 'Paid') {
          throw new Error('E-ticket can only be issued for a Paid booking.');
        }
      }
      const etickets = api._get('etickets') || [];
      // Idempotency: return existing e-ticket if one was already issued for this booking.
      if (data.booking_id) {
        const existing = etickets.find(e => e.booking_id === data.booking_id);
        if (existing) return existing;
      }
      const newEticket = {
        id: 'etk_' + Math.random().toString(36).substring(2, 9),
        booking_id: data.booking_id || null,
        ticket_no: data.ticket_no || api.generateEticketNo(),
        passenger_name: data.passenger_name || 'Passenger',
        gcash_ref: data.gcash_ref || null,
        issued_at: data.issued_at || new Date().toISOString()
      };
      etickets.push(newEticket);
      api._set('etickets', etickets);
      return newEticket;
    }
  },

  // --- Notifications ---
  notifications: {
    async list() {
      // FUTURE: GET /api/notifications
      return api._get('notifications') || [];
    },
    async listByUser(userId) {
      // FUTURE: GET /api/notifications?user_id=:userId
      const notifs = api._get('notifications') || [];
      return notifs.filter(n => n.user_id === userId);
    },
    async create(data) {
      // FUTURE: POST /api/notifications
      const session = api._getSession();
      if (!session) throw new Error('Unauthorized: login required.');
      const notifs = api._get('notifications') || [];
      const newNotif = {
        id: 'notif_' + Math.random().toString(36).substring(2, 9),
        user_id: data.user_id || null,
        type: data.type || 'System',
        message: data.message || '',
        link: data.link || null,
        is_read: data.is_read !== undefined ? Boolean(data.is_read) : false,
        created_at: new Date().toISOString()
      };
      notifs.push(newNotif);
      api._set('notifications', notifs);
      return newNotif;
    },
    async markAsRead(id) {
      // FUTURE: PATCH /api/notifications/:id/read
      const session = api._getSession();
      if (!session) throw new Error('Unauthorized: login required.');
      const notifs = api._get('notifications') || [];
      const idx = notifs.findIndex(n => n.id === id);
      if (idx === -1) return null;
      if (session.role !== 'administrator' && notifs[idx].user_id !== session.user_id) {
        throw new Error('Forbidden: you can only mark your own notifications as read.');
      }
      notifs[idx].is_read = true;
      api._set('notifications', notifs);
      return notifs[idx];
    },
    async markAllAsRead() {
      // FUTURE: PATCH /api/notifications/read-all
      const session = api._getSession();
      if (!session) throw new Error('Unauthorized: login required.');
      const notifs = api._get('notifications') || [];
      let changed = false;
      for (const n of notifs) {
        if (n.user_id === session.user_id && !n.is_read) {
          n.is_read = true;
          changed = true;
        }
      }
      if (changed) api._set('notifications', notifs);
      return true;
    }
  },

  // --- Inspections ---
  inspections: {
    async list() {
      // FUTURE: GET /api/inspections
      return api._get('inspections') || [];
    },
    async listByTrip(tripId) {
      // FUTURE: GET /api/inspections?trip_id=:tripId
      const inspections = api._get('inspections') || [];
      return inspections.filter(i => i.trip_id === tripId);
    },
    async listByBoat(boatId) {
      // FUTURE: GET /api/inspections?boat_id=:boatId
      const inspections = api._get('inspections') || [];
      return inspections.filter(i => i.boat_id === boatId);
    },
    async create(data) {
      // FUTURE: POST /api/inspections
      const session = api._requireAnyRole(['crew']);
      api._assertCrewActive();
      if (session.role === 'crew') {
        const member = await api.crewMembers.getByUser(session.user_id);
        if (member?.boat_id && data.boat_id && data.boat_id !== member.boat_id) {
          throw new Error('Forbidden: you can only submit inspections for your assigned vessel.');
        }
      }
      const inspections = api._get('inspections') || [];
      const inspectionType = data.inspection_type || 'Pre-departure';
      // CR-08: Post-arrival inspection is locked read-only once submitted; prevent duplicate rows.
      if (inspectionType === 'Post-arrival' && data.trip_id) {
        const duplicatePost = inspections.some(i =>
          i.trip_id === data.trip_id &&
          (!data.boat_id || !i.boat_id || i.boat_id === data.boat_id) &&
          i.inspection_type === 'Post-arrival'
        );
        if (duplicatePost) {
          throw new Error('A Post-arrival inspection has already been submitted and locked for this trip.');
        }
      }
      const newInsp = {
        id: 'insp_' + Math.random().toString(36).substring(2, 9),
        trip_id: data.trip_id || null,
        boat_id: data.boat_id || null,
        inspection_type: inspectionType, // Pre-departure | Post-arrival
        items: data.items || [], // Array of {item: Life jackets|Engine|Fuel|Hull|Passenger count, result: Pass|Fail, note}
        counted_passengers: parseInt(data.counted_passengers) || 0,
        manifest_count: parseInt(data.manifest_count) || 0,
        overall: data.overall || 'Passed', // Passed | Failed
        remarks: data.remarks || '',
        inspected_by: data.inspected_by || session.user_id || null,
        inspected_at: data.inspected_at || new Date().toISOString()
      };
      inspections.push(newInsp);
      api._set('inspections', inspections);

      // New pre-departure evidence invalidates any departure approval recorded against
      // the previous inspection, exactly like a schedule edit or hold. Without this a
      // Failed re-inspection could still be marked Departed on the old clearance.
      if (newInsp.inspection_type === 'Pre-departure' && newInsp.trip_id) {
        const trips = api._get('trips') || [];
        const tIdx = trips.findIndex(t => t.id === newInsp.trip_id);
        if (tIdx !== -1) {
          trips[tIdx].approval_revision = (trips[tIdx].approval_revision || 0) + 1;
          trips[tIdx].updated_at = new Date().toISOString();
          api._set('trips', trips);
        }
      }
      return newInsp;
    }
  },

  // --- GPS Logs ---
  gpsLogs: {
    async list() { return api._get('gps_logs') || []; },
    // Manual broadcast from the crew page: the crew member's device position is
    // recorded against the vessel assigned to them.
    async record({ lat, lng }) {
      const session = api._requireRole('crew');
      api._assertCrewActive();
      const latNum = Number(lat), lngNum = Number(lng);
      if (!Number.isFinite(latNum) || !Number.isFinite(lngNum)) throw new Error('Invalid GPS coordinates.');
      const member = (api._get('crew_members') || []).find(m => m.user_id === session.user_id);
      if (!member || !member.boat_id) throw new Error('No vessel is assigned to your crew account.');
      const boats = api._get('boats') || [];
      const boat = boats.find(b => b.id === member.boat_id);
      if (boat && boat.boat_status && boat.boat_status !== 'Active') {
        throw new Error(`Cannot broadcast GPS while vessel is ${boat.boat_status}.`);
      }
      const logs = api._get('gps_logs') || [];
      const entry = {
        id: 'gps_' + Math.random().toString(36).substring(2, 9),
        boat_id: member.boat_id,
        lat: latNum,
        lng: lngNum,
        recorded_at: new Date().toISOString()
      };
      logs.push(entry);
      api._set('gps_logs', logs);
      return entry;
    },
    // Demo water box west of Talim Island; random positions used to land on shore.
    demoPosition() {
      return {
        lat: parseFloat((14.395 + Math.random() * 0.018).toFixed(4)),
        lng: parseFloat((121.195 + Math.random() * 0.015).toFixed(4))
      };
    },
    safePosition(log) {
      const p = log || api.gpsLogs.demoPosition();
      const inWater = p.lat >= 14.395 && p.lat <= 14.413 && p.lng >= 121.195 && p.lng <= 121.210;
      return inWater ? p : api.gpsLogs.demoPosition();
    },
    async simulateMovement(boatId = null) {
      const session = api._requireAnyRole(['crew', 'administrator']);
      let targetBoatId = boatId || null;
      if (session.role === 'crew') {
        api._assertCrewActive();
        const member = await api.crewMembers.getByUser(session.user_id);
        if (!member || !member.boat_id) {
          throw new Error('No vessel is assigned to your crew account.');
        }
        if (targetBoatId && targetBoatId !== member.boat_id) {
          throw new Error('Forbidden: crew can only simulate GPS for their assigned vessel.');
        }
        targetBoatId = member.boat_id;
      }

      const trips = api._get('trips') || [];
      // Move boats on Scheduled and Departed trips (not Held, Arrived, Cancelled).
      // A boat can hold several active trips (e.g. today's Departed run plus a
      // Scheduled one tomorrow); it must still get exactly one position per tick,
      // otherwise duplicate near-simultaneous logs break the speed-based ETA.
      const activeTrips = trips
        .filter(t => (t.trip_status === 'Scheduled' || t.trip_status === 'Departed') && (!targetBoatId || t.boat_id === targetBoatId))
        .sort((a, b) => {
          if ((a.trip_status === 'Departed') !== (b.trip_status === 'Departed')) return a.trip_status === 'Departed' ? -1 : 1;
          return (parsePhtMs(a.departure_time) || 0) - (parsePhtMs(b.departure_time) || 0);
        });
      const boats = api._get('boats') || [];
      if (session.role === 'crew' && targetBoatId) {
        const assignedBoat = boats.find(b => b.id === targetBoatId);
        if (assignedBoat && assignedBoat.boat_status && assignedBoat.boat_status !== 'Active') {
          throw new Error(`Cannot simulate GPS while vessel is ${assignedBoat.boat_status}.`);
        }
      }
      const routes = api._get('routes') || [];
      const terminals = api._get('terminals') || [];
      const logs = api._get('gps_logs') || [];
      const movedBoats = new Set();
      activeTrips.forEach(trip => {
        if (movedBoats.has(trip.boat_id)) return;
        const boat = boats.find(b => b.id === trip.boat_id);
        if (!boat || (boat.boat_status && boat.boat_status !== 'Active')) return;
        movedBoats.add(trip.boat_id);
        const route = routes.find(r => r.id === trip.route_id);
        const dest = route ? terminals.find(t => t.id === route.destination_terminal_id) : null;
        const boatLogs = logs.filter(l => l.boat_id === boat.id).sort((a, b) => new Date(a.recorded_at) - new Date(b.recorded_at));
        const last = boatLogs[boatLogs.length - 1];
        let pos = last ? { lat: Number(last.lat), lng: Number(last.lng) } : api.gpsLogs.demoPosition();
        if (dest && Number.isFinite(Number(dest.lat)) && Number.isFinite(Number(dest.lng))) {
          // Step a fraction of the remaining distance each tick so the projected
          // ETA converges instead of jumping around random demo points.
          const step = 0.12;
          pos = {
            lat: pos.lat + (Number(dest.lat) - pos.lat) * step + (Math.random() - 0.5) * 0.001,
            lng: pos.lng + (Number(dest.lng) - pos.lng) * step + (Math.random() - 0.5) * 0.001
          };
        } else {
          pos = api.gpsLogs.demoPosition();
        }
        logs.push({
          id: 'gps_' + Math.random().toString(36).substring(2, 9),
          boat_id: boat.id,
          lat: Number(pos.lat.toFixed(5)),
          lng: Number(pos.lng.toFixed(5)),
          recorded_at: new Date().toISOString()
        });
      });
      api._set('gps_logs', logs);
      return logs;
    }
  },

  // --- Alerts ---
  alerts: {
    async list() {
      // FUTURE: GET /api/alerts
      return api._get('alerts') || [];
    },
    async create(data) {
      // FUTURE: POST /api/alerts
      const session = api._requireAnyRole(['crew', 'passenger']);
      api._assertCrewActive();
      const alerts = api._get('alerts') || [];

      // Auto-populate trip_id and boat_id from sender's current trip if not provided
      let tripId = data.trip_id;
      let boatId = data.boat_id;

      if (!tripId || !boatId) {
        if (session && session.user_id) {
          // Check if sender is a crew member
          const crewMember = await api.crewMembers.getByUser(session.user_id);
          if (crewMember && crewMember.boat_id) {
            // Find the active trip for this boat
            const trips = api._get('trips') || [];
            const activeTrip = trips.find(t =>
              t.boat_id === crewMember.boat_id &&
              (t.trip_status === 'Scheduled' || t.trip_status === 'Departed')
            );
            if (activeTrip) {
              tripId = tripId || activeTrip.id;
              boatId = boatId || activeTrip.boat_id;
            }
          }
        }
      }

      const senderId = session.role === 'administrator' ? (data.sent_by_user_id || session.user_id) : session.user_id;
      // CR-09: Atomic duplicate guard for non-admin senders on the same trip
      if (session.role !== 'administrator' && tripId) {
        const hasOpen = alerts.some(a =>
          a.trip_id === tripId &&
          a.sent_by_user_id === senderId &&
          a.status === 'Open'
        );
        if (hasOpen) {
          throw new Error('An open SOS alert already exists for this trip and sender.');
        }
      }

      const derivedRole = session.role === 'crew'
        ? 'Crew'
        : (session.role === 'passenger' ? 'Passenger' : (data.sender_role || 'Crew'));
      const newAlert = {
        id: 'alt_' + Math.random().toString(36).substring(2, 9),
        trip_id: tripId || null,
        boat_id: boatId || null,
        sent_by_user_id: senderId,
        sender_role: derivedRole,
        message: data.message || 'SOS Emergency Alert triggered!',
        status: session.role === 'administrator' ? (data.status || 'Open') : 'Open',
        created_at: new Date().toISOString(),
        acknowledged_at: session.role === 'administrator' ? (data.acknowledged_at || null) : null
      };
      alerts.push(newAlert);
      api._set('alerts', alerts);
      api._broadcastAlertsChanged();
      logAuditAction(session, 'CREATE', 'alert', newAlert.id, { trip_id: newAlert.trip_id, boat_id: newAlert.boat_id, sender_role: newAlert.sender_role });
      return newAlert;
    },
    async acknowledge(id, acknowledgedBy = null, csrfToken) {
      const session = api._requireAnyRole(['administrator', 'port_manager']);
      api._requireCSRF(csrfToken);
      const alerts = api._get('alerts') || [];
      const idx = alerts.findIndex(a => a.id === id);
      if (idx === -1) throw new Error('Alert not found.');
      // Idempotent: if already acknowledged, return as-is (no error).
      if (alerts[idx].status === 'Acknowledged') {
        return alerts[idx];
      }
      const oldStatus = alerts[idx].status;
      alerts[idx].status = 'Acknowledged';
      alerts[idx].acknowledged_by = acknowledgedBy || (session && session.user_id) || null;
      alerts[idx].acknowledged_at = new Date().toISOString();
      api._set('alerts', alerts);
      api._broadcastAlertsChanged();
      logAuditAction(session, 'ACKNOWLEDGE', 'alert', id, {
        oldStatus,
        newStatus: 'Acknowledged',
        boat_id: alerts[idx].boat_id || null,
        trip_id: alerts[idx].trip_id || null
      });
      return alerts[idx];
    }
  },

  // --- Settings ---
  settings: {
    async get() {
      // FUTURE: GET /api/settings
      const defaults = {
        discount_rate_senior: 20,
        discount_rate_pwd: 20,
        discount_rate_student: 20,
        cargo_rate_per_kg: 2.00,
        gcash_account_name: 'BOATTRACK BINANGONAN PORT',
        gcash_account_number: '0917-845-2210'
      };
      return { ...defaults, ...(api._get('settings') || {}) };
    },
    async update(data, csrfToken) {
      // FUTURE: PUT /api/settings
      const session = api._requireRole('administrator');
      api._requireCSRF(csrfToken);
      const current = api._get('settings') || { discount_rate_senior: 20, discount_rate_pwd: 20, discount_rate_student: 20, cargo_rate_per_kg: 2.00 };
      const oldData = { ...current };
      const updated = { ...current, ...data };
      api._set('settings', updated);
      logAuditAction(session, 'UPDATE', 'settings', 'global', { changes: data, previous: oldData });
      return updated;
    }
  },

  // --- Crew Applications ---
  crewApplications: {
    async list() {
      // FUTURE: GET /api/crew_applications
      return api._get('crew_applications') || [];
    },
    async get(id) {
      // FUTURE: GET /api/crew_applications/:id
      const apps = api._get('crew_applications') || [];
      return apps.find(a => a.id === id);
    },
    async create(data, csrfToken) {
      // FUTURE: POST /api/crew_applications
      const session = api._requireAnyRole(['administrator', 'boat_operator']);
      api._requireCSRF(csrfToken);
      const apps = api._get('crew_applications') || [];
      
      const isOperator = session.role === 'boat_operator';

      // Operators always file against one of their own boats.
      if (isOperator && !data.boat_id) {
        throw new Error('A boat is required for crew applications.');
      }

      // Validate boat if provided
      if (data.boat_id) {
        const boats = api._get('boats') || [];
        const boat = boats.find(b => b.id === data.boat_id);
        if (!boat) throw new Error('Boat not found.');
        if (boat.registration_status !== 'Verified') {
          throw new Error(`Cannot apply to boat "${boat.name}": registration is ${boat.registration_status}. Only Verified boats can accept crew.`);
        }
        if (boat.boat_status !== 'Active') {
          throw new Error(`Cannot apply to boat "${boat.name}": boat is ${boat.boat_status}. Only Active boats can accept crew.`);
        }
        // Operators may only apply for boats they operate.
        if (isOperator && boat.operator_id !== session.user_id) {
          throw new Error('Forbidden: you can only create applications for boats you operate.');
        }
      }
      
      const newApp = {
        id: 'capp_' + Math.random().toString(36).substring(2, 9),
        // applicant_user_id drives role promotion at provisioning, so it is
        // administrator-only. Operator-filed applications are for walk-ins with
        // no account yet; a new crew login is created on approval.
        applicant_user_id: isOperator ? null : (data.applicant_user_id || null),
        full_name: data.full_name,
        contact: data.contact || null,
        boat_id: data.boat_id || null,
        // Operators start at the bottom of the pipeline; they may not pre-set a
        // stage or claim an already-decided application.
        stage: isOperator ? 'Requested' : (data.stage || 'Requested'),
        decided_at: isOperator ? null : (data.decided_at || null),
        crew_member_id: isOperator ? null : (data.crew_member_id || null),
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      };
      apps.push(newApp);
      api._set('crew_applications', apps);
      logAuditAction(session, 'CREATE', 'crew_application', newApp.id, { full_name: newApp.full_name, boat_id: newApp.boat_id });
      return newApp;
    },
    async update(id, data, csrfToken) {
      // FUTURE: PUT /api/crew_applications/:id
      const session = api._requireRole('administrator');
      api._requireCSRF(csrfToken);
      const apps = api._get('crew_applications') || [];
      const idx = apps.findIndex(a => a.id === id);
      if (idx === -1) throw new Error('Crew application not found.');
      const oldData = { ...apps[idx] };
      
      // Validate boat_id if being changed
      if (data.boat_id !== undefined && data.boat_id !== apps[idx].boat_id) {
        if (data.boat_id) {
          const boats = api._get('boats') || [];
          const boat = boats.find(b => b.id === data.boat_id);
          if (!boat) throw new Error('Boat not found.');
          if (boat.registration_status !== 'Verified') {
            throw new Error(`Cannot assign to boat "${boat.name}": registration is ${boat.registration_status}. Only Verified boats can accept crew.`);
          }
          if (boat.boat_status !== 'Active') {
            throw new Error(`Cannot assign to boat "${boat.name}": boat is ${boat.boat_status}. Only Active boats can accept crew.`);
          }
        }
      }
      
      apps[idx] = { ...apps[idx], ...data, updated_at: new Date().toISOString() };
      api._set('crew_applications', apps);
      logAuditAction(session, 'UPDATE', 'crew_application', id, { changes: data, previous: oldData });
      return apps[idx];
    },
    async decide(id, decision, csrfToken) {
      // FUTURE: PATCH /api/crew_applications/:id/decide
      const session = api._requireAnyRole(['administrator', 'boat_operator']);
      api._requireCSRF(csrfToken);
      const apps = api._get('crew_applications') || [];
      const idx = apps.findIndex(a => a.id === id);
      if (idx === -1) throw new Error('Crew application not found.');
      const app = apps[idx];
      const oldStage = app.stage;

      // Operators may only decide applications for boats they operate, and may
      // not finalize acceptance (that is the administrator's verify/provision).
      if (session.role === 'boat_operator') {
        const boats = api._get('boats') || [];
        const boat = boats.find(b => b.id === app.boat_id);
        if (!boat || boat.operator_id !== session.user_id) {
          throw new Error('Forbidden: you can only decide applications for boats you operate.');
        }
        if (boat.registration_status !== 'Verified' || boat.boat_status !== 'Active') {
          throw new Error('Cannot advance application: assigned boat must be Verified and Active.');
        }
        // Whitelist & forward-only progression: operators move an application forward, never backward or finalizing it.
        const STAGE_FLOW = ['Requested', 'Form Pending', 'Operator Review', 'Pending Admin Verification'];
        const currentIdx = STAGE_FLOW.indexOf(oldStage);
        const targetIdx = STAGE_FLOW.indexOf(decision);
        if (targetIdx <= 0) {
          throw new Error('Operators may only advance an application to Form Pending, Operator Review or Pending Admin Verification.');
        }
        if (currentIdx === -1 || currentIdx >= STAGE_FLOW.length - 1) {
          throw new Error(`Application in stage "${oldStage}" can no longer be advanced by an operator.`);
        }
        if (targetIdx <= currentIdx) {
          throw new Error(`Cannot move application backward from "${oldStage}" to "${decision}".`);
        }
      }

      apps[idx] = {
        ...app,
        stage: decision,
        decided_at: new Date().toISOString(),
        crew_member_id: decision === 'Accepted' ? (app.crew_member_id || null) : null,
        updated_at: new Date().toISOString()
      };
      api._set('crew_applications', apps);
      logAuditAction(session, 'DECIDE', 'crew_application', id, { decision, oldStage });
      return apps[idx];
    },
    async verifyAndProvision(id, data = {}, csrfToken) {
      // FUTURE: POST /api/crew_applications/:id/verify
      const session = api._requireRole('administrator');
      api._requireCSRF(csrfToken);
      const apps = api._get('crew_applications') || [];
      const idx = apps.findIndex(a => a.id === id);
      if (idx === -1) throw new Error('Crew application not found.');
      const app = apps[idx];
      if (app.stage !== 'Pending Admin Verification') {
        throw new Error('Crew application is not awaiting admin verification.');
      }

      // Re-check uniqueness case-insensitively at submission time in case another admin claimed it.
      const users = api._get('users') || [];
      const applicantUserId = app.applicant_user_id || null;
      if (data.email && users.some(u => u.id !== applicantUserId && String(u.email || '').trim().toLowerCase() === String(data.email).trim().toLowerCase())) {
        throw new Error('Email already exists.');
      }
      if (data.username && users.some(u => u.id !== applicantUserId && String(u.username || '').trim().toLowerCase() === String(data.username).trim().toLowerCase())) {
        throw new Error('Username already exists.');
      }

      let userId = app.applicant_user_id;
      if (userId) {
        // Reuse the applicant's existing login, but promote it: otherwise they keep
        // their old role and cannot enter /crew/. Apply the email/username the admin
        // edited in the provisioning form instead of silently ignoring them.
        const updates = {
          role: 'crew',
          must_change_password: true,
          password_hash: data.password || '123'
        };
        if (data.email) updates.email = data.email;
        if (data.username) updates.username = data.username;
        await api.users.update(userId, updates, csrfToken);
      } else {
        const email = data.email || `${app.full_name.toLowerCase().replace(/[^a-z0-9]/g, '')}@boattrack.local`;
        const username = data.username || `crew_${Math.random().toString(36).substring(2, 7)}`;
        const password = data.password || '123';
        // api.users.create hashes password_hash with salted PBKDF2-HMAC-SHA256.
        const newUser = await api.users.create({
          full_name: app.full_name,
          email,
          username,
          password_hash: password,
          role: 'crew',
          must_change_password: true
        }, csrfToken);
        userId = newUser.id;
      }

      const crewData = {
        boat_id: app.boat_id,
        full_name: app.full_name,
        role: data.role || 'Crew',
        status: 'Active'
      };
      const members = api._get('crew_members') || [];
      let crewMember = members.find(m => m.user_id === userId);
      if (crewMember) {
        crewMember = { ...crewMember, ...crewData };
        const idx = members.findIndex(m => m.id === crewMember.id);
        members[idx] = crewMember;
        api._set('crew_members', members);
      } else {
        crewMember = await api.crewMembers.create({ user_id: userId, ...crewData }, csrfToken);
      }

      apps[idx] = {
        ...app,
        stage: 'Accepted',
        applicant_user_id: userId,
        crew_member_id: crewMember.id,
        decided_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      };
      api._set('crew_applications', apps);
      logAuditAction(session, 'VERIFY_PROVISION', 'crew_application', id, { userId, crewMemberId: crewMember.id, role: data.role });
      return apps[idx];
    },
    async delete(id, csrfToken) {
      // FUTURE: DELETE /api/crew_applications/:id
      const session = api._requireRole('administrator');
      api._requireCSRF(csrfToken);
      let apps = api._get('crew_applications') || [];
      const deletedApp = apps.find(a => a.id === id);
      apps = apps.filter(a => a.id !== id);
      api._set('crew_applications', apps);
      logAuditAction(session, 'DELETE', 'crew_application', id, { full_name: deletedApp?.full_name });
      return true;
    }
  },

  // --- Crew Members ---
  crewMembers: {
    async list() {
      // FUTURE: GET /api/crew_members
      return api._get('crew_members') || [];
    },
    async get(id) {
      // FUTURE: GET /api/crew_members/:id
      const members = api._get('crew_members') || [];
      return members.find(m => m.id === id);
    },
    async getByUser(userId) {
      // FUTURE: GET /api/crew_members?user_id=:userId
      const members = api._get('crew_members') || [];
      const matches = members.filter(m => m.user_id === userId);
      // Older admin-created accounts carry two rows for one login (one
      // auto-created without a vessel). Prefer the row that has the boat so the
      // crew portal binds to the real assignment.
      return matches.find(m => m.boat_id) || matches[0];
    },
    async create(data, csrfToken) {
      // FUTURE: POST /api/crew_members
      const session = api._requireRole('administrator');
      api._requireCSRF(csrfToken);
      const members = api._get('crew_members') || [];
      const newMember = {
        id: 'cm_' + Math.random().toString(36).substring(2, 9),
        user_id: data.user_id || null,
        boat_id: data.boat_id || null,
        full_name: data.full_name,
        role: data.role || 'Crew',
        status: data.status || 'Active',
        created_at: new Date().toISOString()
      };
      members.push(newMember);
      api._set('crew_members', members);
      logAuditAction(session, 'CREATE', 'crew_member', newMember.id, { user_id: newMember.user_id, boat_id: newMember.boat_id });
      return newMember;
    },
    async update(id, data, csrfToken) {
      // FUTURE: PUT /api/crew_members/:id
      const session = api._requireAnyRole(['administrator', 'boat_owner', 'boat_operator']);
      api._requireCSRF(csrfToken);
      const members = api._get('crew_members') || [];
      const idx = members.findIndex(m => m.id === id);
      if (idx === -1) throw new Error('Crew member not found.');
      const oldData = { ...members[idx] };

      if (session.role !== 'administrator') {
        const boats = api._get('boats') || [];
        const boat = boats.find(b => b.id === members[idx].boat_id);
        // Owners manage crew on boats they registered; operators on boats they run.
        const isMine = boat && (
          (session.role === 'boat_owner' && boat.owner_id === session.user_id) ||
          (session.role === 'boat_operator' && boat.operator_id === session.user_id)
        );
        if (!isMine) {
          throw new Error('Forbidden: you can only manage crew assigned to your own boats.');
        }
        // Non-admins may update operational details only; assignment, role and
        // the linked login account remain administrator-controlled.
        const changes = {};
        if (data.contact !== undefined) changes.contact = data.contact;
        if (data.status !== undefined) {
          if (!['Active', 'Inactive'].includes(data.status)) throw new Error('Invalid crew status.');
          changes.status = data.status;
        }
        members[idx] = { ...members[idx], ...changes };

        // Contact lives on the linked user account (that is what the crew's own
        // profile reads), so the edit must be written there too rather than
        // leaving two divergent copies.
        if (changes.contact !== undefined && members[idx].user_id) {
          const users = api._get('users') || [];
          const uIdx = users.findIndex(u => u.id === members[idx].user_id);
          if (uIdx !== -1) {
            users[uIdx] = { ...users[uIdx], contact: changes.contact };
            api._set('users', users);
          }
        }
      } else {
        members[idx] = { ...members[idx], ...data };
      }

      api._set('crew_members', members);
      logAuditAction(session, 'UPDATE', 'crew_member', id, { changes: data, previous: oldData });
      return members[idx];
    },
    async updateSelf(userId, data) {
      // Crew member updates their own linked record(s) (name + contact synced to users)
      const session = api._getSession();
      if (!session || session.user_id !== userId) {
        throw new Error('Unauthorized: you can only update your own crew profile.');
      }
      api._assertCrewActive();
      const members = api._get('crew_members') || [];
      const matchIndices = [];
      for (let i = 0; i < members.length; i++) {
        if (members[i].user_id === userId) matchIndices.push(i);
      }
      if (matchIndices.length === 0) return null;
      const allowed = {};
      if (data.full_name !== undefined) allowed.full_name = data.full_name;
      if (data.contact !== undefined) allowed.contact = data.contact;
      const preferredIdx = matchIndices.find(i => members[i].boat_id) ?? matchIndices[0];
      if (Object.keys(allowed).length === 0) return members[preferredIdx];
      for (const i of matchIndices) {
        members[i] = { ...members[i], ...allowed };
      }
      api._set('crew_members', members);
      // Also sync name/contact to users table only when a field actually changed (CR-14: avoid redundant write)
      if (allowed.full_name !== undefined || allowed.contact !== undefined) {
        const users = api._get('users') || [];
        const uIdx = users.findIndex(u => u.id === userId);
        if (uIdx !== -1) {
          const userPatch = {};
          if (allowed.full_name !== undefined && users[uIdx].full_name !== allowed.full_name) {
            userPatch.full_name = allowed.full_name;
          }
          if (allowed.contact !== undefined && users[uIdx].contact !== allowed.contact) {
            userPatch.contact = allowed.contact;
          }
          if (Object.keys(userPatch).length > 0) {
            users[uIdx] = { ...users[uIdx], ...userPatch };
            api._set('users', users);
          }
        }
      }
      return members[preferredIdx];
    },
    async delete(id, csrfToken) {
      // FUTURE: DELETE /api/crew_members/:id
      const session = api._requireRole('administrator');
      api._requireCSRF(csrfToken);
      let members = api._get('crew_members') || [];
      const deletedMember = members.find(m => m.id === id);
      members = members.filter(m => m.id !== id);
      api._set('crew_members', members);
      logAuditAction(session, 'DELETE', 'crew_member', id, { user_id: deletedMember?.user_id });
      return true;
    }
  },

  // --- Crew Attendance ---
  crewAttendance: {
    async list() {
      // FUTURE: GET /api/crew_attendance
      return api._get('crew_attendance') || [];
    },
    async get(id) {
      // FUTURE: GET /api/crew_attendance/:id
      const records = api._get('crew_attendance') || [];
      return records.find(r => r.id === id);
    },
    async listByCrewMember(crewMemberId) {
      // FUTURE: GET /api/crew_attendance?crew_member_id=:id
      const records = api._get('crew_attendance') || [];
      return records.filter(r => r.crew_member_id === crewMemberId);
    },
    async create(data, csrfToken) {
      // FUTURE: POST /api/crew_attendance
      const session = api._requireAnyRole(['administrator', 'boat_operator']);
      api._requireCSRF(csrfToken);
      // Operator scope: only for crew on boats they operate
      if (session.role === 'boat_operator') {
        const members = api._get('crew_members') || [];
        const member = members.find(m => m.id === data.crew_member_id);
        if (!member) throw new Error('Crew member not found.');
        const boats = api._get('boats') || [];
        const boat = boats.find(b => b.id === member.boat_id);
        if (!boat || boat.operator_id !== session.user_id) {
          throw new Error('Forbidden: you can only record attendance for crew on your boats.');
        }
      }
      const records = api._get('crew_attendance') || [];
      if (records.some(r => r.crew_member_id === data.crew_member_id && r.date === data.date)) {
        throw new Error('Attendance for this crew member on this date already exists.');
      }
      const newRecord = {
        id: 'att_' + Math.random().toString(36).substring(2, 9),
        crew_member_id: data.crew_member_id,
        date: data.date,
        time_in: data.time_in || null,
        time_out: data.time_out || null,
        status: data.status || 'Present',
        remarks: data.remarks || '',
        created_at: new Date().toISOString()
      };
      records.push(newRecord);
      api._set('crew_attendance', records);
      return newRecord;
    },
    async update(id, data, csrfToken) {
      // FUTURE: PUT /api/crew_attendance/:id
      const session = api._requireAnyRole(['administrator', 'boat_operator']);
      api._requireCSRF(csrfToken);
      const records = api._get('crew_attendance') || [];
      const idx = records.findIndex(r => r.id === id);
      if (idx === -1) throw new Error('Attendance record not found.');
      // Operator scope
      if (session.role === 'boat_operator') {
        const members = api._get('crew_members') || [];
        const member = members.find(m => m.id === records[idx].crew_member_id);
        if (!member) throw new Error('Crew member not found.');
        const boats = api._get('boats') || [];
        const boat = boats.find(b => b.id === member.boat_id);
        if (!boat || boat.operator_id !== session.user_id) {
          throw new Error('Forbidden: you can only update attendance for crew on your boats.');
        }
      }
      const nextCrewId = data.crew_member_id !== undefined ? data.crew_member_id : records[idx].crew_member_id;
      const nextDate = data.date !== undefined ? data.date : records[idx].date;
      if (records.some(r => r.id !== id && r.crew_member_id === nextCrewId && r.date === nextDate)) {
        throw new Error('Attendance for this crew member on this date already exists.');
      }
      records[idx] = { ...records[idx], ...data };
      api._set('crew_attendance', records);
      return records[idx];
    },
    async delete(id, csrfToken) {
      // FUTURE: DELETE /api/crew_attendance/:id
      const session = api._requireAnyRole(['administrator', 'boat_operator']);
      api._requireCSRF(csrfToken);
      const records = api._get('crew_attendance') || [];
      const record = records.find(r => r.id === id);
      if (!record) throw new Error('Attendance record not found.');
      // Operator scope
      if (session.role === 'boat_operator') {
        const members = api._get('crew_members') || [];
        const member = members.find(m => m.id === record.crew_member_id);
        if (!member) throw new Error('Crew member not found.');
        const boats = api._get('boats') || [];
        const boat = boats.find(b => b.id === member.boat_id);
        if (!boat || boat.operator_id !== session.user_id) {
          throw new Error('Forbidden: you can only delete attendance for crew on your boats.');
        }
      }
      api._set('crew_attendance', records.filter(r => r.id !== id));
      return true;
    }
  },

  // --- Weather Records ---
  weatherRecords: {
    async list() { return api._get('weather_records') || []; },
    async create(data) {
      api._requireRole('port_manager');
      const recs = api._get('weather_records') || [];
      const r = { id: 'wr_' + Math.random().toString(36).substring(2, 9), ...data };
      recs.push(r); api._set('weather_records', recs); return r;
    }
  },
  // --- Risk Scans ---
  riskScans: {
    async list() { return api._get('risk_scans') || []; },
    async listByTrip(tripId) { return (api._get('risk_scans') || []).filter(r => r.trip_id === tripId); },
    async create(data) {
      api._requireRole('port_manager');
      const recs = api._get('risk_scans') || [];
      const r = { id: 'rs_' + Math.random().toString(36).substring(2, 9), ...data };
      recs.push(r); api._set('risk_scans', recs); return r;
    },
    async update(id, data) {
      api._requireRole('port_manager');
      const recs = api._get('risk_scans') || [];
      const i = recs.findIndex(r => r.id === id);
      if (i > -1) { recs[i] = { ...recs[i], ...data }; api._set('risk_scans', recs); return recs[i]; }
      return null;
    }
  },
  // --- Departure Approvals ---
  departureApprovals: {
    async list() { return api._get('departure_approvals') || []; },
    async listByTrip(tripId) { return (api._get('departure_approvals') || []).filter(a => a.trip_id === tripId); },
    async create(data) {
      const session = api._requireRole('port_manager');
      const recs = api._get('departure_approvals') || [];
      const trip = (api._get('trips') || []).find(t => t.id === data.trip_id);
      if (!trip) throw new Error('Trip not found.');
      if (['Departed', 'Arrived', 'Cancelled'].includes(trip.trip_status)) {
        throw new Error(`Cannot record departure approval for a ${trip.trip_status} trip.`);
      }
      // Suspended boats cannot be cleared for departure.
      if (data.decision === 'Approved') {
        api._assertBoatActive(trip.boat_id, 'approving its departure');
      }
      const tripRev = trip.approval_revision || 0;
      // Idempotency check: avoid appending duplicate identical decisions for the same trip revision
      const tripApprovals = recs.filter(a => a.trip_id === data.trip_id);
      if (tripApprovals.length > 0) {
        tripApprovals.sort((a, b) => new Date(b.recorded_at) - new Date(a.recorded_at));
        const last = tripApprovals[0];
        if (last.decision === data.decision && (last.trip_revision || 0) === tripRev) {
          return last;
        }
      }
      const r = { id: 'da_' + Math.random().toString(36).substring(2, 9), ...data, trip_revision: tripRev };
      recs.push(r); api._set('departure_approvals', recs);
      logAuditAction(session, 'CREATE', 'departure_approval', r.id, { trip_id: data.trip_id, decision: data.decision });

      // A Held departure approval drives the trip to Held through the shared
      // trips.updateStatus helper so banner clearing, revision bump,
      // notifications, and audit log stay consistent.
      if (data.decision === 'Held' && trip.trip_status !== 'Held') {
        await api.trips.updateStatus(data.trip_id, 'Held', data.remarks || null);
      }
      return r;
    },
    async update(id, data) {
      api._requireRole('port_manager');
      const recs = api._get('departure_approvals') || [];
      const i = recs.findIndex(a => a.id === id);
      if (i > -1) { recs[i] = { ...recs[i], ...data }; api._set('departure_approvals', recs); return recs[i]; }
      return null;
    }
  },
  // --- Role guard helper ---
  // Administrators intentionally bypass every role check (full-access role).
  // Page-level access is still restricted by auth.requireAuth(), which only
  // allows an administrator into /admin/ pages.
  _requireAnyRole(roles) {
    const s = JSON.parse(localStorage.getItem('session')||'null');
    if (!s) throw new Error('Unauthorized: login required.');
    if (s.expires_at && new Date(s.expires_at) < new Date()) {
      localStorage.removeItem('session');
      throw new Error('Session expired. Please log in again.');
    }
    if (!roles.includes(s.role) && s.role !== 'administrator') {
      throw new Error('Forbidden: ' + roles.join(' or ') + ' only.');
    }
    return s;
  },

  _requireRole(role) {
    return api._requireAnyRole([role]);
  },

  _requireCSRF(csrfToken) {
    // prototype: CSRF disabled
    return;
  },

  _getSession() {
    return JSON.parse(localStorage.getItem('session') || 'null');
  },

  // Re-checked by every crew page's status watcher and by the crew write paths so a
  // member set Inactive mid-session cannot keep submitting safety records.
  _assertCrewActive() {
    const session = api._getSession();
    if (!session || session.role !== 'crew') return;
    const matches = (api._get('crew_members') || []).filter(m => m.user_id === session.user_id);
    const member = matches.find(m => m.boat_id) || matches[0];
    if (member && member.status !== 'Active') {
      throw new Error('Crew account is inactive. Contact your boat operator or owner.');
    }
  },

  audit: {
    async list() {
      return api._get('audit_logs') || [];
    }
  },

  passwordResets: {
    async request({ identifier, note = '' }) {
      const cleanId = String(identifier || '').trim();
      const cleanNote = String(note || '').trim().slice(0, 240);
      if (!cleanId) throw new Error('Please enter your registered email or username.');

      if (hasHttpOrigin() && typeof fetch === 'function') {
        try {
          const res = await fetch('/api/auth/forgot-password', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ identifier: cleanId, note: cleanNote })
          });
          const body = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(body.error || 'Could not submit reset request.');
          return body;
        } catch (err) {
          if (err && err.name !== 'TypeError' && !/fetch/i.test(err.message)) throw err;
        }
      }

      // Local fallback when running statically / isolated tests
      const idLower = cleanId.toLowerCase();
      const users = api._get('users') || [];
      const user = users.find(u =>
        u && u.status === 'Active' && (
          String(u.email || '').trim().toLowerCase() === idLower ||
          String(u.username || '').trim().toLowerCase() === idLower
        )
      );
      if (user) {
        const list = api._get('password_reset_requests') || [];
        const existing = list.find(r => r && r.user_id === user.id && r.status === 'Pending');
        if (existing) {
          if (cleanNote) existing.note = cleanNote;
          existing.requested_at = new Date().toISOString();
        } else {
          list.push({
            id: 'pwr_' + Math.random().toString(36).substring(2, 9),
            user_id: user.id,
            full_name: user.full_name,
            username: user.username,
            email: user.email,
            role: user.role,
            note: cleanNote || null,
            status: 'Pending',
            requested_at: new Date().toISOString()
          });
        }
        api._set('password_reset_requests', list);
        logAuditAction({ user_id: user.id, role: user.role, full_name: user.full_name }, 'PASSWORD_RESET_REQUEST', 'user', user.id, { identifier: cleanId });
      }
      return {
        ok: true,
        message: 'If an active account matches that email or username, a password reset request has been sent to the Port Administrator.'
      };
    },

    async list() {
      api._requireRole('administrator');
      return api._get('password_reset_requests') || [];
    },

    async issueTempPassword({ userId, requestId = null }) {
      const session = api._requireRole('administrator');
      if (hasHttpOrigin() && typeof fetch === 'function') {
        try {
          const res = await fetch('/api/auth/admin-reset-password', {
            method: 'POST',
            credentials: 'same-origin',
            headers: syncHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({ userId, requestId })
          });
          if (res.ok) {
            const body = await res.json();
            await syncHydrate();
            return body;
          } else if (res.status === 400 || res.status === 401 || res.status === 403 || res.status === 404) {
            const errBody = await res.json().catch(() => ({}));
            throw new Error(errBody.error || 'Failed to issue temporary password.');
          }
        } catch (err) {
          if (err && err.name !== 'TypeError' && !/fetch/i.test(err.message)) throw err;
        }
      }

      const users = api._get('users') || [];
      const idx = users.findIndex(u => u && u.id === userId);
      if (idx === -1) throw new Error('User not found.');
      if (users[idx].status !== 'Active') {
        throw new Error('Cannot issue a temporary password for a suspended or inactive account. Activate the account first.');
      }
      const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
      const digits = '23456789';
      const alpha = letters + digits;
      const pick = (pool) => pool[Math.floor(Math.random() * pool.length)];
      const tempPassword = `BT-${pick(letters)}${pick(digits)}${pick(alpha)}${pick(alpha)}-${pick(digits)}${pick(letters)}${pick(alpha)}${pick(alpha)}`;
      const { hash, salt } = await hashPasswordServerSide(tempPassword);
      users[idx] = { ...users[idx], password: null, password_hash: hash, password_salt: salt, must_change_password: true };
      api._set('users', users);

      const list = api._get('password_reset_requests') || [];
      const nowIso = new Date().toISOString();
      list.forEach(r => {
        if (r && r.status === 'Pending' && (r.user_id === userId || (requestId && r.id === requestId))) {
          r.status = 'Completed';
          r.resolved_by = session.user_id;
          r.resolved_at = nowIso;
        }
      });
      api._set('password_reset_requests', list);
      logAuditAction(session, 'PASSWORD_RESET_ISSUED', 'user', userId, { target_username: users[idx].username, request_id: requestId });
      return { ok: true, temporary_password: tempPassword, user: users[idx] };
    },

    async dismiss(requestId) {
      const session = api._requireRole('administrator');
      const list = api._get('password_reset_requests') || [];
      const idx = list.findIndex(r => r && r.id === requestId);
      if (idx === -1) throw new Error('Reset request not found.');
      list[idx] = {
        ...list[idx],
        status: 'Dismissed',
        resolved_by: session.user_id,
        resolved_at: new Date().toISOString()
      };
      api._set('password_reset_requests', list);
      logAuditAction(session, 'PASSWORD_RESET_DISMISSED', 'user', list[idx].user_id, { request_id: requestId });
      return list[idx];
    }
  }
};

// Repair trips that point at a nonexistent route. Route ids are always `rte_*`
// (seed data and api.routes.create), and route deletion is blocked while trips
// use it, so a trip referencing anything else is corrupt leftover data (e.g.
// test records) that renders as an "Origin → Destination" card on crew pages.
// Runs on every load so stale localStorage copies can't re-upload via sync.
if (typeof window !== 'undefined') {
  try {
    const cachedTrips = api._get('trips');
    if (Array.isArray(cachedTrips)) {
      const validTrips = cachedTrips.filter(t => typeof t?.route_id === 'string' && t.route_id.startsWith('rte_'));
      if (validTrips.length !== cachedTrips.length) api._set('trips', validTrips);
    }
  } catch {
    // Best-effort repair; a damaged store must not break page load.
  }
}

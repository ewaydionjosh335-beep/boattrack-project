// Reseed the shared server store (data/state.json) with the demo dataset.
// Runs js/seed.js in Node (localStorage shim) and PUTs every key to /api/state.
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const dir = await mkdtemp(path.join(tmpdir(), 'boat-reseed-'));
for (const file of ['api.js', 'auth.js', 'seed.js']) {
  const src = (await readFile(new URL(`../js/${file}`, import.meta.url), 'utf8'))
    .replace(/(['"]\.\/[a-z]+)\.js(['"])/g, '$1.mjs$2');
  await writeFile(path.join(dir, file.replace(/\.js$/, '.mjs')), src);
}

const store = new Map();
globalThis.localStorage = {
  getItem: k => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: k => store.delete(k),
  clear: () => store.clear()
};
globalThis.window = { crypto: globalThis.crypto };

const { api } = await import(pathToFileURL(path.join(dir, 'api.mjs')));
const { seedDatabase } = await import(pathToFileURL(path.join(dir, 'seed.mjs')));

await seedDatabase(true);
const KEYS = ['users','passengers','boats','boat_documents','terminals','routes','trips','manifests','payments','bookings','etickets','gps_logs','alerts','settings','crew_applications','crew_members','crew_attendance','remittances','notifications','inspections','payment_gateway','weather_records','risk_scans','departure_approvals','audit_logs','password_reset_requests','seeded'];

const BASE = 'http://127.0.0.1:5500';
let ok = 0;
for (const key of KEYS) {
  const raw = store.get(key);
  if (raw == null) continue;
  const res = await fetch(`${BASE}/api/state`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ key, value: raw })
  });
  if (!res.ok) { console.error(`PUT ${key} failed: ${res.status}`); continue; }
  ok++;
}
console.log(`Reseeded ${ok}/${KEYS.length} keys.`);
console.log('users:', JSON.parse(store.get('users') || '[]').map(u => `${u.id}:${u.role}`).join(', '));

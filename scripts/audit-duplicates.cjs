// Audit data/state.json for duplicate records across every collection.
const fs = require('fs');
const path = require('path');

const raw = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'state.json'), 'utf8'));

function parse(k) {
  try { return JSON.parse(raw[k]); } catch { return null; }
}

const COLLECTIONS = Object.keys(raw);
console.log('=== DUPLICATE DATA AUDIT (data/state.json) ===\n');
let totalDupes = 0;

for (const key of COLLECTIONS) {
  const arr = parse(key);
  if (!Array.isArray(arr)) continue;

  // 1) Duplicate ids
  const byId = new Map();
  const dupIds = [];
  for (const rec of arr) {
    if (!rec || rec.id == null) continue;
    if (byId.has(rec.id)) dupIds.push(rec.id);
    else byId.set(rec.id, rec);
  }

  // 2) Duplicate natural keys per collection
  const natural = {
    users: [r => r.email, r => r.username],
    passengers: [r => r.user_id],
    boats: [r => `${r.name}|${r.owner_id}`],
    routes: [r => `${r.origin_terminal_id}|${r.destination_terminal_id}`],
    terminals: [r => r.name],
    trips: [r => `${r.boat_id}|${r.departure_time}`],
    crew_members: [r => r.user_id],
    notifications: [r => `${r.user_id}|${r.message}`],
  };
  const dupNatural = [];
  const seen = new Map();
  for (const rec of arr) {
    if (!rec) continue;
    for (const fn of (natural[key] || [])) {
      const v = fn(rec);
      if (v == null || v === '') continue;
      if (seen.has(`${key}:${fn.toString()}:${v}`)) dupNatural.push(v);
      else seen.set(`${key}:${fn.toString()}:${v}`, rec);
    }
  }

  if (dupIds.length || dupNatural.length) {
    totalDupes += dupIds.length + dupNatural.length;
    console.log(`[${key}] ${arr.length} records`);
    if (dupIds.length) console.log(`  DUPLICATE IDs: ${[...new Set(dupIds)].join(', ')}`);
    if (dupNatural.length) console.log(`  DUPLICATE KEYS: ${[...new Set(dupNatural)].join(', ')}`);
    console.log('');
  }
}
if (!totalDupes) console.log('No duplicates found.');

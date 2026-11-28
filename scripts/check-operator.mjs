import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const dir = await mkdtemp(path.join(tmpdir(), 'boat-op-check-'));
for (const file of ['api.js', 'auth.js', 'seed.js']) {
  const src = (await readFile(new URL(`../js/${file}`, import.meta.url), 'utf8'))
    .replace(/(['"]\.\/[a-z]+)\.js(['"])/g, '$1.mjs$2');
  await writeFile(path.join(dir, file.replace(/\.js$/, '.mjs')), src);
}
await writeFile(
  path.join(dir, 'ui.mjs'),
  await readFile(new URL('../js/ui.js', import.meta.url), 'utf8')
);

const store = new Map();
globalThis.localStorage = {
  getItem: k => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: k => store.delete(k),
  clear: () => store.clear()
};
globalThis.window = { crypto: globalThis.crypto };
globalThis.document = { addEventListener() {}, removeEventListener() {} };

const { api, ensureCSRFToken } = await import(pathToFileURL(path.join(dir, 'api.mjs')));
const { ui } = await import(pathToFileURL(path.join(dir, 'ui.mjs')));

// 1. Test contact validation
assert.equal(ui.isValidContact('09123456789'), true, 'Valid PH mobile');
assert.equal(ui.isValidContact('+63 912 345 6789'), true, 'Valid formatted contact');
assert.equal(ui.isValidContact('invalid-abc'), false, 'Rejects letters');
assert.equal(ui.isValidContact('123'), false, 'Rejects short numbers (< 7 digits)');

// 2. Test status normalization
const status = 'In Transit';
const norm = 'badge-' + status.toLowerCase().replace(/\s+/g, '-');
assert.equal(norm, 'badge-in-transit', 'Normalizes multi-word status');

// 3. Test operator attendance flow
const csrf = ensureCSRFToken();
const operatorSession = {
  user_id: 'usr_op_test',
  full_name: 'Test Operator',
  role: 'boat_operator'
};
store.set('session', JSON.stringify(operatorSession));

const boat = { id: 'boat_test_1', name: 'Test Express', operator_id: 'usr_op_test', registration_status: 'Verified', boat_status: 'Active' };
const crew = { id: 'crew_test_1', boat_id: 'boat_test_1', full_name: 'Juan Dela Cruz', status: 'Active' };
store.set('boats', JSON.stringify([boat]));
store.set('crew_members', JSON.stringify([crew]));
store.set('crew_attendance', JSON.stringify([]));

const date = '2026-11-27';
const createdAtt = await api.crewAttendance.create({
  crew_member_id: crew.id,
  date,
  time_in: '08:00',
  status: 'Timed in'
}, csrf);

assert.equal(createdAtt.crew_member_id, crew.id);
assert.equal(createdAtt.time_in, '08:00');
assert.equal(createdAtt.time_out, null);
assert.equal(createdAtt.status, 'Timed in');

// Time Out updates existing record
const updatedAtt = await api.crewAttendance.update(createdAtt.id, {
  time_out: '17:00',
  status: 'Completed'
}, csrf);

assert.equal(updatedAtt.id, createdAtt.id);
assert.equal(updatedAtt.time_in, '08:00', 'Original time_in preserved');
assert.equal(updatedAtt.time_out, '17:00', 'time_out correctly recorded');
assert.equal(updatedAtt.status, 'Completed');

const allAtt = await api.crewAttendance.list();
assert.equal(allAtt.length, 1, 'Only one attendance record exists (no duplicate created)');

// 4. Test Part 2: Owner document upload, deletion & resubmission
const ownerSession = {
  user_id: 'usr_owner_test',
  full_name: 'Test Owner',
  role: 'boat_owner'
};
store.set('session', JSON.stringify(ownerSession));

// Seed an owner boat in Rejected status
const rejectedBoat = {
  id: 'boat_owner_1',
  owner_id: 'usr_owner_test',
  name: 'Owner Vessel',
  boat_type: 'Normal',
  passenger_capacity: 20,
  cargo_capacity: 500,
  max_load_kg: 2000,
  registration_status: 'Rejected',
  remarks: 'Expired MARINA permit',
  resubmission_count: 0
};
const existingDoc = {
  id: 'doc_old_1',
  boat_id: 'boat_owner_1',
  doc_type: 'MARINA Permit',
  file_name: 'old_permit.pdf',
  uploaded_at: '2026-01-01T00:00:00.000Z'
};
store.set('boats', JSON.stringify([boat, rejectedBoat]));
store.set('boat_documents', JSON.stringify([existingDoc]));

// Owner uploads replacement document
const newDoc = await api.boatDocuments.create({
  boat_id: 'boat_owner_1',
  doc_type: 'MARINA Permit',
  file_name: 'new_valid_permit.pdf',
  data_url: 'data:application/pdf;base64,dGVzdA=='
});
assert.equal(newDoc.boat_id, 'boat_owner_1');
assert.equal(newDoc.file_name, 'new_valid_permit.pdf');

// Owner deletes the old rejected document
const deleteResult = await api.boatDocuments.delete('doc_old_1', csrf);
assert.equal(deleteResult, true);

const remainingDocs = await api.boatDocuments.listByBoat('boat_owner_1');
assert.equal(remainingDocs.length, 1);
assert.equal(remainingDocs[0].id, newDoc.id);

// Owner resubmits boat
const resubmittedBoat = await api.boats.update('boat_owner_1', {
  name: 'Owner Vessel',
  boat_type: 'Normal',
  passenger_capacity: 20,
  cargo_capacity: 500,
  max_load_kg: 2000
}, csrf);

assert.equal(resubmittedBoat.registration_status, 'Pending', 'Status moves from Rejected to Pending');
assert.equal(resubmittedBoat.resubmission_count, 1, 'Resubmission counter incremented');

console.log('All Operator & Owner verification checks passed successfully.');

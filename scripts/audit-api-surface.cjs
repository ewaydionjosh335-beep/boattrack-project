// Static audit: every api.<group>.<method>() call across all pages must exist in js/api.js.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const apiSrc = fs.readFileSync(path.join(ROOT, 'js', 'api.js'), 'utf8');

// Find the api object's group names: "  <group>: {" inside "export const api = {"
const apiStart = apiSrc.indexOf('export const api = {');
const apiBody = apiSrc.slice(apiStart);
const groupRe = /^\s{2}([a-zA-Z_$][\w$]*):\s*\{/gm;
const groups = new Set();
let m;
while ((m = groupRe.exec(apiBody))) groups.add(m[1]);

// Find method names per group: group -> Set(methods)
const methodsByGroup = new Map();
for (const g of groups) {
  methodsByGroup.set(g, new Set());
  const gStart = apiBody.indexOf(`\n  ${g}: {`);
  if (gStart < 0) continue;
  const slice = apiBody.slice(gStart + 2);
  const gEnd = slice.search(/\n  \w+[\w$]*: \{/); // next group
  const body = gEnd < 0 ? slice : slice.slice(0, gEnd);
  const methodRe = /^\s{4}(?:async\s+)?([a-zA-Z_$][\w$]*)\s*(?:\(|:)/gm;
  let mm;
  while ((mm = methodRe.exec(body))) methodsByGroup.get(g).add(mm[1]);
}

// Collect all api.X.Y( or api.X.Y reference files
const files = [];
function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === '.git' || e.name === 'data' || e.name === 'test-results' || e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(html|js)$/.test(e.name) && !e.name.includes('leaflet')) files.push(p);
  }
}
walk(ROOT);

const callRe = /api\.([a-zA-Z_$][\w$]*)\.([a-zA-Z_$][\w$]*)\s*\(/g;
const calls = new Map(); // group.method -> Set(file)
for (const f of files) {
  const src = fs.readFileSync(f, 'utf8');
  let c;
  while ((c = callRe.exec(src))) {
    const key = `${c[1]}.${c[2]}`;
    if (!calls.has(key)) calls.set(key, new Set());
    calls.get(key).add(path.relative(ROOT, f).replace(/\\/g, '/'));
  }
}

let missing = 0;
const missingList = [];
for (const [key, filesSet] of calls) {
  const [g, method] = key.split('.');
  if (!groups.has(g) || !methodsByGroup.get(g).has(method)) {
    missing++;
    missingList.push(`${key}  <- ${[...filesSet].join(', ')}`);
  }
}

console.log('=== API SURFACE AUDIT ===');
console.log(`Groups in api.js: ${[...groups].sort().join(', ')}`);
console.log(`Unique api.X.Y() calls in pages: ${calls.size}`);
if (missingList.length) {
  console.log(`MISSING (${missing}):`);
  missingList.sort().forEach(l => console.log('  ' + l));
} else {
  console.log('All page API calls resolve to existing api methods. OK');
}

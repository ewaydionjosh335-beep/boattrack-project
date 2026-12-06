/**
 * BoatTrack prototype server: serves the static site and shares one dataset
 * (data/state.json) between every device via GET/PUT /api/state.
 * Run with `npm run dev`.
 */
import http from 'node:http';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { readFile, writeFile, mkdir } from 'node:fs/promises';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(ROOT, 'data');
const STATE_FILE = path.join(DATA_DIR, 'state.json');
const PORT = Number(process.env.PORT) || 5500;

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

let state = {};
try {
  state = JSON.parse(await readFile(STATE_FILE, 'utf8'));
} catch {
  state = {};
}

let writeQueue = Promise.resolve();
function persistState() {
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

const server = http.createServer(async (req, res) => {
  try {
    const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);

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
        persistState();
        return sendJson(res, 200, { ok: true });
      }
      return sendJson(res, 405, { error: 'Method not allowed' });
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return sendJson(res, 405, { error: 'Method not allowed' });
    }

    const filePath = urlPath === '/' ? '/index.html' : urlPath;
    // The sync store and the server source are not web assets.
    if (filePath === '/server.mjs' || filePath === '/data' || filePath.startsWith('/data/')) {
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
  console.log('BoatTrack running (shared data store: data/state.json)');
  console.log(`  Local:   http://127.0.0.1:${PORT}/login.html`);
  for (const nets of Object.values(os.networkInterfaces())) {
    for (const net of nets || []) {
      if (net.family === 'IPv4' && !net.internal) {
        console.log(`  Network: http://${net.address}:${PORT}/  (phone via port share/LAN)`);
      }
    }
  }
});

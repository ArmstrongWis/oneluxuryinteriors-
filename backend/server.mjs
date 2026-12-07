import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const directory = dirname(fileURLToPath(import.meta.url));
const databasePath = resolve(process.env.SKETCHCUT_DB_PATH ?? `${directory}/data/sketchcut.sqlite`);
const port = Number(process.env.API_PORT ?? 3000);
const allowedOrigin = process.env.APP_ORIGIN ?? 'http://localhost:4200';

mkdirSync(dirname(databasePath), { recursive: true });
const database = new DatabaseSync(databasePath);
database.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS records (
    collection TEXT NOT NULL,
    id TEXT NOT NULL,
    payload TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (collection, id)
  );
  CREATE INDEX IF NOT EXISTS records_collection_updated
    ON records (collection, updated_at DESC);
`);

const collections = new Set(['projects', 'boards', 'edge-bands', 'transactions', 'completions']);
const listRecords = database.prepare(
  'SELECT payload FROM records WHERE collection = ? ORDER BY created_at DESC'
);
const getRecord = database.prepare(
  'SELECT payload FROM records WHERE collection = ? AND id = ?'
);
const insertRecord = database.prepare(
  'INSERT INTO records (collection, id, payload, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
);
const updateRecord = database.prepare(
  'UPDATE records SET payload = ?, updated_at = ? WHERE collection = ? AND id = ?'
);
const deleteRecord = database.prepare(
  'DELETE FROM records WHERE collection = ? AND id = ?'
);

function send(response, status, body) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  response.end(JSON.stringify(body));
}

function readJson(request) {
  return new Promise((resolveBody, rejectBody) => {
    let content = '';
    request.setEncoding('utf8');
    request.on('data', chunk => {
      content += chunk;
      if (content.length > 2_000_000) {
        rejectBody(Object.assign(new Error('Request body is too large.'), { status: 413 }));
        request.destroy();
      }
    });
    request.on('end', () => {
      try {
        resolveBody(content ? JSON.parse(content) : {});
      } catch {
        rejectBody(Object.assign(new Error('Request body must be valid JSON.'), { status: 400 }));
      }
    });
    request.on('error', rejectBody);
  });
}

function validateRecord(collection, record) {
  if (!record || typeof record !== 'object' || Array.isArray(record)) {
    return 'A JSON object is required.';
  }
  const required = {
    projects: ['projectName', 'projectReference'],
    boards: ['material', 'thickness', 'length', 'width', 'quantity'],
    'edge-bands': ['type', 'colour', 'thickness', 'length'],
    transactions: ['reference', 'material', 'transactionType', 'quantity', 'unit'],
    completions: ['projectReference'],
  }[collection];
  for (const field of required) {
    if (record[field] === undefined || record[field] === null || record[field] === '') {
      return `Field "${field}" is required.`;
    }
  }
  return null;
}

const server = createServer(async (request, response) => {
  const origin = request.headers.origin;
  if (origin && origin !== allowedOrigin) {
    send(response, 403, { error: 'This application origin is not allowed.' });
    return;
  }
  if (origin) {
    response.setHeader('Access-Control-Allow-Origin', allowedOrigin);
    response.setHeader('Vary', 'Origin');
    response.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    response.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  }
  if (request.method === 'OPTIONS') {
    response.writeHead(204);
    response.end();
    return;
  }

  const url = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`);
  if (url.pathname === '/api/health' && request.method === 'GET') {
    send(response, 200, { status: 'ok', database: 'connected' });
    return;
  }

  const match = url.pathname.match(/^\/api\/([a-z-]+)(?:\/([^/]+))?$/);
  if (!match || !collections.has(match[1])) {
    send(response, 404, { error: 'API route not found.' });
    return;
  }
  const [, collection, encodedId] = match;
  const id = encodedId ? decodeURIComponent(encodedId) : null;

  try {
    if (request.method === 'GET' && !id) {
      send(response, 200, listRecords.all(collection).map(row => JSON.parse(row.payload)));
      return;
    }
    if (request.method === 'GET' && id) {
      const row = getRecord.get(collection, id);
      send(response, row ? 200 : 404, row ? JSON.parse(row.payload) : { error: 'Record not found.' });
      return;
    }
    if (request.method === 'POST' && !id) {
      const record = await readJson(request);
      const error = validateRecord(collection, record);
      if (error) {
        send(response, 400, { error });
        return;
      }
      const now = new Date().toISOString();
      const recordId = String(record.id ?? randomUUID());
      const saved = { ...record, id: record.id ?? recordId };
      try {
        insertRecord.run(collection, recordId, JSON.stringify(saved), now, now);
      } catch (error) {
        if (String(error).includes('UNIQUE constraint failed')) {
          send(response, 409, { error: 'A record with this ID already exists.' });
          return;
        }
        throw error;
      }
      send(response, 201, saved);
      return;
    }
    if (request.method === 'PUT' && id) {
      const record = await readJson(request);
      const error = validateRecord(collection, record);
      if (error) {
        send(response, 400, { error });
        return;
      }
      const saved = { ...record, id: record.id ?? id };
      const result = updateRecord.run(JSON.stringify(saved), new Date().toISOString(), collection, id);
      send(response, result.changes ? 200 : 404, result.changes ? saved : { error: 'Record not found.' });
      return;
    }
    if (request.method === 'DELETE' && id) {
      const result = deleteRecord.run(collection, id);
      send(response, result.changes ? 200 : 404, result.changes ? { deleted: true, id } : { error: 'Record not found.' });
      return;
    }
    send(response, 405, { error: 'Method not allowed.' });
  } catch (error) {
    if (response.headersSent || response.destroyed) return;
    send(response, error.status ?? 500, { error: error.status ? error.message : 'The API could not complete the request.' });
  }
});

server.listen(port, '127.0.0.1', () => {
  console.log(`SketchCut API listening at http://127.0.0.1:${port}`);
  console.log(`SQLite database: ${databasePath}`);
});

function close() {
  server.close(() => {
    database.close();
    process.exit(0);
  });
}
process.on('SIGINT', close);
process.on('SIGTERM', close);

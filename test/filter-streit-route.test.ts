import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { handleFilterRoutes } from '../scripts/routes/filter.ts';
import { JsonStore } from '../storage/json-store.ts';
import { tmpDir, rmTmp } from './helpers.ts';

// Nur die Eingangsprüfung: ein gültiges fit schriebe in die echte data/filter-bench/labels.json.
test('Route Streitfall: ungültiges fit → 400, nichts geschrieben', async () => {
  const dir = await tmpDir();
  const ctx = { storage: new JsonStore(dir, dir), profile: {} as never };
  const server: Server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    if (!(await handleFilterRoutes(req, res, url, ctx as never))) res.writeHead(404).end();
  });
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  try {
    const port = (server.address() as AddressInfo).port;
    const antwort = await new Promise<{ status: number; body: string }>((resolve, reject) => {
      const req = request({ host: '127.0.0.1', port, method: 'POST', path: '/api/filter/streit/0123456789abcdef', headers: { 'Content-Type': 'application/json' } }, res => {
        let s = '';
        res.on('data', c => (s += c));
        res.on('end', () => resolve({ status: res.statusCode!, body: s }));
      });
      req.on('error', reject);
      req.end(JSON.stringify({ fit: 'super' }));
    });
    assert.equal(antwort.status, 400);
    assert.match(antwort.body, /Ungültiges fit/);
  } finally { server.close(); await rmTmp(dir); }
});

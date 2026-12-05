import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createOfflineCheckRoutes, type OfflineCheckDeps } from '../scripts/routes/offline-check.ts';
import { JsonStore } from '../storage/json-store.ts';
import { toJob } from '../lib/normalize.ts';
import { tmpDir, rmTmp } from './helpers.ts';

async function mitServer(deps: OfflineCheckDeps, fn: (port: number, storage: JsonStore) => Promise<void>) {
  const dir = await tmpDir();
  const storage = new JsonStore(dir, dir);
  const handler = createOfflineCheckRoutes(deps);
  const ctx = { storage, profile: {} as never };
  const server: Server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    if (!(await handler(req, res, url, ctx))) res.writeHead(404).end();
  });
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  try { await fn((server.address() as AddressInfo).port, storage); } finally { server.close(); await rmTmp(dir); }
}

function call(port: number, method: string, path: string): Promise<{ status: number; json: any }> {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, method, path }, res => {
      let s = '';
      res.on('data', c => (s += c));
      res.on('end', () => resolve({ status: res.statusCode!, json: JSON.parse(s) }));
    });
    req.on('error', reject);
    req.end();
  });
}

test('Route offline-check: Start → Hintergrundlauf → Status done, toter Job im Ordner offline', async () => {
  await mitServer({ check: async j => (j.url.endsWith('/tot') ? 'offline' : 'unbekannt'), pause: async () => {} }, async (port, storage) => {
    const base = { source: 'jobs.at', company: 'F', description: 'x' };
    const tot = { ...toJob({ ...base, url: 'https://x/tot', title: 'A' }), status: 'triaged' as const };
    const lebt = { ...toJob({ ...base, url: 'https://x/lebt', title: 'B' }), status: 'triaged' as const };
    await storage.save(tot);
    await storage.save(lebt);

    assert.equal((await call(port, 'POST', '/api/offline-check')).json.started, true);
    let s: any;
    for (let i = 0; i < 50; i++) {
      s = (await call(port, 'GET', '/api/offline-check/status')).json;
      if (s.status !== 'running') break;
      await new Promise(r => setTimeout(r, 10));
    }
    assert.equal(s.status, 'done');
    assert.deepEqual(s.result, { geprueft: 2, total: 2, offline: 1, online: 0, unbekannt: 1 });
    assert.equal((await storage.get(tot.id))?.status, 'offline');
    assert.equal((await storage.get(lebt.id))?.status, 'triaged');
  });
});

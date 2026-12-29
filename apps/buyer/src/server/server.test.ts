import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createBuyerServer } from './server.js';

function clientDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'buyer-client-'));
  mkdirSync(join(dir, 'assets'), { recursive: true });
  writeFileSync(
    join(dir, 'index.html'),
    '<!doctype html><div id="root">buyer</div>',
  );
  writeFileSync(join(dir, 'assets', 'app.js'), 'console.log("buyer")');
  return dir;
}

const servers: { close(): Promise<void> }[] = [];
const dirs: string[] = [];
afterEach(async () => {
  while (servers.length > 0) await servers.pop()!.close();
  while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true });
});

function setup(
  options: { version?: string; commit?: string } = {},
): ReturnType<typeof createBuyerServer> {
  const dir = clientDir();
  dirs.push(dir);
  const buyer = createBuyerServer({ clientDir: dir, ...options });
  servers.push(buyer);
  return buyer;
}

describe('buyer static server', () => {
  it('serves the SPA shell and cache headers for hashed assets', async () => {
    const { url } = await setup().listen(0, '127.0.0.1');
    for (const path of [
      '/',
      '/p/project',
      '/buy/item',
      '/buy',
      '/purchase',
      '/purchases',
      '/recover',
      '/redeem',
      '/ticket/token',
    ]) {
      const response = await fetch(`${url}${path}`);
      expect(response.status, path).toBe(200);
      expect(await response.text()).toContain('buyer');
      expect(response.headers.get('cache-control')).toBe('no-store');
    }
    const asset = await fetch(`${url}/assets/app.js`);
    expect(asset.status).toBe(200);
    expect(asset.headers.get('cache-control')).toBe(
      'public, max-age=31536000, immutable',
    );
    expect(asset.headers.get('x-content-type-options')).toBe('nosniff');
    expect(await asset.text()).toContain('buyer');
    expect((await fetch(`${url}/missing.js`)).status).toBe(404);
    expect((await fetch(`${url}/v1/public/items/x`)).status).toBe(404);
    expect((await fetch(`${url}/buy/x`, { method: 'POST' })).status).toBe(405);
  });

  it('serves bundled theme art under /media/defaults', async () => {
    const dir = clientDir();
    dirs.push(dir);
    mkdirSync(join(dir, 'media', 'defaults'), { recursive: true });
    writeFileSync(join(dir, 'media', 'defaults', 'slip-cover.svg'), '<svg/>');
    const buyer = createBuyerServer({ clientDir: dir });
    servers.push(buyer);
    const { url } = await buyer.listen(0, '127.0.0.1');
    const art = await fetch(`${url}/media/defaults/slip-cover.svg`);
    expect(art.status).toBe(200);
    expect(art.headers.get('content-type')).toBe('image/svg+xml');
    expect(art.headers.get('cache-control')).toBe('no-store');
    expect(art.headers.get('x-content-type-options')).toBe('nosniff');
    expect(await art.text()).toBe('<svg/>');
    expect(
      (await fetch(`${url}/media/defaults/missing-cover.svg`)).status,
    ).toBe(404);
  });

  it('answers health and version without caching', async () => {
    const { url } = await setup({
      version: '1.2.3',
      commit: 'abc123',
    }).listen(0, '127.0.0.1');
    for (const path of ['/healthz', '/readyz']) {
      const response = await fetch(`${url}${path}`);
      expect(response.status, path).toBe(200);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(await response.json()).toEqual({ status: 'ok' });
    }
    const version = await fetch(`${url}/version`);
    expect(version.status).toBe(200);
    expect(version.headers.get('cache-control')).toBe('no-store');
    expect(await version.json()).toEqual({
      version: '1.2.3',
      commit: 'abc123',
    });
    const refused = await fetch(`${url}/healthz`, { method: 'POST' });
    expect(refused.status).toBe(405);
  });
});

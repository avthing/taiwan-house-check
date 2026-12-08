import { describe, expect, it, vi } from 'vitest';
import { createWorker } from '../worker';
import { freeQuotaFixture } from './fixtures/free-quota';
import { manifestFixture } from './fixtures/manifest';

function mockAssets(handler: (input: Request | URL | string) => Promise<Response> | Response) {
  return { fetch: vi.fn(async (input: Request | URL | string) => handler(input)) };
}

describe('多城市 Worker 路由（multi-city-rollout）', () => {
  const taipeiId = 'taipei-001';
  const ntpcId = 'newtaipei-001';
  const reference = {
    releaseId: taipeiId,
    cities: [
      { id: 'taipei', releaseId: taipeiId },
      { id: 'newtaipei', releaseId: ntpcId },
    ],
  };
  const app = createWorker(reference);
  const quota = { FREE_QUOTA_EVIDENCE: JSON.stringify(freeQuotaFixture()) };

  function assetsByPath() {
    return mockAssets((input) => {
      const url = new URL((input as Request).url);
      if (url.pathname === `/data/${taipeiId}/manifest.json`) {
        return new Response(JSON.stringify(manifestFixture(taipeiId)), { status: 200 });
      }
      if (url.pathname === `/data/${ntpcId}/manifest.json`) {
        return new Response(JSON.stringify(manifestFixture(ntpcId)), { status: 200 });
      }
      return new Response(null, { status: 404 });
    });
  }

  it('未指定城市時回預設城市（臺北）manifest', async () => {
    const response = await app.request('/api/layers', {}, { ASSETS: assetsByPath(), ...quota });
    expect(response.status).toBe(200);
    expect((await response.json() as { releaseId: string }).releaseId).toBe(taipeiId);
  });

  it('?city=newtaipei 回新北 manifest', async () => {
    const response = await app.request('/api/layers?city=newtaipei', {}, { ASSETS: assetsByPath(), ...quota });
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Location')).toBe(`/data/${ntpcId}/manifest.json`);
    expect((await response.json() as { releaseId: string }).releaseId).toBe(ntpcId);
  });

  it('?city= 亦可直接給 releaseId', async () => {
    const response = await app.request(`/api/layers?city=${ntpcId}`, {}, { ASSETS: assetsByPath(), ...quota });
    expect(response.status).toBe(200);
    expect((await response.json() as { releaseId: string }).releaseId).toBe(ntpcId);
  });

  it('未知城市回 503', async () => {
    const response = await app.request('/api/layers?city=nowhere', {}, { ASSETS: assetsByPath(), ...quota });
    expect(response.status).toBe(503);
  });

  it('未設定 cities 的單城市參照不接受其他 release 的 PMTiles', async () => {
    const single = createWorker({ releaseId: taipeiId });
    const response = await single.request(`/data/${ntpcId}/newtaipei.pmtiles`, { headers: { Range: 'bytes=0-1' } }, { ASSETS: assetsByPath(), ...quota });
    expect(response.status).toBe(404);
  });

  it('雙城 PMTiles Range 請求（臺北與新北）皆回 206 與正確位元組', async () => {
    const taipeiBytes = new TextEncoder().encode('TAIPEI-PMTILES-DATA');
    const ntpcBytes = new TextEncoder().encode('NEWTAIPEI-PMTILES-DATA');
    const dualAssets = mockAssets((input) => {
      const url = new URL((input as Request).url);
      if (url.pathname === `/data/${taipeiId}/taipei.pmtiles.shards.json`) {
        return new Response(JSON.stringify({
          schemaVersion: 1,
          releaseId: taipeiId,
          logicalFilename: 'taipei.pmtiles',
          totalLength: taipeiBytes.byteLength,
          sha256: 'a'.repeat(64),
          shards: [{ order: 0, filename: 'taipei.part00.shard', offset: 0, length: taipeiBytes.byteLength, sha256: 'a'.repeat(64) }],
        }), { status: 200 });
      }
      if (url.pathname === `/data/${taipeiId}/taipei.part00.shard`) {
        return new Response(taipeiBytes, { status: 200 });
      }
      if (url.pathname === `/data/${ntpcId}/newtaipei.pmtiles.shards.json`) {
        return new Response(JSON.stringify({
          schemaVersion: 1,
          releaseId: ntpcId,
          logicalFilename: 'newtaipei.pmtiles',
          totalLength: ntpcBytes.byteLength,
          sha256: 'b'.repeat(64),
          shards: [{ order: 0, filename: 'newtaipei.part00.shard', offset: 0, length: ntpcBytes.byteLength, sha256: 'b'.repeat(64) }],
        }), { status: 200 });
      }
      if (url.pathname === `/data/${ntpcId}/newtaipei.part00.shard`) {
        return new Response(ntpcBytes, { status: 200 });
      }
      return new Response(null, { status: 404 });
    });

    const tRes = await app.request(`/data/${taipeiId}/taipei.pmtiles`, { headers: { Range: 'bytes=0-5' } }, { ASSETS: dualAssets, ...quota });
    expect(tRes.status).toBe(206);
    expect(tRes.headers.get('Content-Range')).toBe(`bytes 0-5/${taipeiBytes.byteLength}`);
    expect(await tRes.text()).toBe('TAIPEI');

    const nRes = await app.request(`/data/${ntpcId}/newtaipei.pmtiles`, { headers: { Range: 'bytes=0-8' } }, { ASSETS: dualAssets, ...quota });
    expect(nRes.status).toBe(206);
    expect(nRes.headers.get('Content-Range')).toBe(`bytes 0-8/${ntpcBytes.byteLength}`);
    expect(await nRes.text()).toBe('NEWTAIPEI');
  });
});

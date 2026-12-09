import { describe, expect, it, vi } from 'vitest';
import { createWorker } from '../worker';
import { CITY_CONFIGS } from '../src/cityConfig';
import { freeQuotaFixture } from './fixtures/free-quota';
import { manifestFixture } from './fixtures/manifest';

function mockAssets(handler: (input: Request | URL | string) => Promise<Response> | Response) {
  return { fetch: vi.fn(async (input: Request | URL | string) => handler(input)) };
}

const NEW_CITY_IDS = ['taoyuan', 'taichung', 'tainan', 'kaohsiung', 'hsinchucity', 'hsinchucounty', 'keelung'] as const;

describe('七市 Worker 路由（multi-city-rollout 第二批）', () => {
  const reference = {
    releaseId: 'taipei-20261206',
    cities: CITY_CONFIGS.map((c) => ({ id: c.id, releaseId: c.releaseId })),
  };
  const app = createWorker(reference);
  const quota = { FREE_QUOTA_EVIDENCE: JSON.stringify(freeQuotaFixture()) };

  function assetsByPath() {
    return mockAssets((input) => {
      const url = new URL((input as Request).url);
      for (const city of CITY_CONFIGS) {
        if (url.pathname === `/data/${city.releaseId}/manifest.json`) {
          return new Response(JSON.stringify(manifestFixture(city.releaseId)), { status: 200 });
        }
      }
      return new Response(null, { status: 404 });
    });
  }

  it('cityConfig 含七市且 releaseId 格式正確', () => {
    for (const id of NEW_CITY_IDS) {
      const city = CITY_CONFIGS.find((c) => c.id === id);
      expect(city, id).toBeDefined();
      expect(city!.releaseId).toBe(`${id}-20261206`);
    }
    expect(CITY_CONFIGS).toHaveLength(9);
  });

  for (const id of NEW_CITY_IDS) {
    it(`?city=${id} 回該市 manifest`, async () => {
      const city = CITY_CONFIGS.find((c) => c.id === id)!;
      const response = await app.request(`/api/layers?city=${id}`, {}, { ASSETS: assetsByPath(), ...quota });
      expect(response.status).toBe(200);
      expect(response.headers.get('Content-Location')).toBe(`/data/${city.releaseId}/manifest.json`);
      expect((await response.json() as { releaseId: string }).releaseId).toBe(city.releaseId);
    });
  }

  it('七市之外的未知城市回 503', async () => {
    const response = await app.request('/api/layers?city=pingtung', {}, { ASSETS: assetsByPath(), ...quota });
    expect(response.status).toBe(503);
  });

  it('基隆 PMTiles Range 請求回 206 與正確位元組', async () => {
    const keelung = CITY_CONFIGS.find((c) => c.id === 'keelung')!;
    const bytes = new TextEncoder().encode('KEELUNG-PMTILES-DATA');
    const assets = mockAssets((input) => {
      const url = new URL((input as Request).url);
      if (url.pathname === `/data/${keelung.releaseId}/keelung.pmtiles.shards.json`) {
        return new Response(JSON.stringify({
          schemaVersion: 1,
          releaseId: keelung.releaseId,
          logicalFilename: 'keelung.pmtiles',
          totalLength: bytes.byteLength,
          sha256: 'c'.repeat(64),
          shards: [{ order: 0, filename: 'keelung.part00.shard', offset: 0, length: bytes.byteLength, sha256: 'c'.repeat(64) }],
        }), { status: 200 });
      }
      if (url.pathname === `/data/${keelung.releaseId}/keelung.part00.shard`) {
        return new Response(bytes, { status: 200 });
      }
      return new Response(null, { status: 404 });
    });
    const response = await app.request(
      `/data/${keelung.releaseId}/keelung.pmtiles`,
      { headers: { Range: 'bytes=0-6' } },
      { ASSETS: assets, ...quota },
    );
    expect(response.status).toBe(206);
    expect(response.headers.get('Content-Range')).toBe(`bytes 0-6/${bytes.byteLength}`);
    expect(await response.text()).toBe('KEELUNG');
  });
});

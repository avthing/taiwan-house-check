import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createWorker } from '../worker';
import { freeQuotaFixture } from './fixtures/free-quota';
import { manifestFixture } from './fixtures/manifest';

describe('以本機 Miniflare R2 驗證發行物件', () => {
  const id = 'taipei-001';
  const previousId = 'taipei-000';
  const asset = 'taipei.pmtiles';
  const prefix = `/api/releases/${id}`;
  const objectKey = `releases/${id}/${asset}`;
  const app = createWorker({ releaseId: id });
  const objectBytes = '0123456789';
  const mf = new Miniflare({
    modules: true,
    script: 'export default { fetch() { return new Response(null) } }',
    r2Buckets: ['RELEASES'],
    compatibilityDate: '2026-07-30',
  });
  const get = vi.fn();
  const head = vi.fn();
  const env = { RELEASES: { get, head }, FREE_QUOTA_EVIDENCE: JSON.stringify(freeQuotaFixture()) };

  beforeAll(async () => {
    const bucket = await mf.getR2Bucket('RELEASES');
    await bucket.put(objectKey, objectBytes);
    await bucket.put(`releases/${id}/manifest.json`, JSON.stringify(manifestFixture(id)));
    await bucket.put(`releases/${previousId}/${asset}`, '上一版');
    await bucket.put(`releases/${previousId}/manifest.json`, JSON.stringify(manifestFixture(previousId)));
    await bucket.put(`releases/${id}/raw.csv`, '原始資料');
    get.mockImplementation(bucket.get.bind(bucket));
    head.mockImplementation(bucket.head.bind(bucket));
  });

  beforeEach(() => {
    get.mockClear();
    head.mockClear();
  });

  afterAll(async () => { await mf.dispose(); });

  it.each([
    ['bytes=2-5', 'bytes 2-5/10', '2345'],
    ['bytes=8-', 'bytes 8-9/10', '89'],
    ['bytes=-3', 'bytes 7-9/10', '789'],
    ['bytes=8-99', 'bytes 8-9/10', '89'],
    ['bytes=0-9', 'bytes 0-9/10', objectBytes],
    ['bytes=-99', 'bytes 0-9/10', objectBytes],
  ])('單段 %s 回 206、正確標頭與資料且只讀一次', async (range, contentRange, expectedBody) => {
    const response = await app.request(`${prefix}/${asset}`, { headers: { Range: range } }, env);
    expect(response.status).toBe(206);
    expect(response.headers.get('Content-Range')).toBe(contentRange);
    expect(response.headers.get('Accept-Ranges')).toBe('bytes');
    expect(response.headers.get('Content-Length')).toBe(String(expectedBody.length));
    expect(await response.text()).toBe(expectedBody);
    expect(get).toHaveBeenCalledOnce();
    expect(get.mock.calls[0][0]).toBe(objectKey);
    expect(head).not.toHaveBeenCalled();
  });

  it('無 Range 時串流完整物件，版本化清單可由 Content-Location 取得', async () => {
    const object = await app.request(`${prefix}/${asset}`, {}, env);
    expect(object.status).toBe(200);
    expect(await object.text()).toBe(objectBytes);
    expect(get).toHaveBeenCalledExactlyOnceWith(objectKey, undefined);

    get.mockClear();
    const current = await app.request('/api/layers', {}, env);
    const location = current.headers.get('Content-Location');
    expect(location).toBe(`${prefix}/manifest.json`);
    expect(get).toHaveBeenCalledOnce();

    get.mockClear();
    const versioned = await app.request(location!, {}, env);
    expect(versioned.status).toBe(200);
    expect(await versioned.json()).toEqual(await current.json());
    expect(get).toHaveBeenCalledExactlyOnceWith(`releases/${id}/manifest.json`);
    expect(head).not.toHaveBeenCalled();
  });

  it('不存在的發行物件回 404，且只讀一次', async () => {
    const response = await app.request(`${prefix}/missing.pmtiles`, { headers: { Range: 'bytes=0-3' } }, env);
    expect(response.status).toBe(404);
    expect(get).toHaveBeenCalledOnce();
    expect(head).not.toHaveBeenCalled();
  });

  it.each(['bytes=5-2', 'bytes=0-1,4-6', 'bytes=-0', 'bytes=-', 'items=0-3'])('無效 %s 回 416 且不讀物件', async (range) => {
    const response = await app.request(`${prefix}/${asset}`, { headers: { Range: range } }, env);
    expect(response.status).toBe(416);
    expect(get).not.toHaveBeenCalled();
    expect(head).not.toHaveBeenCalled();
  });

  it('超出物件大小回 416，且只讀一次', async () => {
    const response = await app.request(`${prefix}/${asset}`, { headers: { Range: 'bytes=10-' } }, env);
    expect(response.status).toBe(416);
    expect(get).toHaveBeenCalledOnce();
    expect(head).not.toHaveBeenCalled();
  });

  it('舊版和非公開檔案即使存在也回 404 且不讀物件', async () => {
    for (const path of [`/api/releases/${previousId}/${asset}`, `/api/releases/${previousId}/manifest.json`, `${prefix}/raw.csv`, `${prefix}/x%2F${asset}`]) {
      expect((await app.request(path, {}, env)).status, path).toBe(404);
    }
    expect(get).not.toHaveBeenCalled();
    expect(head).not.toHaveBeenCalled();
  });
});

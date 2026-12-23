import { describe, expect, it, vi } from 'vitest';
import worker from '../worker';
import { getHostKind, handleAnalytics } from '../worker/analytics';

const localOrigin = 'http://localhost';
const url = localOrigin + '/api/e';
const id = '0b44178b-f516-4cb4-87cf-a11caae1da5c';
const pageView = { id, name: 'page_view', props: { page: 'map' } };
const options = { method: 'POST', headers: { Origin: localOrigin, 'Content-Type': 'application/json' } };

async function post(body: unknown, env = { EVENTS: { writeDataPoint: vi.fn() } }) {
  return worker.request(url, { ...options, body: JSON.stringify(body) }, env);
}

describe('POST /api/e', () => {
  it.each([
    { ...pageView, name: 'custom' },
    { ...pageView, id: '名子' },
    { ...pageView, props: { page: 'https://example.com' } },
    { ...pageView, props: { page: 'map', address: '某個地址' } },
    { ...pageView, ip: '127.0.0.1' },
    { id, name: 'city_change', props: { city: 'unknown' } },
    { id, name: 'filter_apply', props: { surface: 'explore', totalMax: 1589 } },
    { id, name: 'filter_apply', props: { surface: 'explore', unitMax: '43-51' } },
    { id, name: 'filter_apply', props: { surface: 'explore', areaMin: '25' } },
    { id, name: 'filter_apply', props: { surface: 'explore', areaMax: 'abc' } },
    { id, name: 'filter_apply', props: { surface: 'finder', areaMin: '<=20' } },
    { id, name: 'filter_apply', props: { surface: 'quick', areaMax: '>80' } },
    { id, name: 'filter_apply', props: { surface: 'explore', priceBasis: 'unit', priceMin: '1500-2000' } },
    { id, name: 'filter_apply', props: { surface: 'explore', ageMin: '<=5', address: '某個地址' } },
    { id, name: 'filter_apply', props: { surface: 'explore', ageMin: '<=5', post921: true } },
    { id, name: 'filter_apply', props: { surface: 'explore', mrt: '432' } },
    { id, name: 'filter_apply', props: { surface: 'explore', facilities: 'park,zoo' } },
    { id, name: 'filter_apply', props: { surface: 'finder', ageMax: '12' } },
    { id, name: 'filter_apply', props: { surface: 'quick', newSeismic: 'true' } },
    { id, name: 'filter_apply', props: { surface: 'finder', facilities: 'school,park' } },
    { id, name: 'filter_apply', props: { surface: 'quick', facilities: 'place' } },
    { id, name: 'building_open', props: { city: 'taipei', district: '幸福區', category: 'other' } },
    { id, name: 'building_open', props: { city: 'taipei', district: '竹北市', category: 'other' } },
    { id, name: 'layer_toggle', props: { layerId: 'poi-parks', on: 'true' } },
    { id, name: 'layer_error', props: { layerId: 'poi-parks', kind: 'load at foo' } },
    { id, name: 'feedback_submit', props: { ok: true, message: '一些內容' } },
    { id, name: 'compare_add', props: { city: 'taipei', source: 'building', lng: 121.55, lat: 25.04 } },
    { id, name: 'compare_add', props: { city: 'taipei', source: '某個地址' } },
    { id, name: 'compare_open', props: { city: 'taipei', score: 73 } },
    { id, name: 'compare_share', props: { city: 'taipei', address: '某個地址' } },
    { id, name: 'compare_share', props: { city: 'taipei', places: ['地點 A', '地點 B'] } },
  ])('拒絕不合白名單的事件 %#，無寫入', async (body) => {
    const writeDataPoint = vi.fn();
    const response = await post(body, { EVENTS: { writeDataPoint } });
    expect(response.status).toBe(400);
    expect(writeDataPoint).not.toHaveBeenCalled();
  });

  it.each(['compare_add', 'compare_open', 'compare_share'])('接受 %s，資料欄只存縣市與允許的來源類別', async (name) => {
    const writeDataPoint = vi.fn();
    const source = name === 'compare_add' ? 'building' : '';
    const props = source ? { city: 'taipei', source } : { city: 'taipei' };
    expect((await post({ id, name, props }, { EVENTS: { writeDataPoint } })).status).toBe(204);
    expect(writeDataPoint).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      blobs: [name, '', 'taipei', '', '', 'local', '', '', '', source, '', '', '', '', '', '', '', '', '', ''],
    }));
  });

  it.each(['intro', 'map', 'sources', 'privacy', 'guides', 'trends'] as const)('接受 page_view（page=%s）並寫入 EVENTS', async (page) => {
    const writeDataPoint = vi.fn();
    expect((await post({ id, name: 'page_view', props: { page } }, { EVENTS: { writeDataPoint } })).status).toBe(204);
    expect(writeDataPoint).toHaveBeenCalledTimes(1);
  });

  it('只接受 JSON 並拒絕語法錯誤或超過 2 KiB 的資料', async () => {
    const writeDataPoint = vi.fn();
    const env = { EVENTS: { writeDataPoint } };
    const exact = JSON.stringify(pageView).padEnd(2048);
    for (const [body, contentType] of [
      [exact + ' ', 'application/json'],
      [JSON.stringify(pageView) + '好'.repeat(1000), 'application/json'],
      ['{broken', 'application/json'],
      [exact, 'text/plain'],
    ]) {
      const response = await worker.request(url, {
        ...options, headers: { Origin: localOrigin, 'Content-Type': contentType }, body,
      }, env);
      expect(response.status).toBe(400);
    }
    expect(writeDataPoint).not.toHaveBeenCalled();

    const response = await worker.request(url, { ...options, body: exact }, env);
    expect(response.status).toBe(204);
    expect(writeDataPoint).toHaveBeenCalledTimes(1);
  });

  it('檢查同源，缺 Origin 時只接受 same-origin，跨站和不明來源不寫入', async () => {
    const writeDataPoint = vi.fn();
    const env = { EVENTS: { writeDataPoint } };
    const validJson = { 'Content-Type': 'application/json' };
    for (const headers of [
      { ...validJson },
      { ...validJson, Origin: 'https://elsewhere.example', 'Sec-Fetch-Site': 'same-origin' },
      { ...validJson, Origin: localOrigin, 'Sec-Fetch-Site': 'cross-site' },
      { ...validJson, 'Sec-Fetch-Site': 'same-site' },
    ]) {
      const response = await worker.request(url, { ...options, body: JSON.stringify(pageView), headers }, env);
      expect(response.status).toBe(403);
    }
    expect(writeDataPoint).not.toHaveBeenCalled();
    const response = await worker.request(url, {
      ...options, headers: { ...validJson, 'Sec-Fetch-Site': 'same-origin' }, body: JSON.stringify(pageView),
    }, env);
    expect(response.status).toBe(204);
    expect(writeDataPoint).toHaveBeenCalledTimes(1);
  });

  it('合法事件依固定位置寫入，使用臺灣時間與國家欄位', async () => {
    const writeDataPoint = vi.fn();
    const request = new Request(url, {
      ...options,
      body: JSON.stringify({ id, name: 'layer_toggle', props: { layerId: 'poi-parks', on: false } }),
      headers: { ...options.headers, 'CF-Connecting-IP': '127.0.0.1', 'User-Agent': 'sample' },
    });
    Object.defineProperty(request, 'cf', {
      value: { country: 'TW', city: '印不出這個值', region: '印不出這個欄位' },
    });
    const sundayTaipei = new Date('2026-12-12T16:25:00Z');
    const response = await handleAnalytics(request, { EVENTS: { writeDataPoint } }, sundayTaipei);
    expect(response.status).toBe(204);
    expect(writeDataPoint).toHaveBeenCalledExactlyOnceWith({
      indexes: [id],
      blobs: ['layer_toggle', '', '', '', '', 'local', 'TW', '', 'poi-parks', '', '', '', '', '', '', '', '', '', '', ''],
      doubles: [0, 0, 0, -1, -1, -1, -1, -1, -1, -1],
    });
  });

  it('對應地區、找房級距及補充條件', async () => {
    const writeDataPoint = vi.fn();
    const env = { EVENTS: { writeDataPoint } };
    const building = await post({ id, name: 'building_open', props: { city: 'newtaipei', district: '板橋區', category: 'apartment' } }, env);
    expect(building.status).toBe(204);
    expect(writeDataPoint.mock.calls[0][0].blobs.slice(0, 8)).toEqual(
      ['building_open', '', 'newtaipei', '板橋區', '', 'local', '', 'apartment'],
    );
    const filters = await post({ id, name: 'filter_apply', props: {
      surface: 'quick', cities: 'taichung,tainan', unitMax: '40-50', facilities: 'park,school', mrt: '<=500', excludeHazard: true,
    } }, env);
    expect(filters.status).toBe(204);
    expect(writeDataPoint.mock.calls[1][0].blobs.slice(10)).toEqual(
      ['quick', '', '', '', '40-50', '<=500', '', '', 'park,school', '{"cities":"taichung,tainan"}'],
    );
    expect(writeDataPoint.mock.calls[1][0].doubles[4]).toBe(-1);
    expect(writeDataPoint.mock.calls[1][0].doubles[7]).toBe(1);
    expect(writeDataPoint.mock.calls[1][0].doubles[9]).toBe(-1);
  });

  it.each([
    {
      props: { surface: 'explore', score: '80-90', ageMin: '<=5', ageMax: '<=30', post921Only: true, newSeismic: false },
      blob20: '{"score":"80-90","ageMin":"<=5","ageMax":"<=30"}', double5: 1, double10: 0,
    },
    {
      props: { surface: 'finder', cities: 'taipei', ageMin: '<=10', ageMax: '>30', post921: true, newSeismic: true },
      blob20: '{"cities":"taipei","ageMin":"<=10","ageMax":">30"}', double5: 1, double10: 1,
    },
    {
      props: { surface: 'quick', ageMax: '<=20', post921: false },
      blob20: '{"ageMax":"<=20"}', double5: 0, double10: -1,
    },
  ])('$props.surface 將屋齡、921 後完工及新耐震條件寫入指定位置', async ({ props, blob20, double5, double10 }) => {
    const writeDataPoint = vi.fn();
    const response = await post({ id, name: 'filter_apply', props }, { EVENTS: { writeDataPoint } });
    expect(response.status).toBe(204);
    expect(writeDataPoint).toHaveBeenCalledTimes(1);
    const [{ blobs, doubles }] = writeDataPoint.mock.calls[0];
    expect(blobs).toHaveLength(20);
    expect(blobs[19]).toBe(blob20);
    expect(doubles).toHaveLength(10);
    expect(doubles[4]).toBe(double5);
    expect(doubles[9]).toBe(double10);
  });

  it('探索坪數級距併入第 20 個 blob，欄位數不變', async () => {
    const writeDataPoint = vi.fn();
    const props = { surface: 'explore', ageMin: '<=5', areaMin: '<=30', areaMax: '>80' };
    const response = await post({ id, name: 'filter_apply', props }, { EVENTS: { writeDataPoint } });
    expect(response.status).toBe(204);
    const [{ blobs, doubles }] = writeDataPoint.mock.calls[0];
    expect(blobs).toHaveLength(20);
    expect(doubles).toHaveLength(10);
    expect(JSON.parse(blobs[19])).toEqual({ ageMin: '<=5', areaMin: '<=30', areaMax: '>80' });
  });

  it('探索事件的環境條件寫入與找房相同的位置', async () => {
    const writeDataPoint = vi.fn();
    const response = await post({ id, name: 'filter_apply', props: {
      surface: 'explore', mrt: '<=300', bus: '<=300', facilityDistance: '<=800', facilities: 'clinic,park',
      excludeNimby: true, excludeHazard: false,
    } }, { EVENTS: { writeDataPoint } });
    expect(response.status).toBe(204);
    const [{ blobs, doubles }] = writeDataPoint.mock.calls[0];
    expect(blobs.slice(10)).toEqual(['explore', '', '', '', '', '<=300', '<=300', '<=800', 'clinic,park', '{}']);
    expect(doubles[6]).toBe(1);
    expect(doubles[7]).toBe(0);
  });

  it('沒有 binding 時仍成功回傳 204', async () => {
    expect((await worker.request(url, { ...options, body: JSON.stringify(pageView) })).status).toBe(204);
  });

  it.each([
    ['taiwan-house-check.avthing.workers.dev', 'prod'],
    ['taiwan-house-check.barstudio.dev', 'prod'],
    ['localhost', 'local'],
    ['127.0.0.1', 'local'],
    ['test-taiwan-house-check.avthing.workers.dev', 'preview'],
    ['example.com', 'preview'],
  ])('將 %s 分為 %s', (hostname, expected) => {
    expect(getHostKind(hostname)).toBe(expected);
  });
});

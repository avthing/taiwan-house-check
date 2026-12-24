import { describe, expect, it } from 'vitest';
import { createMapStore } from '../src/store/mapStore';

describe('指南頁的地圖連結', () => {
  it('layers 點名 poi-fuel 時，加油站子類別跟著勾起', () => {
    const hidden = createMapStore('?layers=poi-nimby-facilities,poi-fuel').getState().nimbyDisplayFilter.hidden;
    expect(hidden).not.toContain('加油站與加氣站');
  });

  it('沒點名時維持預設（加油站不顯示）', () => {
    const hidden = createMapStore('?layers=poi-nimby-facilities').getState().nimbyDisplayFilter.hidden;
    expect(hidden).toContain('加油站與加氣站');
  });
});

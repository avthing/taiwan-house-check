import { describe, expect, it } from 'vitest';
import { shadeMapUrl, streetViewUrl } from '../src/streetView';

describe('streetViewUrl', () => {
  it('將建物經緯度轉成緯度在前、各保留六位小數的街景網址', () => {
    expect(streetViewUrl([121.5477826, 25.04])).toBe(
      'https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=25.040000,121.547783',
    );
  });

  it('缺少座標或任一座標不是有限數值時不產生網址', () => {
    expect(streetViewUrl()).toBeNull();
    expect(streetViewUrl(null)).toBeNull();
    expect(streetViewUrl([NaN, 25])).toBeNull();
    expect(streetViewUrl([121, Infinity])).toBeNull();
  });
});

describe('shadeMapUrl', () => {
  it('帶六位小數座標與台灣當天上午 9 點', () => {
    // 台灣 12/23 00:30（UTC 仍是 12/22）要算成 23 日
    expect(shadeMapUrl([121.5477826, 25.04], Date.UTC(2026, 11, 22, 16, 30))).toBe(
      `https://shademap.app/@25.040000,121.547783,17z,${Date.UTC(2026, 11, 23, 1)}t,0b,0p`,
    );
  });

  it('缺座標時不產生網址', () => {
    expect(shadeMapUrl(null)).toBeNull();
    expect(shadeMapUrl([NaN, 25])).toBeNull();
  });
});

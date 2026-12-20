import { describe, expect, it } from 'vitest';
import { streetViewUrl } from '../src/streetView';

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

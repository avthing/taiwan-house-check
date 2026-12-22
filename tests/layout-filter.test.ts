import { describe, expect, it } from 'vitest';
import { createDefaultFinderCriteria, searchWithRelaxation } from '../src/conditionFinder';
import type { FinderBuilding } from '../src/conditionFinder';
import { finderCriteriaFromSearchFilter } from '../src/finderFilterBridge';
import { createDefaultSearchFilter, hasLayoutData, loadSearchFilterFromStorage, matchesRooms, matchesSearchPrice } from '../src/searchFilter';
import type { BuildingPointFeature, BuildingTransaction } from '../src/buildingPointsTypes';

const tx = (rooms: number | null, totalPriceWan = 1000) => ({
  totalPriceWan, unitPriceWan: 30, areaPing: 30, layout: rooms === null ? null : { rooms, halls: 2, baths: 1 },
}) as BuildingTransaction;
const feature = (transactions: unknown[]) => ({ properties: { transactions } }) as unknown as BuildingPointFeature;

describe('幾房篩選', () => {
  it('單選與複選為「或」，4 代表 4 房以上，0 房與缺格局不納入', () => {
    expect(matchesRooms(2, [2])).toBe(true);
    expect(matchesRooms(3, [2])).toBe(false);
    expect(matchesRooms(3, [2, 3])).toBe(true);
    expect(matchesRooms(6, [4])).toBe(true);
    expect(matchesRooms(0, [1, 2, 3, 4])).toBe(false);
    expect(matchesRooms(null, [1])).toBe(false);
    expect(matchesRooms(undefined, [])).toBe(true);
  });

  it('與金額條件比對同一筆交易', () => {
    const filter = { ...createDefaultSearchFilter(), rooms: [3], totalMax: 1500 };
    expect(matchesSearchPrice(tx(3), filter)).toBe(true);
    expect(matchesSearchPrice(tx(3, 2000), filter)).toBe(false);
    expect(matchesSearchPrice(tx(2), filter)).toBe(false);
    expect(matchesSearchPrice(tx(null), filter)).toBe(false);
  });

  it('舊資料包沒有 layout 欄位時可辨識', () => {
    expect(hasLayoutData([feature([{}])])).toBe(false);
    expect(hasLayoutData([feature([tx(null)])])).toBe(true);
  });

  it('存檔只保留合法房數', () => {
    const storage = { getItem: () => JSON.stringify({ rooms: [3, 9, 'x', 1], categories: [] }) };
    expect(loadSearchFilterFromStorage(storage).rooms).toEqual([1, 3]);
  });

  it('推薦條件帶入房數並以最近一筆成交比對', () => {
    expect(finderCriteriaFromSearchFilter({ ...createDefaultSearchFilter(), rooms: [2] }, ['taipei'], false).rooms).toEqual([2]);
    const building = (id: string, rooms: number | null) => ({
      id, cityId: 'taipei', rooms, hasLivability: true, score: 80, unitPrice: 30, totalPrice: 1000, facilities: [],
    }) as unknown as FinderBuilding;
    const found = searchWithRelaxation([building('a', 2), building('b', 3), building('c', null)],
      { ...createDefaultFinderCriteria(), cities: ['taipei'], rooms: [2] }, new Map(), 10);
    expect(found.results.map((b) => b.id)).toEqual(['a']);
  });
});

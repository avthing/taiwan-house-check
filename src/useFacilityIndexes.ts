import { useEffect, useState } from 'react';
import type { PoiGridIndex } from './conditionFinder';
import { loadFinderPoiIndex } from './conditionFinderData';
import { isEmbeddedFacilityId } from './livabilityConditions';
import type { FinderFacilityId } from './livabilityConditions';

type Loaded = { cityId: string; indexes: Map<FinderFacilityId, PoiGridIndex>; failed: FinderFacilityId[] };

/** 地圖即時篩選用：依勾選的設施載入目前縣市的周邊地點索引。 */
export function useFacilityIndexes(cityId: string, facilities: readonly FinderFacilityId[]) {
  const key = facilities.filter((id) => !isEmbeddedFacilityId(id)).join(',');
  const [loaded, setLoaded] = useState<Loaded>({ cityId, indexes: new Map(), failed: [] });

  useEffect(() => {
    if (!key) return;
    let stale = false;
    // 不傳入會中斷的 signal：點位是整頁共用快取，中斷會讓緊接著的下一次拿到已取消的請求。
    const { signal } = new AbortController();
    const wanted = key.split(',') as FinderFacilityId[];
    void Promise.all(wanted.map((id) => loadFinderPoiIndex(cityId, id, signal).catch(() => null))).then((results) => {
      if (stale) return;
      const indexes = new Map<FinderFacilityId, PoiGridIndex>();
      results.forEach((index, i) => { if (index) indexes.set(wanted[i], index); });
      setLoaded({ cityId, indexes, failed: wanted.filter((id) => !indexes.has(id)) });
    });
    return () => { stale = true; };
  }, [cityId, key]);

  const current = loaded.cityId === cityId ? loaded : null;
  const wanted = key ? (key.split(',') as FinderFacilityId[]) : [];
  return {
    indexes: current?.indexes,
    loading: wanted.filter((id) => !current?.indexes.has(id) && !current?.failed.includes(id)),
    failed: wanted.filter((id) => current?.failed.includes(id)),
  };
}

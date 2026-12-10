/**
 * URL 同步（Phase 3）：store ⇄ 瀏覽器網址列。
 *
 * - 訂閱 store：狀態變化時把編碼結果寫回網址；與現行網址相同時不寫，
 *   避免地圖 moveend 與歷史還原互相觸發（echo）。
 * - 城市變化用 pushState（可返回上一城市），其餘變化用 replaceState
 *   （篩選是即時套用，逐字 pushState 會污染歷史紀錄；分享時網址仍為最新）。
 * - popstate（返回／前進）：解碼後以 resetMissing 套用，缺席的欄位重設為預設，
 *   讓歷史紀錄代表完整狀態。
 * - 安裝時先做一次正規化寫入（例如 `?city=taipei` → 裸路徑），不產生歷史紀錄。
 */
import type { StoreApi } from 'zustand/vanilla';
import type { MapStoreState } from './mapStore';
import { decodeUrlSearch, encodeUrlState } from './urlCodec';

function currentCityParam(): string | null {
  return new URLSearchParams(window.location.search).get('city');
}

export function installUrlSync(store: StoreApi<MapStoreState>): () => void {
  if (typeof window === 'undefined') return () => {};

  const write = () => {
    const state = store.getState();
    const query = encodeUrlState(state, {
      defaultOpacities: state.defaultOpacities,
      defaultScenarios: state.defaultScenarios,
    });
    const nextSearch = query ? `?${query}` : '';
    if (nextSearch === window.location.search) return;
    const nextUrl = nextSearch ? `${window.location.pathname}${nextSearch}` : window.location.pathname;
    const nextCity = new URLSearchParams(nextSearch).get('city');
    if (nextCity !== currentCityParam()) {
      window.history.pushState(null, '', nextUrl);
    } else {
      window.history.replaceState(null, '', nextUrl);
    }
  };

  const onPopState = () => {
    const decoded = decodeUrlSearch(window.location.search);
    store.getState().applyUrlState(decoded, { resetMissing: true });
  };

  const unsubscribe = store.subscribe(write);
  window.addEventListener('popstate', onPopState);
  write();

  return () => {
    unsubscribe();
    window.removeEventListener('popstate', onPopState);
  };
}

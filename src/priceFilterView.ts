/**
 * 圖層面板「金額範圍＋房屋類型」元件（單一金額基準）與合併後唯一一份篩選狀態
 * `BuildingSearchFilterState` 之間的轉接層（篩選重新設計 PR 2a）。
 *
 * 篩選只有一份狀態；這個元件仍以舊的 `PriceFilterState` 檢視讀寫它。
 * 2b 換成新面板後，這個檔案與 `PriceFilterControls` 一併移除。
 */
import type { PriceFilterState } from './priceFilter';
import type { BuildingSearchFilterState } from './searchFilter';

/** 目前要顯示的金額基準：只有單價範圍啟用時看單價，其餘（含兩者皆啟用）看總價。 */
function viewBasis(search: BuildingSearchFilterState): PriceFilterState['basis'] {
  const unitActive = search.unitMin !== null || search.unitMax !== null;
  const totalActive = search.totalMin !== null || search.totalMax !== null;
  return unitActive && !totalActive ? 'unit' : 'total';
}

export function toPriceFilterView(search: BuildingSearchFilterState): PriceFilterState {
  const basis = viewBasis(search);
  return {
    basis,
    minPrice: basis === 'total' ? search.totalMin : search.unitMin,
    maxPrice: basis === 'total' ? search.totalMax : search.unitMax,
    categories: [...search.categories],
  };
}

/** 把元件回報的檢視寫回同一份狀態；切換金額基準時清掉舊基準的上下限（與舊元件行為一致）。 */
export function applyPriceFilterView(search: BuildingSearchFilterState, next: PriceFilterState): BuildingSearchFilterState {
  const previousBasis = viewBasis(search);
  const out: BuildingSearchFilterState = { ...search, categories: [...next.categories] };
  if (next.basis !== previousBasis) {
    if (previousBasis === 'total') { out.totalMin = null; out.totalMax = null; }
    else { out.unitMin = null; out.unitMax = null; }
  }
  if (next.basis === 'total') { out.totalMin = next.minPrice; out.totalMax = next.maxPrice; }
  else { out.unitMin = next.minPrice; out.unitMax = next.maxPrice; }
  return out;
}

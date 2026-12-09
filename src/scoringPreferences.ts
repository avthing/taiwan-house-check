/**
 * 評分偏好（使用者設定）：目前僅「寺廟／宮廟是否列入嫌惡設施計分」一項（2026-12-09 Barry 拍板）。
 *
 * 寺廟／宮廟是否構成困擾因人而異，故不由全站統一扣分：建置端預算兩種總分，
 * 使用者於設定頁切換後前端即時換顯示（逐棟分數、建物明細、行政區平均分），不重算距離。
 * 偏好存 localStorage，重新進站沿用；讀寫失敗（隱私模式等）時以預設值（不列入）運作，不阻斷主流程。
 */
import { useCallback, useState } from 'react';

/** localStorage 鍵名（與 drawer／priceFilter 等既有偏好同前綴慣例）。 */
export const INCLUDE_TEMPLE_NIMBY_STORAGE_KEY = 'taiwan-house-check.includeTempleNimby';

/** 讀取「寺廟／宮廟列入嫌惡計分」偏好；未設定或讀取失敗時回傳預設 false（不列入）。 */
export function loadIncludeTempleNimby(): boolean {
  try {
    return window.localStorage.getItem(INCLUDE_TEMPLE_NIMBY_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

/** 保存偏好；寫入失敗時靜默忽略（本次瀏覽仍以記憶體狀態為準）。 */
export function saveIncludeTempleNimby(value: boolean): void {
  try {
    window.localStorage.setItem(INCLUDE_TEMPLE_NIMBY_STORAGE_KEY, value ? '1' : '0');
  } catch {
    // 隱私模式或儲存空間不可用：不阻斷操作
  }
}

/** React hook：回傳目前偏好與 setter（setter 同步寫入 localStorage）。 */
export function useIncludeTempleNimby(): [boolean, (next: boolean) => void] {
  const [includeTemple, setIncludeTemple] = useState<boolean>(() => loadIncludeTempleNimby());
  const update = useCallback((next: boolean) => {
    setIncludeTemple(next);
    saveIncludeTempleNimby(next);
  }, []);
  return [includeTemple, update];
}

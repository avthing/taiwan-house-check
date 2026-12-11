/**
 * 評分偏好（使用者設定）：「寺廟／宮廟是否列入嫌惡設施計分」（2026-12-09 Barry 拍板）
 * 與「環境參考分數權重」（2026-12-10 檢視面板重寫：權重滑桿自面板移入設定頁）。
 *
 * 寺廟／宮廟是否構成困擾因人而異，故不由全站統一扣分：建置端預算兩種總分，
 * 使用者於設定頁切換後前端即時換顯示（逐棟分數、建物明細、行政區平均分），不重算距離。
 * 雙分數（2026-12-11 Barry 拍板）：預設顯示縣市分數；「同時顯示全國分數」開關
 * 開啟後兩個分數都顯示，排序、篩選、找房仍以縣市分數為主（跨市找房排序用全國分數）。
 * 偏好存 localStorage，重新進站沿用；讀寫失敗（隱私模式等）時以預設值運作，不阻斷主流程。
 * 讀寫由 store（src/store/mapStore.ts）呼叫；本模組不含 React hook。
 */

import { DEFAULT_LIVABILITY_WEIGHTS } from './livabilityScore';
import type { LivabilityWeights } from './livabilityScore';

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

/** localStorage 鍵名：環境參考分數四面向權重（交通／生活機能／醫療／公園，各 0–60）。 */
export const LIVABILITY_WEIGHTS_STORAGE_KEY = 'taiwan-house-check.livabilityWeights';

function isValidLivabilityWeights(value: unknown): value is LivabilityWeights {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return (['transit', 'living', 'medical', 'park'] as const).every((key) => {
    const v = record[key];
    return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 60;
  });
}

/**
 * 讀取權重偏好；未設定、格式不符或讀取失敗時回傳預設權重（30／25／15／10）。
 * 權重只搬移滑桿位置、不改預設值；合計不強制為 100，前端重算時重新正規化。
 */
export function loadLivabilityWeights(): LivabilityWeights {
  try {
    const raw = window.localStorage.getItem(LIVABILITY_WEIGHTS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_LIVABILITY_WEIGHTS };
    const parsed: unknown = JSON.parse(raw);
    if (!isValidLivabilityWeights(parsed)) return { ...DEFAULT_LIVABILITY_WEIGHTS };
    return {
      transit: parsed.transit,
      living: parsed.living,
      medical: parsed.medical,
      park: parsed.park,
    };
  } catch {
    return { ...DEFAULT_LIVABILITY_WEIGHTS };
  }
}

/** 保存權重偏好；寫入失敗時靜默忽略（本次瀏覽仍以記憶體狀態為準）。 */
export function saveLivabilityWeights(weights: LivabilityWeights): void {
  try {
    window.localStorage.setItem(LIVABILITY_WEIGHTS_STORAGE_KEY, JSON.stringify(weights));
  } catch {
    // 隱私模式或儲存空間不可用：不阻斷操作
  }
}

/** localStorage 鍵名：「同時顯示全國分數」開關（預設關閉，只顯示縣市分數）。 */
export const SHOW_NATIONAL_SCORE_STORAGE_KEY = 'taiwan-house-check.showNationalScore';

/** 讀取「同時顯示全國分數」偏好；未設定或讀取失敗時回傳預設 false。 */
export function loadShowNationalScore(): boolean {
  try {
    return window.localStorage.getItem(SHOW_NATIONAL_SCORE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

/** 保存偏好；寫入失敗時靜默忽略（本次瀏覽仍以記憶體狀態為準）。 */
export function saveShowNationalScore(value: boolean): void {
  try {
    window.localStorage.setItem(SHOW_NATIONAL_SCORE_STORAGE_KEY, value ? '1' : '0');
  } catch {
    // 隱私模式或儲存空間不可用：不阻斷操作
  }
}

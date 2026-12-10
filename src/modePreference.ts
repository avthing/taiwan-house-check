/**
 * 模式偏好（新手／專家）：雙模式第一批（2026-12-10，六題共識 Q1／Q6）。
 *
 * - 雙模式：新手簡潔版＋專家完整版，可切換；專家模式＝現有完整版。
 * - 首次進站（無 URL、無紀錄）預設新手模式；選擇記 localStorage，重新進站沿用。
 * - 初始值優先序比照 Phase 3 既定規則：明確 URL 值 ＞ 舊 localStorage ＞ 預設值。
 * - 讀寫失敗（隱私模式等）時以預設值運作，不阻斷主流程。
 * - 讀寫由 store（src/store/mapStore.ts）呼叫；本模組不含 React hook。
 * - URL 編解碼見 src/store/urlCodec.ts（mode 參數）。
 */

/** 介面模式：novice 新手簡潔版、expert 專家完整版。 */
export type UiMode = 'novice' | 'expert';

/** 預設模式：首次進站為新手模式。 */
export const DEFAULT_MODE: UiMode = 'novice';

/** localStorage 鍵名（與 drawer／priceFilter 等既有偏好同前綴慣例）。 */
export const MODE_STORAGE_KEY = 'taiwan-house-check.mode';

/** 驗證模式值；非法值回傳 null（呼叫端退回預設值）。 */
export function parseMode(value: unknown): UiMode | null {
  return value === 'novice' || value === 'expert' ? value : null;
}

/** 讀取模式偏好；未設定、非法或讀取失敗時回傳 null（呼叫端退回預設值）。 */
export function loadModePreference(): UiMode | null {
  try {
    return parseMode(window.localStorage.getItem(MODE_STORAGE_KEY));
  } catch {
    return null;
  }
}

/** 保存模式偏好；寫入失敗時靜默忽略（本次瀏覽仍以記憶體狀態為準）。 */
export function saveModePreference(mode: UiMode): void {
  try {
    window.localStorage.setItem(MODE_STORAGE_KEY, mode);
  } catch {
    // 隱私模式或儲存空間不可用：不阻斷操作
  }
}

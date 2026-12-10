/**
 * 新手模式「進階」展開狀態（雙模式第二批，2026-12-10 六題共識 Q5）。
 *
 * - 新手模式裡圖層開關、篩選面板全部收進一個「進階」按鈕，點開才看得到；
 *   展開狀態記 localStorage，重新進站沿用。
 * - 預設收合（首次進站只看到找房快捷，不被龐大資料嚇到）。
 * - 讀寫失敗（隱私模式等）時以預設值運作，不阻斷主流程。
 */

/** localStorage 鍵名（與 mode／drawer 等既有偏好同前綴慣例）。 */
export const NOVICE_ADVANCED_STORAGE_KEY = 'taiwan-house-check.novice-advanced-open';

/** 讀取「進階」展開狀態；未設定或讀取失敗時回傳 false（收合）。 */
export function loadNoviceAdvancedOpen(): boolean {
  try {
    return window.localStorage.getItem(NOVICE_ADVANCED_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

/** 保存「進階」展開狀態；寫入失敗時靜默忽略。 */
export function saveNoviceAdvancedOpen(open: boolean): void {
  try {
    window.localStorage.setItem(NOVICE_ADVANCED_STORAGE_KEY, open ? 'true' : 'false');
  } catch {
    // 隱私模式或儲存空間不可用：不阻斷操作
  }
}

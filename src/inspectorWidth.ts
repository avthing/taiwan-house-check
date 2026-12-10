/**
 * 檢視面板拖曳寬度（2026-12-10 Barry 拍板，純前端）：
 * 右側檢視面板左緣可拖曳，寬度 320～640px，預設 380px；拖曳時地圖即時重排，
 * 拖完的寬度記在 localStorage，下次開站沿用。行動版（≤899px，檢視面板為
 * 底部面板）不給拖。
 * 純函式，與 nimbyDisplayFilter 的 storage 模式一致（可注入假 storage 測試）。
 */

export const INSPECTOR_WIDTH_MIN = 320;
export const INSPECTOR_WIDTH_MAX = 640;
export const INSPECTOR_WIDTH_DEFAULT = 380;
/** 行動版斷點（與 AppShell.module.css 的 899px 媒體查詢一致）。 */
export const INSPECTOR_WIDTH_MOBILE_BREAKPOINT = 900;

export const INSPECTOR_WIDTH_STORAGE_KEY = 'taiwan-house-check.inspectorWidth';

/** 夾住寬度：非有限數回預設，其餘夾在 320～640px（取整）。 */
export function clampInspectorWidth(value: number): number {
  if (!Number.isFinite(value)) return INSPECTOR_WIDTH_DEFAULT;
  return Math.min(INSPECTOR_WIDTH_MAX, Math.max(INSPECTOR_WIDTH_MIN, Math.round(value)));
}

/** 自 localStorage 還原（無值／無效／越界時安全退回預設並夾住）。 */
export function loadInspectorWidth(
  storage: Pick<Storage, 'getItem'> | undefined = typeof window !== 'undefined' ? window.localStorage : undefined,
): number {
  if (!storage) return INSPECTOR_WIDTH_DEFAULT;
  try {
    const raw = storage.getItem(INSPECTOR_WIDTH_STORAGE_KEY);
    if (raw === null) return INSPECTOR_WIDTH_DEFAULT;
    return clampInspectorWidth(Number(raw));
  } catch {
    return INSPECTOR_WIDTH_DEFAULT;
  }
}

/** 寫回 localStorage（寫入前夾住；寫入失敗時忽略）。 */
export function saveInspectorWidth(
  value: number,
  storage: Pick<Storage, 'setItem'> | undefined = typeof window !== 'undefined' ? window.localStorage : undefined,
): void {
  if (!storage) return;
  try {
    storage.setItem(INSPECTOR_WIDTH_STORAGE_KEY, String(clampInspectorWidth(value)));
  } catch {
    // 忽略 storage 寫入失敗
  }
}

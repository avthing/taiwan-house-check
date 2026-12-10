/**
 * 圖層群組收合狀態（2026-12-10 Barry 拍板，純前端）：
 * 每個圖層群組各一個收合標頭，預設全部摺疊（2026-12-10 11:59 Barry 實測
 * 糾正：預設全開太長、很難看懂；原 Q3「預設全開」作廢）；收合狀態記在
 * localStorage，不進 URL。純函式，與 inspectorWidth 的 storage 模式一致
 * （可注入假 storage 測試）。
 */

export const LAYER_GROUP_COLLAPSED_STORAGE_KEY = 'taiwan-house-check.layerGroupCollapsed';

/** 自 localStorage 還原收合狀態（無值／無效／未知分類時安全退回全部摺疊）。 */
export function loadCollapsedLayerGroups(
  validIds: readonly string[],
  storage: Pick<Storage, 'getItem'> | undefined = typeof window !== 'undefined' ? window.localStorage : undefined,
): Record<string, boolean> {
  const allCollapsed: Record<string, boolean> = {};
  for (const id of validIds) allCollapsed[id] = true;
  if (!storage) return allCollapsed;
  try {
    const raw = storage.getItem(LAYER_GROUP_COLLAPSED_STORAGE_KEY);
    if (raw === null) return allCollapsed;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return allCollapsed;
    const record = parsed as Record<string, unknown>;
    for (const id of validIds) {
      if (typeof record[id] === 'boolean') allCollapsed[id] = record[id];
    }
    return allCollapsed;
  } catch {
    return allCollapsed;
  }
}

/** 寫回 localStorage（寫入失敗時忽略）。 */
export function saveCollapsedLayerGroups(
  value: Record<string, boolean>,
  storage: Pick<Storage, 'setItem'> | undefined = typeof window !== 'undefined' ? window.localStorage : undefined,
): void {
  if (!storage) return;
  try {
    storage.setItem(LAYER_GROUP_COLLAPSED_STORAGE_KEY, JSON.stringify(value));
  } catch {
    // 忽略 storage 寫入失敗
  }
}

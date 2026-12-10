/**
 * 嫌惡設施「顯示」篩選（2026-12-09 Barry 拍板，純前端；2026-12-10 改預設）：
 * 使用者可在圖層面板逐一勾選 11 個子類別，只影響地圖上顯示哪些設施點位，
 * 絕不影響任何評分計算（評分由建置端量測與 livabilityScore 公式決定，與本模組無關）。
 * 狀態以「隱藏清單」保存於 localStorage；未設定時預設只顯示計分項目
 * （隱藏僅呈現的矯正機關／機場，2026-12-10 Barry 拍板）。
 */

/** 嫌惡設施 11 個子類別（順序同圖例）。 */
export const NIMBY_SUBCATEGORIES: readonly string[] = [
  '變電所',
  '高壓電塔',
  '殯葬設施',
  '納骨塔',
  '焚化／廢棄物場',
  '垃圾掩埋場',
  '污水處理廠',
  '瓦斯儲槽／整壓站',
  '寺廟／宮廟',
  '矯正機關',
  '機場',
];

/** 計分項目（快捷「只看計分項目」）：矯正機關與機場僅呈現不計分，其餘 9 類皆為計分項目（寺廟由設定決定是否計分，仍屬計分項目）。 */
export const NIMBY_SCORED_SUBCATEGORIES: readonly string[] = NIMBY_SUBCATEGORIES.filter(
  (s) => s !== '矯正機關' && s !== '機場',
);

export const NIMBY_DISPLAY_FILTER_STORAGE_KEY = 'taiwan-house-check.nimbyDisplayFilter';

export type NimbyDisplayFilterState = {
  /** 被隱藏的子類別（空陣列＝全部顯示）。 */
  hidden: string[];
};

/** 預設只顯示計分項目（隱藏僅呈現的矯正機關／機場）；既有 localStorage 沿用舊值。 */
export function createDefaultNimbyDisplayFilter(): NimbyDisplayFilterState {
  return applyNimbyDisplayPreset('scored');
}

/** 目前可見的子類別（依 NIMBY_SUBCATEGORIES 順序）。 */
export function visibleNimbySubcategories(state: NimbyDisplayFilterState): string[] {
  const hidden = new Set(state.hidden);
  return NIMBY_SUBCATEGORIES.filter((s) => !hidden.has(s));
}

export function isNimbyDisplayFilterActive(state: NimbyDisplayFilterState): boolean {
  return state.hidden.length > 0;
}

export function toggleNimbySubcategory(state: NimbyDisplayFilterState, subcategory: string): NimbyDisplayFilterState {
  const hidden = new Set(state.hidden);
  if (hidden.has(subcategory)) hidden.delete(subcategory);
  else hidden.add(subcategory);
  return { hidden: NIMBY_SUBCATEGORIES.filter((s) => hidden.has(s)) };
}

/** 快捷預設：all＝全部顯示；scored＝只看計分項目（隱藏僅呈現的矯正機關／機場）；none＝全部隱藏。 */
export function applyNimbyDisplayPreset(preset: 'all' | 'scored' | 'none'): NimbyDisplayFilterState {
  if (preset === 'all') return { hidden: [] };
  if (preset === 'none') return { hidden: [...NIMBY_SUBCATEGORIES] };
  return { hidden: NIMBY_SUBCATEGORIES.filter((s) => !NIMBY_SCORED_SUBCATEGORIES.includes(s)) };
}

/**
 * 組出套用到嫌惡設施 symbol 圖層的 MapLibre filter：
 * 全部顯示時回傳 null（不套 filter，與原行為一致）；否則只顯示可見子類別。
 */
export function buildNimbyMapFilter(state: NimbyDisplayFilterState): unknown[] | null {
  if (!isNimbyDisplayFilterActive(state)) return null;
  return ['in', ['get', 'subcategory'], ['literal', visibleNimbySubcategories(state)]];
}

/** 自 localStorage 還原（格式無效或含未知子類別時安全清理）。 */
export function loadNimbyDisplayFilterFromStorage(
  storage: Pick<Storage, 'getItem'> | undefined = typeof window !== 'undefined' ? window.localStorage : undefined,
): NimbyDisplayFilterState {
  if (!storage) return createDefaultNimbyDisplayFilter();
  try {
    const raw = storage.getItem(NIMBY_DISPLAY_FILTER_STORAGE_KEY);
    if (!raw) return createDefaultNimbyDisplayFilter();
    const parsed = JSON.parse(raw) as Partial<NimbyDisplayFilterState>;
    const valid = new Set(NIMBY_SUBCATEGORIES);
    const hidden = Array.isArray(parsed.hidden)
      ? NIMBY_SUBCATEGORIES.filter((s) => (parsed.hidden as unknown[]).includes(s) && valid.has(s))
      : [];
    return { hidden };
  } catch {
    return createDefaultNimbyDisplayFilter();
  }
}

export function saveNimbyDisplayFilterToStorage(
  state: NimbyDisplayFilterState,
  storage: Pick<Storage, 'setItem'> | undefined = typeof window !== 'undefined' ? window.localStorage : undefined,
): void {
  if (!storage) return;
  try {
    storage.setItem(NIMBY_DISPLAY_FILTER_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // 忽略 storage 寫入失敗
  }
}

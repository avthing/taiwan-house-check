/**
 * 嫌惡設施「顯示」篩選（2026-12-09 Barry 拍板，純前端；2026-12-10 改預設）：
 * 使用者可在圖層面板逐一勾選 12 個子類別，只影響地圖上顯示哪些設施點位，
 * 絕不影響任何評分計算（評分由建置端量測與 livabilityScore 公式決定，與本模組無關）。
 * 狀態以「隱藏清單」保存於 localStorage；未設定時預設只顯示計分項目
 * （隱藏僅呈現的矯正機關／機場／加油站與加氣站，2026-12-10 Barry 拍板；
 * 加油站於同日併入第 12 個子類別，此前為獨立圖層 poi-fuel）。
 */

/** 嫌惡設施 12 個子類別（順序同圖例；加油站列於最後，圖示取自 poi-fuel 圖例）。 */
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
  '加油站與加氣站',
];

/** 僅呈現不計分的子類別（快捷「只看計分項目」會隱藏這些）。 */
export const NIMBY_DISPLAY_ONLY_SUBCATEGORIES: readonly string[] = ['矯正機關', '機場', '加油站與加氣站'];

/** 計分項目（快捷「只看計分項目」）：其餘 9 類皆為計分項目（寺廟由設定決定是否計分，仍屬計分項目）。 */
export const NIMBY_SCORED_SUBCATEGORIES: readonly string[] = NIMBY_SUBCATEGORIES.filter(
  (s) => !NIMBY_DISPLAY_ONLY_SUBCATEGORIES.includes(s),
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
    // 遷移（2026-12-10）：加油站併入第 12 個子類別前，舊版預設為關閉（獨立圖層
    // 未啟用）。既有已存偏好若未提及加油站且非「全部顯示」，沿用舊預設、補隱藏，
    // 避免舊使用者一升級就突然看到加油站圖示；hidden 為空（全部顯示）則不補。
    if (hidden.length > 0 && !hidden.includes('加油站與加氣站')) hidden.push('加油站與加氣站');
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

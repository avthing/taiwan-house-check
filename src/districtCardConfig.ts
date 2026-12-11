/** 地圖預設中心（聚焦臺北市中心市區）與預設縮放層級（「回到台北市」共用）。 */
export const DEFAULT_MAP_CENTER: [number, number] = [121.545, 25.042];
export const DEFAULT_MAP_ZOOM = 12.5;

/** 行政區均價卡片顯示縮放區間常數（zoom < 13 顯示區均價卡片，zoom ≥ 13 淡出改由建物叢集接手，兩者不重疊）。 */
export const DISTRICT_CARD_MIN_ZOOM = 10;
export const DISTRICT_CARD_MAX_ZOOM = 13;

/** 區樣本數門檻（與後端彙總一致）：低於此值顯示「樣本少，僅供參考」且不顯示 YoY。 */
export const DISTRICT_CARD_MIN_SAMPLES = 30;

/** 左側抽屜自動預設展開的桌面最小視窗寬度（px）。 */
export const DRAWER_DESKTOP_BREAKPOINT = 900;

/** 工作區展開狀態儲存於 localStorage 的鍵名（沿用舊抽屜鍵名，舊用戶偏好不斷）。 */
export const DRAWER_STORAGE_KEY = 'taiwan-house-check.drawerOpen';

export type DistrictCardData = {
  district: string;
  /** 所屬縣市名（用於 aria-label 等顯示；未提供時 buildDistrictAriaLabel 回退為臺北市）。 */
  cityName?: string;
  avgPricePerPing: number | null;
  avgPriceWanPerPing: number | null;
  sampleCount: number;
  lowSample: boolean;
  priorAvgPricePerPing: number | null;
  priorAvgPriceWanPerPing: number | null;
  priorSampleCount: number;
  yoyChangePct: number | null;
  period: string;
  priorPeriod: string | null;
  unit: string;
  labelLng: number;
  labelLat: number;
  bbox: [number, number, number, number];
  /** 是否有任何篩選條件作用中（由前端以符合篩選的交易重算均價與樣本數）。 */
  isFiltered?: boolean;
  /** 行政區環境參考分數平均（逐棟評分彙總；無評分資料時為 null）。 */
  scoreTotal?: number | null;
  /** 列入寺廟／宮廟扣分時的行政區平均總分（預算雙分數；前端依使用者設定切換顯示）。 */
  scoreTotalWithTemple?: number | null;
  /** 行政區各面向平均得分與扣分。 */
  scoreTransit?: number | null;
  scoreLiving?: number | null;
  scoreMedical?: number | null;
  scorePark?: number | null;
  hazardDeduction?: number | null;
  nimbyDeduction?: number | null;
  /** 列入寺廟／宮廟扣分時的行政區平均嫌惡扣分。 */
  nimbyDeductionWithTemple?: number | null;
  /** 縣市分數行政區平均（建置端預算；基隆／舊包為 null）。 */
  scoreLocalTotal?: number | null;
  scoreLocalTotalWithTemple?: number | null;
  scoreLocalTransit?: number | null;
  scoreLocalLiving?: number | null;
  scoreLocalMedical?: number | null;
  scoreLocalPark?: number | null;
  /** 縣市分數門檻表版本（與現行版本不符時主顯示 fallback 全國分數）。 */
  scoreThresholdVersion?: string | null;
  /** 主顯示口徑（TaipeiMap 解析後填入：local 縣市分數／national 全國分數）。 */
  scoreKind?: 'local' | 'national';
  /** 同時顯示全國分數時的全國區平均（主顯示為縣市分數時才有）。 */
  nationalScoreTotal?: number | null;
  /** 參與評分平均的建物棟數。 */
  scoredBuildingCount?: number;
};

/** 格式化「與去年同期」變動文字與語意類別（不單靠顏色，附方向符號）。 */
export function formatYoyDisplay(yoyChangePct: number | null): {
  text: string;
  trend: 'up' | 'down' | 'flat';
} | null {
  if (yoyChangePct === null || !Number.isFinite(yoyChangePct)) return null;
  if (yoyChangePct > 0) {
    return { text: `與去年同期 ▲ +${yoyChangePct.toFixed(2)}%`, trend: 'up' };
  }
  if (yoyChangePct < 0) {
    return { text: `與去年同期 ▼ ${yoyChangePct.toFixed(2)}%`, trend: 'down' };
  }
  return { text: '與去年同期 – 0.00%', trend: 'flat' };
}

/** 判斷使用者系統是否偏好減少動態效果。 */
export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

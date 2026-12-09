/**
 * 城市設定（multi-city-rollout）：每個城市一份設定，描述識別、範圍、預設視角與 release。
 * 管線腳本與前端共用此設定，避免縣市專屬常數散落在各處寫死。
 */

/** 交通評分量測模式：mrt-exit 出口級；mrt-tdx-exit TDX 出入口級（臺中／高雄）；bus-primary 公車備援（無捷運城市）。 */
export type CityTransitScoring = 'mrt-exit' | 'mrt-tdx-exit' | 'bus-primary';

export type CityConfig = {
  /** 城市識別（URL 參數與切換器使用）。 */
  id: string;
  /** 城市顯示名稱（如「臺北市」）。 */
  name: string;
  /** 交通評分量測模式（2026-12-09 站位＋公車備援修復拍板；建置端與前端即時評分共用）。 */
  transitScoring: CityTransitScoring;
  /** 縣市代碼前五碼（內政部縣市代碼，如臺北市 63000、新北市 65000）。 */
  countyCode: string;
  /** 對應的 release 識別（dist/data/<releaseId>）。 */
  releaseId: string;
  /** 底圖裁切框 [minLng, minLat, maxLng, maxLat]。 */
  bbox: [number, number, number, number];
  /** 地圖預設中心 [lng, lat]。 */
  center: [number, number];
  /** 地圖預設縮放。 */
  defaultZoom: number;
};

export const CITY_CONFIGS: readonly CityConfig[] = [
  {
    id: 'taipei',
    transitScoring: 'mrt-exit',
    name: '臺北市',
    countyCode: '63000',
    releaseId: 'taipei-20261206',
    bbox: [121.45, 24.95, 121.67, 25.22],
    center: [121.545, 25.042],
    defaultZoom: 12.5,
  },
  {
    id: 'newtaipei',
    transitScoring: 'mrt-exit',
    name: '新北市',
    countyCode: '65000',
    releaseId: 'newtaipei-20261206',
    bbox: [121.25, 24.64, 122.04, 25.33],
    center: [121.56, 25.02],
    defaultZoom: 11,
  },
  {
    id: 'taoyuan',
    transitScoring: 'mrt-exit',
    name: '桃園市',
    countyCode: '68000',
    releaseId: 'taoyuan-20261206',
    bbox: [120.95, 24.56, 121.51, 25.16],
    center: [121.22, 24.94],
    defaultZoom: 11,
  },
  {
    id: 'taichung',
    transitScoring: 'mrt-tdx-exit',
    name: '臺中市',
    countyCode: '66000',
    releaseId: 'taichung-20261206',
    bbox: [120.44, 23.98, 121.47, 24.46],
    center: [120.72, 24.16],
    defaultZoom: 11,
  },
  {
    id: 'tainan',
    transitScoring: 'bus-primary',
    name: '臺南市',
    countyCode: '67000',
    releaseId: 'tainan-20261206',
    bbox: [120.0, 22.86, 120.68, 23.44],
    center: [120.22, 23.05],
    defaultZoom: 11,
  },
  {
    id: 'kaohsiung',
    transitScoring: 'mrt-tdx-exit',
    name: '高雄市',
    countyCode: '64000',
    releaseId: 'kaohsiung-20261206',
    bbox: [120.15, 22.44, 121.07, 23.5],
    center: [120.35, 22.95],
    defaultZoom: 10.5,
  },
  {
    id: 'hsinchucity',
    transitScoring: 'bus-primary',
    name: '新竹市',
    countyCode: '10018',
    releaseId: 'hsinchucity-20261206',
    bbox: [120.86, 24.7, 121.05, 24.87],
    center: [120.97, 24.8],
    defaultZoom: 12,
  },
  {
    id: 'hsinchucounty',
    transitScoring: 'bus-primary',
    name: '新竹縣',
    countyCode: '10004',
    releaseId: 'hsinchucounty-20261206',
    bbox: [120.91, 24.41, 121.43, 24.96],
    center: [121.08, 24.75],
    defaultZoom: 11,
  },
  {
    id: 'keelung',
    transitScoring: 'bus-primary',
    name: '基隆市',
    countyCode: '10017',
    releaseId: 'keelung-20261206',
    bbox: [121.6, 25.03, 121.84, 25.2],
    center: [121.74, 25.11],
    defaultZoom: 12.5,
  },
] as const;

export const DEFAULT_CITY_ID = 'taipei';

export function getCityConfig(cityId: string): CityConfig {
  return CITY_CONFIGS.find((c) => c.id === cityId) ?? CITY_CONFIGS[0];
}

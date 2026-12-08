/**
 * 城市設定（multi-city-rollout）：每個城市一份設定，描述識別、範圍、預設視角與 release。
 * 管線腳本與前端共用此設定，避免縣市專屬常數散落在各處寫死。
 */

export type CityConfig = {
  /** 城市識別（URL 參數與切換器使用）。 */
  id: string;
  /** 城市顯示名稱（如「臺北市」）。 */
  name: string;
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
    name: '臺北市',
    countyCode: '63000',
    releaseId: 'taipei-20261206',
    bbox: [121.45, 24.95, 121.67, 25.22],
    center: [121.545, 25.042],
    defaultZoom: 12.5,
  },
  {
    id: 'newtaipei',
    name: '新北市',
    countyCode: '65000',
    releaseId: 'newtaipei-20261206',
    bbox: [121.25, 24.64, 122.04, 25.33],
    center: [121.56, 25.02],
    defaultZoom: 11,
  },
] as const;

export const DEFAULT_CITY_ID = 'taipei';

export function getCityConfig(cityId: string): CityConfig {
  return CITY_CONFIGS.find((c) => c.id === cityId) ?? CITY_CONFIGS[0];
}

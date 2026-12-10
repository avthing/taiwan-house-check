/**
 * 逐棟成交資料入口（Phase 2 步驟 3，自 TaipeiMap.tsx 抽出）：
 * 視窗、地址、統計都經同一個 PricePointsStore 讀取分檔、索引與建物對照。
 *
 * 歸屬保證（任務書第 5 節非同步缺陷的修復）：
 * - 每次切換城市，世代（generation）+1 並清空快取／待處理請求／建物索引；
 * - 分檔寫入快取／建物索引前檢查世代，舊城市的晚到結果一律丟棄；
 * - pending 刪除時只刪仍是自己的那一筆，避免蓋掉新城市同 slug
 *   （dongqu、beiqu 等行政區 slug 跨市重名）的待處理請求；
 * - 索引懶載入寫入前同樣檢查世代。
 *
 * 雙北聯看預留（Barry 2026-12-10 拍板：無縫地圖，視口驅動）：
 * 本 store 目前以「單一城市＋單一 index」為單位；未來多城分檔按視窗
 * 載入時，世代鍵改為 cityId＋releaseId、快取鍵改為 cityId:slug，
 * ensureDistrictLoaded 的簽名不需改（呼叫端傳入的 indexUrl 已帶城市）。
 * multi-city-merge-view 的決策 1–4 細節仍待拍板，本輪不自行決定。
 */
import type { LngLat } from './focusMode';
import type {
  BuildingPointFeature,
  BuildingPointProperties,
  BuildingPointsDistrictGeoJson,
  BuildingPointsIndex,
} from './buildingPointsTypes';

export type PricePointsShardEntry = {
  fc: BuildingPointsDistrictGeoJson;
  bytes: number;
};

export type PricePointsStoreHooks = {
  /** 索引懶載入完成時同步 React state（setPricePointsIndex）。 */
  onIndexLoaded: (idx: BuildingPointsIndex) => void;
};

export class PricePointsStore {
  private cache = new Map<string, PricePointsShardEntry>();
  private pending = new Map<string, Promise<PricePointsShardEntry | null>>();
  private buildingById = new Map<string, BuildingPointProperties>();
  private rawBuildingById = new Map<string, BuildingPointProperties>();
  private buildingCoords = new Map<string, LngLat>();
  private index: BuildingPointsIndex | null = null;
  /** 資料世代：切換城市時 +1，舊世代的晚到結果不得寫入。 */
  private generation = 0;

  constructor(private hooks: PricePointsStoreHooks) {}

  /** 切換城市：世代 +1，清空前一城市的快取／待處理／建物索引。 */
  resetForCity(): void {
    this.generation += 1;
    this.cache.clear();
    this.pending.clear();
    this.buildingById.clear();
    this.rawBuildingById.clear();
    this.buildingCoords.clear();
    this.index = null;
  }

  setIndex(idx: BuildingPointsIndex | null): void {
    this.index = idx;
  }

  getIndex(): BuildingPointsIndex | null {
    return this.index;
  }

  /**
   * 依行政區名稱或英文代碼懶載入該區逐棟成交 GeoJSON（附去重與快取）。
   * indexUrl 為目前城市的 index.json 位址；索引尚未載入時先懶載入。
   */
  async ensureDistrictLoaded(
    districtOrSlug: string,
    indexUrl: string | null,
  ): Promise<PricePointsShardEntry | null> {
    const gen = this.generation;
    let idx = this.index;
    if (!idx && indexUrl) {
      try {
        const res = await fetch(indexUrl);
        if (res.ok) {
          idx = (await res.json()) as BuildingPointsIndex;
          if (gen !== this.generation) return null;
          this.index = idx;
          this.hooks.onIndexLoaded(idx);
        }
      } catch {
        return null;
      }
    }
    if (!idx) return null;

    const meta = idx.districts.find((d) => d.slug === districtOrSlug || d.district === districtOrSlug);
    if (!meta) return null;

    const cached = this.cache.get(meta.slug);
    if (cached) return cached;

    const existingPromise = this.pending.get(meta.slug);
    if (existingPromise) return existingPromise;

    const pending = fetch(meta.dataUrl)
      .then(async (res) => {
        if (!res.ok) return null;
        const text = await res.text();
        const bytes = new TextEncoder().encode(text).byteLength;
        const fc = JSON.parse(text) as BuildingPointsDistrictGeoJson;
        if (gen !== this.generation) return null;
        const entry = { fc, bytes };
        this.cache.set(meta.slug, entry);
        for (const f of fc.features) {
          this.rawBuildingById.set(f.properties.id, f.properties);
          this.buildingById.set(f.properties.id, f.properties);
          this.buildingCoords.set(f.properties.id, f.geometry.coordinates);
        }
        return entry;
      })
      .catch(() => null)
      .finally(() => {
        if (this.pending.get(meta.slug) === pending) this.pending.delete(meta.slug);
      });

    this.pending.set(meta.slug, pending);
    return pending;
  }

  /** 載入索引內全部行政區分檔（供篩選與區均價重算使用）。 */
  async ensureAllLoaded(indexUrl: string | null): Promise<void> {
    const idx = this.index;
    if (!idx) return;
    if (this.cache.size >= idx.districts.length) return;
    await Promise.all(idx.districts.map((d) => this.ensureDistrictLoaded(d.slug, indexUrl)));
  }

  /** 已載入分檔的全部建物（供篩選統計與區均價重算）。 */
  allFeatures(): BuildingPointFeature[] {
    const list: BuildingPointFeature[] = [];
    for (const entry of this.cache.values()) {
      for (const f of entry.fc.features) list.push(f);
    }
    return list;
  }

  cacheTotals(): { loadedShards: number; loadedBytes: number } {
    let loadedBytes = 0;
    for (const entry of this.cache.values()) loadedBytes += entry.bytes;
    return { loadedShards: this.cache.size, loadedBytes };
  }

  getBuilding(id: string): BuildingPointProperties | undefined {
    return this.buildingById.get(id);
  }

  getRawBuilding(id: string): BuildingPointProperties | undefined {
    return this.rawBuildingById.get(id);
  }

  setBuilding(id: string, props: BuildingPointProperties): void {
    this.buildingById.set(id, props);
  }

  getBuildingCoords(id: string): LngLat | undefined {
    return this.buildingCoords.get(id);
  }
}

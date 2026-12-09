/**
 * 圖層載入狀態追蹤（供 LayerPanel 列內 spinner／失敗提示與地圖全域載入指示使用）。
 *
 * 狀態判斷依據是 MapLibre 的實際載入事件，不是計時器：
 * - 疊圖 source 一律命名為 `src-<layerId>`（見 TaipeiMap 的 overlay 同步邏輯），
 *   因此可由 sourcedata 事件的 sourceId 反推圖層。
 * - `sourcedata` 事件的 `isSourceLoaded` 欄位為 true 時，代表該 source 的資料
 *   （GeoJSON 或目前視窗所需的 raster 圖磚）已全部載入完成。
 * - 載入失敗以 map `error` 事件（帶 sourceId 者）或 sourcedata 事件中
 *   tile.state === 'errored' 判斷。
 */

export type LayerLoadStatus = 'loading' | 'error';

/** 只記錄非 idle 的圖層；沒有記錄＝未在載入且無錯誤。 */
export type LayerLoadStateMap = Readonly<Record<string, LayerLoadStatus>>;

/** 疊圖 source 的命名規則（TaipeiMap overlay 同步邏輯）。 */
export function sourceIdForLayerId(layerId: string): string {
  return `src-${layerId}`;
}

/**
 * 由 sourceId 反推圖層 ID；只接受 `src-<layerId>` 形式且 layerId 在已知清單內，
 * 避免把 `src-price-points-cluster` 這類複合 source 誤判成圖層。
 */
export function layerIdForSourceId(sourceId: string, knownLayerIds: ReadonlySet<string>): string | null {
  if (!sourceId.startsWith('src-')) return null;
  const candidate = sourceId.slice('src-'.length);
  return knownLayerIds.has(candidate) ? candidate : null;
}

/** sourcedata 事件中我們關心的最小欄位形狀（與 MapLibre MapSourceDataEvent 相容）。 */
export type SourceDataSignal = {
  sourceId?: string;
  isSourceLoaded?: boolean;
  tile?: { state?: string };
};

/** map error 事件中我們關心的最小欄位形狀。 */
export type MapErrorSignal = {
  sourceId?: string;
};

/**
 * 純函數狀態機：輸入目前狀態表與一個訊號，輸出新狀態表（無變化時回傳原物件，
 * 方便 React 以 Object.is 判斷略過 re-render）。
 *
 * 規則：
 * - markLoading：圖層開始（重新）載入；會清掉舊的 error。
 * - sourcedata 且 isSourceLoaded === true：該圖層載入完成，清掉 loading／error。
 * - sourcedata 且 tile.state === 'errored'：該圖層標記 error（指示停止轉圈）。
 * - mapError（帶已知 sourceId）：該圖層標記 error。
 * - clear：圖層被關閉或資料已同步確認載入時，清掉任何狀態。
 */
export function reduceLayerLoadSignal(
  state: LayerLoadStateMap,
  signal:
    | { type: 'markLoading'; layerId: string }
    | { type: 'sourcedata'; event: SourceDataSignal; knownLayerIds: ReadonlySet<string> }
    | { type: 'mapError'; event: MapErrorSignal; knownLayerIds: ReadonlySet<string> }
    | { type: 'clear'; layerId: string },
): LayerLoadStateMap {
  switch (signal.type) {
    case 'markLoading': {
      if (state[signal.layerId] === 'loading') return state;
      return { ...state, [signal.layerId]: 'loading' };
    }
    case 'clear': {
      if (!(signal.layerId in state)) return state;
      const next = { ...state };
      delete next[signal.layerId];
      return next;
    }
    case 'sourcedata': {
      const { event } = signal;
      if (!event.sourceId) return state;
      const layerId = layerIdForSourceId(event.sourceId, signal.knownLayerIds);
      if (!layerId) return state;
      if (event.tile?.state === 'errored') {
        if (state[layerId] === 'error') return state;
        return { ...state, [layerId]: 'error' };
      }
      if (event.isSourceLoaded === true) {
        if (!(layerId in state)) return state;
        const next = { ...state };
        delete next[layerId];
        return next;
      }
      return state;
    }
    case 'mapError': {
      const { event } = signal;
      if (!event.sourceId) return state;
      const layerId = layerIdForSourceId(event.sourceId, signal.knownLayerIds);
      if (!layerId) return state;
      // 只把正在載入（或曾出錯）的圖層標成失敗；已載入完成的圖層偶發單一圖磚
      // 錯誤不應讓面板跳出失敗提示蓋掉正常使用。
      if (!(layerId in state)) return state;
      if (state[layerId] === 'error') return state;
      return { ...state, [layerId]: 'error' };
    }
  }
}

/** 目前仍在載入中的圖層 ID 清單（穩定排序，供全域指示顯示）。 */
export function loadingLayerIds(state: LayerLoadStateMap): string[] {
  return Object.keys(state).filter((id) => state[id] === 'loading').sort();
}

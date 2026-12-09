import { describe, expect, it } from 'vitest';
import {
  layerIdForSourceId,
  loadingLayerIds,
  reduceLayerLoadSignal,
  sourceIdForLayerId,
} from '../src/layerLoading';
import type { LayerLoadStateMap } from '../src/layerLoading';

const known = new Set(['soil-liquefaction', 'flood-potential', 'poi-medical', 'district-boundary']);

describe('圖層載入狀態追蹤（layerLoading）', () => {
  it('sourceId 與 layerId 互轉，且不把複合 source 誤判成圖層', () => {
    expect(sourceIdForLayerId('soil-liquefaction')).toBe('src-soil-liquefaction');
    expect(layerIdForSourceId('src-soil-liquefaction', known)).toBe('soil-liquefaction');
    expect(layerIdForSourceId('src-price-points-cluster', known)).toBeNull();
    expect(layerIdForSourceId('basemap', known)).toBeNull();
    expect(layerIdForSourceId('src-unknown-layer', known)).toBeNull();
  });

  it('markLoading 後，sourcedata isSourceLoaded=false 保持載入中、=true 才清除', () => {
    let state: LayerLoadStateMap = {};
    state = reduceLayerLoadSignal(state, { type: 'markLoading', layerId: 'soil-liquefaction' });
    expect(state).toEqual({ 'soil-liquefaction': 'loading' });

    const stillLoading = reduceLayerLoadSignal(state, {
      type: 'sourcedata',
      event: { sourceId: 'src-soil-liquefaction', isSourceLoaded: false },
      knownLayerIds: known,
    });
    expect(stillLoading).toEqual({ 'soil-liquefaction': 'loading' });

    const done = reduceLayerLoadSignal(state, {
      type: 'sourcedata',
      event: { sourceId: 'src-soil-liquefaction', isSourceLoaded: true },
      knownLayerIds: known,
    });
    expect(done).toEqual({});
  });

  it('重複 markLoading 回傳同一物件（避免無謂 re-render）', () => {
    const state: LayerLoadStateMap = { 'flood-potential': 'loading' };
    const next = reduceLayerLoadSignal(state, { type: 'markLoading', layerId: 'flood-potential' });
    expect(next).toBe(state);
  });

  it('tile errored 把載入中的圖層標為 error，指示停下', () => {
    const state: LayerLoadStateMap = { 'soil-liquefaction': 'loading' };
    const next = reduceLayerLoadSignal(state, {
      type: 'sourcedata',
      event: { sourceId: 'src-soil-liquefaction', isSourceLoaded: false, tile: { state: 'errored' } },
      knownLayerIds: known,
    });
    expect(next).toEqual({ 'soil-liquefaction': 'error' });
  });

  it('帶 sourceId 的 map error 只影響正在追蹤的圖層', () => {
    const state: LayerLoadStateMap = { 'poi-medical': 'loading' };
    const hit = reduceLayerLoadSignal(state, {
      type: 'mapError',
      event: { sourceId: 'src-poi-medical' },
      knownLayerIds: known,
    });
    expect(hit).toEqual({ 'poi-medical': 'error' });

    const miss = reduceLayerLoadSignal(state, {
      type: 'mapError',
      event: { sourceId: 'src-flood-potential' },
      knownLayerIds: known,
    });
    expect(miss).toBe(state);

    const noSource = reduceLayerLoadSignal(state, {
      type: 'mapError',
      event: {},
      knownLayerIds: known,
    });
    expect(noSource).toBe(state);
  });

  it('error 後重新 markLoading 回到 loading；clear 清掉狀態（關閉圖層）', () => {
    const errored: LayerLoadStateMap = { 'flood-potential': 'error' };
    const retrying = reduceLayerLoadSignal(errored, { type: 'markLoading', layerId: 'flood-potential' });
    expect(retrying).toEqual({ 'flood-potential': 'loading' });
    const cleared = reduceLayerLoadSignal(retrying, { type: 'clear', layerId: 'flood-potential' });
    expect(cleared).toEqual({});
  });

  it('loadingLayerIds 只列 loading 中的圖層且排序穩定', () => {
    const state: LayerLoadStateMap = {
      'poi-medical': 'loading',
      'flood-potential': 'error',
      'district-boundary': 'loading',
    };
    expect(loadingLayerIds(state)).toEqual(['district-boundary', 'poi-medical']);
  });
});

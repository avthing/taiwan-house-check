import { useEffect, useState } from 'react';
import type { LayerEntry } from './layerTypes';

/**
 * 上游 WMS 失效時的降級判斷。
 *
 * 地調所 WMS 失效時會回 200 加全透明圖，MapLibre 不會報錯，所以由 Worker 的
 * /api/wms/gsmma/health 以哨兵圖磚判斷（見 worker/wms-health.ts）。
 * 只有「有自有向量資料（scoringDataUrl）」的 WMS 圖層才能降級；其餘維持原行為。
 */

export const WMS_HEALTH_URL = '/api/wms/gsmma/health';

/** 與 Worker 端 5 分鐘快取對齊：失效時每 5 分鐘重查一次，恢復後自動接回 WMS。 */
export const WMS_HEALTH_POLL_MS = 5 * 60 * 1000;

type HealthPayload = { layers?: Record<string, { ok?: unknown }> };

/** 可降級的圖層：WMS 且有自有向量檔。 */
export function fallbackCapableLayerIds(layers: readonly LayerEntry[]): string[] {
  return layers
    .filter((layer) => layer.serviceType === 'wms'
      && layer.status === 'available'
      && typeof layer.scoringDataUrl === 'string')
    .map((layer) => layer.id);
}

/** 解析健康檢查回應：回傳明確標為失效（ok === false）的圖層 ID；格式異常一律視為未知（不降級）。 */
export function parseDownLayerIds(payload: unknown, candidates: readonly string[]): Set<string> {
  const down = new Set<string>();
  const layers = (payload as HealthPayload | null)?.layers;
  if (!layers || typeof layers !== 'object') return down;
  for (const id of candidates) {
    if (layers[id]?.ok === false) down.add(id);
  }
  return down;
}

const EMPTY: ReadonlySet<string> = new Set();

/**
 * 回傳目前判定上游失效的圖層 ID 集合。
 * 只在至少一個可降級圖層被啟用時查詢與輪詢；健康檢查本身失敗（網路、5xx）視為未知，
 * 保持目前狀態不切換，避免健康端點故障造成誤降級。
 */
export function useWmsFallbackLayerIds(
  layers: readonly LayerEntry[],
  enabledLayerIds: ReadonlySet<string>,
): ReadonlySet<string> {
  const [down, setDown] = useState<ReadonlySet<string>>(EMPTY);
  const candidates = fallbackCapableLayerIds(layers);
  const active = candidates.some((id) => enabledLayerIds.has(id));
  const candidateKey = candidates.join(',');

  useEffect(() => {
    if (!active) return undefined;
    let cancelled = false;
    const ids = candidateKey ? candidateKey.split(',') : [];

    const check = async () => {
      try {
        const res = await fetch(WMS_HEALTH_URL, { cache: 'no-store' });
        if (!res.ok) return;
        const next = parseDownLayerIds(await res.json(), ids);
        if (cancelled) return;
        setDown((prev) => (
          prev.size === next.size && [...next].every((id) => prev.has(id)) ? prev : next
        ));
      } catch {
        // 健康檢查失敗＝未知，維持現狀
      }
    };

    void check();
    const timer = setInterval(() => { void check(); }, WMS_HEALTH_POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [active, candidateKey]);

  return down;
}

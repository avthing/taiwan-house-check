import { useEffect, useRef, useState } from 'react';
import { AGE_TIER_LIST, BUILDING_CATEGORY_LIST } from './buildingPointsTypes';
import type { PriceDisplayMode } from './buildingPointsTypes';
import {
  PANEL_CATEGORIES,
  getLayerDisplayName,
  getLayerLegend,
  isLayerInteractive,
  resolvePanelGroup,
  statusLabel,
} from './layerTypes';
import type { LayerEntry, PanelCategoryId } from './layerTypes';
import type { LayerLoadStatus } from './layerLoading';
import { LIVABILITY_LOW_SCORE_EXPLANATIONS, LIVABILITY_SCORING_RULES } from './livabilityScore';
import { getPoiIconDataUrl } from './poiIconSprites';

export type DistrictPriceSummary = {
  period: string;
  priorPeriod?: string | null;
  totalSamples: number;
  priorTotalSamples?: number;
  minReliableSamples?: number;
  isSynthetic?: boolean;
};

export type LayerPanelProps = {
  drawerOpen: boolean;
  activeCategory?: PanelCategoryId;
  onDrawerOpenChange: (open: boolean) => void;
  onActiveCategoryChange?: (category: PanelCategoryId) => void;
  layers: readonly LayerEntry[];
  loading: boolean;
  manifestError: boolean;
  enabledLayerIds: ReadonlySet<string>;
  showPriceFill: boolean;
  priceDisplayMode?: PriceDisplayMode;
  opacities: Readonly<Record<string, number>>;
  selectedScenarios: Readonly<Record<string, string>>;
  priceSummary?: DistrictPriceSummary | null;
  disableEscapeClose?: boolean;
  /** 可選的「逐棟成交」內嵌篩選器插槽（供 4d 金額與房屋類型篩選置於逐棟成交區塊內）。 */
  pricePointsFilterSlot?: React.ReactNode;
  /** 可選的「嫌惡設施」子類別顯示篩選插槽（純顯示，不影響評分）。 */
  nimbyFilterSlot?: React.ReactNode;
  /** 各圖層即時載入狀態（loading＝列內 spinner、error＝失敗提示＋重試）；未傳入時不顯示。 */
  layerLoadStates?: Readonly<Record<string, LayerLoadStatus>>;
  onRetryLayer?: (layerId: string) => void;
  onToggleLayer: (layerId: string) => void;
  onTogglePriceFill: () => void;
  onPriceDisplayModeChange?: (mode: PriceDisplayMode) => void;
  onJumpToFaultSensitiveDemo?: () => void;
  onOpacityChange: (layerId: string, opacity: number) => void;
  onScenarioChange: (layerId: string, scenarioId: string) => void;
};

function CategoryIcon({ id }: { id: PanelCategoryId }) {
  switch (id) {
    case 'district':
      return (
        <svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8">
          <path d="M3 7l6-3 6 3 6-3v13l-6 3-6-3-6 3V7z" strokeLinejoin="round" />
          <path d="M9 4v13M15 7v13" />
        </svg>
      );
    case 'hazard':
      return (
        <svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8">
          <path d="M12 3l9 16H3L12 3z" strokeLinejoin="round" />
          <path d="M12 9v4M12 16.5h.01" strokeLinecap="round" />
        </svg>
      );
    case 'transit':
      return (
        <svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8">
          <rect x="5" y="4" width="14" height="13" rx="2.5" />
          <path d="M5 11h14M8.5 14.5h.01M15.5 14.5h.01M8 17l-2 3M16 17l2 3" strokeLinecap="round" />
        </svg>
      );
    case 'living':
      return (
        <svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8">
          <path d="M4 10.5L12 4l8 6.5V20H4v-9.5z" strokeLinejoin="round" />
          <path d="M12 9v6M9 12h6" strokeLinecap="round" />
        </svg>
      );
    case 'nimby':
      return (
        <svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8">
          <circle cx="12" cy="12" r="8.5" />
          <path d="M6.5 6.5l11 11" strokeLinecap="round" />
        </svg>
      );
  }
}

export function LayerPanel({
  drawerOpen,
  activeCategory: controlledCategory,
  onDrawerOpenChange,
  onActiveCategoryChange,
  layers,
  loading,
  manifestError,
  enabledLayerIds,
  showPriceFill,
  priceDisplayMode = 'unit',
  opacities,
  selectedScenarios,
  priceSummary,
  disableEscapeClose = false,
  pricePointsFilterSlot,
  nimbyFilterSlot,
  layerLoadStates,
  onRetryLayer,
  onToggleLayer,
  onTogglePriceFill,
  onPriceDisplayModeChange,
  onJumpToFaultSensitiveDemo,
  onOpacityChange,
  onScenarioChange,
}: LayerPanelProps) {
  const [internalCategory, setInternalCategory] = useState<PanelCategoryId>('district');
  const activeCategory = controlledCategory ?? internalCategory;
  const [expandedInfoIds, setExpandedInfoIds] = useState<Record<string, boolean>>({});
  const drawerRef = useRef<HTMLElement>(null);

  // 收合時透過 inert 屬性禁止抽屜內任何元素被 Tab 聚焦
  useEffect(() => {
    const el = drawerRef.current;
    if (!el) return;
    if (drawerOpen) {
      el.removeAttribute('inert');
    } else {
      el.setAttribute('inert', '');
    }
  }, [drawerOpen]);

  // 按下 Escape 關閉抽屜（若成交明細面板開啟時，先由明細面板攔截 Esc）
  useEffect(() => {
    if (!drawerOpen || disableEscapeClose) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        onDrawerOpenChange(false);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [drawerOpen, disableEscapeClose, onDrawerOpenChange]);

  const layersByCategory = new Map<PanelCategoryId, LayerEntry[]>();
  for (const cat of PANEL_CATEGORIES) layersByCategory.set(cat.id, []);
  for (const layer of layers) {
    const cat = resolvePanelGroup(layer);
    if (cat) layersByCategory.get(cat)?.push(layer);
  }

  function handleCategoryButtonClick(catId: PanelCategoryId) {
    if (drawerOpen && activeCategory === catId) {
      onDrawerOpenChange(false);
      return;
    }
    if (controlledCategory === undefined) {
      setInternalCategory(catId);
    }
    onActiveCategoryChange?.(catId);
    if (!drawerOpen) {
      onDrawerOpenChange(true);
    }
  }

  function toggleInfo(layerId: string) {
    setExpandedInfoIds((prev) => ({ ...prev, [layerId]: !prev[layerId] }));
  }

  const activeCategoryDef = PANEL_CATEGORIES.find((c) => c.id === activeCategory) ?? PANEL_CATEGORIES[0];
  const activeItems = layersByCategory.get(activeCategoryDef.id) ?? [];
  const activeCategoryEnabledCount = activeItems.filter((l) => enabledLayerIds.has(l.id)).length;
  const totalEnabledCount = enabledLayerIds.size;
  const focusTabIndex = drawerOpen ? undefined : -1;

  return (
    <>
      <nav className="side-rail" aria-label="地圖圖層分類列">
        {PANEL_CATEGORIES.map((cat) => {
          const catLayers = layersByCategory.get(cat.id) ?? [];
          const enabledInCat = catLayers.filter((l) => enabledLayerIds.has(l.id)).length;
          const isCurrent = drawerOpen && activeCategory === cat.id;
          return (
            <button
              key={cat.id}
              type="button"
              className={`rail-btn${isCurrent ? ' is-active' : ''}`}
              data-category={cat.id}
              aria-expanded={isCurrent}
              aria-controls="layer-drawer"
              aria-label={`${cat.label}（已啟用 ${enabledInCat} 層）`}
              onClick={() => handleCategoryButtonClick(cat.id)}
            >
              <CategoryIcon id={cat.id} />
              <span className="rail-btn-label">{cat.label}</span>
              {enabledInCat > 0 && (
                <span className="rail-badge" aria-hidden="true">{enabledInCat}</span>
              )}
            </button>
          );
        })}
      </nav>

      <aside
        ref={drawerRef}
        id="layer-drawer"
        className={`layer-drawer${drawerOpen ? ' is-open' : ' is-closed'}`}
        aria-label={`${activeCategoryDef.drawerTitle}圖層抽屜`}
        aria-hidden={!drawerOpen}
      >
        <div className="layer-drawer-header">
          <div>
            <h2 className="layer-panel-title">{activeCategoryDef.drawerTitle}</h2>
            <p className="layer-panel-subtitle">
              本類已啟用 {activeCategoryEnabledCount} 層 · 全地圖共 {totalEnabledCount} 層
            </p>
          </div>
          <button
            type="button"
            className="drawer-close-btn"
            aria-label="關閉圖層抽屜"
            tabIndex={focusTabIndex}
            onClick={() => onDrawerOpenChange(false)}
          >
            關閉
          </button>
        </div>

        <div className="layer-panel-body">
          {loading && <p className="panel-state">正在載入圖層清單…</p>}
          {!loading && manifestError && (
            <p className="panel-state is-error" role="alert">目前無法讀取圖層清單，請稍後再試（本機開發請確認 Worker 服務已啟動並已建置圖資）。</p>
          )}

          {!loading && !manifestError && activeItems.length === 0 && (
            <div className="empty-category-box" role="note">
              <p className="empty-category-title">「{activeCategoryDef.drawerTitle}」目前尚無可用圖層</p>
              <p className="empty-category-desc">本分類資料正在盤點或尚未載入，預計加入以下項目：</p>
              <ul className="empty-category-planned">
                {activeCategoryDef.plannedItems.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          )}

          {!loading && !manifestError && activeItems.length > 0 && (
            <section className="layer-group" aria-label={activeCategoryDef.drawerTitle}>
              <ul className="layer-list">
                {activeItems.map((layer) => {
                  const interactive = isLayerInteractive(layer);
                  const checked = enabledLayerIds.has(layer.id);
                  const loadStatus = checked ? layerLoadStates?.[layer.id] : undefined;
                  const infoOpen = Boolean(expandedInfoIds[layer.id]);
                  const legend = getLayerLegend(layer.id);
                  const opacity = opacities[layer.id] ?? 0.7;
                  const currentScenario = selectedScenarios[layer.id] ?? layer.scenarios?.[0]?.id ?? '';

                  return (
                    <li key={layer.id} className={`layer-item${interactive ? '' : ' is-disabled'}`}>
                      <div className="layer-item-row">
                        <label className="layer-checkbox-label">
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={!interactive}
                            tabIndex={focusTabIndex}
                            onChange={() => onToggleLayer(layer.id)}
                          />
                          <span className="layer-name">{getLayerDisplayName(layer)}</span>
                          {loadStatus === 'loading' && (
                            <span className="layer-load-status" role="status">
                              <span className="layer-spinner" aria-hidden="true" />
                              載入中…
                            </span>
                          )}
                        </label>
                        <button
                          type="button"
                          className="layer-info-btn"
                          aria-expanded={infoOpen}
                          aria-label={`${getLayerDisplayName(layer)}說明`}
                          tabIndex={focusTabIndex}
                          onClick={() => toggleInfo(layer.id)}
                        >
                          說明
                        </button>
                      </div>

                      {loadStatus === 'error' && (
                        <p className="layer-load-error" role="alert">
                          <span>圖層載入失敗，請檢查網路後重試。</span>
                          <button
                            type="button"
                            className="layer-retry-btn"
                            tabIndex={focusTabIndex}
                            onClick={() => onRetryLayer?.(layer.id)}
                          >
                            重試
                          </button>
                        </p>
                      )}

                      {!interactive && (
                        <p className="layer-unavailable-note">
                          <span className="status-badge is-unavailable">{statusLabel(layer.status)}</span>
                          {layer.reason?.message ?? '目前無法使用此圖層。'}
                        </p>
                      )}

                      {interactive && layer.id === 'fault-sensitive-zone' ? (
                        <div className="layer-prominent-notice" role="note" aria-label="活動斷層地質敏感區臺北市說明">
                          <p className="layer-prominent-notice-text">
                            臺北市與新北市目前沒有公告的活動斷層地質敏感區（山腳斷層尚未公告），所以這裡看不到圖面；其他縣市有資料。
                          </p>
                          <button
                            type="button"
                            className="layer-jump-btn"
                            tabIndex={focusTabIndex}
                            onClick={() => onJumpToFaultSensitiveDemo?.()}
                          >
                            看有資料的地方
                          </button>
                        </div>
                      ) : interactive && layer.status === 'degraded' && layer.reason && (
                        <p className="layer-degraded-note">
                          <span className="status-badge is-degraded">{statusLabel(layer.status)}</span>
                          {layer.reason.message}
                        </p>
                      )}

                      {interactive && layer.id === 'district-price' && checked && (
                        <div className="layer-sub-toggle">
                          <label className="layer-checkbox-label is-sub">
                            <input
                              type="checkbox"
                              checked={showPriceFill}
                              tabIndex={focusTabIndex}
                              onChange={onTogglePriceFill}
                            />
                            <span>區塊著色（淡色輔助）</span>
                          </label>
                        </div>
                      )}

                      {interactive && layer.id === 'poi-nimby-facilities' && checked && nimbyFilterSlot}

                      {interactive && layer.id === 'price-points' && checked && (
                        <>
                          <div className="layer-mode-control" role="radiogroup" aria-label="逐棟標記顯示模式">
                            <span className="layer-mode-label">顯示：</span>
                            <div className="layer-mode-group">
                              <button
                                type="button"
                                role="radio"
                                aria-checked={priceDisplayMode === 'unit'}
                                className={`layer-mode-btn${priceDisplayMode === 'unit' ? ' is-active' : ''}`}
                                tabIndex={focusTabIndex}
                                onClick={() => onPriceDisplayModeChange?.('unit')}
                              >
                                單價
                              </button>
                              <button
                                type="button"
                                role="radio"
                                aria-checked={priceDisplayMode === 'total'}
                                className={`layer-mode-btn${priceDisplayMode === 'total' ? ' is-active' : ''}`}
                                tabIndex={focusTabIndex}
                                onClick={() => onPriceDisplayModeChange?.('total')}
                              >
                                總價
                              </button>
                            </div>
                          </div>
                          {pricePointsFilterSlot}
                        </>
                      )}

                      {interactive && layer.scenarios && layer.scenarios.length > 0 && (
                        <div className="layer-scenario-control">
                          <label htmlFor={`scenario-${layer.id}`}>降雨情境</label>
                          <select
                            id={`scenario-${layer.id}`}
                            value={currentScenario}
                            tabIndex={focusTabIndex}
                            onChange={(e) => onScenarioChange(layer.id, e.target.value)}
                          >
                            {layer.scenarios.map((scenario) => (
                              <option key={scenario.id} value={scenario.id}>
                                {scenario.label}（{scenario.unit}）
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      {checked && interactive && layer.id !== 'district-boundary' && layer.id !== 'price-points' && layer.id !== 'district-score' && (layer.id !== 'district-price' || showPriceFill) && (
                        <div className="layer-opacity-control">
                          <label htmlFor={`opacity-${layer.id}`}>
                            透明度 {Math.round(opacity * 100)}%
                          </label>
                          <input
                            id={`opacity-${layer.id}`}
                            type="range"
                            min={10}
                            max={100}
                            step={5}
                            value={Math.round(opacity * 100)}
                            tabIndex={focusTabIndex}
                            onChange={(e) => onOpacityChange(layer.id, Number(e.target.value) / 100)}
                          />
                        </div>
                      )}

                      {legend && (checked || infoOpen) && (
                        <div className="layer-legend" aria-label={`${getLayerDisplayName(layer)}圖例`}>
                          {legend.unit && <div className="legend-unit">{legend.unit}</div>}
                          {layer.id === 'district-price' && priceSummary && (
                            <div className="legend-meta">
                              期間：{priceSummary.period} · 樣本數：{priceSummary.totalSamples.toLocaleString('zh-TW')} 筆
                              {priceSummary.isSynthetic ? '（合成測試樣本）' : ''}
                            </div>
                          )}
                          <div className="legend-items">
                            {legend.items.map((swatch) => {
                              const iconUrl = swatch.iconKey ? getPoiIconDataUrl(swatch.iconKey) : null;
                              return (
                                <span key={swatch.label} className="legend-item">
                                  {iconUrl ? (
                                    <img className="legend-poi-icon" src={iconUrl} alt="" width={18} height={18} aria-hidden="true" />
                                  ) : (
                                    <span
                                      className={`legend-swatch${swatch.dashed ? ' is-dashed' : swatch.line ? ' is-line' : ''}`}
                                      style={{
                                        backgroundColor: swatch.dashed || swatch.line ? 'transparent' : swatch.color,
                                        borderColor: swatch.dashed || swatch.line ? swatch.color : (swatch.border ?? swatch.color),
                                      }}
                                      aria-hidden="true"
                                    />
                                  )}
                                  <span>{swatch.label}</span>
                                </span>
                              );
                            })}
                          </div>
                          {layer.id === 'price-points' && (
                            <>
                              <div className="legend-subblock" aria-label="縮放層級顯示說明">
                                <div className="legend-unit">縮放層級</div>
                                <div className="legend-zoom-guide">
                                  <span>zoom &lt; 13：行政區均價卡片</span>
                                  <span>zoom 13–14.5：建物叢集（點擊展開）</span>
                                  <span>zoom 14.5–16：建物型態＋屋齡圖示</span>
                                  <span>zoom ≥ 16：建物圖示＋防重疊價格標籤</span>
                                </div>
                              </div>
                              <div className="legend-subblock" aria-label="建物型態圖例">
                                <div className="legend-unit">建物型態（zoom ≥ 14.5 圖示）</div>
                                <div className="legend-items">
                                  {BUILDING_CATEGORY_LIST.map((cat) => (
                                    <span key={cat.id} className="legend-item">
                                      <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" className="legend-bldg-svg">
                                        <path d={cat.svgPath} fill="currentColor" />
                                      </svg>
                                      <span>{cat.shortLabel}</span>
                                    </span>
                                  ))}
                                </div>
                              </div>
                              <div className="legend-subblock" aria-label="屋齡外框圖例">
                                <div className="legend-unit">屋齡（圖示外框色與線型）</div>
                                <div className="legend-items">
                                  {AGE_TIER_LIST.map((tier) => (
                                    <span key={tier.id} className="legend-item">
                                      <span
                                        className={`legend-age-frame is-age-${tier.id}`}
                                        style={{
                                          borderColor: tier.border,
                                          backgroundColor: tier.bg,
                                          color: tier.text,
                                        }}
                                        aria-hidden="true"
                                      >
                                        {tier.shortTag}
                                      </span>
                                      <span>{tier.label}</span>
                                    </span>
                                  ))}
                                </div>
                              </div>
                            </>
                          )}
                          {layer.id === 'district-score' && (
                            <details className="scoring-guide-details legend-subblock">
                              <summary className="scoring-guide-summary" tabIndex={focusTabIndex}>
                                給分標準說明（為何附近有超商分數仍偏低？）
                              </summary>
                              <div className="scoring-guide-body">
                                <p className="scoring-guide-lead">
                                  總分＝四項加分加權平均 − 災害扣分 − 嫌惡扣分（0–100）；行政區卡片為該區近 4 季成交建物之平均。
                                </p>
                                <ul className="scoring-guide-list">
                                  {LIVABILITY_SCORING_RULES.map((entry) => (
                                    <li key={entry.label}>
                                      <strong>{entry.label}：</strong>{entry.rule}
                                    </li>
                                  ))}
                                </ul>
                                <div className="scoring-guide-faq-title">為何附近明明有超商，分數卻偏低？</div>
                                <ul className="scoring-guide-list">
                                  {LIVABILITY_LOW_SCORE_EXPLANATIONS.map((text) => (
                                    <li key={text}>{text}</li>
                                  ))}
                                </ul>
                              </div>
                            </details>
                          )}
                          {legend.note && <div className="legend-note">{legend.note}</div>}
                        </div>
                      )}

                      {infoOpen && (
                        <div className="layer-info-drawer" role="region" aria-label={`${getLayerDisplayName(layer)}詳細說明`}>
                          <p className="layer-usage-notice"><strong>用途與限制：</strong>{layer.usageNotice}</p>
                          <p className="layer-meta-line"><strong>覆蓋範圍：</strong>{layer.coverage.area}</p>
                          {layer.coverage.includedCategories.length > 0 && (
                            <p className="layer-meta-line">
                              <strong>包含項目：</strong>{layer.coverage.includedCategories.join('、')}
                            </p>
                          )}
                          {layer.coverage.excludedCategories.length > 0 && (
                            <p className="layer-meta-line">
                              <strong>不包含：</strong>{layer.coverage.excludedCategories.join('、')}
                            </p>
                          )}
                          {layer.coverage.notes && (
                            <p className="layer-meta-line"><strong>備註：</strong>{layer.coverage.notes}</p>
                          )}
                          <div className="layer-sources">
                            <strong>資料來源與授權：</strong>
                            {layer.sources.length === 0 ? (
                              <span>尚未提供來源</span>
                            ) : (
                              <ul>
                                {layer.sources.map((src, index) => (
                                  <li key={`${layer.id}-src-${index}`}>
                                    <span>
                                      {src.sourceUrl ? (
                                        <a href={src.sourceUrl} target="_blank" rel="noreferrer" tabIndex={focusTabIndex}>
                                          {src.sourceName ?? src.sourceUrl}
                                        </a>
                                      ) : (
                                        src.sourceName ?? '來源未知'
                                      )}
                                    </span>
                                    {' · '}
                                    <span>
                                      授權：
                                      {src.licenseUrl ? (
                                        <a href={src.licenseUrl} target="_blank" rel="noreferrer" tabIndex={focusTabIndex}>
                                          {src.licenseId ?? '授權條款'}
                                        </a>
                                      ) : (
                                        src.licenseId ?? '未知'
                                      )}
                                    </span>
                                    {' · '}
                                    <span>來源更新日期：{src.sourceUpdatedAt ?? '未知'}</span>
                                    {src.sourceVersion ? `（版本 ${src.sourceVersion}）` : ''}
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </div>
      </aside>
    </>
  );
}

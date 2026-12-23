import { useState } from 'react';
import guideStyles from './ScoringGuide.module.css';
import styles from './LayerPanel.module.css';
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
import { ScoringGuide } from './ScoringGuide';
import { isSchoolLayerId } from './layerDefaults';
import type { DistrictPriceTiers } from './districtPriceTiers';
import type { BuildingPriceTiers } from './buildingPointsTypes';
import { getPoiIconDataUrl } from './poiIconSprites';
import { loadCollapsedLayerGroups, saveCollapsedLayerGroups } from './layerGroupCollapsed';
import {
  NIMBY_SCORED_SUBCATEGORIES,
  NIMBY_SUBCATEGORIES,
  applyNimbyDisplayPreset,
  createDefaultNimbyDisplayFilter,
  toggleNimbySubcategory,
  visibleNimbySubcategories,
} from './nimbyDisplayFilter';
import type { NimbyDisplayFilterState } from './nimbyDisplayFilter';

export type DistrictPriceSummary = {
  period: string;
  priorPeriod?: string | null;
  totalSamples: number;
  priorTotalSamples?: number;
  minReliableSamples?: number;
  isSynthetic?: boolean;
};

export type LayerPanelProps = {
  layers: readonly LayerEntry[];
  /** 目前城市 id（活動斷層地質敏感區臺北／新北未公告註記僅在該兩市顯示）；未傳入時不顯示該註記。 */
  cityId?: string;
  loading: boolean;
  manifestError: boolean;
  onRetryManifest?: () => void;
  enabledLayerIds: ReadonlySet<string>;
  showPriceFill: boolean;
  priceDisplayMode?: PriceDisplayMode;
  opacities: Readonly<Record<string, number>>;
  selectedScenarios: Readonly<Record<string, string>>;
  priceSummary?: DistrictPriceSummary | null;
  /** 行政區均價在地化級距（依該市區均價五分位，與地圖填色同源）；未傳入時圖例顯示載入提示。 */
  districtPriceTiers?: DistrictPriceTiers | null;
  /** 建物單價在地化級距（依該市建物單價 6 等分位，與叢集／標籤同源）；未傳入時圖例顯示載入提示。 */
  buildingPriceTiers?: BuildingPriceTiers | null;
  /** 嫌惡設施子類別顯示篩選狀態（純顯示，不影響評分）；未傳入時以預設值顯示。 */
  nimbyFilter?: NimbyDisplayFilterState;
  /** 嫌惡子類別顯示篩選變更（切換單一子類別或快捷預設時呼叫）。 */
  onNimbyFilterChange?: (next: NimbyDisplayFilterState) => void;
  /** 各圖層即時載入狀態（loading＝列內 spinner、error＝失敗提示＋重試）；未傳入時不顯示。 */
  layerLoadStates?: Readonly<Record<string, LayerLoadStatus>>;
  /** 圖層列下方的狀態提示（例如上游失效改用備援資料）；只在該圖層啟用時顯示。 */
  layerNotices?: Readonly<Record<string, string>>;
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

/** 子類別 → 圖示 key（對照嫌惡圖例，以標籤去括號後對應；加油站取自 poi-fuel 圖例，以 fuel 為代表圖示）。 */
export function getNimbySubcategoryIconKey(subcategory: string): string | undefined {
  if (subcategory === '加油站與加氣站') return 'fuel';
  return (getLayerLegend('poi-nimby-facilities')?.items ?? []).find(
    (item) => item.label.split('（')[0] === subcategory,
  )?.iconKey;
}

/**
 * 全部圖層面板（Phase 4 新版面）：五分類改為上下堆疊的區塊一次呈現，
 * 不再以左側 rail 切換單一分類。工作區收合／inert 由 Workspace 負責，
 * 本元件只管圖層清單本身。
 * 根元素保留 id="layer-drawer"（測試鉤子，見 dev-log）。
 */
export function LayerPanel({
  layers,
  cityId,
  loading,
  manifestError,
  onRetryManifest,
  enabledLayerIds,
  showPriceFill,
  priceDisplayMode = 'unit',
  opacities,
  selectedScenarios,
  priceSummary,
  districtPriceTiers = null,
  buildingPriceTiers = null,
  nimbyFilter = createDefaultNimbyDisplayFilter(),
  onNimbyFilterChange,
  layerLoadStates,
  layerNotices,
  onRetryLayer,
  onToggleLayer,
  onTogglePriceFill,
  onPriceDisplayModeChange,
  onJumpToFaultSensitiveDemo,
  onOpacityChange,
  onScenarioChange,
}: LayerPanelProps) {
  const [expandedInfoIds, setExpandedInfoIds] = useState<Record<string, boolean>>({});
  /** 圖層群組收合狀態（2026-12-10：預設全部摺疊，記 localStorage，不進 URL）。 */
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>(() =>
    loadCollapsedLayerGroups(PANEL_CATEGORIES.map((c) => c.id)),
  );

  function toggleGroupCollapse(catId: PanelCategoryId) {
    setCollapsedGroups((prev) => {
      const next = { ...prev, [catId]: !prev[catId] };
      saveCollapsedLayerGroups(next);
      return next;
    });
  }

  /** 嫌惡子類別顯示狀態（純顯示，不影響評分；圖層開關由是否可見連動，見 TaipeiMap）。 */
  const nimbyHidden = new Set(nimbyFilter.hidden);
  const nimbyVisible = visibleNimbySubcategories(nimbyFilter);
  /** 子類別圖示（對照 layerTypes 的嫌惡圖例；加油站取自 poi-fuel 圖例）。 */
  const nimbyIconBySubcategory = new Map<string, string>();
  for (const subcategory of NIMBY_SUBCATEGORIES) {
    const iconKey = getNimbySubcategoryIconKey(subcategory);
    if (iconKey) nimbyIconBySubcategory.set(subcategory, iconKey);
  }

  function handleNimbySubcategoryToggle(subcategory: string) {
    onNimbyFilterChange?.(toggleNimbySubcategory(nimbyFilter, subcategory));
  }

  function handleNimbyPreset(preset: 'all' | 'scored' | 'none') {
    onNimbyFilterChange?.(applyNimbyDisplayPreset(preset));
  }

  const layersByCategory = new Map<PanelCategoryId, LayerEntry[]>();
  for (const cat of PANEL_CATEGORIES) layersByCategory.set(cat.id, []);
  for (const layer of layers) {
    const cat = resolvePanelGroup(layer);
    if (cat) layersByCategory.get(cat)?.push(layer);
  }

  function toggleInfo(layerId: string) {
    setExpandedInfoIds((prev) => ({ ...prev, [layerId]: !prev[layerId] }));
  }

  /**
   * 嫌惡設施子區段（2026-12-10 Barry 拍板）：12 個子類別拆成圖層清單裡各自
   * 獨立的勾選列（與捷運出口、YouBike 同級），不再有總開關；預設只勾計分項目，
   * 快捷 全部／只看計分項目／清空保留。純顯示篩選，不影響評分。
   * 圖層本身的開關由是否可見連動（見 TaipeiMap 的同步 effect）：至少一個
   * 子類別可見時圖層開啟，全不選時圖層關閉。
   * 加油站（poi-fuel）自 2026-12-10 併入第 12 列：此前為獨立圖層，渲染在
   * 篩選按鈕上方、與其他 11 類分開；現與其他子類別同列，僅呈現不計分。
   * 其餘 11 列同理：列是否出現只看子類別清單，不看該類在該市有無點位。
   */
  function renderNimbySubsection(layer: LayerEntry) {
    const opacity = opacities[layer.id] ?? 0.7;
    const infoOpen = Boolean(expandedInfoIds[layer.id]);
    const layerEnabled = enabledLayerIds.has(layer.id);
    return (
      <>
        <li className={styles.layerItem}>
          <div className={styles.nimbyFilterPresets} role="group" aria-label="嫌惡設施顯示篩選快捷">
            <button
              type="button"
              className={styles.nimbyFilterPresetBtn}
              onClick={() => handleNimbyPreset('all')}
            >
              全部
            </button>
            <button
              type="button"
              className={styles.nimbyFilterPresetBtn}
              onClick={() => handleNimbyPreset('scored')}
            >
              只看計分項目
            </button>
            <button
              type="button"
              className={styles.nimbyFilterPresetBtn}
              onClick={() => handleNimbyPreset('none')}
            >
              清空
            </button>
            <button
              type="button"
              className={styles.layerInfoBtn}
              aria-expanded={infoOpen}
              aria-label="嫌惡設施說明"
              onClick={() => toggleInfo(layer.id)}
            >
              說明
            </button>
          </div>
          <p className={styles.nimbyFilterNote}>顯示篩選不影響評分</p>
        </li>
        {NIMBY_SUBCATEGORIES.map((subcategory) => {
          const checked = !nimbyHidden.has(subcategory);
          const iconKey = nimbyIconBySubcategory.get(subcategory);
          const iconUrl = iconKey ? getPoiIconDataUrl(iconKey) : null;
          const scored = NIMBY_SCORED_SUBCATEGORIES.includes(subcategory);
          return (
            <li key={subcategory} className={styles.layerItem}>
              <div className={styles.layerItemRow}>
                <label className={styles.layerCheckboxLabel}>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => handleNimbySubcategoryToggle(subcategory)}
                    aria-label={`${subcategory}顯示`}
                  />
                  {iconUrl && (
                    <img className={styles.legendPoiIcon} src={iconUrl} alt="" width={18} height={18} aria-hidden="true" />
                  )}
                  <span className={styles.layerName}>{subcategory}</span>
                  {!scored && <span className={styles.nimbySubTag}>僅呈現</span>}
                </label>
              </div>
            </li>
          );
        })}
        {layerEnabled && (
          <li className={styles.layerItem}>
            <div className={styles.layerOpacityControl}>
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
                onChange={(e) => onOpacityChange(layer.id, Number(e.target.value) / 100)}
              />
            </div>
            {renderLayerLegend(layer)}
          </li>
        )}
        {infoOpen && (
          <li className={styles.layerItem}>
            {renderLayerInfoDrawer(layer)}
          </li>
        )}
      </>
    );
  }

  /** 圖例區塊（抽出共用：一般圖層列與嫌惡子類別區皆用）。 */
  function renderLayerLegend(layer: LayerEntry) {
    const legend = getLayerLegend(layer.id, { districtPriceTiers, buildingPriceTiers });
    if (!legend) return null;
    return (
          <div className={styles.layerLegend} aria-label={`${getLayerDisplayName(layer)}圖例`}>
            {legend.unit && <div className={styles.legendUnit}>{legend.unit}</div>}
            {layer.id === 'district-price' && priceSummary && (
              <div className={styles.legendMeta}>
                期間：{priceSummary.period} · 樣本數：{priceSummary.totalSamples.toLocaleString('zh-TW')} 筆
                {priceSummary.isSynthetic ? '（合成測試樣本）' : ''}
              </div>
            )}
            <div className={styles.legendItems}>
              {legend.items.map((swatch) => {
                const iconUrl = swatch.iconKey ? getPoiIconDataUrl(swatch.iconKey) : null;
                return (
                  <span key={swatch.label} className={styles.legendItem}>
                    {iconUrl ? (
                      <img className={styles.legendPoiIcon} src={iconUrl} alt="" width={18} height={18} aria-hidden="true" />
                    ) : (
                      <span
                        className={`${styles.legendSwatch}${swatch.dashed ? ` ${styles.isDashed}` : swatch.line ? ` ${styles.isLine}` : ''}`}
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
                <div className={styles.legendSubblock} aria-label="縮放層級顯示說明">
                  <div className={styles.legendUnit}>縮放層級</div>
                  <div className={styles.legendZoomGuide}>
                    <span>zoom &lt; 13：行政區均價卡片</span>
                    <span>zoom 13–14.5：建物叢集（點擊展開）</span>
                    <span>zoom 14.5–16：建物型態＋屋齡圖示</span>
                    <span>zoom ≥ 16：建物圖示＋防重疊價格標籤</span>
                  </div>
                </div>
                <div className={styles.legendSubblock} aria-label="建物型態圖例">
                  <div className={styles.legendUnit}>建物型態（zoom ≥ 14.5 圖示）</div>
                  <div className={styles.legendItems}>
                    {BUILDING_CATEGORY_LIST.map((cat) => (
                      <span key={cat.id} className={styles.legendItem}>
                        <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" className={styles.legendBldgSvg}>
                          <path d={cat.svgPath} fill="currentColor" />
                        </svg>
                        <span>{cat.shortLabel}</span>
                      </span>
                    ))}
                  </div>
                </div>
                <div className={styles.legendSubblock} aria-label="屋齡外框圖例">
                  <div className={styles.legendUnit}>屋齡（圖示外框色與線型）</div>
                  <div className={styles.legendItems}>
                    {AGE_TIER_LIST.map((tier) => (
                      <span key={tier.id} className={styles.legendItem}>
                        <span
                          className={`${styles.legendAgeFrame}${tier.id === 'over30' ? ` ${styles.isAgeOver30}` : tier.id === 'unknown' ? ` ${styles.isAgeUnknown}` : ''}`}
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
              <details className={`${guideStyles.scoringGuideDetails} ${styles.legendSubblock}`}>
                <summary className={guideStyles.scoringGuideSummary}>
                  給分標準說明（為何附近有超商分數仍偏低？）
                </summary>
                <ScoringGuide districtNoteSuffix="，色階沿用全國色階" />
              </details>
            )}
            {legend.note && <div className={styles.legendNote}>{legend.note}</div>}
          </div>
    );
  }

  /** 說明抽屜（抽出共用：一般圖層列與嫌惡子類別區皆用）。 */
  function renderLayerInfoDrawer(layer: LayerEntry) {
    return (
          <div className={styles.layerInfoDrawer} role="region" aria-label={`${getLayerDisplayName(layer)}詳細說明`}>
            <p className={styles.layerUsageNotice}><strong>用途與限制：</strong>{layer.usageNotice}</p>
            <p className={styles.layerMetaLine}><strong>覆蓋範圍：</strong>{layer.coverage.area}</p>
            {layer.coverage.includedCategories.length > 0 && (
              <p className={styles.layerMetaLine}>
                <strong>包含項目：</strong>{layer.coverage.includedCategories.join('、')}
              </p>
            )}
            {layer.coverage.excludedCategories.length > 0 && (
              <p className={styles.layerMetaLine}>
                <strong>不包含：</strong>{layer.coverage.excludedCategories.join('、')}
              </p>
            )}
            {layer.coverage.notes && (
              <p className={styles.layerMetaLine}><strong>備註：</strong>{layer.coverage.notes}</p>
            )}
            <div className={styles.layerSources}>
              <strong>資料來源與授權：</strong>
              {layer.sources.length === 0 ? (
                <span>尚未提供來源</span>
              ) : (
                <ul>
                  {layer.sources.map((src, index) => (
                    <li key={`${layer.id}-src-${index}`}>
                      <span>
                        {src.sourceUrl ? (
                          <a href={src.sourceUrl} target="_blank" rel="noreferrer">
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
                          <a href={src.licenseUrl} target="_blank" rel="noreferrer">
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
    );
  }

  function renderLayerItem(layer: LayerEntry) {
    const interactive = isLayerInteractive(layer);
    const checked = enabledLayerIds.has(layer.id);
    const loadStatus = checked ? layerLoadStates?.[layer.id] : undefined;
    const infoOpen = Boolean(expandedInfoIds[layer.id]);
    const legend = getLayerLegend(layer.id, { districtPriceTiers, buildingPriceTiers });
    const opacity = opacities[layer.id] ?? 0.7;
    const currentScenario = selectedScenarios[layer.id] ?? layer.scenarios?.[0]?.id ?? '';

    return (
      <li key={layer.id} className={`${styles.layerItem}${interactive ? '' : ` ${styles.isDisabled}`}`}>
        <div className={styles.layerItemRow}>
          <label className={styles.layerCheckboxLabel}>
            <input
              type="checkbox"
              checked={checked}
              disabled={!interactive}
              onChange={() => onToggleLayer(layer.id)}
            />
            <span className={styles.layerName}>{getLayerDisplayName(layer)}</span>
            {loadStatus === 'loading' && (
              <span className={styles.layerLoadStatus} role="status">
                <span className="layer-spinner" aria-hidden="true" />
                載入中…
              </span>
            )}
          </label>
          <button
            type="button"
            className={styles.layerInfoBtn}
            aria-expanded={infoOpen}
            aria-label={`${getLayerDisplayName(layer)}說明`}
            onClick={() => toggleInfo(layer.id)}
          >
            說明
          </button>
        </div>

        {checked && layerNotices?.[layer.id] && (
          <p className={styles.layerFallbackNote} role="status">
            {layerNotices[layer.id]}
          </p>
        )}

        {loadStatus === 'error' && (
          <p className={styles.layerLoadError} role="alert">
            <span>圖層載入失敗，請檢查網路後重試。</span>
            <button
              type="button"
              className={styles.layerRetryBtn}
              onClick={() => onRetryLayer?.(layer.id)}
            >
              重試
            </button>
          </p>
        )}

        {!interactive && (
          <p className={styles.layerUnavailableNote}>
            <span className={`${styles.statusBadge} ${styles.isUnavailable}`}>{statusLabel(layer.status)}</span>
            {layer.reason?.message ?? '目前無法使用此圖層。'}
          </p>
        )}

        {/* 臺北／新北尚無公告的活動斷層地質敏感區（山腳斷層未公告），常駐顯著提示；
            其他縣市有公告資料，不顯示此註記（圖層說明抽屜已有該市 manifest 用途與覆蓋範圍）。 */}
        {interactive && layer.id === 'fault-sensitive-zone' && (cityId === 'taipei' || cityId === 'newtaipei') ? (
          <div className={styles.layerProminentNotice} role="note" aria-label="活動斷層地質敏感區臺北市說明">
            <p className={styles.layerProminentNoticeText}>
              臺北市與新北市目前沒有公告的活動斷層地質敏感區（山腳斷層尚未公告），所以這裡看不到圖面；其他縣市有資料。
            </p>
            <button
              type="button"
              className={styles.layerJumpBtn}
              onClick={() => onJumpToFaultSensitiveDemo?.()}
            >
              看有資料的地方
            </button>
          </div>
        ) : interactive && layer.status === 'degraded' && layer.reason && (
          <p className={styles.layerDegradedNote}>
            <span className={`${styles.statusBadge} ${styles.isDegraded}`}>{statusLabel(layer.status)}</span>
            {layer.reason.message}
          </p>
        )}

        {interactive && layer.id === 'district-price' && checked && (
          <div className={styles.layerSubToggle}>
            <label className={`${styles.layerCheckboxLabel} ${styles.isSub}`}>
              <input
                type="checkbox"
                checked={showPriceFill}
                onChange={onTogglePriceFill}
              />
              <span>區塊著色（淡色輔助）</span>
            </label>
          </div>
        )}

        {interactive && layer.id === 'price-points' && checked && (
          <>
            <div className={styles.layerModeControl} role="radiogroup" aria-label="逐棟標記顯示模式">
              <span className={styles.layerModeLabel}>顯示：</span>
              <div className={styles.layerModeGroup}>
                <button
                  type="button"
                  role="radio"
                  aria-checked={priceDisplayMode === 'unit'}
                  className={`${styles.layerModeBtn}${priceDisplayMode === 'unit' ? ` ${styles.isActive}` : ''}`}
                  onClick={() => onPriceDisplayModeChange?.('unit')}
                >
                  單價
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={priceDisplayMode === 'total'}
                  className={`${styles.layerModeBtn}${priceDisplayMode === 'total' ? ` ${styles.isActive}` : ''}`}
                  onClick={() => onPriceDisplayModeChange?.('total')}
                >
                  總價
                </button>
              </div>
            </div>
          </>
        )}

        {interactive && layer.scenarios && layer.scenarios.length > 0 && (
          <div className={styles.layerScenarioControl}>
            <label htmlFor={`scenario-${layer.id}`}>降雨情境</label>
            <select
              id={`scenario-${layer.id}`}
              value={currentScenario}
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
          <div className={styles.layerOpacityControl}>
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
              onChange={(e) => onOpacityChange(layer.id, Number(e.target.value) / 100)}
            />
          </div>
        )}

        {legend && (checked || infoOpen) && renderLayerLegend(layer)}

        {infoOpen && renderLayerInfoDrawer(layer)}
      </li>
    );
  }

  return (
    <aside
      id="layer-drawer"
      className={styles.layersPane}
      aria-label="全部圖層"
    >
      {loading && <p className={styles.panelState}>正在載入圖層清單…</p>}
      {!loading && manifestError && (
        <p className={`${styles.panelState} ${styles.isError}`} role="alert">
          圖層清單載入失敗，請檢查網路後再試一次。
          <button type="button" className={styles.layerRetryBtn} onClick={onRetryManifest}>重試</button>
        </p>
      )}

      {!loading && !manifestError && PANEL_CATEGORIES.map((cat) => {
        const items = layersByCategory.get(cat.id) ?? [];
        // 嫌惡分類：poi-nimby-facilities 不以一般圖層列呈現，改以 12 個子類別
        // 獨立列呈現；計數改為「其他圖層啟用數＋可見子類別數／其他圖層數＋12」。
        // 加油站（poi-fuel）亦併入子類別，同樣不以一般圖層列呈現。
        const nimbyLayer = cat.id === 'nimby'
          ? items.find((l) => l.id === 'poi-nimby-facilities')
          : undefined;
        const displayItems = nimbyLayer
          ? items.filter((l) => l.id !== 'poi-nimby-facilities' && l.id !== 'poi-fuel')
          : items;
        const enabledCount = nimbyLayer
          ? displayItems.filter((l) => enabledLayerIds.has(l.id)).length + nimbyVisible.length
          : items.filter((l) => enabledLayerIds.has(l.id)).length;
        const totalCount = nimbyLayer ? displayItems.length + NIMBY_SUBCATEGORIES.length : items.length;
        // 收合＋全選（2026-12-10）：全選只動可互動圖層；嫌惡組另加 12 個子類別。
        const collapsed = Boolean(collapsedGroups[cat.id]);
        const interactiveItems = displayItems.filter(isLayerInteractive);
        const hasSelectable = interactiveItems.length > 0 || nimbyLayer !== undefined;
        // 學區圖層互斥，不可能「全部開啟」：全選不含它們，全不選仍會關掉。
        const allSelected = hasSelectable
          && interactiveItems.every((l) => isSchoolLayerId(l.id) || enabledLayerIds.has(l.id))
          && (nimbyLayer ? nimbyVisible.length === NIMBY_SUBCATEGORIES.length : true);
        function handleGroupSelectAll(selectAll: boolean) {
          for (const layer of interactiveItems) {
            if (selectAll && isSchoolLayerId(layer.id)) continue;
            // onToggleLayer 為切換語義（父層翻轉）：只對狀態與目標不同的圖層呼叫。
            if (enabledLayerIds.has(layer.id) !== selectAll) onToggleLayer(layer.id);
          }
          if (
            nimbyLayer
            && ((selectAll && nimbyFilter.hidden.length > 0)
              || (!selectAll && nimbyFilter.hidden.length < NIMBY_SUBCATEGORIES.length))
          ) {
            onNimbyFilterChange?.(applyNimbyDisplayPreset(selectAll ? 'all' : 'none'));
          }
        }
        return (
          <section key={cat.id} className={styles.layerGroup} aria-label={cat.drawerTitle}>
            <div className={styles.layerGroupHeader}>
              <button
                type="button"
                className={styles.layerGroupToggle}
                aria-expanded={!collapsed}
                aria-label={`${cat.drawerTitle}群組${collapsed ? '展開' : '收合'}`}
                onClick={() => toggleGroupCollapse(cat.id)}
              >
                <span className={styles.layerGroupCaret} aria-hidden="true">{collapsed ? '▸' : '▾'}</span>
                <span className={styles.layerGroupIcon} aria-hidden="true">
                  <CategoryIcon id={cat.id} />
                </span>
                <span className={styles.layerGroupTitle}>{cat.drawerTitle}</span>
                <span className={styles.layerGroupCount}>已啟用 {enabledCount}／{totalCount} 層</span>
              </button>
              {hasSelectable && (
                <button
                  type="button"
                  className={styles.layerGroupSelectAll}
                  onClick={() => handleGroupSelectAll(!allSelected)}
                >
                  {allSelected ? '全不選' : '全選'}
                </button>
              )}
            </div>
            {!collapsed && (items.length === 0 ? (
              <div className={styles.emptyCategoryBox} role="note">
                <p className={styles.emptyCategoryTitle}>「{cat.drawerTitle}」目前尚無可用圖層</p>
                <p className={styles.emptyCategoryDesc}>本分類資料正在盤點或尚未載入，預計加入以下項目：</p>
                <ul className={styles.emptyCategoryPlanned}>
                  {cat.plannedItems.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            ) : (
              <ul className={styles.layerList}>
                {displayItems.map((layer) => renderLayerItem(layer))}
                {nimbyLayer && renderNimbySubsection(nimbyLayer)}
              </ul>
            ))}
          </section>
        );
      })}
    </aside>
  );
}

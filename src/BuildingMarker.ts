import {
  AGE_TIER_MAP,
  BUILDING_CATEGORY_MAP,
  formatBuildingMarkerLabel,
  formatElevatorLabel,
  getUnitPriceTierStyle,
} from './buildingPointsTypes';
import type {
  BuildingCategory,
  BuildingPointFeature,
  BuildingPointProperties,
  BuildingPriceTiers,
  PriceDisplayMode,
} from './buildingPointsTypes';
import { formatLivabilityTooltipSummary, resolveScoreView } from './livabilityScore';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** 依建物型態建立專屬小型 SVG 圖示（高樓／中樓／公寓／透天／其他）。 */
export function createBuildingCategorySvg(category: BuildingCategory): SVGSVGElement {
  const info = BUILDING_CATEGORY_MAP[category] ?? BUILDING_CATEGORY_MAP.other;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('width', '13');
  svg.setAttribute('height', '13');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('building-marker-icon', `is-${info.id}`);

  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', info.svgPath);
  path.setAttribute('fill', 'currentColor');
  svg.append(path);
  return svg;
}

export function buildBuildingAriaLabel(
  props: BuildingPointProperties,
  mode: PriceDisplayMode,
): string {
  const cat = BUILDING_CATEGORY_MAP[props.buildingCategory ?? 'other'] ?? BUILDING_CATEGORY_MAP.other;
  const ageDesc = props.ageYears !== null ? `屋齡 ${props.ageYears.toFixed(1)} 年` : '屋齡未知';
  const elevatorDesc = formatElevatorLabel(props.hasElevator ?? null);
  const fallback = props.latestAny ?? props.transactions[0];
  const priceDesc = props.latest
    ? mode === 'total'
      ? `最近成交總價 ${Math.round(props.latest.totalPriceWan)} 萬元`
      : `最近成交單價 ${props.latest.unitPriceWan.toFixed(1)} 萬元每坪`
    : fallback
      ? `特殊交易最近${mode === 'total' ? `總價 ${Math.round(fallback.totalPriceWan)} 萬元` : `單價 ${fallback.unitPriceWan.toFixed(1)} 萬元每坪`}，可能偏離市價`
      : '僅含特殊交易紀錄';
  return `${props.address}，${cat.shortLabel}，${ageDesc}，${elevatorDesc}，共 ${props.count} 筆成交，${priceDesc}，點擊查看成交明細`;
}

/** 更新已掛載建物標記的價格文字與無障礙標籤（切換單價／總價時免重建 DOM）。 */
export function updateBuildingMarkerLabel(
  button: HTMLButtonElement,
  props: BuildingPointProperties,
  mode: PriceDisplayMode,
): void {
  const priceEl = button.querySelector<HTMLElement>('.building-marker-price');
  if (priceEl) {
    priceEl.textContent = formatBuildingMarkerLabel(props, mode);
  }
  button.setAttribute('aria-label', buildBuildingAriaLabel(props, mode));
}

/**
 * 建立供 MapLibre Marker 掛載的逐棟建物標記。
 * - 左側圖示框以屋齡色階外框＋線型（實線／雙框／虛線）區分屋齡，內放對應建物型態的專屬 SVG。
 * - 右側顯示單價／總價與單價 5 級色階；多筆時右上角顯示 ×N 徽章。
 */
export function createBuildingMarkerElement(
  feature: BuildingPointFeature,
  mode: PriceDisplayMode,
  callbacks: {
    showScore?: boolean;
    includeTempleNimby?: boolean;
    cityId?: string | null;
    showNationalScore?: boolean;
    /** 目前城市建物單價在地化級距（與圖例同源）；未提供時退回預設切點。 */
    priceTiers?: BuildingPriceTiers | null;
    onClick: (props: BuildingPointProperties) => void;
  },
): { wrapper: HTMLDivElement; button: HTMLButtonElement } {
  const props = feature.properties;
  const priceTier = getUnitPriceTierStyle(props.latest?.unitPriceWan ?? null, callbacks.priceTiers);
  const category = props.buildingCategory ?? 'other';
  const catInfo = BUILDING_CATEGORY_MAP[category] ?? BUILDING_CATEGORY_MAP.other;
  const ageTier = props.ageTier ?? 'unknown';
  const ageInfo = AGE_TIER_MAP[ageTier] ?? AGE_TIER_MAP.unknown;

  const wrapper = document.createElement('div');
  wrapper.className = 'building-marker-wrapper';

  const button = document.createElement('button');
  button.type = 'button';
  button.className = `building-price-marker${props.latest ? '' : ' is-special-only'}`;
  button.dataset.buildingId = props.id;
  button.dataset.address = props.address;
  button.dataset.count = String(props.count);
  button.dataset.buildingCategory = category;
  button.dataset.ageTier = ageTier;
  button.setAttribute('aria-label', buildBuildingAriaLabel(props, mode));
  button.style.setProperty('--bldg-bg', priceTier.bg);
  button.style.setProperty('--bldg-border', priceTier.border);
  button.style.setProperty('--bldg-text', priceTier.text);

  // 左側建物型態圖示＋屋齡外框（顏色＋線型備援）
  const iconFrame = document.createElement('span');
  iconFrame.className = `building-icon-frame is-age-${ageTier}`;
  iconFrame.style.setProperty('--age-border', ageInfo.border);
  iconFrame.style.setProperty('--age-bg', ageInfo.bg);
  iconFrame.style.setProperty('--age-text', ageInfo.text);
  iconFrame.title = `${catInfo.shortLabel} · ${ageInfo.label}`;
  iconFrame.append(createBuildingCategorySvg(category));

  const priceSpan = document.createElement('span');
  priceSpan.className = 'building-marker-price';
  priceSpan.textContent = formatBuildingMarkerLabel(props, mode);
  button.append(iconFrame, priceSpan);

  if (props.count > 1) {
    const badge = document.createElement('span');
    badge.className = 'building-marker-badge';
    badge.textContent = `×${props.count}`;
    badge.setAttribute('aria-hidden', 'true');
    button.append(badge);
  }

  // Hover / Focus 精簡小提示：地址、型態／屋齡／電梯、筆數與最近成交日
  const tooltip = document.createElement('span');
  tooltip.className = 'building-marker-tooltip';
  tooltip.setAttribute('role', 'tooltip');
  tooltip.setAttribute('aria-hidden', 'true');

  const tipAddr = document.createElement('strong');
  tipAddr.className = 'building-tooltip-addr';
  tipAddr.textContent = props.address;

  const ageText = props.ageYears !== null ? `屋齡 ${props.ageYears.toFixed(1)} 年` : '屋齡未知';
  const tipType = document.createElement('span');
  tipType.className = 'building-tooltip-type';
  tipType.textContent = `${catInfo.shortLabel} · ${ageText}（${ageInfo.shortTag}） · ${formatElevatorLabel(props.hasElevator ?? null)}`;

  const latestDate = props.latest?.date ?? props.transactions[0]?.date ?? '未知';
  const tipMeta = document.createElement('span');
  tipMeta.className = 'building-tooltip-meta';
  tipMeta.textContent = `共 ${props.count} 筆 · 最近 ${latestDate}`;
  tooltip.append(tipAddr, tipType, tipMeta);
  if (!props.latest) {
    const tipSpecial = document.createElement('span');
    tipSpecial.className = 'building-tooltip-special';
    tipSpecial.textContent = '※ 特殊交易，可能偏離市價';
    tooltip.append(tipSpecial);
  }
  button.append(tooltip);
  updateBuildingMarkerTooltipScore(button, props, callbacks.showScore ?? false, callbacks.includeTempleNimby ?? false, callbacks.cityId, callbacks.showNationalScore ?? false);

  wrapper.append(button);

  function activate() {
    button.classList.add('is-active');
    tooltip.setAttribute('aria-hidden', 'false');
    wrapper.style.zIndex = '40';
  }

  function deactivate() {
    button.classList.remove('is-active');
    tooltip.setAttribute('aria-hidden', 'true');
    wrapper.style.zIndex = '';
  }

  button.addEventListener('mouseenter', activate);
  button.addEventListener('mouseleave', deactivate);
  button.addEventListener('focus', activate);
  button.addEventListener('blur', deactivate);
  button.addEventListener('click', (ev) => {
    ev.stopPropagation();
    callbacks.onClick(props);
  });

  return { wrapper, button };
}

/** 更新價格標籤 Tooltip 內的環境參考分數區塊（依評分模式顯示或隱藏；分數依寺廟計分偏好切換）。 */
export function updateBuildingMarkerTooltipScore(
  button: HTMLButtonElement,
  props: BuildingPointProperties,
  showScore: boolean,
  includeTempleNimby = false,
  cityId?: string | null,
  showNationalScore = false,
): void {
  const tooltip = button.querySelector<HTMLElement>('.building-marker-tooltip');
  if (!tooltip) return;
  const existing = tooltip.querySelector<HTMLElement>('.building-tooltip-score-block');
  if (existing) existing.remove();
  if (!showScore || !props.livability) return;

  const view = resolveScoreView(props.livability, { cityId, includeTemple: includeTempleNimby });
  const summary = formatLivabilityTooltipSummary(view.primary, {
    primaryKind: view.primaryKind,
    nationalTotal: showNationalScore ? view.nationalTotal : null,
  });
  const block = document.createElement('span');
  block.className = 'building-tooltip-score-block';

  const head = document.createElement('span');
  head.className = 'building-tooltip-score-head';
  head.textContent = summary.headline;

  const pos = document.createElement('span');
  pos.className = 'building-tooltip-score-pos';
  pos.textContent = summary.positiveLine;

  const ded = document.createElement('span');
  ded.className = `building-tooltip-score-ded${summary.hasDeduction ? ' is-deduction' : ''}`;
  ded.textContent = summary.deductionLine;

  block.append(head, pos, ded);
  tooltip.append(block);
}

/**
 * 建立 zoom ≥ 16 掛在 WebGL 建物圖示旁的精簡價格標籤（經貪婪避讓，不重複畫圖示、不互相堆疊）。
 */
export function createBuildingPricePillElement(
  feature: BuildingPointFeature,
  mode: PriceDisplayMode,
  callbacks: {
    showScore?: boolean;
    includeTempleNimby?: boolean;
    cityId?: string | null;
    showNationalScore?: boolean;
    /** 目前城市建物單價在地化級距（與圖例同源）；未提供時退回預設切點。 */
    priceTiers?: BuildingPriceTiers | null;
    onClick: (props: BuildingPointProperties) => void;
    onHover?: (props: BuildingPointProperties | null) => void;
  },
): { wrapper: HTMLDivElement; button: HTMLButtonElement } {
  const props = feature.properties;
  const priceTier = getUnitPriceTierStyle(props.latest?.unitPriceWan ?? null, callbacks.priceTiers);
  const category = props.buildingCategory ?? 'other';
  const catInfo = BUILDING_CATEGORY_MAP[category] ?? BUILDING_CATEGORY_MAP.other;
  const ageTier = props.ageTier ?? 'unknown';
  const ageInfo = AGE_TIER_MAP[ageTier] ?? AGE_TIER_MAP.unknown;

  const wrapper = document.createElement('div');
  wrapper.className = 'building-marker-wrapper is-pill';

  const button = document.createElement('button');
  button.type = 'button';
  button.className = `building-price-marker is-pill-only${props.latest ? '' : ' is-special-only'}`;
  button.dataset.buildingId = props.id;
  button.dataset.address = props.address;
  button.dataset.count = String(props.count);
  button.dataset.buildingCategory = category;
  button.dataset.ageTier = ageTier;
  button.setAttribute('aria-label', buildBuildingAriaLabel(props, mode));
  button.style.setProperty('--bldg-bg', priceTier.bg);
  button.style.setProperty('--bldg-border', priceTier.border);
  button.style.setProperty('--bldg-text', priceTier.text);

  const priceSpan = document.createElement('span');
  priceSpan.className = 'building-marker-price';
  priceSpan.textContent = formatBuildingMarkerLabel(props, mode);
  button.append(priceSpan);

  if (props.count > 1) {
    const badge = document.createElement('span');
    badge.className = 'building-marker-badge';
    badge.textContent = `×${props.count}`;
    badge.setAttribute('aria-hidden', 'true');
    button.append(badge);
  }

  const tooltip = document.createElement('span');
  tooltip.className = 'building-marker-tooltip';
  tooltip.setAttribute('role', 'tooltip');
  tooltip.setAttribute('aria-hidden', 'true');

  const tipAddr = document.createElement('strong');
  tipAddr.className = 'building-tooltip-addr';
  tipAddr.textContent = props.address;

  const ageText = props.ageYears !== null ? `屋齡 ${props.ageYears.toFixed(1)} 年` : '屋齡未知';
  const tipType = document.createElement('span');
  tipType.className = 'building-tooltip-type';
  tipType.textContent = `${catInfo.shortLabel} · ${ageText}（${ageInfo.shortTag}） · ${formatElevatorLabel(props.hasElevator ?? null)}`;

  const latestDate = props.latest?.date ?? props.latestAny?.date ?? props.transactions[0]?.date ?? '未知';
  const tipMeta = document.createElement('span');
  tipMeta.className = 'building-tooltip-meta';
  tipMeta.textContent = `共 ${props.count} 筆 · 最近 ${latestDate}`;
  tooltip.append(tipAddr, tipType, tipMeta);
  if (!props.latest) {
    const tipSpecial = document.createElement('span');
    tipSpecial.className = 'building-tooltip-special';
    tipSpecial.textContent = '※ 特殊交易，可能偏離市價';
    tooltip.append(tipSpecial);
  }
  button.append(tooltip);
  updateBuildingMarkerTooltipScore(button, props, callbacks.showScore ?? false, callbacks.includeTempleNimby ?? false, callbacks.cityId, callbacks.showNationalScore ?? false);

  wrapper.append(button);

  function activate() {
    button.classList.add('is-active');
    tooltip.setAttribute('aria-hidden', 'false');
    wrapper.style.zIndex = '40';
    callbacks.onHover?.(props);
  }

  function deactivate() {
    button.classList.remove('is-active');
    tooltip.setAttribute('aria-hidden', 'true');
    wrapper.style.zIndex = '';
    callbacks.onHover?.(null);
  }

  button.addEventListener('mouseenter', activate);
  button.addEventListener('mouseleave', deactivate);
  button.addEventListener('focus', activate);
  button.addEventListener('blur', deactivate);
  button.addEventListener('click', (ev) => {
    ev.stopPropagation();
    callbacks.onClick(props);
  });

  return { wrapper, button };
}

/** 級距重算後更新既有價格標籤色階（切換城市／資料到達時由 TaipeiMap 呼叫）。 */
export function applyBuildingMarkerTierStyle(
  button: HTMLButtonElement,
  props: BuildingPointProperties,
  priceTiers: BuildingPriceTiers | null,
): void {
  const priceTier = getUnitPriceTierStyle(props.latest?.unitPriceWan ?? null, priceTiers);
  button.style.setProperty('--bldg-bg', priceTier.bg);
  button.style.setProperty('--bldg-border', priceTier.border);
  button.style.setProperty('--bldg-text', priceTier.text);
}

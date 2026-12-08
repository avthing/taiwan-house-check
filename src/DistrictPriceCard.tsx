import { useState } from 'react';
import { formatYoyDisplay } from './districtCardConfig';
import type { DistrictCardData } from './districtCardConfig';

export type DistrictPriceCardProps = {
  data: DistrictCardData;
  active?: boolean;
  faded?: boolean;
  onActiveChange?: (district: string | null) => void;
  onSelectDistrict?: (data: DistrictCardData) => void;
};

export function buildDistrictAriaLabel(data: DistrictCardData): string {
  const priceText = data.avgPriceWanPerPing !== null
    ? `均價 ${data.avgPriceWanPerPing.toFixed(2)} 萬每坪`
    : data.isFiltered
      ? '無符合篩選條件'
      : '尚無均價資料';
  const yoy = data.isFiltered ? null : formatYoyDisplay(data.yoyChangePct);
  const parts = [
    `臺北市${data.district}`,
    ...(data.isFiltered ? ['篩選中'] : []),
    priceText,
    `樣本數 ${data.sampleCount} 筆`,
  ];
  if (data.lowSample) parts.push('樣本少，僅供參考');
  if (yoy) parts.push(yoy.text);
  if (typeof data.scoreTotal === 'number') {
    parts.push(`環境參考分數平均 ${data.scoreTotal.toFixed(1)} 分（參考分數）`);
  }
  parts.push('點擊縮放至該行政區');
  return parts.join('，');
}

/** React 版本區均價卡片（提供元件測試與一致 DOM 結構）。 */
export function DistrictPriceCard({
  data,
  active: controlledActive,
  faded = false,
  onActiveChange,
  onSelectDistrict,
}: DistrictPriceCardProps) {
  const [internalActive, setInternalActive] = useState(false);
  const isActive = controlledActive ?? internalActive;
  const yoy = data.isFiltered ? null : formatYoyDisplay(data.yoyChangePct);

  function setActive(next: boolean) {
    setInternalActive(next);
    onActiveChange?.(next ? data.district : null);
  }

  return (
    <button
      type="button"
      className={`district-price-card${isActive ? ' is-active' : ''}${faded ? ' is-faded' : ''}`}
      data-district={data.district}
      aria-label={buildDistrictAriaLabel(data)}
      onMouseEnter={() => setActive(true)}
      onMouseLeave={() => setActive(false)}
      onFocus={() => setActive(true)}
      onBlur={() => setActive(false)}
      onClick={() => onSelectDistrict?.(data)}
    >
      <span className="district-card-name">
        {data.district}
        {data.isFiltered && <span className="district-card-filtered-tag">篩選中</span>}
      </span>
      <span className="district-card-price">
        {data.avgPriceWanPerPing !== null ? (
          <>
            <strong>{data.avgPriceWanPerPing.toFixed(2)}</strong>
            <span className="district-card-unit"> 萬/坪</span>
          </>
        ) : (
          <span className="district-card-unit">{data.isFiltered ? '無符合' : '無資料'}</span>
        )}
      </span>
      <span className="district-card-details" aria-hidden={!isActive}>
        <span className="district-card-samples">
          樣本 {data.sampleCount.toLocaleString('zh-TW')} 筆
          {data.lowSample ? '（樣本少，僅供參考）' : ''}
        </span>
        {yoy && (
          <span className={`district-card-yoy is-${yoy.trend}`}>
            {yoy.text}
          </span>
        )}
        {typeof data.scoreTotal === 'number' && (
          <span className="district-card-score">
            環境參考分數 {data.scoreTotal.toFixed(1)}（{data.scoredBuildingCount ?? 0} 棟平均）
          </span>
        )}
      </span>
    </button>
  );
}

/** 建立供 MapLibre Marker 掛載的原生 DOM 按鈕（外層 wrapper 供 MapLibre 定位，內層 button 做 scale 動畫）。 */
export function createDistrictMarkerElement(
  data: DistrictCardData,
  callbacks: {
    onHoverStart: (district: string) => void;
    onHoverEnd: (district: string) => void;
    onClick: (data: DistrictCardData) => void;
  },
): { wrapper: HTMLDivElement; button: HTMLButtonElement } {
  const wrapper = document.createElement('div');
  wrapper.className = 'district-marker-wrapper';

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'district-price-card';
  button.dataset.district = data.district;
  button.setAttribute('aria-label', buildDistrictAriaLabel(data));

  const nameSpan = document.createElement('span');
  nameSpan.className = 'district-card-name';
  nameSpan.textContent = data.district;
  if (data.isFiltered) {
    const tag = document.createElement('span');
    tag.className = 'district-card-filtered-tag';
    tag.textContent = '篩選中';
    nameSpan.append(tag);
  }

  const priceSpan = document.createElement('span');
  priceSpan.className = 'district-card-price';
  if (data.avgPriceWanPerPing !== null) {
    const strong = document.createElement('strong');
    strong.textContent = data.avgPriceWanPerPing.toFixed(2);
    const unit = document.createElement('span');
    unit.className = 'district-card-unit';
    unit.textContent = ' 萬/坪';
    priceSpan.append(strong, unit);
  } else {
    const unit = document.createElement('span');
    unit.className = 'district-card-unit';
    unit.textContent = data.isFiltered ? '無符合' : '無資料';
    priceSpan.append(unit);
  }

  const detailsSpan = document.createElement('span');
  detailsSpan.className = 'district-card-details';
  detailsSpan.setAttribute('aria-hidden', 'true');

  const samplesSpan = document.createElement('span');
  samplesSpan.className = 'district-card-samples';
  samplesSpan.textContent = `樣本 ${data.sampleCount.toLocaleString('zh-TW')} 筆${data.lowSample ? '（樣本少，僅供參考）' : ''}`;
  detailsSpan.append(samplesSpan);

  const yoy = data.isFiltered ? null : formatYoyDisplay(data.yoyChangePct);
  if (yoy) {
    const yoySpan = document.createElement('span');
    yoySpan.className = `district-card-yoy is-${yoy.trend}`;
    yoySpan.textContent = yoy.text;
    detailsSpan.append(yoySpan);
  }

  if (typeof data.scoreTotal === 'number') {
    const scoreSpan = document.createElement('span');
    scoreSpan.className = 'district-card-score';
    scoreSpan.textContent = `環境參考分數 ${data.scoreTotal.toFixed(1)}（${data.scoredBuildingCount ?? 0} 棟平均）`;
    detailsSpan.append(scoreSpan);
  }

  button.append(nameSpan, priceSpan, detailsSpan);
  wrapper.append(button);

  let touchTapped = false;

  function activate() {
    button.classList.add('is-active');
    detailsSpan.setAttribute('aria-hidden', 'false');
    wrapper.style.zIndex = '25';
    callbacks.onHoverStart(data.district);
  }

  function deactivate() {
    button.classList.remove('is-active');
    detailsSpan.setAttribute('aria-hidden', 'true');
    wrapper.style.zIndex = '';
    touchTapped = false;
    callbacks.onHoverEnd(data.district);
  }

  button.addEventListener('mouseenter', activate);
  button.addEventListener('mouseleave', deactivate);
  button.addEventListener('focus', activate);
  button.addEventListener('blur', deactivate);

  button.addEventListener('pointerdown', (ev) => {
    if (ev.pointerType === 'touch' && !button.classList.contains('is-active')) {
      touchTapped = true;
      activate();
    }
  });

  button.addEventListener('click', (ev) => {
    ev.stopPropagation();
    if (touchTapped) {
      // 觸控第一次點擊先展開卡片與高亮，第二次點擊才縮放飛往該區
      touchTapped = false;
      return;
    }
    callbacks.onClick(data);
  });

  return { wrapper, button };
}

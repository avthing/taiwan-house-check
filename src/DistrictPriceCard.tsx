import { useState } from 'react';
import { CITY_CONFIGS } from './cityConfig';
import { formatYoyDisplay } from './districtCardConfig';
import type { DistrictCardData } from './districtCardConfig';
import { trendsPath } from './trends/trendsData';

export type DistrictPriceCardProps = {
  data: DistrictCardData;
  active?: boolean;
  faded?: boolean;
  showScore?: boolean;
  onActiveChange?: (district: string | null) => void;
  onSelectDistrict?: (data: DistrictCardData) => void;
};

function formatDistrictScoreBreakdown(data: DistrictCardData): {
  positiveText: string | null;
  deductionText: string | null;
} {
  const posParts: string[] = [];
  if (typeof data.scoreTransit === 'number') posParts.push(`交通 ${data.scoreTransit.toFixed(1)}`);
  if (typeof data.scoreLiving === 'number') posParts.push(`生活 ${data.scoreLiving.toFixed(1)}`);
  if (typeof data.scoreMedical === 'number') posParts.push(`醫療 ${data.scoreMedical.toFixed(1)}`);
  if (typeof data.scorePark === 'number') posParts.push(`公園 ${data.scorePark.toFixed(1)}`);

  const dedParts: string[] = [];
  if (typeof data.hazardDeduction === 'number') {
    dedParts.push(`災害 ${data.hazardDeduction > 0 ? `-${data.hazardDeduction.toFixed(1)}` : '0'}`);
  }
  if (typeof data.nimbyDeduction === 'number') {
    dedParts.push(`嫌惡 ${data.nimbyDeduction > 0 ? `-${data.nimbyDeduction.toFixed(1)}` : '0'}`);
  }

  return {
    positiveText: posParts.length > 0 ? `得分：${posParts.join(' · ')}` : null,
    deductionText: dedParts.length > 0 ? `扣分：${dedParts.join(' · ')}` : null,
  };
}

export function buildDistrictAriaLabel(data: DistrictCardData, showScore = true): string {
  const priceText = data.avgPriceWanPerPing !== null
    ? `均價 ${data.avgPriceWanPerPing.toFixed(2)} 萬每坪`
    : data.isFiltered
      ? '無符合篩選條件'
      : '尚無均價資料';
  const yoy = data.isFiltered ? null : formatYoyDisplay(data.yoyChangePct);
  const parts = [
    `${data.cityName ?? ''}${data.district}`,
    ...(data.isFiltered ? ['篩選中'] : []),
    priceText,
    `樣本數 ${data.sampleCount} 筆`,
  ];
  if (data.lowSample) parts.push('樣本少，僅供參考');
  if (yoy) parts.push(yoy.text);
  if (showScore && typeof data.scoreTotal === 'number') {
    const kind = data.scoreKind === 'local' ? '縣市分數' : '全國分數';
    const national = typeof data.nationalScoreTotal === 'number'
      ? `，全國分數平均 ${data.nationalScoreTotal.toFixed(1)} 分`
      : '';
    parts.push(`環境參考分數（${kind}）平均 ${data.scoreTotal.toFixed(1)} 分${national}（參考分數）`);
    const breakdown = formatDistrictScoreBreakdown(data);
    if (breakdown.positiveText) parts.push(breakdown.positiveText);
    if (breakdown.deductionText) parts.push(breakdown.deductionText);
  }
  parts.push('點擊縮放至該行政區');
  return parts.join('，');
}

/** React 版本區均價卡片（提供元件測試與一致 DOM 結構）。 */
export function DistrictPriceCard({
  data,
  active: controlledActive,
  faded = false,
  showScore = true,
  onActiveChange,
  onSelectDistrict,
}: DistrictPriceCardProps) {
  const [internalActive, setInternalActive] = useState(false);
  const isActive = controlledActive ?? internalActive;
  const yoy = data.isFiltered ? null : formatYoyDisplay(data.yoyChangePct);
  const scoreBreakdown = formatDistrictScoreBreakdown(data);

  function setActive(next: boolean) {
    setInternalActive(next);
    onActiveChange?.(next ? data.district : null);
  }

  return (
    <button
      type="button"
      className={`district-price-card${isActive ? ' is-active' : ''}${faded ? ' is-faded' : ''}`}
      data-district={data.district}
      aria-label={buildDistrictAriaLabel(data, showScore)}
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
        {showScore && typeof data.scoreTotal === 'number' && (
          <>
            <span className="district-card-score">
              環境參考分數（{data.scoreKind === 'local' ? '縣市' : '全國'}） {data.scoreTotal.toFixed(1)}
              {typeof data.nationalScoreTotal === 'number' ? ` · 全國 ${data.nationalScoreTotal.toFixed(1)}` : ''}
              （{data.scoredBuildingCount ?? 0} 棟平均）
            </span>
            {scoreBreakdown.positiveText && (
              <span className="district-card-score-pos">{scoreBreakdown.positiveText}</span>
            )}
            {scoreBreakdown.deductionText && (
              <span className="district-card-score-ded">{scoreBreakdown.deductionText}</span>
            )}
          </>
        )}
      </span>
    </button>
  );
}

/** 建立供 MapLibre Marker 掛載的原生 DOM 按鈕（外層 wrapper 供 MapLibre 定位，內層 button 做 scale 動畫）。 */
export function createDistrictMarkerElement(
  data: DistrictCardData,
  callbacks: {
    showScore?: boolean;
    onHoverStart: (district: string) => void;
    onHoverEnd: (district: string) => void;
    onClick: (data: DistrictCardData) => void;
  },
): { wrapper: HTMLDivElement; button: HTMLButtonElement } {
  const showScore = callbacks.showScore ?? true;
  const wrapper = document.createElement('div');
  wrapper.className = 'district-marker-wrapper';

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'district-price-card';
  button.dataset.district = data.district;
  button.setAttribute('aria-label', buildDistrictAriaLabel(data, showScore));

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

  if (showScore && typeof data.scoreTotal === 'number') {
    const scoreSpan = document.createElement('span');
    scoreSpan.className = 'district-card-score';
    const nationalText = typeof data.nationalScoreTotal === 'number'
      ? ` · 全國 ${data.nationalScoreTotal.toFixed(1)}`
      : '';
    scoreSpan.textContent = `環境參考分數（${data.scoreKind === 'local' ? '縣市' : '全國'}） ${data.scoreTotal.toFixed(1)}${nationalText}（${data.scoredBuildingCount ?? 0} 棟平均）`;
    detailsSpan.append(scoreSpan);

    const scoreBreakdown = formatDistrictScoreBreakdown(data);
    if (scoreBreakdown.positiveText) {
      const posSpan = document.createElement('span');
      posSpan.className = 'district-card-score-pos';
      posSpan.textContent = scoreBreakdown.positiveText;
      detailsSpan.append(posSpan);
    }
    if (scoreBreakdown.deductionText) {
      const dedSpan = document.createElement('span');
      dedSpan.className = 'district-card-score-ded';
      dedSpan.textContent = scoreBreakdown.deductionText;
      detailsSpan.append(dedSpan);
    }
  }

  button.append(nameSpan, priceSpan, detailsSpan);
  wrapper.append(button);

  // 「看走勢」是按鈕的兄弟節點（按鈕內不能放連結），只在卡片啟用時顯示。
  const cityId = CITY_CONFIGS.find((c) => c.name === data.cityName)?.id;
  let trendsLink: HTMLAnchorElement | null = null;
  if (cityId) {
    trendsLink = document.createElement('a');
    trendsLink.className = 'district-card-trends';
    trendsLink.href = trendsPath(cityId, data.district);
    trendsLink.textContent = '看走勢';
    trendsLink.setAttribute('aria-label', `看${data.district}房價走勢`);
    // 不讓按鈕失焦，否則觸控裝置會在點到連結前就把它收起來。
    trendsLink.addEventListener('pointerdown', (ev) => ev.preventDefault());
    trendsLink.addEventListener('click', (ev) => ev.stopPropagation());
    wrapper.append(trendsLink);
  }

  let touchTapped = false;

  function activate() {
    button.classList.add('is-active');
    detailsSpan.setAttribute('aria-hidden', 'false');
    wrapper.style.zIndex = '25';
    callbacks.onHoverStart(data.district);
  }

  function deactivate(ev?: Event) {
    // 滑鼠或焦點在卡片與「看走勢」之間移動時不收起。
    const next = (ev as MouseEvent | FocusEvent | undefined)?.relatedTarget;
    if (next instanceof Node && wrapper.contains(next)) return;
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
  trendsLink?.addEventListener('mouseleave', deactivate);
  trendsLink?.addEventListener('blur', deactivate);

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

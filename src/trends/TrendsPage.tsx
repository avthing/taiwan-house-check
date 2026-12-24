import { useState } from 'react';
import { CITY_CONFIGS, getCityConfig } from '../cityConfig';
import { GuideLayout } from '../guides/GuideLayout';
import guideStyles from '../guides/Guides.module.css';
import { seriesColor, TrendsChart } from './TrendsChart';
import { formatQuarter, formatWan, MAX_COMPARE, trendsMeta, trendsPath } from './trendsData';
import type { CityTrends } from './trendsData';
import styles from './Trends.module.css';

export type TrendsPageProps = {
  cityId: string;
  district: string | null;
  data: CityTrends | null;
};

export function TrendsPage({ cityId, district, data }: TrendsPageProps) {
  const cityName = getCityConfig(cityId).name;
  const [compare, setCompare] = useState<string[]>([]);
  const districts = data?.districts ?? [];
  const names = district ? [district, ...compare] : [];
  const series = !data
    ? []
    : district
      ? names.flatMap((name) => districts.filter((d) => d.name === name))
      : [{ name: `${cityName}全市`, ...data.city }];
  const { headline } = trendsMeta(cityName, data, district);
  const go = (path: string) => window.location.assign(path);

  return (
    <GuideLayout
      page="trends"
      breadcrumbs={[
        { label: '首頁', href: '/' },
        { label: '房價走勢', href: '/trends' },
        ...(district
          ? [{ label: cityName, href: trendsPath(cityId) }, { label: district }]
          : [{ label: cityName }]),
      ]}
    >
      <header className={guideStyles.hero}>
        <h1 className={guideStyles.title}>{cityName}{district}房價走勢</h1>
        <p className={guideStyles.lead}>{data ? headline : `${cityName}目前沒有走勢資料。`}</p>
        <p className={styles.muted}>住宅成屋的逐季單價中位數與成交量。僅供參考，非估價或買賣建議。</p>
      </header>

      <div className={styles.controls}>
        <label className={styles.field}>
          縣市
          <select value={cityId} onChange={(e) => go(trendsPath(e.target.value))}>
            {CITY_CONFIGS.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        {districts.length > 0 && (
          <label className={styles.field}>
            行政區
            <select value={district ?? ''} onChange={(e) => go(trendsPath(cityId, e.target.value || null))}>
              <option value="">全市</option>
              {districts.map((d) => <option key={d.name} value={d.name}>{d.name}</option>)}
            </select>
          </label>
        )}
        {district && districts.length > 1 && (
          <label className={styles.field}>
            加入比較（最多 {MAX_COMPARE} 區）
            <select
              value=""
              disabled={names.length >= MAX_COMPARE}
              onChange={(e) => { if (e.target.value) setCompare([...compare, e.target.value]); }}
            >
              <option value="">{names.length >= MAX_COMPARE ? '已達 3 區' : '選一個行政區'}</option>
              {districts.filter((d) => !names.includes(d.name)).map((d) => <option key={d.name} value={d.name}>{d.name}</option>)}
            </select>
          </label>
        )}
      </div>

      {data && series.length > 0 && (
        <section className={styles.card} aria-label="走勢圖">
          {series.length > 1 && (
            <ul className={styles.legend}>
              {series.map((s, i) => (
                <li key={s.name}>
                  <span className={styles.swatch} style={{ background: seriesColor(i) }} />
                  {s.name}
                  {i > 0 && (
                    <button type="button" aria-label={`移除${s.name}`} onClick={() => setCompare(compare.filter((n) => n !== s.name))}>×</button>
                  )}
                </li>
              ))}
            </ul>
          )}
          <TrendsChart quarters={data.quarters} incompleteQuarter={data.incompleteQuarter} series={series} />
          <details className={styles.details}>
            <summary>看逐季數字</summary>
            <div className={guideStyles.tableWrap}>
              <table className={`${guideStyles.table} ${styles.table}`}>
                <thead>
                  <tr><th scope="col">季</th>{series.map((s) => <th key={s.name} scope="col">{s.name}</th>)}</tr>
                </thead>
                <tbody>
                  {data.quarters.map((quarter, i) => (
                    <tr key={quarter}>
                      <th scope="row">{quarter}{quarter === data.incompleteQuarter ? '（未完整）' : ''}</th>
                      {series.map((s) => (
                        <td key={s.name}>
                          {s.median[i] == null ? '樣本不足' : `${formatWan(s.median[i] as number)} 萬／坪`}
                          <br />{s.count[i].toLocaleString('zh-TW')} 筆
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </section>
      )}

      {data && (
        <div className={guideStyles.callout}>
          <ul className={styles.notes}>
            <li>這裡用<strong>中位數</strong>（成交單價由低到高排在正中間的那一筆），且只納入每坪 3 萬元以上的成交。</li>
            <li>地圖行政區卡片用的是<strong>平均數</strong>，排除低價成交的下限和統計期間也不同，兩邊數字不能直接對照。</li>
            <li>一季成交不到 {data.minSample} 筆時不列價格，只畫成交量。</li>
            <li>{formatQuarter(data.incompleteQuarter)}資料未完整（實價登錄有申報時間差），數字之後還會變。</li>
            <li>不含預售屋，也沒有分房型；僅供參考，非估價。資料整理日期 {data.generatedAt}，<a href="/sources">看資料來源</a>。</li>
          </ul>
        </div>
      )}

      <p><a className={guideStyles.primaryBtn} href={`/map?city=${cityId}`}>在地圖看{cityName}</a></p>

      {districts.length > 0 && (
        <nav className={guideStyles.cityRow} aria-label={`${cityName}各區房價走勢`}>
          <span className={guideStyles.cityLabel}>{cityName}各區走勢</span>
          {districts.map((d) => <a key={d.name} className={guideStyles.cityChip} href={trendsPath(cityId, d.name)}>{d.name}</a>)}
        </nav>
      )}
    </GuideLayout>
  );
}

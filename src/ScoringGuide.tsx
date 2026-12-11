import styles from './ScoringGuide.module.css';

/**
 * 評分方式說明（2026-12-11 Barry 指示圖表化）：設定頁「評分方式」與
 * 圖層面板「給分標準說明」共用同一元件，取代長段落文字。
 * 數字與 src/livabilityScore.ts 公式保持一致，改公式時須同步本檔
 * （tests/scoring-guide-consistency.test.ts 斷言權重與生活階梯不漂移）。
 * 視覺：A 測繪圖紙風（靛藍／陶紅／暖紙、細線表格、inline SVG 小圖）。
 */

export const WEIGHT_SEGMENTS = [
  { label: '交通', share: 37.5, preset: 30, alpha: 1 },
  { label: '生活機能', share: 31.25, preset: 25, alpha: 0.72 },
  { label: '醫療', share: 18.75, preset: 15, alpha: 0.48 },
  { label: '公園', share: 12.5, preset: 10, alpha: 0.28 },
] as const;

export const LIVING_STEPS = [
  { label: '0 家', points: 0 },
  { label: '1–4 家', points: 20 },
  { label: '5–8 家', points: 40 },
  { label: '9–13 家', points: 60 },
  { label: '14–20 家', points: 78 },
  { label: '21–30 家', points: 92 },
  { label: '≥31 家', points: 100 },
] as const;

type DecayLine = {
  label: string;
  /** 滿分（100 分）維持到此距離（m）。 */
  flatUntilM: number;
  /** 衰減至 0 分的距離（m）。 */
  zeroAtM: number;
  /** 滿分值（診所折算 85）。 */
  topScore?: number;
  color: string;
  dashed?: boolean;
};

/** 距離衰減小圖：水平滿分段＋線性衰減至 0，共用距離軸。 */
function DecayChart({ lines, maxM, ariaLabel }: { lines: readonly DecayLine[]; maxM: number; ariaLabel: string }) {
  const W = 280;
  const H = 74;
  const x0 = 30;
  const x1 = 272;
  const yTop = 8;
  const yBase = 54;
  const x = (m: number) => x0 + (Math.min(m, maxM) / maxM) * (x1 - x0);
  const y = (score: number) => yBase - (score / 100) * (yBase - yTop);
  const ticks = [...new Set(lines.flatMap((l) => [l.flatUntilM, l.zeroAtM]))].sort((a, b) => a - b);
  return (
    <div className={styles.chartBlock}>
      <svg
        className={styles.chartSvg}
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={ariaLabel}
        preserveAspectRatio="xMidYMid meet"
      >
        <line x1={x0} y1={yBase} x2={x1} y2={yBase} className={styles.chartAxis} />
        <line x1={x0} y1={yTop} x2={x0} y2={yBase} className={styles.chartAxis} />
        <text x={x0 - 4} y={yTop + 3} textAnchor="end" className={styles.chartTick}>100</text>
        <text x={x0 - 4} y={yBase + 3} textAnchor="end" className={styles.chartTick}>0</text>
        {ticks.map((m) => (
          <g key={m}>
            <line x1={x(m)} y1={yBase} x2={x(m)} y2={yBase + 4} className={styles.chartAxis} />
            <text x={x(m)} y={yBase + 15} textAnchor="middle" className={styles.chartTick}>
              {m >= 1000 ? `${m / 1000}km` : `${m}m`}
            </text>
          </g>
        ))}
        {lines.map((line) => {
          const top = line.topScore ?? 100;
          const points = [
            `${x(0)},${y(top)}`,
            `${x(line.flatUntilM)},${y(top)}`,
            `${x(line.zeroAtM)},${y(0)}`,
            `${x(maxM)},${y(0)}`,
          ].join(' ');
          return (
            <polyline
              key={line.label}
              points={points}
              fill="none"
              stroke={line.color}
              strokeWidth="1.8"
              strokeDasharray={line.dashed ? '4 3' : undefined}
            />
          );
        })}
      </svg>
      <div className={styles.chartLegend}>
        {lines.map((line) => (
          <span key={line.label} className={styles.chartLegendItem}>
            <span
              className={`${styles.chartLegendLine}${line.dashed ? ` ${styles.isDashed}` : ''}`}
              style={{ borderTopColor: line.color }}
              aria-hidden="true"
            />
            {line.label}
          </span>
        ))}
      </div>
    </div>
  );
}

function SectionTitle({ children, badge }: { children: string; badge?: string }) {
  return (
    <h4 className={styles.sectionTitle}>
      {children}
      {badge && <span className={styles.sectionBadge}>{badge}</span>}
    </h4>
  );
}

export type ScoringGuideProps = {
  /** 行政區卡片註記尾綴（圖層面板版加「，色階沿用全國色階」）。 */
  districtNoteSuffix?: string;
};

export function ScoringGuide({ districtNoteSuffix = '' }: ScoringGuideProps) {
  return (
    <div className={styles.scoringGuide} data-theme="survey-a">
      {/* 1. 總分公式與權重 */}
      <section aria-label="總分公式">
        <SectionTitle>總分怎麼算</SectionTitle>
        <div className={styles.weightBar} role="img" aria-label="四項加分實佔權重：交通 37.5%、生活機能 31.25%、醫療 18.75%、公園 12.5%">
          {WEIGHT_SEGMENTS.map((seg) => (
            <div
              key={seg.label}
              className={styles.weightSegment}
              style={{ width: `${seg.share}%`, backgroundColor: `rgba(30, 58, 95, ${seg.alpha})` }}
            />
          ))}
        </div>
        <div className={styles.weightLabels} aria-hidden="true">
          {WEIGHT_SEGMENTS.map((seg) => (
            <div key={seg.label} className={styles.weightLabel} style={{ width: `${seg.share}%` }}>
              <span className={styles.weightName}>{seg.label}</span>
              <span className={styles.weightValue}>{seg.share}%</span>
              <span className={styles.weightPreset}>預設 {seg.preset}</span>
            </div>
          ))}
        </div>
        <div className={styles.formulaRow}>
          <span className={styles.formulaChip}>四項加權平均</span>
          <span className={styles.formulaOp}>−</span>
          <span className={`${styles.formulaChip} ${styles.isDeduction}`}>災害扣分（上限 −20）</span>
          <span className={styles.formulaOp}>−</span>
          <span className={`${styles.formulaChip} ${styles.isDeduction}`}>嫌惡扣分（上限 −15）</span>
          <span className={styles.formulaOp}>=</span>
          <span className={`${styles.formulaChip} ${styles.isTotal}`}>總分 0–100</span>
        </div>
        <p className={styles.guideNote}>
          預設顯示縣市分數；行政區卡片為該區近 4 季成交建物之平均{districtNoteSuffix}。
        </p>
      </section>

      {/* 2. 交通 */}
      <section aria-label="交通">
        <SectionTitle badge="實佔 37.5%">交通</SectionTitle>
        <p className={styles.guideNote}>
          捷運、公車、台鐵、轉運站、高鐵、YouBike 全部計入（固定定義）。主分依最近站距離衰減：
        </p>
        <DecayChart
          ariaLabel="交通主分距離衰減：有捷運城市捷運出入口 300 公尺內滿分、2000 公尺歸零；無捷運城市公車站 100 公尺內滿分、1000 公尺歸零"
          maxM={2000}
          lines={[
            { label: '有捷運城市：捷運出入口', flatUntilM: 300, zeroAtM: 2000, color: '#1E3A5F' },
            { label: '無捷運城市：公車站', flatUntilM: 100, zeroAtM: 1000, color: '#6B6F76', dashed: true },
          ]}
        />
        <div className={styles.tableWrap}>
          <table className={styles.guideTable}>
            <thead>
              <tr><th scope="col">加分運具</th><th scope="col">≤100m</th><th scope="col">≤300m</th><th scope="col">≤500m</th><th scope="col">≤1000m</th></tr>
            </thead>
            <tbody>
              <tr><th scope="row">公車站（有捷運城市）</th><td>+10</td><td>+5</td><td>—</td><td>—</td></tr>
              <tr><th scope="row">台鐵站、轉運站</th><td>—</td><td>—</td><td>+10</td><td>+5</td></tr>
              <tr><th scope="row">高鐵站</th><td>—</td><td>—</td><td>+5</td><td>+2</td></tr>
              <tr><th scope="row">YouBike 站</th><td>—</td><td>+5</td><td>+2</td><td>—</td></tr>
            </tbody>
          </table>
        </div>
        <p className={styles.guideNote}>
          主分與加分疊加封頂 100。轉運站為 OpenStreetMap 收錄範圍（amenity=bus_station，含客運總站／場站），
          登錄不完整（三鶯、鳳山、南港東站等未登錄），缺漏處不代表不存在；站點僅計所屬縣市境內設施，跨縣市邊界鄰近站點未計入。
        </p>
      </section>

      {/* 3. 生活機能 */}
      <section aria-label="生活機能">
        <SectionTitle badge="實佔 31.25%">生活機能</SectionTitle>
        <p className={styles.guideNote}>
          計 500 公尺內超商／超市／市場總家數（全國門檻；縣市分數改用該市校正門檻）：
        </p>
        <div className={styles.stepBars} role="img" aria-label="生活機能全國門檻：0 家 0 分、1–4 家 20 分、5–8 家 40 分、9–13 家 60 分、14–20 家 78 分、21–30 家 92 分、31 家以上 100 分">
          {LIVING_STEPS.map((step) => (
            <div key={step.label} className={styles.stepBarCol}>
              <span className={styles.stepBarValue}>{step.points}</span>
              <div
                className={styles.stepBar}
                style={{
                  height: `${Math.max(step.points, 3)}%`,
                  backgroundColor: `rgba(30, 58, 95, ${0.25 + (step.points / 100) * 0.75})`,
                }}
              />
              <span className={styles.stepBarLabel}>{step.label}</span>
            </div>
          ))}
        </div>
        <p className={styles.guideNote}>
          <strong>為何附近明明有超商，分數卻偏低？</strong>
          全國門檻依臺北市高密度校正（中位數 19 家），附近只有 1–4 家時全國口徑此項僅 20 分；
          店家點位取自 OpenStreetMap，部分新開幕或非核心區超商可能尚未標記而漏計，可點開建物明細查看實際收錄家數。
        </p>
      </section>

      {/* 4. 醫療 */}
      <section aria-label="醫療">
        <SectionTitle badge="實佔 18.75%">醫療</SectionTitle>
        <DecayChart
          ariaLabel="醫療距離衰減：醫院 500 公尺內滿分、3000 公尺歸零；診所分數乘以 0.85，取兩者較高者"
          maxM={3000}
          lines={[
            { label: '醫院', flatUntilM: 500, zeroAtM: 3000, color: '#1E3A5F' },
            { label: '診所（×0.85）', flatUntilM: 500, zeroAtM: 3000, topScore: 85, color: '#6B6F76', dashed: true },
          ]}
        />
        <p className={styles.guideNote}>取醫院與診所兩者較高者；縣市分數改用該市校正門檻。</p>
      </section>

      {/* 5. 公園 */}
      <section aria-label="公園">
        <SectionTitle badge="實佔 12.5%">公園</SectionTitle>
        <p className={styles.guideNote}>最近距離與 800m 內處數各佔一半：</p>
        <DecayChart
          ariaLabel="公園最近距離衰減：150 公尺內滿分、1000 公尺歸零，佔公園分一半"
          maxM={1000}
          lines={[
            { label: '最近公園距離（佔一半）', flatUntilM: 150, zeroAtM: 1000, color: '#1E3A5F' },
          ]}
        />
        <div className={styles.parkCountRow}>
          <span className={styles.parkCountLabel}>800m 內處數（佔一半）</span>
          <span className={styles.parkCountScale} aria-hidden="true">
            <span className={styles.parkCountFill} />
          </span>
          <span className={styles.parkCountEnd}>≥21 處滿分</span>
        </div>
        <p className={styles.guideNote}>縣市分數改用該市校正門檻。</p>
      </section>

      {/* 6. 全國 vs 縣市 */}
      <section aria-label="全國分數與縣市分數">
        <SectionTitle>全國分數與縣市分數</SectionTitle>
        <div className={styles.tableWrap}>
          <table className={`${styles.guideTable} ${styles.compareTable}`}>
            <thead>
              <tr><th scope="col">項目</th><th scope="col">縣市分數（預設）</th><th scope="col">全國分數</th></tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">門檻來源</th>
                <td>四面向門檻以該市建物分布等百分位錨定校正（切點落在與臺北市相同的百分位，階梯與權重不變）</td>
                <td>全國統一門檻（依臺北市高密度校正）</td>
              </tr>
              <tr><th scope="row">反映什麼</th><td>在該市內的相對位置</td><td>跨市可直接比較</td></tr>
              <tr><th scope="row">何時顯示</th><td>預設顯示</td><td>設定開啟「同時顯示全國分數」後一併顯示</td></tr>
              <tr><th scope="row">排序／篩選／找房</th><td>以縣市分數為主</td><td>跨市找房排序改用全國分數</td></tr>
              <tr><th scope="row">災害與嫌惡扣分</th><td colSpan={2}>兩種分數相同、不校正</td></tr>
              <tr><th scope="row">臺北市／基隆市</th><td colSpan={2}>臺北市兩種分數相同；基隆無逐棟資料，僅顯示全國分數</td></tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* 7. 自然災害 */}
      <section aria-label="自然災害扣分">
        <SectionTitle badge="共用上限 −20">自然災害扣分</SectionTitle>
        <div className={styles.tableWrap}>
          <table className={styles.guideTable}>
            <thead>
              <tr><th scope="col">項目</th><th scope="col">條件</th><th scope="col">扣分</th></tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row" rowSpan={3}>淹水（最嚴重情境）</th>
                <td>臺北市時雨量 78.8／100／130 mm/h</td><td>−8／−12／−16</td>
              </tr>
              <tr><td>其他縣市 24 小時累積雨量 200／350／500／650 mm</td><td>−8／−12／−16／−20</td></tr>
              <tr><td>積水深度加扣</td><td>最多 −4</td></tr>
              <tr><th scope="row">活動斷層</th><td>距斷層線 ≤100m／≤300m／≤500m</td><td>−8／−4／−1</td></tr>
              <tr><th scope="row">土壤液化</th><td>高／中／低潛勢</td><td>−8／−4／−1</td></tr>
              <tr><th scope="row">土石流</th><td>影響範圍內 Risk 高／中／低</td><td>−8／−4／−1</td></tr>
              <tr><th scope="row">山崩與地滑地質敏感區</th><td>位於區內</td><td>−6</td></tr>
            </tbody>
          </table>
        </div>
        <p className={styles.guideNote}>
          五項相加共用上限 −20。液化不在分析範圍內或圖資未提供者標「無資料」、不扣分；
          土石流面外與敏感區外為無此風險，不扣分。圖資為 1:25,000 初級精度，僅供環境參考，非個案鑑定。
        </p>
      </section>

      {/* 8. 嫌惡設施 */}
      <section aria-label="嫌惡設施扣分">
        <SectionTitle badge="合計上限 −15">嫌惡設施扣分</SectionTitle>
        <div className={styles.tableWrap}>
          <table className={styles.guideTable}>
            <thead>
              <tr><th scope="col">組別</th><th scope="col">≤100m</th><th scope="col">≤300m</th><th scope="col">≤500m</th></tr>
            </thead>
            <tbody>
              <tr><th scope="row">標準組</th><td>−15</td><td>−8</td><td>−3</td></tr>
              <tr><th scope="row">高壓電塔組（輕級距）</th><td>−8</td><td>−4</td><td>−1</td></tr>
              <tr><th scope="row">寺廟／宮廟組（輕級距）</th><td>−8</td><td>−4</td><td>−1</td></tr>
            </tbody>
          </table>
        </div>
        <p className={styles.guideNote}>
          標準組含加油／加氣站、變電所、殯葬、焚化／廢棄物場、污水處理廠、垃圾掩埋場、瓦斯儲槽／整壓站、納骨塔。
          寺廟／宮廟預設不列入計分，僅在設定開啟「列入嫌惡設施計分」時才扣分；
          各組相加合計上限 −15，&gt;500m 不扣分；機場與矯正機關僅呈現、不計分。
        </p>
      </section>
    </div>
  );
}

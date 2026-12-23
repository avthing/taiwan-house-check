import { GUIDE_DISCLAIMER, GUIDE_INDEX_META, GUIDES } from './guidesData';
import { GuideLayout } from './GuideLayout';
import { GuideSteps } from './GuidePage';
import { GUIDE_INDEX_STEPS } from './guideShots';
import styles from './Guides.module.css';

export function GuidesIndexPage() {
  return (
    <GuideLayout breadcrumbs={[{ label: '首頁', href: '/' }, { label: '買房環境指南' }]}>
      <header className={styles.hero}>
        <p className={styles.eyebrow}>買房前必查・公開環境資料</p>
        <h1 className={styles.title}>{GUIDE_INDEX_META.h1}</h1>
        <p className={styles.lead}>
          先挑地點，再挑房子。這裡整理臺灣九個城市、48,893 棟建物查詢時最常遇到的 {GUIDES.length} 個環境問題：
          從買房注意事項總覽、土壤液化、淹水潛勢、活動斷層、嫌惡設施到 921 前後老屋篩選與學區查詢，
          每篇都可直接一鍵連回互動地圖打開對應圖層。
        </p>
        <p className={styles.meta}>
          <span>更新日期：{GUIDE_INDEX_META.updatedAt}</span>
          <span>共 {GUIDES.length} 篇主題指南</span>
        </p>
      </header>

      <GuideSteps
        steps={GUIDE_INDEX_STEPS}
        href="/map?layers=district-boundary,district-price,price-points,soil-liquefaction"
      />

      <section className={styles.grid} aria-label="主題指南清單">
        {GUIDES.map((guide) => (
          <a key={guide.slug} className={styles.card} href={`/guides/${guide.slug}`}>
            <div>
              <p className={styles.cardCategory}>{guide.category}</p>
              <h2 className={styles.cardTitle}>{guide.shortTitle}</h2>
              <p className={styles.cardBody}>{guide.description}</p>
            </div>
            <span className={styles.cardFoot}>
              閱讀指南（約 {guide.readingMinutes} 分鐘）→
            </span>
          </a>
        ))}
      </section>

      <div className={styles.ctaBox}>
        <p className={styles.ctaTitle}>想直接查看正在考慮的地段？</p>
        <p className={styles.ctaDesc}>
          進入互動地圖，一次開啟實價行情、淹水、土壤液化、活動斷層與嫌惡設施圖層。
        </p>
        <a className={styles.primaryBtn} href="/map">
          進入九縣市查詢地圖
        </a>
      </div>

      <p className={styles.disclaimer}>{GUIDE_DISCLAIMER}</p>
    </GuideLayout>
  );
}

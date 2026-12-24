import type { ReactNode } from 'react';
import { usePageAnalytics } from '../analytics/usePageAnalytics';
import { ConsentBanner } from '../consent/ConsentControls';
import { GUIDE_SITE_NAME } from './guidesData';
import styles from './Guides.module.css';

type BreadcrumbItem = {
  label: string;
  href?: string;
};

type GuideLayoutProps = {
  page?: 'guides' | 'trends';
  breadcrumbs: readonly BreadcrumbItem[];
  children: ReactNode;
};

export function GuideLayout({ page = 'guides', breadcrumbs, children }: GuideLayoutProps) {
  usePageAnalytics(page);
  return (
    <div className={styles.page} data-theme="survey-a">
      <header className={styles.header}>
        <a className={styles.brand} href="/">
          {GUIDE_SITE_NAME}
        </a>
        <nav className={styles.nav} aria-label="主要導覽">
          <a href="/guides/">買房環境指南</a>
          <a href="/trends">房價走勢</a>
          <a href="/sources">資料來源</a>
          <a href="/privacy">隱私聲明</a>
          <a className={styles.navCta} href="/map">
            進入地圖
          </a>
        </nav>
      </header>

      <main className={styles.main}>
        <nav className={styles.breadcrumb} aria-label="麵包屑導覽">
          {breadcrumbs.map((item, idx) => (
            <span key={`${item.label}-${idx}`}>
              {idx > 0 && <span aria-hidden="true"> / </span>}
              {item.href ? (
                <a href={item.href}>{item.label}</a>
              ) : (
                <span aria-current="page">{item.label}</span>
              )}
            </span>
          ))}
        </nav>
        {children}
      </main>

      <footer className={styles.footer}>
        <span>{GUIDE_SITE_NAME}</span>
        <a href="/">首頁介紹</a>
        <a href="/guides/">買房環境指南</a>
        <a href="/sources">資料來源</a>
        <a href="/privacy">隱私聲明</a>
        <a href="https://barstudio.dev/">由 BarStudio 製作</a>
        <span>圖資與評分僅供參考，非估價或買賣建議。</span>
      </footer>
      <ConsentBanner />
    </div>
  );
}

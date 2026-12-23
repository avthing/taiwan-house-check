import '../styles/tokens.css';
import { StrictMode } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { TrendsPage } from './TrendsPage';
import type { TrendsPageProps } from './TrendsPage';

// 頁面內容與資料都在建置時寫進 HTML（scripts/prerender-seo.ts），這裡只接手互動。
const container = document.getElementById('root');
const payload = document.getElementById('trends-data')?.textContent;
if (container && payload) {
  hydrateRoot(
    container,
    <StrictMode>
      <TrendsPage {...(JSON.parse(payload) as TrendsPageProps)} />
    </StrictMode>,
  );
}

// @vitest-environment jsdom
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { renderToString } from 'react-dom/server';
import { act, createElement } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CONSENT_KEY } from '../src/consent/consent';
import {
  buildGuideJsonLd,
  buildGuidesIndexJsonLd,
  GUIDE_CANONICAL_ORIGIN,
  GUIDE_CITIES,
  GUIDE_DISCLAIMER,
  GUIDES,
} from '../src/guides/guidesData';
import {
  buildCityMapHref,
  FaqAccordion,
  getChecklistStorageKey,
  GuidePage,
  InteractiveChecklist,
} from '../src/guides/GuidePage';
import { GuidesIndexPage } from '../src/guides/GuidesIndexPage';
import { GUIDE_STEPS } from '../src/guides/guideShots';
import { decodeUrlSearch } from '../src/store/urlCodec';
import { GUIDE_SLUGS } from '../worker';

describe('guidesData 單一資料來源', () => {
  it('slug 唯一且與 worker/index.ts GUIDE_SLUGS 完全一致', () => {
    const slugs = GUIDES.map((g) => g.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    expect(slugs).toEqual([...GUIDE_SLUGS]);
  });

  it('每篇指南皆有標題、描述、H1、檢核清單、FAQ 與合法相關連結', () => {
    const slugSet = new Set(GUIDES.map((g) => g.slug));
    for (const guide of GUIDES) {
      expect(guide.title.length).toBeGreaterThan(5);
      expect(guide.title.endsWith('｜台灣買房環境查詢地圖')).toBe(true);
      expect(guide.description.length).toBeGreaterThan(20);
      expect(guide.h1.length).toBeGreaterThan(5);
      expect(guide.checklist.length).toBeGreaterThanOrEqual(3);
      expect(guide.faqs.length).toBeGreaterThanOrEqual(1);
      for (const related of guide.relatedSlugs) {
        expect(slugSet.has(related)).toBe(true);
      }
      // 文案紅線：不宣稱提供估價或買賣建議
      expect(GUIDE_DISCLAIMER).toContain('非房屋估價');
    }
  });

  it('每個 mapCta 與各縣市快捷連結都能被 urlCodec.decodeUrlSearch 合法解碼', () => {
    for (const guide of GUIDES) {
      const mainUrl = new URL(guide.mapCta.href, GUIDE_CANONICAL_ORIGIN);
      expect(mainUrl.pathname).toBe('/map');
      expect(() => decodeUrlSearch(mainUrl.search)).not.toThrow();

      for (const city of GUIDE_CITIES) {
        const cityHref = buildCityMapHref(city.id, guide.mapCta.cityQuery);
        const cityUrl = new URL(cityHref, GUIDE_CANONICAL_ORIGIN);
        expect(cityUrl.pathname).toBe('/map');
        const decoded = decodeUrlSearch(cityUrl.search);
        expect(decoded.cityId).toBe(city.id);
      }
    }
  });

  it('每篇指南都有操作步驟，且桌機與手機截圖檔都在', () => {
    expect(Object.keys(GUIDE_STEPS).sort()).toEqual(GUIDES.map((g) => g.slug).sort());
    for (const step of Object.values(GUIDE_STEPS).flat()) {
      for (const device of ['desktop', 'mobile']) {
        expect(existsSync(path.resolve('public/guide-shots', `${step.shot}-${device}.webp`))).toBe(true);
      }
    }
  });

  it('JSON-LD 結構化資料包含 BreadcrumbList、Article 與 FAQPage', () => {
    const indexLd = buildGuidesIndexJsonLd() as { '@graph': Array<{ '@type': string }> };
    expect(indexLd['@graph'].map((node) => node['@type'])).toContain('BreadcrumbList');

    for (const guide of GUIDES) {
      const ld = buildGuideJsonLd(guide) as { '@graph': Array<{ '@type': string }> };
      const types = ld['@graph'].map((node) => node['@type']);
      expect(types).toContain('BreadcrumbList');
      expect(types).toContain('Article');
      expect(types).toContain('FAQPage');
    }
  });
});

describe('Guide 元件與預渲染互動', () => {
  afterEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('GuidesIndexPage SSR 輸出包含所有指南連結與免責聲明', () => {
    const html = renderToString(createElement(GuidesIndexPage));
    expect(html).toContain('買房環境指南');
    for (const guide of GUIDES) {
      expect(html).toContain(`/guides/${guide.slug}`);
    }
    expect(html).toContain('參考值');
    expect(html).not.toContain('/guide-shots/'); // 截圖只放在各篇指南
  });

  it('學區指南的縣市快捷不含沒有學區資料的基隆市', () => {
    const guide = GUIDES.find((g) => g.slug === 'school-district')!;
    const html = renderToString(createElement(GuidePage, { guide }));
    expect(html).toContain('city=hsinchucounty');
    expect(html).not.toContain('city=keelung');
  });

  it('FaqAccordion 初始 HTML 直接暴露全部問題與答案', () => {
    const faqs = GUIDES[0].faqs;
    const html = renderToString(createElement(FaqAccordion, { faqs }));
    for (const faq of faqs) {
      expect(html).toContain(faq.question);
      expect(html).toContain(faq.answer);
    }
  });

  it('InteractiveChecklist 勾選會寫入 localStorage 並於重掛載後還原', async () => {
    const items = ['項目一', '項目二'];
    const slug = 'test-guide';
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);

    await act(async () => {
      root.render(createElement(InteractiveChecklist, { slug, items }));
    });
    const checkbox = host.querySelector('input[type="checkbox"]') as HTMLInputElement;
    await act(async () => {
      checkbox.click();
    });
    expect(window.localStorage.getItem(getChecklistStorageKey(slug))).toBe(JSON.stringify([true, false]));

    await act(async () => {
      root.unmount();
    });

    const root2 = createRoot(host);
    await act(async () => {
      root2.render(createElement(InteractiveChecklist, { slug, items }));
    });
    const restored = host.querySelector('input[type="checkbox"]') as HTMLInputElement;
    expect(restored.checked).toBe(true);
    await act(async () => {
      root2.unmount();
    });
  });

  it('localStorage 不可用時 InteractiveChecklist 降級為記憶體狀態且不拋錯', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('storage blocked');
    });

    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);

    await act(async () => {
      root.render(createElement(InteractiveChecklist, { slug: 'blocked', items: ['甲'] }));
    });
    const checkbox = host.querySelector('input[type="checkbox"]') as HTMLInputElement;
    await act(async () => {
      checkbox.click();
    });
    expect(checkbox.checked).toBe(true);
    await act(async () => {
      root.unmount();
    });
  });

  it('每篇 GuidePage 的 SSR 輸出都含客觀免責聲明且不含估價／買賣建議禁用詞', () => {
    const forbidden = ['估價結果', '建議購買', '保證增值', '穩賺'];
    for (const guide of GUIDES) {
      const html = renderToString(createElement(GuidePage, { guide }));
      expect(html).toContain(GUIDE_DISCLAIMER);
      for (const word of forbidden) {
        expect(html).not.toContain(word);
      }
    }
  });

  it('預先寫入 consent 與 checklist 後進行 hydrateRoot 不產生 hydration 錯誤警告', async () => {
    const guide = GUIDES[0];
    const ssrHtml = renderToString(createElement(GuidePage, { guide }));
    const host = document.createElement('div');
    host.innerHTML = ssrHtml;
    document.body.appendChild(host);

    window.localStorage.setItem(
      CONSENT_KEY,
      JSON.stringify({ choice: 'granted', at: '2026-12-19T00:00:00.000Z' }),
    );
    window.localStorage.setItem(
      getChecklistStorageKey(guide.slug),
      JSON.stringify(guide.checklist.map((_, i) => i === 0)),
    );

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    let root: ReturnType<typeof hydrateRoot> | undefined;
    await act(async () => {
      root = hydrateRoot(host, createElement(GuidePage, { guide }));
    });
    expect(errorSpy).not.toHaveBeenCalled();
    const firstBox = host.querySelector('input[type="checkbox"]') as HTMLInputElement;
    expect(firstBox.checked).toBe(true);

    await act(async () => {
      root?.unmount();
    });
  });
});

describe('建置產物驗證（dist 存在時檢查）', () => {
  const distDir = path.resolve('dist');
  const shouldRun = existsSync(path.join(distDir, 'guides', 'index.html'));

  it.skipIf(!shouldRun)('dist/robots.txt、dist/og-default.png、dist/sitemap.xml 皆存在且內容正確', () => {
    const robots = readFileSync(path.join(distDir, 'robots.txt'), 'utf-8');
    expect(robots).toContain('Disallow: /api/');
    expect(robots).toContain(`Sitemap: ${GUIDE_CANONICAL_ORIGIN}/sitemap.xml`);
    expect(existsSync(path.join(distDir, 'og-default.png'))).toBe(true);
    expect(existsSync(path.join(distDir, 'favicon.svg'))).toBe(true);

    const sitemap = readFileSync(path.join(distDir, 'sitemap.xml'), 'utf-8');
    for (const loc of [
      `${GUIDE_CANONICAL_ORIGIN}/`,
      `${GUIDE_CANONICAL_ORIGIN}/map`,
      `${GUIDE_CANONICAL_ORIGIN}/guides/`,
      ...GUIDES.map((g) => `${GUIDE_CANONICAL_ORIGIN}/guides/${g.slug}`),
      `${GUIDE_CANONICAL_ORIGIN}/sources`,
      `${GUIDE_CANONICAL_ORIGIN}/privacy`,
    ]) {
      expect(sitemap).toContain(`<loc>${loc}</loc>`);
    }
    expect(sitemap).toMatch(/<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/);
  });

  it.skipIf(!shouldRun)('每份 dist/guides/*.html 皆含非空 SSR 內文、canonical 與合法 JSON-LD', () => {
    const files = ['index.html', ...GUIDES.map((g) => `${g.slug}.html`)];
    const titles = new Set<string>();
    for (const file of files) {
      const html = readFileSync(path.join(distDir, 'guides', file), 'utf-8');
      expect(html).not.toContain('<div id="root"></div>');
      expect(html).toContain(`rel="canonical"`);
      expect(html).toContain(GUIDE_CANONICAL_ORIGIN);
      expect(html).toContain('property="og:image:width" content="1200"');
      expect(html).toContain('property="og:image:height" content="630"');
      expect(html).toContain('rel="icon" type="image/svg+xml" href="/favicon.svg"');

      const titleMatch = html.match(/<title>([^<]+)<\/title>/);
      expect(titleMatch?.[1]).toBeTruthy();
      expect(titles.has(titleMatch![1])).toBe(false);
      titles.add(titleMatch![1]);

      const ldMatch = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
      expect(ldMatch?.[1]).toBeTruthy();
      expect(() => JSON.parse(ldMatch![1])).not.toThrow();
    }
  });
});

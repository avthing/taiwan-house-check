/**
 * Build-time SEO 預渲染腳本（scripts/prerender-seo.ts）。
 *
 * 在 `vite build` 之後執行，免裝 Playwright 瀏覽器、零新增 npm 套件：
 * 1. 使用 Vite createServer + ssrLoadModule + react-dom/server renderToString
 *    將 `/guides/`、各篇 `/guides/<slug>`、`/sources.html`、`/privacy.html`
 *    輸出為含完整中文內文、canonical、OG、Twitter Card 與 JSON-LD 的靜態 HTML。
 * 2. 瀏覽器載入後由 React hydrateRoot 接手所有互動。
 * 3. 自動產生 `dist/sitemap.xml`（與 guidesData.ts 同源）。
 *
 * 若缺少必要的建置模板檔（例如 dist/guides.html），立即以非零 exit code 終止。
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { createServer } from 'vite';
import type { ViteDevServer } from 'vite';
import type { CityTrends } from '../src/trends/trendsData.ts';

const DIST_DIR = path.resolve('dist');
const GUIDES_OUT_DIR = path.join(DIST_DIR, 'guides');
const CANONICAL_ORIGIN = 'https://taiwan-house-check.barstudio.dev';
const OG_IMAGE = `${CANONICAL_ORIGIN}/og-default.png`;

function escapeHtmlAttr(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function escapeHtmlText(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function escapeJsonLd(data: unknown): string {
  return JSON.stringify(data).replaceAll('<', '\\u003c');
}

function requireTemplate(filePath: string): string {
  if (!existsSync(filePath)) {
    throw new Error(`找不到必要的預渲染模板檔：${filePath}（請先執行 vite build）`);
  }
  return readFileSync(filePath, 'utf-8');
}

function injectRootHtml(template: string, appHtml: string): string {
  const marker = '<div id="root"></div>';
  if (!template.includes(marker)) {
    throw new Error('模板檔缺少 <div id="root"></div>，無法注入預渲染 HTML。');
  }
  return template.replace(marker, () => `<div id="root">${appHtml}</div>`);
}

function buildGuideHeadTags(opts: {
  title: string;
  description: string;
  canonical: string;
  ogType: 'website' | 'article';
  jsonLd: unknown;
}): string {
  return [
    `<title>${escapeHtmlText(opts.title)}</title>`,
    `<meta name="description" content="${escapeHtmlAttr(opts.description)}" />`,
    `<link rel="canonical" href="${escapeHtmlAttr(opts.canonical)}" />`,
    `<meta property="og:type" content="${opts.ogType}" />`,
    '<meta property="og:locale" content="zh_TW" />',
    '<meta property="og:site_name" content="台灣買房環境查詢地圖" />',
    `<meta property="og:title" content="${escapeHtmlAttr(opts.title)}" />`,
    `<meta property="og:description" content="${escapeHtmlAttr(opts.description)}" />`,
    `<meta property="og:url" content="${escapeHtmlAttr(opts.canonical)}" />`,
    `<meta property="og:image" content="${escapeHtmlAttr(OG_IMAGE)}" />`,
    '<meta property="og:image:width" content="1200" />',
    '<meta property="og:image:height" content="630" />',
    `<meta property="og:image:alt" content="${escapeHtmlAttr(opts.title)}" />`,
    '<meta name="twitter:card" content="summary_large_image" />',
    `<meta name="twitter:title" content="${escapeHtmlAttr(opts.title)}" />`,
    `<meta name="twitter:description" content="${escapeHtmlAttr(opts.description)}" />`,
    `<meta name="twitter:image" content="${escapeHtmlAttr(OG_IMAGE)}" />`,
    `<script type="application/ld+json">${escapeJsonLd(opts.jsonLd)}</script>`,
  ].join('\n    ');
}

function renderGuideDocument(
  template: string,
  slug: string,
  headTags: string,
  appHtml: string,
): string {
  let html = template;
  html = html.replace(/<title>[\s\S]*?<\/title>\s*/i, '');
  html = html.replace(/<meta\s+name="description"[^>]*>\s*/i, '');
  html = html.replace('</head>', () => `    ${headTags}\n  </head>`);
  html = html.replace(
    /data-guide-slug="[^"]*"/,
    () => `data-guide-slug="${escapeHtmlAttr(slug)}"`,
  );
  html = injectRootHtml(html, appHtml);
  return html;
}

function buildSitemapXml(
  guides: ReadonlyArray<{ slug: string; updatedAt: string }>,
  defaultLastmod: string,
  trends: ReadonlyArray<{ loc: string; lastmod: string }> = [],
): string {
  const entries: Array<{ loc: string; lastmod: string; changefreq: string; priority: string }> = [
    { loc: `${CANONICAL_ORIGIN}/`, lastmod: defaultLastmod, changefreq: 'weekly', priority: '1.0' },
    { loc: `${CANONICAL_ORIGIN}/map`, lastmod: defaultLastmod, changefreq: 'weekly', priority: '0.9' },
    { loc: `${CANONICAL_ORIGIN}/guides/`, lastmod: defaultLastmod, changefreq: 'weekly', priority: '0.9' },
    ...guides.map((g) => ({
      loc: `${CANONICAL_ORIGIN}/guides/${g.slug}`,
      lastmod: g.updatedAt,
      changefreq: 'monthly',
      priority: '0.8',
    })),
    ...trends.map((t) => ({ ...t, changefreq: 'monthly', priority: '0.7' })),
    { loc: `${CANONICAL_ORIGIN}/sources`, lastmod: defaultLastmod, changefreq: 'monthly', priority: '0.5' },
    { loc: `${CANONICAL_ORIGIN}/privacy`, lastmod: defaultLastmod, changefreq: 'yearly', priority: '0.3' },
  ];

  const urls = entries
    .map(
      (entry) =>
        `  <url>\n    <loc>${escapeHtmlText(entry.loc)}</loc>\n    <lastmod>${entry.lastmod}</lastmod>\n    <changefreq>${entry.changefreq}</changefreq>\n    <priority>${entry.priority}</priority>\n  </url>`,
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

/**
 * 房價走勢：/trends、每縣市與每行政區各一頁，資料與摘要直接寫進 HTML。
 * 回傳要收進 sitemap 的網址（樣本太少的頁面照樣產出，但不收）。
 */
async function prerenderTrends(vite: ViteDevServer, template: string) {
  const { CITY_CONFIGS } = await vite.ssrLoadModule('/src/cityConfig.ts');
  const { TrendsPage } = await vite.ssrLoadModule('/src/trends/TrendsPage.tsx');
  const { trendsMeta, trendsPath } = await vite.ssrLoadModule('/src/trends/trendsData.ts');
  const sitemap: Array<{ loc: string; lastmod: string }> = [];
  let pages = 0;

  function writePage(file: string, urlPath: string, cityId: string, district: string | null, data: CityTrends | null) {
    const cityName = CITY_CONFIGS.find((c: { id: string }) => c.id === cityId).name;
    const meta = trendsMeta(cityName, data, district);
    const canonical = `${CANONICAL_ORIGIN}${urlPath}`;
    const props = { cityId, district, data };
    const html = renderGuideDocument(
      template,
      'trends',
      buildGuideHeadTags({
        title: meta.title,
        description: meta.description,
        canonical,
        ogType: 'website',
        jsonLd: {
          '@context': 'https://schema.org',
          '@type': 'WebPage',
          name: meta.title,
          description: meta.description,
          url: canonical,
        },
      }),
      renderToString(createElement(TrendsPage, props)),
    ).replace('</body>', () => `<script type="application/json" id="trends-data">${escapeJsonLd(props)}</script>\n  </body>`);
    const target = path.join(DIST_DIR, 'trends', file);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, html, 'utf-8');
    pages += 1;
    if (data && meta.summary) sitemap.push({ loc: canonical, lastmod: data.generatedAt });
  }

  for (const { id } of CITY_CONFIGS) {
    const source = path.resolve('public', 'trends', `${id}.json`);
    const data = existsSync(source) ? (JSON.parse(readFileSync(source, 'utf-8')) as CityTrends) : null;
    if (id === CITY_CONFIGS[0].id) writePage('index.html', trendsPath(), id, null, data);
    writePage(`${id}.html`, trendsPath(id), id, null, data);
    for (const district of data?.districts ?? []) {
      // 區名會成為檔名，擋掉路徑字元。
      if (/[\\/.]/.test(district.name)) throw new Error(`走勢資料的行政區名稱不合法：${id} ${district.name}`);
      writePage(path.join(id, `${district.name}.html`), trendsPath(id, district.name), id, district.name, data);
    }
  }
  return { sitemap, pages };
}

async function main() {
  const guidesTemplatePath = path.join(DIST_DIR, 'guides.html');
  const sourcesTemplatePath = path.join(DIST_DIR, 'sources.html');
  const privacyTemplatePath = path.join(DIST_DIR, 'privacy.html');

  const trendsTemplatePath = path.join(DIST_DIR, 'trends.html');
  const trendsTemplate = requireTemplate(trendsTemplatePath);
  const guidesTemplate = requireTemplate(guidesTemplatePath);
  const sourcesTemplate = requireTemplate(sourcesTemplatePath);
  const privacyTemplate = requireTemplate(privacyTemplatePath);

  const vite = await createServer({
    server: { middlewareMode: true, hmr: false, ws: false },
    appType: 'custom',
    logLevel: 'error',
    optimizeDeps: { noDiscovery: true },
  });

  try {
    const guidesDataMod = await vite.ssrLoadModule('/src/guides/guidesData.ts');
    const guidesIndexMod = await vite.ssrLoadModule('/src/guides/GuidesIndexPage.tsx');
    const guidePageMod = await vite.ssrLoadModule('/src/guides/GuidePage.tsx');
    const sourcesPageMod = await vite.ssrLoadModule('/src/sources/SourcesPage.tsx');
    const privacyPageMod = await vite.ssrLoadModule('/src/privacy/PrivacyPage.tsx');

    const {
      GUIDES,
      GUIDE_INDEX_META,
      buildGuideJsonLd,
      buildGuidesIndexJsonLd,
      getGuideCanonicalUrl,
    } = guidesDataMod;

    mkdirSync(GUIDES_OUT_DIR, { recursive: true });

    // 1. 預渲染 /guides/index.html
    const indexAppHtml = renderToString(createElement(guidesIndexMod.GuidesIndexPage));
    const indexHtml = renderGuideDocument(
      guidesTemplate,
      'index',
      buildGuideHeadTags({
        title: GUIDE_INDEX_META.title,
        description: GUIDE_INDEX_META.description,
        canonical: GUIDE_INDEX_META.canonical,
        ogType: 'website',
        jsonLd: buildGuidesIndexJsonLd(),
      }),
      indexAppHtml,
    );
    writeFileSync(path.join(GUIDES_OUT_DIR, 'index.html'), indexHtml, 'utf-8');

    // 2. 預渲染各篇 /guides/<slug>.html
    for (const guide of GUIDES) {
      const appHtml = renderToString(createElement(guidePageMod.GuidePage, { guide }));
      const pageHtml = renderGuideDocument(
        guidesTemplate,
        guide.slug,
        buildGuideHeadTags({
          title: guide.title,
          description: guide.description,
          canonical: getGuideCanonicalUrl(guide.slug),
          ogType: 'article',
          jsonLd: buildGuideJsonLd(guide),
        }),
        appHtml,
      );
      writeFileSync(path.join(GUIDES_OUT_DIR, `${guide.slug}.html`), pageHtml, 'utf-8');
    }

    // 3. 預渲染 /sources.html 與 /privacy.html
    const sourcesAppHtml = renderToString(createElement(sourcesPageMod.SourcesPage));
    writeFileSync(sourcesTemplatePath, injectRootHtml(sourcesTemplate, sourcesAppHtml), 'utf-8');

    const privacyAppHtml = renderToString(createElement(privacyPageMod.PrivacyPage));
    writeFileSync(privacyTemplatePath, injectRootHtml(privacyTemplate, privacyAppHtml), 'utf-8');

    // 移除暫時的頂層 dist/guides.html 模板，保留 dist/guides/index.html 與各篇 HTML
    rmSync(guidesTemplatePath, { force: true });

    const trends = await prerenderTrends(vite, trendsTemplate);
    rmSync(trendsTemplatePath, { force: true });

    // 4. 產生 dist/sitemap.xml
    const sitemapXml = buildSitemapXml(GUIDES, GUIDE_INDEX_META.updatedAt, trends.sitemap);
    writeFileSync(path.join(DIST_DIR, 'sitemap.xml'), sitemapXml, 'utf-8');

    console.log(
      `[prerender-seo] 已預渲染 /guides/index.html、${GUIDES.length} 篇主題頁、/sources.html、/privacy.html、${trends.pages} 個走勢頁（${trends.sitemap.length} 個進 sitemap），並產出 dist/sitemap.xml`,
    );
  } finally {
    await vite.close();
  }
}

main().catch((err) => {
  console.error('[prerender-seo] 預渲染失敗：', err);
  process.exit(1);
});

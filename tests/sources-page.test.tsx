// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import packageJson from '../package.json';
import release from '../release.json';
import { IntroPage } from '../src/intro/IntroPage';
import { SourcesPage } from '../src/sources/SourcesPage';
import { cities, otherAssets, packages, RELEASE_DATE, topics } from '../src/sources/sourcesData';

function parse(markup: string): Document {
  return new DOMParser().parseFromString(markup, 'text/html');
}

function expectHttps(value: string) {
  const url = new URL(value);
  expect(url.protocol, value).toBe('https:');
  expect(url.hostname, value).not.toBe('');
}

describe('資料來源頁資料', () => {
  it.each(topics)('$title 的來源、授權、逐城狀態與連結均有有效值', (topic) => {
    for (const source of topic.sources) {
      expect(source.name.trim()).not.toBe('');
      expect(source.provider.trim()).not.toBe('');
      if (source.licenseId) {
        expect(source.licenseUrl).toBeDefined();
        expectHttps(source.licenseUrl);
      } else {
        expect(['unavailable', 'unverified']).toContain(source.status);
      }
      if (source.sourceUrl) expectHttps(source.sourceUrl);
    }
    for (const { byCity } of topic.coverage) {
      expect(Object.keys(byCity).sort()).toEqual(cities.map(([id]) => id).sort());
      for (const item of Object.values(byCity)) {
        if (item.url) expectHttps(item.url);
      }
    }
  });

  it('頁面的版本日期和 release.json 九市 releaseId 一致', () => {
    expect(release.cities.map(({ id }) => id).sort()).toEqual(cities.map(([id]) => id).sort());
    expect(release.cities).toHaveLength(9);
    const dates = release.cities.map(({ id, releaseId }) => {
      const match = releaseId.match(/-(\d{8})$/);
      expect(match, `${id} 的 releaseId 應以 YYYYMMDD 結尾：${releaseId}`).not.toBeNull();
      return [id, match![1]];
    });
    expect(new Set(dates.map(([, date]) => date)).size,
      `release.json 九市日期不一致：${dates.map(([id, date]) => `${id}=${date}`).join('、')}`).toBe(1);
    expect(dates[0][1], 'release.json 已改版，請同步資料來源頁日期').toBe(RELEASE_DATE.replaceAll('-', ''));
    const page = parse(renderToStaticMarkup(<SourcesPage />));
    expect(page.querySelector('time')?.textContent).toBe(RELEASE_DATE);
    expect(page.querySelector('time')?.getAttribute('datetime')).toBe(RELEASE_DATE);
  });

  it('套件清單與直接依賴雙向同步，版本與授權逐筆對照已安裝套件', () => {
    expect(packages.map(({ name }) => name).sort()).toEqual(Object.keys(packageJson.dependencies).sort());
    for (const pkg of packages) {
      const installed = JSON.parse(readFileSync(resolve('node_modules', pkg.name, 'package.json'), 'utf8'));
      expect(pkg.version, `${pkg.name} 版本需同步`).toBe(installed.version);
      expect(pkg.licenseId, `${pkg.name} 授權需同步`).toBe(installed.license);
    }
    for (const { url, licenseUrl } of [...packages, ...otherAssets]) {
      expectHttps(url);
      expectHttps(licenseUrl);
    }
  });

  it('列出八縣市學區資料的來源、授權與學年度', () => {
    const schools = topics.flatMap(({ sources }) => sources).filter(({ name }) => name.includes('學區'));
    expect(schools).toHaveLength(16);
    expect(schools.slice(0, 4).map(({ sourceUrl }) => sourceUrl?.split('/').pop())).toEqual(['121151', '121151', '124829', '172893']);
    for (const [index, source] of schools.entries()) {
      expect(source.name).toContain('115 學年度');
      // 雙北是開放資料，其他六縣市是政府公告。
      expect(source.licenseId).toBe(index < 4 ? '政府資料開放授權第 1 版' : '政府公告（著作權法第 9 條）');
    }
  });

  it('技術文件列出 TDX 與程式採用的災害圖資', () => {
    const docs = readFileSync(resolve('docs/data-sources.md'), 'utf8');
    expect(docs).toMatch(/\|.*交通部.*TDX.*tdx\.transportdata\.tw.*\|/);
    expect(docs).toMatch(/\|.*土石流潛勢溪流.*J73.*\|/);
    expect(docs).toMatch(/\|.*山崩與地滑地質敏感區.*27744.*\|/);
    expect(docs).not.toContain('mrt-exits-tdx-pending');
  });
});

describe('資料來源頁與站內入口', () => {
  it('呈現五個主題、聲明與第三方清單，逐城表預設收合並以文字標出缺口', () => {
    const page = parse(renderToStaticMarkup(<SourcesPage />));
    expect(Array.from(page.querySelectorAll('h1'), (h1) => h1.textContent)).toEqual(['資料從哪裡來']);
    const headings = Array.from(page.querySelectorAll('h2'), (h2) => h2.textContent);
    expect(headings).toEqual(['使用這些資料前', '房價與建物', '交通', '生活機能', '風險與災害', '地圖底圖', '使用的開源套件與資產']);
    expect(page.getElementById('sources-notice')?.parentElement?.textContent).toContain('非官方網站');
    expect(page.getElementById('sources-notice')?.parentElement?.textContent).toContain('非房屋估價或買賣建議');
    expect(page.querySelector('[aria-labelledby="third-party"][class] tbody')?.children).toHaveLength(packages.length + otherAssets.length);
    expect(page.querySelectorAll('details')).toHaveLength(5);
    expect(page.querySelectorAll('details[open]')).toHaveLength(0);
    expect(page.querySelectorAll('details summary')).toHaveLength(5);
    expect(page.body.textContent).toContain('尚未取得');
    expect(page.body.textContent).toContain('來源待確認');
    expect(page.body.textContent).toContain('臺南市政府公園清單（資料集編號待確認）');
    expect(page.querySelector('a[href*="151937"]')).toBeNull();
  });

  it('外部連結採 HTTPS，另開分頁一律標示且保護 opener', () => {
    const page = parse(renderToStaticMarkup(<SourcesPage />));
    for (const link of page.querySelectorAll('a[href^="http"]')) {
      expectHttps(link.getAttribute('href')!);
      expect(link.getAttribute('target')).toBe('_blank');
      expect(link.getAttribute('rel')?.split(' ')).toEqual(expect.arrayContaining(['noopener', 'noreferrer']));
      expect(link.getAttribute('aria-label')).toMatch(/（另開分頁）$/);
    }
  });

  it('介紹頁尾與資料來源卡都連至 /sources', () => {
    const intro = parse(renderToStaticMarkup(<IntroPage />));
    expect(intro.querySelector('footer a[href="/sources"]')?.textContent).toBe('資料來源');
    expect(intro.querySelector('#stop-4 article a[href="/sources"]')?.textContent).toBe('看完整來源');
  });

});

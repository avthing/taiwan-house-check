import { readFileSync } from 'node:fs';
import { createServer } from 'vite';
import { describe, expect, it } from 'vitest';
import { webAnalyticsBeacon } from '../vite.config';

const PAGES = ['index', 'intro', 'sources', 'privacy', 'guides'];

/** 透過 Vite 實際序列化 HTML，取出信標的 data-cf-beacon 並還原成瀏覽器看到的屬性值。 */
async function renderedBeaconAttrs(page: string, token?: string): Promise<string[]> {
  const server = await createServer({
    configFile: false,
    logLevel: 'silent',
    appType: 'custom',
    server: { middlewareMode: true },
    plugins: [webAnalyticsBeacon(token)],
  });
  try {
    const html = await server.transformIndexHtml('/' + page + '.html', readFileSync(page + '.html', 'utf8'));
    const entities: Record<string, string> = { quot: '"', amp: '&', lt: '<', gt: '>' };
    return [...html.matchAll(/data-cf-beacon="([^"]*)"/g)].map((m) => m[1].replace(
      /&(?:#(\d+)|(quot|amp|lt|gt));/g,
      (_, code?: string, name?: string) => (code ? String.fromCharCode(Number(code)) : entities[name as string]),
    ));
  } finally {
    await server.close();
  }
}

describe('Cloudflare Web Analytics 建置注入', () => {
  it.each(PAGES)('%s.html 原始檔不含信標，未設值時也不注入', async (page) => {
    expect(readFileSync(page + '.html', 'utf8')).not.toContain('cloudflareinsights');
    expect(await renderedBeaconAttrs(page, '   ')).toEqual([]);
    expect(await renderedBeaconAttrs(page)).toEqual([]);
  });

  it.each(PAGES)('%s.html 最終輸出的 data-cf-beacon 還原後是合法 JSON', async (page) => {
    const token = crypto.randomUUID().replaceAll('-', '');
    expect(await renderedBeaconAttrs(page, token)).toEqual([JSON.stringify({ token })]);
  });

  it('特殊字元也只跳脫一次，還原後仍是原值', async () => {
    const marker = crypto.randomUUID() + '"<&>';
    const [attr] = await renderedBeaconAttrs('index', marker);
    expect(JSON.parse(attr)).toEqual({ token: marker });
  });
});

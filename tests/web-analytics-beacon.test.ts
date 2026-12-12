import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { webAnalyticsBeacon } from '../vite.config';

describe('Cloudflare Web Analytics 建置注入', () => {
  it.each(['index', 'intro', 'sources', 'privacy'])('%s.html 只在有設值時注入，屬性安全編碼', (page) => {
    expect(readFileSync(page + '.html', 'utf8')).not.toContain('cloudflareinsights');
    const empty = webAnalyticsBeacon('   ').transformIndexHtml;
    const marker = crypto.randomUUID() + '"<&>';
    const configured = webAnalyticsBeacon(marker).transformIndexHtml;
    if (typeof empty !== 'function' || typeof configured !== 'function') throw new Error('缺少 HTML hook');
    const context = { path: '/' + page + '.html', filename: page + '.html' };
    expect(empty('', context)).toEqual([]);
    const result = configured('', context);
    expect(result).toEqual([expect.objectContaining({
      tag: 'script',
      attrs: {
        defer: true,
        src: 'https://static.cloudflareinsights.com/beacon.min.js',
        'data-cf-beacon': expect.any(String),
      },
    })]);
    if (!Array.isArray(result)) throw new Error('缺少信標標籤');
    const attr = String(result[0].attrs?.['data-cf-beacon']);
    expect(attr).not.toMatch(/["<>]/);
    const decoded = attr.replace(/&#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code)));
    expect(JSON.parse(decoded)).toEqual({ token: marker });
  });
});

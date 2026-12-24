import { resolve } from 'node:path';
import { defineConfig, loadEnv } from 'vite';
import type { Plugin } from 'vite';

export function webAnalyticsBeacon(publicSiteToken?: string): Plugin {
  return {
    name: 'web-analytics-beacon',
    transformIndexHtml() {
      const token = publicSiteToken?.trim();
      if (!token) return [];
      // 屬性值直接給原始 JSON，由 Vite 負責 HTML 跳脫；先自行跳脫會被再跳脫一次，
      // 瀏覽器還原後變成 &#34; 而不是引號，Cloudflare 腳本就解析不了 JSON。
      const config = JSON.stringify({ token });
      return [{
        tag: 'script',
        attrs: {
          defer: true,
          src: 'https://static.cloudflareinsights.com/beacon.min.js',
          'data-cf-beacon': config,
        },
        injectTo: 'body',
      }];
    },
  };
}

export default defineConfig(({ command, mode }) => ({
  plugins: [
    webAnalyticsBeacon(command === 'build' ? loadEnv(mode, process.cwd()).VITE_CF_WA_TOKEN : undefined),
  ],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': 'http://127.0.0.1:8787',
      '/data': 'http://127.0.0.1:8787',
    },
  },
  build: {
    rollupOptions: {
      // 多頁建置：地圖頁（index.html）與封面介紹頁（intro.html）分離，
      // GSAP／Three.js 只進介紹頁 chunk，地圖 bundle 不變重。
      input: {
        main: resolve(__dirname, 'index.html'),
        intro: resolve(__dirname, 'intro.html'),
        sources: resolve(__dirname, 'sources.html'),
        privacy: resolve(__dirname, 'privacy.html'),
        guides: resolve(__dirname, 'guides.html'),
        trends: resolve(__dirname, 'trends.html'),
      },
    },
  },
}));

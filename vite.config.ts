import { resolve } from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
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
      },
    },
  },
});

import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // e2e/ 是 Playwright 測試（npx playwright test），不由 vitest 執行。
    exclude: ['e2e/**', 'node_modules/**', 'dist/**'],
  },
});

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const workflowPath = path.resolve(process.cwd(), '.github/workflows/ci.yml');

describe('GitHub Actions 必過驗證工作流（2.1）', () => {
  const raw = readFileSync(workflowPath, 'utf8');

  it('包含 pull_request 與 push 到 main 的觸發條件', () => {
    expect(raw).toMatch(/^\s*pull_request:/m);
    expect(raw).toMatch(/^\s*push:\s*\r?\n\s*branches:\s*\r?\n\s*-\s*main\b/m);
  });

  it('validate 工作步驟依序執行 npm ci、typecheck、test、build 與資產檢查', () => {
    const order = [
      'npm ci',
      'npm run typecheck',
      'npm test',
      'npm run check:public-output',
      'npm run build',
      'npm run check:assets',
    ];
    let lastIndex = -1;
    for (const cmd of order) {
      const idx = raw.indexOf(cmd);
      expect(idx, `缺少步驟 ${cmd}`).toBeGreaterThan(lastIndex);
      lastIndex = idx;
    }
  });

  it('部署骨架僅在 main 的 push 事件且 validate 通過後才觸發，PR 絕不部署', () => {
    expect(raw).toContain('needs: validate');
    expect(raw).toContain("if: github.event_name == 'push' && github.ref == 'refs/heads/main'");
    expect(raw).not.toMatch(/wrangler\s+(deploy|publish|pages\s+deploy|login)/);
  });

  it('只以 GitHub Secrets 參照憑證且不輸出任何明文權杖', () => {
    expect(raw).toContain('secrets.CLOUDFLARE_API_TOKEN');
    expect(raw).toContain('secrets.CLOUDFLARE_ACCOUNT_ID');
    expect(raw).not.toMatch(/echo\s+.*CLOUDFLARE_API_TOKEN\s*=\s*\$\{\{\s*secrets\./);
  });
});

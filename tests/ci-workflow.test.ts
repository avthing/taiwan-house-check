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

  it('validate 工作步驟依序執行 npm ci、typecheck、test、build、公開輸出閘門與資產檢查', () => {
    const order = [
      'npm ci',
      'npm run typecheck',
      'npm test',
      'npm run build',
      'npm run check:public-output',
      'npm run check:assets',
    ];
    let lastIndex = -1;
    for (const cmd of order) {
      const idx = raw.indexOf(cmd);
      expect(idx, `缺少步驟 ${cmd}`).toBeGreaterThan(lastIndex);
      lastIndex = idx;
    }
  });

  it('僅作驗證閘門，部署改由 Cloudflare Workers Builds 負責且維持唯讀權限', () => {
    // 2026-12-08 決策：移除 Actions 部署骨架（原 task 2.5），改走 Cloudflare Git 整合部署。
    expect(raw).toMatch(/^\s*contents:\s*read\b/m);
    expect(raw).not.toContain('needs: validate');
    expect(raw).not.toMatch(/wrangler\s+(deploy|publish|pages\s+deploy|login)/);
    expect(raw).toContain('Cloudflare Workers Builds');
  });

  it('workflow 不持有任何 Cloudflare 憑證且不輸出任何明文權杖', () => {
    expect(raw).not.toContain('CLOUDFLARE_API_TOKEN');
    expect(raw).not.toContain('CLOUDFLARE_ACCOUNT_ID');
    expect(raw).not.toMatch(/echo\s+.*TOKEN/i);
  });
});

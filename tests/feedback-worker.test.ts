import { beforeEach, describe, expect, it, vi } from 'vitest';
import { handleFeedback, resetFeedbackRateLimitForTests } from '../worker/feedback';
import type { FeedbackEnv, FeedbackFetch } from '../worker/feedback';

/**
 * 回饋表單 Worker endpoint 測試（2026-12-11 新增）：
 * Turnstile siteverify 三重檢查、欄位驗證、honeypot、secrets 缺失、
 * GitHub 開 issue 成功／label 422 退避。fetch 全 mock，不打真實網路。
 */

const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const GITHUB_URL = 'https://api.github.com/repos/avthing/taiwan-house-check/issues';

type MockRoutes = {
  siteverify?: () => Response;
  github?: (init?: RequestInit) => Response;
};

function mockFetch(routes: MockRoutes): FeedbackFetch {
  return vi.fn(async (input: string, init?: RequestInit) => {
    if (input === SITEVERIFY_URL) {
      return routes.siteverify
        ? routes.siteverify()
        : Response.json({ success: true, action: 'feedback', hostname: 'taiwan-house-check.avthing.workers.dev' });
    }
    if (input === GITHUB_URL) {
      return routes.github
        ? routes.github(init)
        : Response.json(
          { html_url: 'https://github.com/avthing/taiwan-house-check/issues/99', number: 99 },
          { status: 201 },
        );
    }
    throw new Error(`unexpected fetch: ${input}`);
  });
}

function makeEnv(fetchFn: FeedbackFetch, overrides: Partial<FeedbackEnv> = {}): FeedbackEnv {
  return {
    TURNSTILE_SECRET: 'test-secret',
    GITHUB_ISSUE_TOKEN: 'test-token',
    FEEDBACK_FETCH: fetchFn,
    ...overrides,
  };
}

function makeRequest(payload: unknown, headers: Record<string, string> = {}): Request {
  return new Request('https://taiwan-house-check.avthing.workers.dev/api/feedback', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '203.0.113.7', ...headers },
    body: typeof payload === 'string' ? payload : JSON.stringify(payload),
  });
}

const VALID_PAYLOAD = {
  type: 'bug',
  message: '永康火車站附近的分數怪怪的',
  contact: 'someone@example.com',
  website: '',
  turnstileToken: 'token-abc',
  pageInfo: {
    url: 'https://taiwan-house-check.avthing.workers.dev/?city=tainan',
    city: '臺南市（tainan）',
    mode: '新手',
    center: '120.25460, 23.03310, zoom 14.9',
    layers: ['district-boundary', 'price-points'],
    selection: '臺南市永康區某路1號（永康區，id b1）',
    viewport: '1440×900',
    userAgent: 'TestBrowser/1.0',
    evil: '不該進 issue 的欄位',
  },
};

beforeEach(() => {
  resetFeedbackRateLimitForTests();
});

describe('POST /api/feedback', () => {
  it('siteverify 通過後開 GitHub issue 並回傳 URL', async () => {
    const fetchFn = mockFetch({});
    const res = await handleFeedback(makeRequest(VALID_PAYLOAD), makeEnv(fetchFn));
    expect(res.status).toBe(201);
    const data = await res.json() as { ok: boolean; issueUrl: string; issueNumber: number };
    expect(data.ok).toBe(true);
    expect(data.issueUrl).toContain('/issues/99');
    expect(data.issueNumber).toBe(99);

    const calls = (fetchFn as ReturnType<typeof vi.fn>).mock.calls as Array<[string, RequestInit]>;
    const githubCall = calls.find(([url]) => url === GITHUB_URL);
    expect(githubCall).toBeTruthy();
    const body = JSON.parse(String(githubCall?.[1].body)) as { title: string; body: string; labels: string[] };
    expect(body.title).toContain('[回饋][回報錯誤]');
    expect(body.title).toContain('永康火車站');
    expect(body.body).toContain('someone@example.com');
    expect(body.body).toContain('臺南市（tainan）');
    expect(body.body).toContain('district-boundary');
    expect(body.body).not.toContain('不該進 issue 的欄位');
    expect(body.labels).toEqual(['feedback', 'bug']);
    const headers = githubCall?.[1].headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer test-token');
  });

  it('siteverify success=false 回 403 且不開 issue', async () => {
    const fetchFn = mockFetch({
      siteverify: () => Response.json({ success: false, 'error-codes': ['invalid-input-response'] }),
    });
    const res = await handleFeedback(makeRequest(VALID_PAYLOAD), makeEnv(fetchFn));
    expect(res.status).toBe(403);
    const calls = (fetchFn as ReturnType<typeof vi.fn>).mock.calls as Array<[string]>;
    expect(calls.some(([url]) => url === GITHUB_URL)).toBe(false);
  });

  it('siteverify action 不符回 403', async () => {
    const fetchFn = mockFetch({
      siteverify: () => Response.json({ success: true, action: 'login', hostname: 'taiwan-house-check.avthing.workers.dev' }),
    });
    const res = await handleFeedback(makeRequest(VALID_PAYLOAD), makeEnv(fetchFn));
    expect(res.status).toBe(403);
  });

  it('siteverify hostname 不在白名單回 403', async () => {
    const fetchFn = mockFetch({
      siteverify: () => Response.json({ success: true, action: 'feedback', hostname: 'evil.example.com' }),
    });
    const res = await handleFeedback(makeRequest(VALID_PAYLOAD), makeEnv(fetchFn));
    expect(res.status).toBe(403);
  });

  it('TURNSTILE_HOSTNAMES 可覆寫白名單', async () => {
    const fetchFn = mockFetch({
      siteverify: () => Response.json({ success: true, action: 'feedback', hostname: 'preview.example.com' }),
    });
    const res = await handleFeedback(
      makeRequest(VALID_PAYLOAD),
      makeEnv(fetchFn, { TURNSTILE_HOSTNAMES: 'preview.example.com, taiwan-house-check.avthing.workers.dev' }),
    );
    expect(res.status).toBe(201);
  });

  it('secrets 缺失回 503 白話訊息，不洩漏細節', async () => {
    const fetchFn = mockFetch({});
    for (const env of [
      makeEnv(fetchFn, { TURNSTILE_SECRET: undefined }),
      makeEnv(fetchFn, { GITHUB_ISSUE_TOKEN: undefined }),
      undefined,
    ]) {
      const res = await handleFeedback(makeRequest(VALID_PAYLOAD), env);
      expect(res.status).toBe(503);
      const data = await res.json() as { ok: boolean; message: string };
      expect(data.ok).toBe(false);
      expect(data.message).not.toContain('test-secret');
      expect(data.message).not.toContain('test-token');
    }
  });

  it('honeypot 有值假裝成功但不打任何上游', async () => {
    const fetchFn = mockFetch({});
    const res = await handleFeedback(
      makeRequest({ ...VALID_PAYLOAD, website: 'https://spam.example.com' }),
      makeEnv(fetchFn),
    );
    expect(res.status).toBe(200);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('欄位驗證：類型不合法、訊息空白、訊息超長、token 缺失', async () => {
    const fetchFn = mockFetch({});
    const env = makeEnv(fetchFn);
    expect((await handleFeedback(makeRequest({ ...VALID_PAYLOAD, type: 'hack' }), env)).status).toBe(400);
    expect((await handleFeedback(makeRequest({ ...VALID_PAYLOAD, message: '   ' }), env)).status).toBe(400);
    expect((await handleFeedback(makeRequest({ ...VALID_PAYLOAD, message: 'x'.repeat(2001) }), env)).status).toBe(400);
    expect((await handleFeedback(makeRequest({ ...VALID_PAYLOAD, contact: 'x'.repeat(201) }), env)).status).toBe(400);
    expect((await handleFeedback(makeRequest({ ...VALID_PAYLOAD, turnstileToken: '' }), env)).status).toBe(403);
    expect((await handleFeedback(makeRequest({ ...VALID_PAYLOAD, turnstileToken: 'x'.repeat(2049) }), env)).status).toBe(403);
  });

  it('content-type 不符回 415，body 過大回 413，JSON 壞掉回 400', async () => {
    const fetchFn = mockFetch({});
    const env = makeEnv(fetchFn);
    const wrongType = new Request('https://taiwan-house-check.avthing.workers.dev/api/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: 'hello',
    });
    expect((await handleFeedback(wrongType, env)).status).toBe(415);
    expect((await handleFeedback(makeRequest('x'.repeat(17 * 1024)), env)).status).toBe(413);
    expect((await handleFeedback(makeRequest('{not json'), env)).status).toBe(400);
  });

  it('GitHub label 不存在回 422 時不帶 label 重送', async () => {
    let githubCalls = 0;
    const fetchFn = mockFetch({
      github: () => {
        githubCalls += 1;
        return githubCalls === 1
          ? Response.json({ message: 'Validation Failed' }, { status: 422 })
          : Response.json(
            { html_url: 'https://github.com/avthing/taiwan-house-check/issues/100', number: 100 },
            { status: 201 },
          );
      },
    });
    const res = await handleFeedback(makeRequest(VALID_PAYLOAD), makeEnv(fetchFn));
    expect(res.status).toBe(201);
    expect(githubCalls).toBe(2);
  });

  it('GitHub 開 issue 失敗回 502，不洩漏上游內容', async () => {
    const fetchFn = mockFetch({
      github: () => Response.json({ message: 'Bad credentials test-token' }, { status: 401 }),
    });
    const res = await handleFeedback(makeRequest(VALID_PAYLOAD), makeEnv(fetchFn));
    expect(res.status).toBe(502);
    const text = await res.text();
    expect(text).not.toContain('test-token');
    expect(text).not.toContain('Bad credentials');
  });

  it('同 IP 頻率限制：第 6 次回 429', async () => {
    const fetchFn = mockFetch({});
    const env = makeEnv(fetchFn);
    for (let i = 0; i < 5; i += 1) {
      expect((await handleFeedback(makeRequest(VALID_PAYLOAD), env)).status).toBe(201);
    }
    expect((await handleFeedback(makeRequest(VALID_PAYLOAD), env)).status).toBe(429);
  });
});

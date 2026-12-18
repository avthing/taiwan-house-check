/**
 * 回饋表單後端（2026-12-11 Barry 拍板）：POST /api/feedback
 *
 * 流程：欄位驗證 → honeypot → 頻率限制 → Turnstile siteverify
 * （success／action／hostname 三重檢查）→ 以 fine-grained PAT 開 GitHub issue。
 *
 * Secrets（Barry 以 `wrangler secret put` 設定，絕不寫進程式碼）：
 * - TURNSTILE_SECRET：Turnstile widget 的 secret key。
 * - GITHUB_ISSUE_TOKEN：GitHub fine-grained PAT，僅 avthing/taiwan-house-check
 *   的 Issues read/write。
 * - TURNSTILE_HOSTNAMES（選填，逗號分隔）：siteverify hostname 白名單；
 *   未設定時只允許正式站。正式環境不可放入 localhost。
 *
 * 任一 secret 未設定時回 503 白話訊息（預覽站無 secrets 不崩潰、不假裝成功）。
 * 任何錯誤回應都不洩漏 secret、token 或上游回應內容。
 */

export type FeedbackFetch = (input: string, init?: RequestInit) => Promise<Response>;

export type FeedbackEnv = {
  TURNSTILE_SECRET?: string;
  TURNSTILE_HOSTNAMES?: string;
  GITHUB_ISSUE_TOKEN?: string;
  /** 測試注入用；正式環境走全域 fetch。 */
  FEEDBACK_FETCH?: FeedbackFetch;
};

export const FEEDBACK_TYPES = {
  bug: '回報錯誤',
  suggestion: '功能建議',
  other: '其他',
} as const;

export type FeedbackType = keyof typeof FEEDBACK_TYPES;

const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const GITHUB_ISSUES_URL = 'https://api.github.com/repos/avthing/taiwan-house-check/issues';
const DEFAULT_HOSTNAMES = ['taiwan-house-check.barstudio.dev', 'taiwan-house-check.avthing.workers.dev'];

const MAX_BODY_BYTES = 16 * 1024;
const MAX_MESSAGE_CHARS = 2000;
const MAX_CONTACT_CHARS = 200;
const MAX_TOKEN_CHARS = 2048;
const SITEVERIFY_TIMEOUT_MS = 10_000;

/**
 * 頻率限制（務實方案）：Workers 無狀態，此為單一 isolate 內的記憶體計數，
 * 同一 IP 10 分鐘內最多 5 次。isolate 重啟即歸零、多 isolate 各自計數，
 * 擋不住分散式濫用；主要防線是 Turnstile，此為第二層緩衝。
 */
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT_MAX = 5;
const rateLimitHits = new Map<string, number[]>();

/** 測試用：清掉頻率限制計數。 */
export function resetFeedbackRateLimitForTests(): void {
  rateLimitHits.clear();
}

function rateLimited(ip: string, now: number): boolean {
  const hits = (rateLimitHits.get(ip) ?? []).filter((t) => now - t < RATE_LIMIT_WINDOW_MS);
  if (hits.length >= RATE_LIMIT_MAX) {
    rateLimitHits.set(ip, hits);
    return true;
  }
  hits.push(now);
  rateLimitHits.set(ip, hits);
  return false;
}

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

function fail(status: number, message: string): Response {
  return json({ ok: false, message }, status);
}

type PageInfo = Record<string, string>;

const PAGE_INFO_LIMITS: Record<string, number> = {
  url: 500,
  city: 64,
  mode: 32,
  center: 64,
  layers: 1000,
  selection: 300,
  viewport: 32,
  userAgent: 300,
};

/** 頁面資訊白名單清洗：只留已知鍵、字串化並截斷，避免任意內容塞進 issue。 */
function sanitizePageInfo(raw: unknown): PageInfo {
  const out: PageInfo = {};
  if (typeof raw !== 'object' || raw === null) return out;
  for (const [key, limit] of Object.entries(PAGE_INFO_LIMITS)) {
    const value = (raw as Record<string, unknown>)[key];
    if (typeof value === 'string' && value.length > 0) {
      out[key] = value.slice(0, limit);
    } else if (Array.isArray(value)) {
      const joined = value
        .filter((v): v is string => typeof v === 'string')
        .slice(0, 50)
        .map((v) => v.slice(0, 64))
        .join(', ');
      if (joined) out[key] = joined.slice(0, limit);
    }
  }
  return out;
}

const PAGE_INFO_LABELS: Record<string, string> = {
  url: '頁面網址',
  city: '城市',
  mode: '模式',
  center: '地圖中心（經度, 緯度, zoom）',
  layers: '已開啟圖層',
  selection: '選取中建物／地點',
  viewport: '視窗尺寸',
  userAgent: '瀏覽器',
};

function buildIssueTitle(type: FeedbackType, message: string): string {
  const firstLine = message.split('\n').map((l) => l.trim()).find((l) => l.length > 0) ?? '';
  const summary = firstLine.length > 60 ? `${firstLine.slice(0, 60)}…` : firstLine;
  return `[回饋][${FEEDBACK_TYPES[type]}] ${summary}`.slice(0, 120);
}

function buildIssueBody(type: FeedbackType, message: string, contact: string, pageInfo: PageInfo): string {
  const lines: string[] = [
    `**類型**：${FEEDBACK_TYPES[type]}`,
    '',
    message,
    '',
  ];
  if (contact) lines.push(`**聯絡方式**：${contact}`, '');
  const rows = Object.entries(PAGE_INFO_LABELS)
    .filter(([key]) => pageInfo[key])
    .map(([key, label]) => `| ${label} | ${pageInfo[key].replace(/\|/g, '\\|')} |`);
  if (rows.length > 0) {
    lines.push('---', '', '送出時自動附帶的頁面資訊：', '', '| 項目 | 內容 |', '| --- | --- |', ...rows, '');
  }
  lines.push('（由網站回饋表單自動建立）');
  return lines.join('\n');
}

async function verifyTurnstile(
  fetchFn: FeedbackFetch,
  secret: string,
  token: string,
  hostnames: string[],
  remoteIp: string | null,
): Promise<boolean> {
  const form = new URLSearchParams({ secret, response: token });
  if (remoteIp) form.set('remoteip', remoteIp);
  let response: Response;
  try {
    response = await fetchFn(SITEVERIFY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
      signal: AbortSignal.timeout(SITEVERIFY_TIMEOUT_MS),
    });
  } catch {
    return false;
  }
  if (!response.ok) return false;
  let data: unknown;
  try {
    data = await response.json();
  } catch {
    return false;
  }
  if (typeof data !== 'object' || data === null) return false;
  const result = data as { success?: unknown; action?: unknown; hostname?: unknown };
  return result.success === true
    && result.action === 'feedback'
    && typeof result.hostname === 'string'
    && hostnames.includes(result.hostname);
}

async function createGithubIssue(
  fetchFn: FeedbackFetch,
  token: string,
  title: string,
  body: string,
  labels: string[],
): Promise<{ url: string; number: number } | null> {
  const post = (withLabels: boolean) => fetchFn(GITHUB_ISSUES_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json',
      'User-Agent': 'taiwan-house-check-feedback',
    },
    body: JSON.stringify(withLabels ? { title, body, labels } : { title, body }),
  });

  let response: Response;
  try {
    response = await post(true);
    // repo 尚未建立對應 label 時 GitHub 可能回 422；退而求其次不帶 label 重送，
    // 回饋內容本身比分類重要。
    if (response.status === 422) response = await post(false);
  } catch {
    return null;
  }
  if (!response.ok) return null;
  try {
    const data = (await response.json()) as { html_url?: unknown; number?: unknown };
    if (typeof data.html_url === 'string' && typeof data.number === 'number') {
      return { url: data.html_url, number: data.number };
    }
  } catch {
    // 落到下方回 null。
  }
  return null;
}

export async function handleFeedback(request: Request, env: FeedbackEnv | undefined): Promise<Response> {
  const contentType = request.headers.get('content-type') ?? '';
  if (!contentType.toLowerCase().includes('application/json')) {
    return fail(415, '送出格式不正確，請重新整理頁面再試一次。');
  }

  const rawBody = await request.text();
  if (new TextEncoder().encode(rawBody).byteLength > MAX_BODY_BYTES) {
    return fail(413, '內容太長了，請縮短一點再送出。');
  }
  let payload: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(rawBody);
    if (typeof parsed !== 'object' || parsed === null) throw new Error('not-object');
    payload = parsed as Record<string, unknown>;
  } catch {
    return fail(400, '送出格式不正確，請重新整理頁面再試一次。');
  }

  // Honeypot：真人看不到這個欄位；有值視為機器人，假裝成功但不開 issue，
  // 不讓對方知道被識破。
  if (typeof payload.website === 'string' && payload.website.length > 0) {
    return json({ ok: true, issueUrl: null, issueNumber: null }, 200);
  }

  const type = payload.type;
  if (typeof type !== 'string' || !(type in FEEDBACK_TYPES)) {
    return fail(400, '請先選一個類型。');
  }
  const message = typeof payload.message === 'string' ? payload.message.trim() : '';
  if (message.length === 0) return fail(400, '請先寫下想說的話。');
  if (message.length > MAX_MESSAGE_CHARS) return fail(400, '內容太長了，請縮短一點再送出。');
  const contact = typeof payload.contact === 'string' ? payload.contact.trim() : '';
  if (contact.length > MAX_CONTACT_CHARS) return fail(400, '聯絡方式太長了，請縮短一點。');
  const token = payload.turnstileToken;
  if (typeof token !== 'string' || token.length === 0 || token.length > MAX_TOKEN_CHARS) {
    return fail(403, '驗證沒有通過，請再試一次。');
  }

  const secret = env?.TURNSTILE_SECRET;
  const githubToken = env?.GITHUB_ISSUE_TOKEN;
  if (!secret || !githubToken) {
    return fail(503, '回饋功能還沒設定好，先沒辦法送出。不好意思，請稍後再試。');
  }

  const ip = request.headers.get('cf-connecting-ip') ?? 'unknown';
  if (rateLimited(ip, Date.now())) {
    return fail(429, '送出太頻繁了，請等幾分鐘再試。');
  }

  const fetchFn: FeedbackFetch = env?.FEEDBACK_FETCH ?? ((input, init) => fetch(input, init));
  const hostnames = (env?.TURNSTILE_HOSTNAMES ?? '')
    .split(',')
    .map((h) => h.trim())
    .filter((h) => h.length > 0);
  const verified = await verifyTurnstile(
    fetchFn,
    secret,
    token,
    hostnames.length > 0 ? hostnames : DEFAULT_HOSTNAMES,
    request.headers.get('cf-connecting-ip'),
  );
  if (!verified) return fail(403, '驗證沒有通過，請再試一次。');

  const pageInfo = sanitizePageInfo(payload.pageInfo);
  const issue = await createGithubIssue(
    fetchFn,
    githubToken,
    buildIssueTitle(type as FeedbackType, message),
    buildIssueBody(type as FeedbackType, message, contact, pageInfo),
    ['feedback', type],
  );
  if (!issue) return fail(502, '送出失敗，系統忙碌中，請等一下再試一次。');

  return json({ ok: true, issueUrl: issue.url, issueNumber: issue.number }, 201);
}

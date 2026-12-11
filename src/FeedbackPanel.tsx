import { useEffect, useRef, useState } from 'react';
import styles from './FeedbackPanel.module.css';

/**
 * 回饋表單（2026-12-11 Barry 拍板）：把使用者當國中生，欄位越少越好。
 * 類型三選一＋文字＋選填聯絡方式，頁面資訊自動附帶不用填，
 * Turnstile 驗證後由 Worker 開 GitHub issue（見 worker/feedback.ts）。
 */

/** Turnstile site key 是公開金鑰，可嵌入前端；secret 只存在 Worker。 */
export const TURNSTILE_SITE_KEY = '0x4AAAAAAGq3SfckvNqC05dk';

export type FeedbackType = 'bug' | 'suggestion' | 'other';

const TYPE_OPTIONS: readonly { value: FeedbackType; label: string; hint: string }[] = [
  { value: 'bug', label: '回報錯誤', hint: '哪裡壞了、數字怪怪的' },
  { value: 'suggestion', label: '功能建議', hint: '希望多什麼功能' },
  { value: 'other', label: '其他', hint: '想說的話都可以' },
];

/** 送出時自動附帶的頁面資訊（使用者不用填）。 */
export type FeedbackPageInfo = {
  url: string;
  city: string;
  mode: string;
  center: string;
  layers: string[];
  selection?: string;
  viewport: string;
  userAgent: string;
};

export type FeedbackSubmitPayload = {
  type: FeedbackType;
  message: string;
  contact: string;
  website: string;
  turnstileToken: string;
  pageInfo: FeedbackPageInfo;
};

export type FeedbackSubmitResult = { issueUrl: string | null };

export type FeedbackPanelProps = {
  open: boolean;
  onClose: () => void;
  /** 送出當下組裝頁面資訊（城市、模式、地圖中心、圖層、選取建物等）。 */
  getPageInfo: () => FeedbackPageInfo;
  /** 測試注入用；預設 POST /api/feedback。 */
  submitFeedback?: (payload: FeedbackSubmitPayload) => Promise<FeedbackSubmitResult>;
};

type TurnstileApi = {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string;
      action: string;
      callback: (token: string) => void;
      'expired-callback': () => void;
      'error-callback': () => void;
    },
  ) => string;
  reset: (widgetId?: string) => void;
  remove: (widgetId: string) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let turnstileScriptPromise: Promise<TurnstileApi> | null = null;

function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (!turnstileScriptPromise) {
    turnstileScriptPromise = new Promise<TurnstileApi>((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.async = true;
      script.onload = () => {
        if (window.turnstile) resolve(window.turnstile);
        else reject(new Error('turnstile-unavailable'));
      };
      script.onerror = () => {
        turnstileScriptPromise = null;
        reject(new Error('turnstile-load-failed'));
      };
      document.head.appendChild(script);
    });
  }
  return turnstileScriptPromise;
}

async function defaultSubmitFeedback(payload: FeedbackSubmitPayload): Promise<FeedbackSubmitResult> {
  let response: Response;
  try {
    response = await fetch('/api/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new Error('網路好像斷了，請檢查連線後再試一次。');
  }
  let data: { ok?: unknown; message?: unknown; issueUrl?: unknown } = {};
  try {
    data = (await response.json()) as typeof data;
  } catch {
    // 非 JSON 回應走下方通用錯誤。
  }
  if (!response.ok || data.ok !== true) {
    throw new Error(typeof data.message === 'string' ? data.message : '送出失敗，請等一下再試一次。');
  }
  return { issueUrl: typeof data.issueUrl === 'string' ? data.issueUrl : null };
}

type Status = 'idle' | 'submitting' | 'success' | 'error';

export function FeedbackPanel({ open, onClose, getPageInfo, submitFeedback = defaultSubmitFeedback }: FeedbackPanelProps) {
  const [type, setType] = useState<FeedbackType>('bug');
  const [message, setMessage] = useState('');
  const [contact, setContact] = useState('');
  const [website, setWebsite] = useState('');
  const [token, setToken] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>('idle');
  const [errorMessage, setErrorMessage] = useState('');
  const [issueUrl, setIssueUrl] = useState<string | null>(null);
  const [turnstileFailed, setTurnstileFailed] = useState(false);

  const widgetHostRef = useRef<HTMLDivElement>(null);
  const widgetIdRef = useRef<string | null>(null);
  const messageRef = useRef<HTMLTextAreaElement>(null);

  // 開啟時渲染 Turnstile（explicit render）；關閉時移除 widget 並清 token。
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setTurnstileFailed(false);
    loadTurnstile()
      .then((turnstile) => {
        if (cancelled || !widgetHostRef.current || widgetIdRef.current) return;
        widgetIdRef.current = turnstile.render(widgetHostRef.current, {
          sitekey: TURNSTILE_SITE_KEY,
          action: 'feedback',
          callback: (nextToken) => setToken(nextToken),
          'expired-callback': () => setToken(null),
          'error-callback': () => setToken(null),
        });
      })
      .catch(() => {
        if (!cancelled) setTurnstileFailed(true);
      });
    return () => {
      cancelled = true;
      if (widgetIdRef.current && window.turnstile) {
        window.turnstile.remove(widgetIdRef.current);
      }
      widgetIdRef.current = null;
      setToken(null);
    };
  }, [open, status === 'success']);

  useEffect(() => {
    if (!open) return;
    messageRef.current?.focus();
    function onKeyDown(ev: KeyboardEvent) {
      if (ev.key === 'Escape') {
        ev.stopPropagation();
        onClose();
      }
    }
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, onClose]);

  if (!open) return null;

  const messageReady = message.trim().length > 0;
  const canSubmit = status !== 'submitting' && messageReady && token !== null;

  function resetForm() {
    setType('bug');
    setMessage('');
    setContact('');
    setWebsite('');
    setStatus('idle');
    setErrorMessage('');
    setIssueUrl(null);
  }

  function handleClose() {
    if (status === 'success') resetForm();
    onClose();
  }

  async function handleSubmit() {
    if (!canSubmit || !token) return;
    setStatus('submitting');
    setErrorMessage('');
    try {
      const result = await submitFeedback({
        type,
        message: message.trim(),
        contact: contact.trim(),
        website,
        turnstileToken: token,
        pageInfo: getPageInfo(),
      });
      setIssueUrl(result.issueUrl);
      setStatus('success');
    } catch (err) {
      setStatus('error');
      setErrorMessage(err instanceof Error ? err.message : '送出失敗，請等一下再試一次。');
      // Turnstile token 只能用一次，失敗後 reset 讓使用者重新驗證再送。
      setToken(null);
      if (widgetIdRef.current && window.turnstile) window.turnstile.reset(widgetIdRef.current);
    }
  }

  return (
    <div
      className={styles.backdrop}
      role="presentation"
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) handleClose();
      }}
    >
      <div className={styles.panel} role="dialog" aria-modal="true" aria-label="意見回饋">
        <header className={styles.header}>
          <h2 className={styles.title}>意見回饋</h2>
          <button type="button" className={styles.closeBtn} aria-label="關閉回饋表單" onClick={handleClose}>
            ✕
          </button>
        </header>

        {status === 'success' ? (
          <div className={styles.successBox}>
            <p className={styles.successTitle}>送出成功，謝謝你！</p>
            <p className={styles.successText}>
              你的回饋已經變成一筆待處理事項，我們會看。
              {issueUrl && (
                <>
                  {' '}想追蹤進度可以看這裡：
                  <a href={issueUrl} target="_blank" rel="noreferrer">回饋紀錄</a>
                </>
              )}
            </p>
            <button type="button" className={styles.submitBtn} onClick={handleClose}>
              關閉
            </button>
          </div>
        ) : (
          <form
            className={styles.form}
            onSubmit={(ev) => {
              ev.preventDefault();
              void handleSubmit();
            }}
          >
            <p className={styles.intro}>
              看到錯誤、想要新功能，或任何想說的話，寫在這裡就好。
              你現在看的頁面資訊會自動附上，不用自己填。
            </p>

            <fieldset className={styles.typeGroup}>
              <legend className={styles.fieldLabel}>這是哪一種？</legend>
              <div className={styles.typeOptions}>
                {TYPE_OPTIONS.map((option) => (
                  <label
                    key={option.value}
                    className={`${styles.typeOption}${type === option.value ? ` ${styles.typeOptionActive}` : ''}`}
                  >
                    <input
                      type="radio"
                      name="feedback-type"
                      value={option.value}
                      checked={type === option.value}
                      onChange={() => setType(option.value)}
                    />
                    <span className={styles.typeOptionLabel}>{option.label}</span>
                    <span className={styles.typeOptionHint}>{option.hint}</span>
                  </label>
                ))}
              </div>
            </fieldset>

            <label className={styles.field}>
              <span className={styles.fieldLabel}>想說的話</span>
              <textarea
                ref={messageRef}
                className={styles.textarea}
                rows={5}
                maxLength={2000}
                placeholder="例如：永康火車站附近的分數好像怪怪的…"
                value={message}
                onChange={(ev) => setMessage(ev.target.value)}
                aria-label="想說的話"
              />
            </label>

            <label className={styles.field}>
              <span className={styles.fieldLabel}>聯絡方式（可不填）</span>
              <input
                type="text"
                className={styles.input}
                maxLength={200}
                placeholder="想收到回覆的話，留 email 或其他聯絡方式"
                value={contact}
                onChange={(ev) => setContact(ev.target.value)}
                aria-label="聯絡方式（可不填）"
                autoComplete="email"
              />
            </label>

            {/* Honeypot：真人看不到，機器人亂填會被後端擋下。 */}
            <input
              type="text"
              name="website"
              value={website}
              onChange={(ev) => setWebsite(ev.target.value)}
              tabIndex={-1}
              autoComplete="off"
              aria-hidden="true"
              className={styles.honeypot}
            />

            <div ref={widgetHostRef} className={styles.turnstileHost} aria-label="人機驗證" />
            {turnstileFailed && (
              <p className={styles.errorText} role="alert">
                驗證載入失敗，可能是網路或瀏覽器擋住了。請重新整理頁面再試一次。
              </p>
            )}
            {status === 'error' && (
              <p className={styles.errorText} role="alert">{errorMessage}</p>
            )}

            <button type="submit" className={styles.submitBtn} disabled={!canSubmit}>
              {status === 'submitting' ? '送出中…' : '送出'}
            </button>
            {!messageReady && <p className={styles.hint}>先寫下想說的話，就可以送出了。</p>}
            {messageReady && token === null && !turnstileFailed && (
              <p className={styles.hint}>等上面驗證完成，就可以送出了。</p>
            )}
          </form>
        )}
      </div>
    </div>
  );
}

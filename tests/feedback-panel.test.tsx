// @vitest-environment jsdom

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FeedbackPanel } from '../src/FeedbackPanel';
import type { FeedbackPageInfo, FeedbackSubmitPayload, FeedbackSubmitResult } from '../src/FeedbackPanel';

/**
 * 回饋表單前端測試（2026-12-11 新增）：開啟渲染、必填驗證、
 * Turnstile explicit render（mock）、送出成功顯示 issue 連結、失敗可重試。
 */

const PAGE_INFO: FeedbackPageInfo = {
  url: 'https://taiwan-house-check.avthing.workers.dev/?city=tainan',
  city: '臺南市（tainan）',
  mode: '新手',
  center: '120.25460, 23.03310, zoom 14.9',
  layers: ['district-boundary', 'price-points'],
  viewport: '1440×900',
  userAgent: 'TestBrowser/1.0',
};

describe('意見回饋表單', () => {
  let container: HTMLDivElement;
  let root: Root;
  let turnstileRender: ReturnType<typeof vi.fn>;
  let turnstileReset: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    turnstileRender = vi.fn(
      (
        _el: HTMLElement,
        options: { callback: (token: string) => void },
      ) => {
        options.callback('token-from-widget');
        return 'widget-1';
      },
    );
    turnstileReset = vi.fn();
    window.turnstile = {
      render: turnstileRender,
      reset: turnstileReset,
      remove: vi.fn(),
    };
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    delete window.turnstile;
  });

  async function renderPanel(
    submitFeedback: (payload: FeedbackSubmitPayload) => Promise<FeedbackSubmitResult> = vi.fn(
      async (_payload: FeedbackSubmitPayload) => ({ issueUrl: 'https://github.com/avthing/taiwan-house-check/issues/99' }),
    ),
  ) {
    await act(async () => {
      root.render(
        <FeedbackPanel open onClose={() => {}} getPageInfo={() => PAGE_INFO} submitFeedback={submitFeedback} />,
      );
    });
    return submitFeedback;
  }

  function setTextareaValue(textarea: HTMLTextAreaElement, value: string) {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')?.set;
    act(() => {
      setter?.call(textarea, value);
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }

  it('開啟時渲染三種類型、文字欄、選填聯絡方式，並 explicit render Turnstile', async () => {
    await renderPanel();
    expect(container.textContent).toContain('意見回饋');
    expect(container.textContent).toContain('回報錯誤');
    expect(container.textContent).toContain('功能建議');
    expect(container.textContent).toContain('其他');
    expect(container.querySelector('textarea[aria-label="想說的話"]')).not.toBeNull();
    expect(container.querySelector('input[aria-label="聯絡方式（可不填）"]')).not.toBeNull();
    expect(turnstileRender).toHaveBeenCalledTimes(1);
    const options = turnstileRender.mock.calls[0][1] as { sitekey: string; action: string };
    expect(options.sitekey).toBe('0x4AAAAAAGq3SfckvNqC05dk');
    expect(options.action).toBe('feedback');
  });

  it('未開啟時不渲染', async () => {
    await act(async () => {
      root.render(
        <FeedbackPanel open={false} onClose={() => {}} getPageInfo={() => PAGE_INFO} submitFeedback={vi.fn()} />,
      );
    });
    expect(container.textContent).toBe('');
    expect(turnstileRender).not.toHaveBeenCalled();
  });

  it('訊息空白時送出鈕停用，填了之後可送出', async () => {
    await renderPanel();
    const submitBtn = [...container.querySelectorAll('button')].find((b) => b.textContent === '送出');
    expect(submitBtn?.disabled).toBe(true);
    expect(container.textContent).toContain('先寫下想說的話');

    const textarea = container.querySelector<HTMLTextAreaElement>('textarea[aria-label="想說的話"]');
    expect(textarea).not.toBeNull();
    setTextareaValue(textarea as HTMLTextAreaElement, '分數怪怪的');
    expect(submitBtn?.disabled).toBe(false);
  });

  it('送出成功顯示 issue 連結，payload 附頁面資訊與 token', async () => {
    const submitFeedback = await renderPanel();
    const textarea = container.querySelector<HTMLTextAreaElement>('textarea[aria-label="想說的話"]');
    setTextareaValue(textarea as HTMLTextAreaElement, '永康火車站附近的分數怪怪的');

    const submitBtn = [...container.querySelectorAll('button')].find((b) => b.textContent === '送出');
    await act(async () => {
      submitBtn?.click();
    });

    expect(submitFeedback).toHaveBeenCalledTimes(1);
    const payload = (submitFeedback as ReturnType<typeof vi.fn>).mock.calls[0][0] as FeedbackSubmitPayload;
    expect(payload.type).toBe('bug');
    expect(payload.message).toBe('永康火車站附近的分數怪怪的');
    expect(payload.turnstileToken).toBe('token-from-widget');
    expect(payload.pageInfo.city).toBe('臺南市（tainan）');
    expect(container.textContent).toContain('送出成功');
    const link = container.querySelector<HTMLAnchorElement>('a[href*="/issues/99"]');
    expect(link).not.toBeNull();
  });

  it('送出失敗顯示白話錯誤、reset Turnstile，可重試', async () => {
    const submitFeedback = vi.fn(async () => {
      throw new Error('驗證沒有通過，請再試一次。');
    });
    await renderPanel(submitFeedback);
    const textarea = container.querySelector<HTMLTextAreaElement>('textarea[aria-label="想說的話"]');
    setTextareaValue(textarea as HTMLTextAreaElement, '測試訊息');

    const submitBtn = [...container.querySelectorAll('button')].find((b) => b.textContent === '送出');
    await act(async () => {
      submitBtn?.click();
    });

    expect(container.textContent).toContain('驗證沒有通過，請再試一次。');
    expect(turnstileReset).toHaveBeenCalledTimes(1);
    // 訊息保留、送出鈕因 token 已清而停用，等重新驗證。
    expect((textarea as HTMLTextAreaElement).value).toBe('測試訊息');
    expect(submitBtn?.disabled).toBe(true);
  });
});

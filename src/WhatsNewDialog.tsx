import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { CONSENT_KEY, useConsent } from './consent/consent';
import { escapePriority, useEscapeLayer } from './escapeLayers';
import { WHATS_NEW, type WhatsNewEntry } from './whatsNew';
import { PRE_POPUP_VERSION, compareVersions, pickUnseen } from './whatsNewLogic';
import styles from './WhatsNewDialog.module.css';

const seenKey = 'taiwan-house-check.whats-new-seen';
const currentVersion = WHATS_NEW[0].version;
/** 只連 main：那裡才是已發布的內容，develop 的「未發布」不給使用者看。 */
const DEV_CHANGELOG_URL = 'https://github.com/avthing/taiwan-house-check/blob/main/CHANGELOG.md';

export function WhatsNewDialog() {
  const consent = useConsent();
  const [unseen, setUnseen] = useState<WhatsNewEntry[]>([]);

  useEffect(() => {
    try {
      let lastSeen = localStorage.getItem(seenKey);
      if (lastSeen === null || Number.isNaN(compareVersions(currentVersion, lastSeen))) {
        // 已回答過匿名統計的是老訪客（彈窗上線前就來過）：從上線前的版本算起，讓他們看得到第一次更新。
        // 只看同意紀錄，因為新訪客在第一次載入時其他設定可能已被寫入。
        if (localStorage.getItem(CONSENT_KEY) === null) {
          localStorage.setItem(seenKey, currentVersion);
          return;
        }
        lastSeen = PRE_POPUP_VERSION;
      }
      if (consent === null) return;
      const entries = pickUnseen(WHATS_NEW, lastSeen);
      if (entries.length) {
        // 先以原值確認可寫，關閉時才標記為已讀。
        localStorage.setItem(seenKey, lastSeen);
        setUnseen(entries);
      }
    } catch {
      // 瀏覽器禁止儲存時不自動提示。
    }
  }, [consent]);

  if (consent === null || !unseen.length) return null;

  function dismiss() {
    setUnseen([]);
    try {
      localStorage.setItem(seenKey, currentVersion);
    } catch {
      // 開啟後若儲存權限改變，仍可關閉。
    }
  }

  return <UpdateDialog unseen={unseen} onClose={dismiss} />;
}

export function WhatsNewHistoryButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={styles.history} aria-haspopup="dialog" onClick={() => setOpen(true)}>
        更新紀錄
      </button>
      {open && <UpdateDialog onClose={() => setOpen(false)} />}
    </>
  );
}

function UpdateDialog({ unseen, onClose }: { unseen?: WhatsNewEntry[]; onClose: () => void }) {
  const [preview, setPreview] = useState(unseen);
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const done = useRef<HTMLButtonElement>(null);
  useEscapeLayer(escapePriority.whatsNew, true, onClose);

  useLayoutEffect(() => {
    const previous = document.activeElement;
    const modal = dialog.current!;
    if (modal.showModal) modal.showModal();
    else modal.open = true;
    done.current?.focus();
    return () => {
      modal.close?.();
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, []);

  return (
    <dialog
      ref={dialog}
      className={styles.backdrop}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className={styles.panel}>
        {/* 首尾焦點回到對話框內，鍵盤也能捲動長清單。 */}
        <span tabIndex={0} onFocus={() => done.current?.focus()} />
        <h2 id={titleId}>{preview ? '網站更新了' : '更新紀錄'}</h2>
        <div ref={list} className={styles.list} tabIndex={0} role="region" aria-label="各版本更新內容">
          {(preview ?? WHATS_NEW).map(({ version, date, items }) => (
            <section key={version}>
              <h3>v{version}・<time dateTime={date}>{date}</time></h3>
              <ul>
                {items.map((item) => <li key={item}>{item}</li>)}
              </ul>
            </section>
          ))}
        </div>
        <footer className={styles.actions}>
          {preview && (
            <button type="button" className={styles.history} onClick={() => {
              setPreview(undefined);
              list.current?.focus();
            }}>
              看全部更新紀錄
            </button>
          )}
          {!preview && (
            <a className={styles.devLink} href={DEV_CHANGELOG_URL} target="_blank" rel="noreferrer noopener">
              開發者版完整紀錄（GitHub）
            </a>
          )}
          <button type="button" className={styles.done} ref={done} onClick={onClose}>知道了</button>
        </footer>
        <span tabIndex={0} onFocus={() => list.current?.focus()} />
      </div>
    </dialog>
  );
}

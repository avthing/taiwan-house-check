import { setConsent, useConsent } from './consent';
import styles from './Consent.module.css';

export function ConsentBanner({ inMap = false }: { inMap?: boolean }) {
  const choice = useConsent();
  if (choice !== null) return null;

  return (
    <section
      className={inMap ? styles.mapBanner : styles.banner}
      role="region"
      aria-label="匿名使用統計"
    >
      <div className={styles.bannerContent}>
        <p>
          我們想匿名記錄大家用了哪些篩選、看了哪些地區，用來改善網站。
          統計不會記錄你的姓名、住址或精確位置。
        </p>
        <div className={styles.actions}>
          <button type="button" onClick={() => setConsent('granted')}>同意</button>
          <button type="button" onClick={() => setConsent('denied')}>不用了</button>
          <a href="/privacy">了解更多</a>
        </div>
      </div>
    </section>
  );
}

export function ConsentSwitch({ className }: { className?: string }) {
  const choice = useConsent();

  return (
    <label className={styles.switch}>
      <span>匿名使用統計</span>
      <input
        className={className}
        type="checkbox"
        role="switch"
        aria-label="匿名使用統計"
        checked={choice === 'granted'}
        onChange={(event) => setConsent(event.target.checked ? 'granted' : 'denied')}
      />
      <span aria-live="polite">{choice === 'granted' ? '同意' : choice === 'denied' ? '不同意' : '尚未選擇'}</span>
    </label>
  );
}

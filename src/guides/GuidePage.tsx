import { useEffect, useState } from 'react';
import {
  getGuideBySlug,
  GUIDE_CITIES,
  GUIDE_DISCLAIMER,
  type GuideEntry,
  type GuideFaq,
  type GuideMapCta,
} from './guidesData';
import { GUIDE_SHOT_MOBILE_QUERY, GUIDE_SHOT_SIZES, GUIDE_STEPS, type GuideShotStep } from './guideShots';
import { GuideLayout } from './GuideLayout';
import styles from './Guides.module.css';

export function buildCityMapHref(cityId: string, cityQuery: string): string {
  const params = new URLSearchParams(cityQuery);
  params.set('city', cityId);
  return `/map?${params.toString()}`;
}

export function getChecklistStorageKey(slug: string): string {
  return `house-check:guide-checklist:${slug}`;
}

function readStoredChecks(key: string, length: number): boolean[] {
  const fallback = Array.from({ length }, () => false);
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return fallback;
    return fallback.map((_, idx) => Boolean(parsed[idx]));
  } catch {
    return fallback;
  }
}

function writeStoredChecks(key: string, checks: boolean[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(checks));
  } catch {
    // 無痕或儲存空間受限時靜默降級為記憶體狀態，不中斷介面操作。
  }
}

export function MapLayerCta({ cta }: { cta: GuideMapCta }) {
  return (
    <aside className={styles.ctaBox} aria-label="互動地圖圖層捷徑">
      <p className={styles.ctaTitle}>{cta.label}</p>
      <p className={styles.ctaDesc}>{cta.description}</p>
      <a className={styles.primaryBtn} href={cta.href}>
        {cta.label}
      </a>
      <div className={styles.cityRow}>
        <span className={styles.cityLabel}>依縣市直接開圖：</span>
        {GUIDE_CITIES.filter((city) => !cta.excludeCityIds?.includes(city.id)).map((city) => (
          <a
            key={city.id}
            className={styles.cityChip}
            href={buildCityMapHref(city.id, cta.cityQuery)}
          >
            {city.name}
          </a>
        ))}
      </div>
    </aside>
  );
}

function shotSize(device: keyof typeof GUIDE_SHOT_SIZES) {
  const { cssWidth, cssHeight, scale } = GUIDE_SHOT_SIZES[device];
  return { width: cssWidth * scale, height: cssHeight * scale };
}

/** 地圖操作步驟：手機與桌機各一組截圖，瀏覽器只下載符合寬度的那張。 */
export function GuideSteps({ steps, href }: { steps: readonly GuideShotStep[]; href: string }) {
  return (
    <section className={styles.section} aria-labelledby="guide-steps-heading">
      <h2 id="guide-steps-heading">在地圖上怎麼叫出來</h2>
      <ol className={styles.stepList}>
        {steps.map((step, index) => (
          <li key={step.shot}>
            <h3 className={styles.stepTitle}>
              {index + 1}. {step.title}
            </h3>
            {step.mobileText ? (
              <>
                <p className={styles.desktopOnly}>{step.text}</p>
                <p className={styles.mobileOnly}>{step.mobileText}</p>
              </>
            ) : (
              <p>{step.text}</p>
            )}
            <picture>
              <source
                media={GUIDE_SHOT_MOBILE_QUERY}
                srcSet={`/guide-shots/${step.shot}-mobile.webp`}
                {...shotSize('mobile')}
              />
              <img
                className={styles.stepShot}
                src={`/guide-shots/${step.shot}-desktop.webp`}
                alt={`步驟 ${index + 1} ${step.title}：地圖畫面以紅框標出要操作的位置`}
                loading="lazy"
                decoding="async"
                {...shotSize('desktop')}
              />
            </picture>
          </li>
        ))}
      </ol>
      <a className={styles.primaryBtn} href={href}>
        在地圖打開
      </a>
    </section>
  );
}

export function InteractiveChecklist({
  slug,
  items,
}: {
  slug: string;
  items: readonly string[];
}) {
  const storageKey = getChecklistStorageKey(slug);
  const [checks, setChecks] = useState<boolean[]>(() =>
    Array.from({ length: items.length }, () => false),
  );
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    setChecks(readStoredChecks(storageKey, items.length));
    setHydrated(true);
  }, [storageKey, items.length]);

  const toggle = (index: number) => {
    setChecks((prev) => {
      const next = prev.map((value, idx) => (idx === index ? !value : value));
      writeStoredChecks(storageKey, next);
      return next;
    });
  };

  const reset = () => {
    const empty = Array.from({ length: items.length }, () => false);
    setChecks(empty);
    writeStoredChecks(storageKey, empty);
  };

  const doneCount = checks.filter(Boolean).length;

  return (
    <section className={styles.checklistBox} aria-labelledby="guide-checklist-heading">
      <div className={styles.checklistHeader}>
        <h2 id="guide-checklist-heading">看屋前自我檢核清單</h2>
        <div className={styles.checklistMeta}>
          <span>
            已完成 {doneCount} / {items.length}
          </span>
          {hydrated && doneCount > 0 && (
            <button type="button" className={styles.resetBtn} onClick={reset}>
              重設勾選
            </button>
          )}
        </div>
      </div>
      <ul className={styles.checklistItems}>
        {items.map((item, idx) => (
          <li key={item}>
            <label className={styles.checkLabel}>
              <input
                type="checkbox"
                checked={checks[idx] ?? false}
                onChange={() => toggle(idx)}
              />
              <span className={checks[idx] ? styles.checkedText : undefined}>{item}</span>
            </label>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function FaqAccordion({ faqs }: { faqs: readonly GuideFaq[] }) {
  return (
    <section className={styles.section} aria-labelledby="guide-faq-heading">
      <h2 id="guide-faq-heading">常見問題</h2>
      <div className={styles.faqList}>
        {faqs.map((faq) => (
          <details key={faq.question} className={styles.faqItem} open>
            <summary>{faq.question}</summary>
            <p className={styles.faqAnswer}>{faq.answer}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

export function GuidePage({ guide }: { guide: GuideEntry }) {
  const relatedGuides = guide.relatedSlugs
    .map((slug) => getGuideBySlug(slug))
    .filter((item): item is GuideEntry => Boolean(item));

  return (
    <GuideLayout
      breadcrumbs={[
        { label: '首頁', href: '/' },
        { label: '買房環境指南', href: '/guides/' },
        { label: guide.shortTitle },
      ]}
    >
      <article>
        <header className={styles.hero}>
          <p className={styles.eyebrow}>{guide.category}</p>
          <h1 className={styles.title}>{guide.h1}</h1>
          <p className={styles.lead}>{guide.summary}</p>
          <p className={styles.meta}>
            <span>更新日期：{guide.updatedAt}</span>
            <span>閱讀時間約 {guide.readingMinutes} 分鐘</span>
          </p>
        </header>

        <MapLayerCta cta={guide.mapCta} />

        <GuideSteps steps={GUIDE_STEPS[guide.slug] ?? []} href={guide.mapCta.href} />

        {guide.sections.map((section) => (
          <section key={section.id} id={section.id} className={styles.section}>
            <h2>{section.heading}</h2>
            {section.paragraphs?.map((text) => (
              <p key={text}>{text}</p>
            ))}
            {section.table && (
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      {section.table.headers.map((header) => (
                        <th key={header} scope="col">
                          {header}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {section.table.rows.map((row, rowIdx) => (
                      <tr key={rowIdx}>
                        {row.map((cell, cellIdx) => (
                          <td key={cellIdx}>{cell}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {section.bullets && (
              <ul className={styles.bulletList}>
                {section.bullets.map((bullet) => (
                  <li key={bullet}>{bullet}</li>
                ))}
              </ul>
            )}
            {section.callout && <p className={styles.callout}>{section.callout}</p>}
          </section>
        ))}

        <InteractiveChecklist slug={guide.slug} items={guide.checklist} />

        <FaqAccordion faqs={guide.faqs} />

        {relatedGuides.length > 0 && (
          <section className={styles.section} aria-labelledby="guide-related-heading">
            <h2 id="guide-related-heading">延伸閱讀</h2>
            <div className={styles.relatedGrid}>
              {relatedGuides.map((related) => (
                <a
                  key={related.slug}
                  className={styles.relatedCard}
                  href={`/guides/${related.slug}`}
                >
                  {related.shortTitle} →
                </a>
              ))}
            </div>
          </section>
        )}

        <p className={styles.disclaimer}>{GUIDE_DISCLAIMER}</p>
      </article>
    </GuideLayout>
  );
}

import { cities, otherAssets, packages, RELEASE_DATE, statusLabels, topics } from './sourcesData';
import { usePageAnalytics } from '../analytics/usePageAnalytics';
import { ConsentBanner } from '../consent/ConsentControls';
import styles from './SourcesPage.module.css';

const siteName = '台灣買房環境查詢地圖';

function ExternalLink({ href, text, label = text, className }: {
  href: string;
  text: string;
  label?: string;
  className?: string;
}) {
  return (
    <a href={href} className={className} target="_blank" rel="noopener noreferrer"
      aria-label={`${label}（另開分頁）`} title="另開分頁">
      {text}{' '}<span aria-hidden="true">↗</span>
    </a>
  );
}

function PageLinks({ label, introText, showPrivacy, showIntro }: {
  label: string;
  introText: string;
  showPrivacy?: boolean;
  showIntro?: boolean;
}) {
  return (
    <nav className={styles.pageLinks} aria-label={label}>
      <a href="/guides/">買房環境指南</a>
      <a href="/sources">資料來源</a>
      {showPrivacy && <a href="/privacy">隱私聲明</a>}
      {showIntro && <a href="/intro">{introText}</a>}
      <a href="/map" className={styles.mapLink}>進入地圖</a>
    </nav>
  );
}

export function SourcesPage() {
  usePageAnalytics('sources');
  return (
    <div className={styles.page} data-theme="survey-a">
      <header className={styles.header}>
        <a className={styles.brand} href="/">{siteName}</a>
        <PageLinks label="頁首導覽" introText="看介紹" showPrivacy />
      </header>

      <main className={styles.main}>
        <header className={styles.hero}>
          <h1>資料從哪裡來</h1>
          <p>查房價、生活機能或災害風險時，可以在這裡看資料由誰提供、怎麼使用，以及哪些地方還缺資料。</p>
          <p className={styles.version}>目前資料包版本：<time dateTime={RELEASE_DATE}>{RELEASE_DATE}</time></p>
        </header>

        <section className={styles.notice} aria-labelledby="sources-notice">
          <h2 id="sources-notice">使用這些資料前</h2>
          <p>這是非官方網站，點位與評分由本站整理，不代表資料提供機關的立場。環境分數僅供參考，非房屋估價或買賣建議。各項資料以原提供單位的公告為準。發現資料有誤，請用地圖頁的「回饋」按鈕。</p>
        </section>

        <div className={styles.topics}>
          {topics.map((topic) => (
            <section className={styles.card} key={topic.id} aria-labelledby={topic.id}>
              <h2 id={topic.id}>{topic.title}</h2>
              <ul className={styles.sourceList}>
                {topic.sources.map((source) => (
                  <li className={styles.source} key={source.name}>
                    <span className={styles.sourceName}>
                      {source.name}
                      {source.status && <span className={styles.warning}>{statusLabels[source.status]}</span>}
                    </span>
                    <span className={styles.provider}>{source.provider}</span>
                    <span className={styles.sourceLinks}>
                      {source.licenseUrl && <ExternalLink href={source.licenseUrl} text={source.licenseId} className={styles.license}
                        label={`${source.name}的授權 ${source.licenseId}`} />}
                      {source.sourceUrl && <ExternalLink href={source.sourceUrl} text={source.sourceLabel ?? '看來源'}
                        label={`${source.name}的資料來源，${source.provider}`} />}
                    </span>
                  </li>
                ))}
              </ul>

              <details className={styles.details}>
                <summary aria-label={`${topic.title}：展開看各市差異與資料集編號`}>展開看各市差異與資料集編號</summary>
                <table className={styles.coverageTable} aria-label={`${topic.title}各縣市資料狀態`}>
                  <thead>
                    <tr><th scope="col">縣市</th>{topic.coverage.map(({ name }) => <th key={name} scope="col">{name}</th>)}</tr>
                  </thead>
                  <tbody>
                    {cities.map(([id, city]) => (
                      <tr key={id}>
                        <th scope="row">{city}</th>
                        {topic.coverage.map(({ name, byCity }) => {
                          const { status, note, url } = byCity[id];
                          const warning = status === 'unavailable' || status === 'unverified';
                          return (
                            <td key={name}>
                              <span className={warning ? styles.warning : styles.status}>{statusLabels[status]}</span>
                              {note && <span className={styles.coverageNote}>
                                {url ? <ExternalLink href={url} text={note} label={`${city}${name}：${note}`} /> : note}
                              </span>}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </details>
            </section>
          ))}
        </div>

        <section className={styles.card} aria-labelledby="third-party">
          <h2 id="third-party">使用的開源套件與資產</h2>
          <table className={styles.assetsTable} aria-labelledby="third-party">
            <thead>
              <tr><th scope="col">名稱</th><th scope="col">版本</th><th scope="col">授權名稱</th><th scope="col">連結</th></tr>
            </thead>
            <tbody>
              {[...packages, ...otherAssets].map(({ name, version, licenseId, licenseUrl, url }) => (
                <tr key={name}>
                  <th scope="row">{name}</th>
                  <td className={styles.assetVersion}>{version}</td>
                  <td><ExternalLink href={licenseUrl} text={licenseId} label={`${name} 的授權 ${licenseId}`} /></td>
                  <td><ExternalLink href={url} text="來源" label={`${name} 的來源`} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </main>

      <footer className={styles.footer}>
        <strong>{siteName}</strong>
        <p>本站程式碼採 <ExternalLink href="https://github.com/avthing/taiwan-house-check/blob/main/LICENSE" text="MIT 授權" />，資料依各來源的授權使用。</p>
        <p>發現資料有誤，請用地圖頁回饋按鈕。</p>
        <p><ExternalLink href="https://barstudio.dev/" text="由 BarStudio 製作" /></p>
        <PageLinks label="頁尾導覽" introText="回介紹" showPrivacy showIntro />
      </footer>
      <ConsentBanner />
    </div>
  );
}

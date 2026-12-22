import { useEffect, useRef, useState } from 'react';
import { usePageAnalytics } from '../analytics/usePageAnalytics';
import { ConsentBanner } from '../consent/ConsentControls';
import styles from './IntroPage.module.css';

/**
 * 封面介紹頁（2026-12-11 Barry 拍板）：
 * 根目錄預設本頁，按鈕進地圖（/map）；帶地圖參數的舊連結由
 * Worker 直達地圖。GSAP ScrollTrigger＋Three.js 生活圈依序聚焦
 * 滾動敘事：雙北（逐棟評分）→ 台中（條件找房）→
 * 台南高雄（災害與嫌惡扣分）→ 全臺（九市覆蓋與開放資料）。
 * 酷炫優先、手機降級；prefers-reduced-motion 直接呈現靜態
 * 完整四站內容。主命題「先找地點再找房」。
 */

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** 手機降級判斷：窄螢幕或粗指標裝置走低負載場景。 */
export function isDegradedViewport(): boolean {
  if (typeof window === 'undefined') return true;
  const narrow = window.innerWidth < 900;
  const coarse = typeof window.matchMedia === 'function'
    && window.matchMedia('(pointer: coarse)').matches;
  return narrow || (coarse && window.innerWidth < 1200);
}

const STATS: ReadonlyArray<{ value: string; label: string }> = [
  { value: '9', label: '個城市' },
  { value: '48,893', label: '棟建物逐棟評分' },
  { value: '30', label: '個資料圖層' },
  { value: '2', label: '種分數：全國／縣市' },
];

const HIDDEN_RISKS: ReadonlyArray<{ title: string; body: string }> = [
  {
    title: '淹水潛勢',
    body: '颱風豪雨時這棟會不會泡水，依政府淹水潛勢圖資逐棟估算，嚴重程度直接反映在扣分上。',
  },
  {
    title: '活動斷層與地質敏感區',
    body: '離活動斷層多近、是不是落在地質敏感區，圖層打開就看得到，不用等仲介想起來才講。',
  },
  {
    title: '土壤液化',
    body: '地震時地基會不會液化，分高、中、低三級扣分，臺北很多蛋黃區其實也有中低風險。',
  },
  {
    title: '土石流影響範圍',
    body: '山坡地建物是否落在土石流潛勢溪流影響範圍內，落在範圍內才扣分，不亂槍打鳥。',
  },
  {
    title: '嫌惡設施',
    body: '殯葬設施、焚化廠、污水處理廠、變電所、高壓電塔，距離多近扣多少分，級距公開寫明。',
  },
  {
    title: '寺廟宮廟（可選）',
    body: '在意廟會噪音的人可以自己打開寺廟計分，不在意的人分數不受影響，開關在你手上。',
  },
];

const SCORE_FACTORS: ReadonlyArray<{ label: string; share: string; body: string }> = [
  { label: '交通', share: '37.5%', body: '捷運、公車、台鐵、轉運站、高鐵、YouBike 六種運具全部計入，離站越近分越高。' },
  { label: '生活機能', share: '31.25%', body: '步行範圍內便利商店與超市的家數，買宵夜不用騎車的程度。' },
  { label: '醫療', share: '18.75%', body: '醫院與診所距離，生病時多快能看到醫生。' },
  { label: '公園', share: '12.5%', body: '公園距離與數量，散步遛狗有沒有地方去。' },
];

const FINDER_STEPS: ReadonlyArray<{ title: string; body: string }> = [
  {
    title: '先給條件',
    body: '預算（單價或總價）、離捷運多近、要不要公園和學校、避開災害與嫌惡設施，勾選就好，不用打字。',
  },
  {
    title: '系統挑地點',
    body: '從九市 48,893 棟逐棟資料裡挑出最符合的前十名地點，每處附上推薦理由和分數明細。',
  },
  {
    title: '再去找那一區的房',
    body: '本站沒有物件清單、沒有廣告、沒有仲介。先決定住哪一帶，再去你習慣的物件網站找那一區的房子，順序反過來，功課做在前面。',
  },
];

export function IntroPage() {
  usePageAnalytics('intro');
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [reducedMotion] = useState(prefersReducedMotion);

  useEffect(() => {
    if (reducedMotion) return;
    const canvas = canvasRef.current;
    const root = rootRef.current;
    if (!canvas || !root) return;
    let disposed = false;
    let cleanup = () => {};

    (async () => {
      const [{ IntroScene }, gsapModule, scrollTriggerModule] = await Promise.all([
        import('./IntroScene'),
        import('gsap'),
        import('gsap/ScrollTrigger'),
      ]);
      if (disposed) return;
      const gsap = gsapModule.default;
      const { ScrollTrigger } = scrollTriggerModule;
      gsap.registerPlugin(ScrollTrigger);

      const degraded = isDegradedViewport();
      let scene: InstanceType<typeof IntroScene> | null = null;
      try {
        scene = new IntroScene(canvas, { degraded });
      } catch {
        scene = null; // WebGL 不可用：退回靜態紙面背景，內容照常閱讀。
      }

      const resize = () => scene?.resize(window.innerWidth, window.innerHeight);
      resize();
      scene?.start();
      const onVisibility = () => {
        if (document.hidden) scene?.stop();
        else scene?.start();
      };
      document.addEventListener('visibilitychange', onVisibility);
      window.addEventListener('resize', resize);

      const progress = { value: 0 };
      const ctx = gsap.context(() => {
        gsap.to(progress, {
          value: 1,
          ease: 'none',
          scrollTrigger: {
            trigger: root,
            start: 'top top',
            end: 'bottom bottom',
            scrub: degraded ? 0.3 : 0.6,
          },
          onUpdate: () => scene?.setProgress(progress.value),
        });
        // 捲到內容區後場景退後，讓文字好讀（只動 opacity）。
        gsap.to(canvas, {
          opacity: 0.8,
          ease: 'none',
          scrollTrigger: {
            trigger: root,
            start: 'top top',
            end: '35% bottom',
            scrub: degraded ? 0.3 : 0.6,
          },
        });
        gsap.utils.toArray<HTMLElement>('[data-reveal]').forEach((el) => {
          gsap.from(el, {
            y: degraded ? 14 : 30,
            opacity: 0,
            duration: degraded ? 0.45 : 0.8,
            ease: 'power2.out',
            scrollTrigger: { trigger: el, start: 'top 88%' },
          });
        });
      }, root);

      cleanup = () => {
        ctx.revert();
        document.removeEventListener('visibilitychange', onVisibility);
        window.removeEventListener('resize', resize);
        scene?.dispose();
      };
    })();

    return () => {
      disposed = true;
      cleanup();
    };
  }, [reducedMotion]);

  return (
    <div ref={rootRef} className={styles.page} data-theme="survey-a">
      {!reducedMotion && (
        <canvas ref={canvasRef} className={styles.canvas} aria-hidden="true" />
      )}
      <div className={styles.paperGrid} aria-hidden="true" />

      <header className={styles.header}>
        <a className={styles.brand} href="/">台灣買房環境查詢地圖</a>
        <nav className={styles.headerNav} aria-label="主要導覽">
          <a className={styles.headerLink} href="/guides/">買房環境指南</a>
          <a className={styles.headerLink} href="/sources">資料來源</a>
          <a className={styles.headerLink} href="/privacy">隱私聲明</a>
          <a className={styles.headerCta} href="/map">
            進入地圖
          </a>
        </nav>
      </header>

      <main className={styles.main}>
        <section className={styles.hero}>
          <p className={styles.eyebrow} data-reveal>LOCATION, LOCATION, LOCATION</p>
          <h1 className={styles.heroTitle} data-reveal>
            先找地點，
            <br />
            再找房。
          </h1>
          <p className={styles.heroLead} data-reveal>
            房仲帶你看屋，不會主動講淹水、斷層跟嫌惡設施。
            這裡把九個城市 48,893 棟建物的環境條件攤開來算給你看，
            先挑對地點，再去找那一區的房子。
          </p>
          <div className={styles.heroActions} data-reveal>
            <a className={styles.primaryCta} href="/map">
              進入地圖開始查
            </a>
            <a className={styles.ghostCta} href="#stop-1">
              跟著生活圈看一遍
            </a>
          </div>
          <dl className={styles.stats} data-reveal>
            {STATS.map((s) => (
              <div key={s.label} className={styles.stat}>
                <dt className={styles.statValue}>{s.value}</dt>
                <dd className={styles.statLabel}>{s.label}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className={`${styles.section} ${styles.stop}`} id="stop-1">
          <p className={styles.sectionEyebrow} data-reveal>第一站・雙北</p>
          <h2 className={styles.sectionTitle} data-reveal>
            點一棟，看它為什麼是這個分數
          </h2>
          <p className={styles.sectionLead} data-reveal>
            地圖放大到街道層級，點任意建物，先看結論卡：總分，
            加減分最大的三項，一句話講完。想細看再展開明細，
            每一分從哪來都寫得出來。四個面向加分，預設權重
            換算後的實佔比例在下面，你也可以在地圖設定裡自己調；
            另外有全國分數與縣市分數兩種口徑，跨縣市比較看全國，
            在同一個城市裡挑地點看縣市，預設顯示縣市分數。
          </p>
          <div className={styles.factorList}>
            {SCORE_FACTORS.map((f) => (
              <article key={f.label} className={styles.factor} data-reveal>
                <div className={styles.factorHead}>
                  <h3 className={styles.cardTitle}>{f.label}</h3>
                  <span className={styles.factorShare}>{f.share}</span>
                </div>
                <div
                  className={styles.factorBar}
                  style={{ width: f.share }}
                  aria-hidden="true"
                />
                <p className={styles.cardBody}>{f.body}</p>
              </article>
            ))}
          </div>
          <p className={styles.note} data-reveal>
            評分公式、級距與門檻在地圖的設定頁用圖表完整公開，
            不是黑箱分數。分數只反映環境條件，不含價格資訊。
          </p>
        </section>

        <section className={`${styles.section} ${styles.stop}`} id="stop-2">
          <p className={styles.sectionEyebrow} data-reveal>第二站・台中</p>
          <h2 className={styles.sectionTitle} data-reveal>
            不知道住哪？給條件，反過來找地點
          </h2>
          <p className={styles.sectionLead} data-reveal>
            多數人找房是先看到物件、再勉強接受地點。這裡反過來：
            先講你的條件，讓逐棟資料替你挑地點。
          </p>
          <div className={styles.cardGrid}>
            {FINDER_STEPS.map((step, i) => (
              <article key={step.title} className={styles.card} data-reveal>
                <p className={styles.stepNo}>{String(i + 1).padStart(2, '0')}</p>
                <h3 className={styles.cardTitle}>{step.title}</h3>
                <p className={styles.cardBody}>{step.body}</p>
              </article>
            ))}
          </div>
        </section>

        <section className={`${styles.section} ${styles.stop}`} id="stop-3">
          <p className={styles.sectionEyebrow} data-reveal>第三站・台南高雄</p>
          <h2 className={styles.sectionTitle} data-reveal>
            房仲不會主動講的事，扣分寫在明處
          </h2>
          <p className={styles.sectionLead} data-reveal>
            淹水、土壤液化、活動斷層、嫌惡設施，自然災害與嫌惡
            共用扣分上限，級距全部公開。開圖層就看得到範圍，
            點建物就看得到哪一項扣了多少分、為什麼扣。
          </p>
          <div className={styles.cardGrid}>
            {HIDDEN_RISKS.map((risk) => (
              <article key={risk.title} className={styles.card} data-reveal>
                <h3 className={styles.cardTitle}>{risk.title}</h3>
                <p className={styles.cardBody}>{risk.body}</p>
              </article>
            ))}
          </div>
        </section>

        <section className={`${styles.section} ${styles.stop}`} id="stop-4">
          <p className={styles.sectionEyebrow} data-reveal>最後一站・全臺</p>
          <h2 className={styles.sectionTitle} data-reveal>
            九個城市，一套公開的算法
          </h2>
          <p className={styles.sectionLead} data-reveal>
            臺北、新北、桃園、臺中、臺南、高雄、新竹市、新竹縣、基隆，
            同一套評分方法、同樣的圖層。資料來自開放資料，
            限制也講清楚。
          </p>
          <div className={styles.cardGrid}>
            <article className={styles.card} data-reveal>
              <h3 className={styles.cardTitle}>資料來源</h3>
              <p className={styles.cardBody}>
                政府開放資料（實價登錄、淹水潛勢、地質圖資等，依政府資料開放授權使用）、
                OpenStreetMap（轉運站與生活機能點位，ODbL）、TDX 運輸資料。
                每個圖層的說明裡都有用途、覆蓋範圍與限制。
              </p>
              <a className={styles.sourcesLink} href="/sources">看完整來源</a>
            </article>
            <article className={styles.card} data-reveal>
              <h3 className={styles.cardTitle}>已知限制</h3>
              <p className={styles.cardBody}>
                分數是環境參考，不是個案鑑定。基隆目前沒有逐棟資料；
                跨縣市邊界附近的設施暫時只計所屬縣市境內；
                群眾協作圖資可能有缺漏，查到的分數請當作看屋前的功課，
                不是最後答案。
              </p>
            </article>
          </div>
          <p className={styles.note} data-reveal>
            地圖右上方「更多」裡有「使用說明」，點了會帶你實際操作一次：
            點建物、開圖層、給條件找地點。發現資料有誤，
            地圖頁也有回饋按鈕，送出就會開一筆公開的修正紀錄。
          </p>
          <div className={styles.finalCta} data-reveal>
            <h2 className={styles.sectionTitle}>先挑地點，再挑房子</h2>
            <p className={styles.sectionLead}>
              從你正在考慮的那一區開始，點一棟看看。
            </p>
            <a className={styles.primaryCta} href="/map">
              進入地圖
            </a>
          </div>
        </section>
      </main>

      <footer className={styles.footer}>
        <span>台灣買房環境查詢地圖</span>
        <a className={styles.sourcesLink} href="/guides/">買房環境指南</a>
        <a className={styles.sourcesLink} href="/sources">資料來源</a>
        <a className={styles.sourcesLink} href="/privacy">隱私聲明</a>
        <a className={styles.sourcesLink} href="https://barstudio.dev/">由 BarStudio 製作</a>
        <span className={styles.footerNote}>
          環境參考分數不含價格資訊；發現資料有誤，地圖頁有回饋按鈕。
        </span>
      </footer>
      <ConsentBanner />
    </div>
  );
}

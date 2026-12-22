import { usePageAnalytics } from '../analytics/usePageAnalytics';
import { ConsentSwitch } from '../consent/ConsentControls';
import styles from './PrivacyPage.module.css';

export function PrivacyPage() {
  usePageAnalytics('privacy');

  return (
    <div className={styles.page} data-theme="survey-a">
      <header className={styles.header}>
        <a href="/">台灣買房環境查詢地圖</a>
        <nav className={styles.headerNav} aria-label="主要導覽">
          <a href="/guides/">買房環境指南</a>
          <a href="/sources">資料來源</a>
          <a href="/privacy">隱私聲明</a>
          <a className={styles.mapLink} href="/map">進入地圖</a>
        </nav>
      </header>

      <main className={styles.main}>
        <h1>隱私聲明</h1>
        <p>我們用流量和匿名使用統計了解哪些地方值得改善。你可以自己決定是否分享網站內的操作紀錄。</p>

        <section className={styles.choice} aria-labelledby="privacy-choice">
          <h2 id="privacy-choice">你的選擇</h2>
          <ConsentSwitch />
          <p>你可以隨時在這裡或地圖的「設定」中開啟或關閉。關閉後會停止上報，並刪除這個瀏覽器裡的匿名 ID。</p>
          <p>如果瀏覽器開了「全球隱私控制」（GPC）或「請勿追蹤」（DNT），我們預設不開啟匿名使用統計，也不顯示詢問橫幅。你仍可以在這裡自行開啟。</p>
        </section>

        <section aria-labelledby="usage">
          <h2 id="usage">同意後會記哪些操作？</h2>
          <p>我們記錄瀏覽過的頁面、地圖上查看的縣市或行政區、建物種類、模式、按過的圖層、使用過的篩選，以及地圖載入或回饋送出是否成功。價格、距離和分數只記區間。</p>
          <p>統計會記下連線所在國家，以及臺灣時間的星期和小時，幫助我們了解大家何時使用網站、最常用哪些功能。</p>
          <p>匿名操作紀錄不包含姓名、IP 位址、完整瀏覽器識別字串、搜尋文字、住址、精確位置或回饋內容。</p>
        </section>

        <section aria-labelledby="visitor">
          <h2 id="visitor">匿名 ID 與保留時間</h2>
          <p>同意後，瀏覽器會儲存一組隨機產生的代碼，讓我們知道同一個瀏覽器曾再來使用。這個代碼不連結姓名、帳號或其他個人資料，每 90 天在下次上報時換新。</p>
          <p>你可以關掉上面的開關來刪除代碼，也能用瀏覽器清除本站的網站資料。已送出的原始操作紀錄在 Cloudflare Analytics Engine 約保留 3 個月。</p>
        </section>

        <section aria-labelledby="traffic">
          <h2 id="traffic">基本流量統計</h2>
          <p>本站使用 Cloudflare Web Analytics 計算網頁有多少人看、載入有多快。這項統計不用 Cookie，即使你沒有開啟匿名使用統計，基本流量統計仍會運作。</p>
        </section>

        <section aria-labelledby="storage">
          <h2 id="storage">哪些資料存在我的瀏覽器？</h2>
          <ul>
            <li>價格、建物及設施篩選，以及上次找房的條件和結果。</li>
            <li>新手或專家模式、面板開合和寬度、圖層群組開合與評分偏好。</li>
            <li>匿名使用統計的選擇和選擇時間。</li>
            <li>隨機匿名 ID 和建立時間，只有同意後才會儲存。</li>
          </ul>
          <p>這些資料存在瀏覽器的網站儲存空間。清除本站的網站資料也會清除上述設定。</p>
        </section>

        <section aria-labelledby="feedback">
          <h2 id="feedback">送出回饋時</h2>
          <p>回饋表單用 Cloudflare Turnstile 確認是真人操作。送出後，回饋內容、你留下的聯絡方式和表單所列的畫面資訊，會送到本專案的 GitHub 問題列表，協助我們重現問題。請先確認內容適合公開。</p>
          <p>有問題請到<a href="/map">地圖頁</a>，使用頂欄的「回饋」。</p>
        </section>

        <section>
          <p><a href="https://barstudio.dev/">由 BarStudio 製作</a></p>
        </section>
      </main>
    </div>
  );
}

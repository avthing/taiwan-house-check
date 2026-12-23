/**
 * 買房環境指南（/guides/*）單一資料來源（Single Source of Truth）。
 *
 * 同時供：
 * - React 頁面元件（GuidesIndexPage / GuidePage）
 * - Build-time 預渲染腳本（scripts/prerender-seo.ts）
 * - JSON-LD（Article / FAQPage / BreadcrumbList）
 * - 自動產生的 sitemap.xml
 *
 * 所有文案皆為客觀環境查詢與公開資料解讀，不構成估價、鑑價或買賣建議。
 */

export const GUIDE_CANONICAL_ORIGIN = 'https://taiwan-house-check.barstudio.dev';
export const GUIDE_SITE_NAME = '台灣買房環境查詢地圖';
export const GUIDE_OG_IMAGE = `${GUIDE_CANONICAL_ORIGIN}/og-default.png`;

export const GUIDE_INDEX_META = {
  title: '買房環境指南｜土壤液化、淹水、斷層、嫌惡設施與注意事項',
  h1: '買房環境指南',
  description:
    '買房前先查環境：整理買房注意事項、土壤液化潛勢、淹水潛勢、活動斷層、嫌惡設施清單、921 耐震法規重點與學區查詢方式，直接連回九縣市互動地圖查看公開圖資。',
  canonical: `${GUIDE_CANONICAL_ORIGIN}/guides/`,
  updatedAt: '2026-12-23',
} as const;

export const GUIDE_DISCLAIMER =
  '說明：本頁整理自政府開放資料、政府公告與公開法規資訊，地圖分數與圖資皆為環境參考值，並非房屋估價、結構技師鑑定或買賣建議。實際屋況、災害管制範圍與法規認定請以各主管機關最新公告及專業技師現場評估為準。';

export type GuideCityShortcut = {
  id: string;
  name: string;
};

export const GUIDE_CITIES: readonly GuideCityShortcut[] = [
  { id: 'taipei', name: '臺北市' },
  { id: 'newtaipei', name: '新北市' },
  { id: 'taoyuan', name: '桃園市' },
  { id: 'taichung', name: '臺中市' },
  { id: 'tainan', name: '臺南市' },
  { id: 'kaohsiung', name: '高雄市' },
  { id: 'hsinchucity', name: '新竹市' },
  { id: 'hsinchucounty', name: '新竹縣' },
  { id: 'keelung', name: '基隆市' },
] as const;

export type GuideSection = {
  id: string;
  heading: string;
  paragraphs?: readonly string[];
  bullets?: readonly string[];
  table?: {
    headers: readonly string[];
    rows: readonly (readonly string[])[];
  };
  callout?: string;
};

export type GuideFaq = {
  question: string;
  answer: string;
};

export type GuideMapCta = {
  label: string;
  description: string;
  /** 以 /map 開頭且僅含 urlCodec.ts 支援的查詢參數。 */
  href: string;
  /** 供各縣市快捷按鈕附加的城市無關參數（不含 ? 與 city）。 */
  cityQuery: string;
  /** 沒有該圖資的城市，不列入快捷按鈕。 */
  excludeCityIds?: readonly string[];
};

export type GuideEntry = {
  slug: string;
  category: string;
  title: string;
  h1: string;
  shortTitle: string;
  description: string;
  keywords: readonly string[];
  updatedAt: string;
  readingMinutes: number;
  summary: string;
  mapCta: GuideMapCta;
  sections: readonly GuideSection[];
  checklist: readonly string[];
  faqs: readonly GuideFaq[];
  relatedSlugs: readonly string[];
};

export const GUIDES: readonly GuideEntry[] = [
  {
    slug: 'buying-checklist',
    category: '總覽指南',
    title: '買房注意事項完整清單：從環境災害到嫌惡設施怎麼查｜台灣買房環境查詢地圖',
    h1: '買房注意事項完整清單：看屋前先查清楚的 5 大環境重點',
    shortTitle: '買房注意事項總覽',
    description:
      '買房前除了屋況與預算，環境風險往往決定長期居住品質。這份清單整理土壤液化、淹水潛勢、活動斷層、嫌惡設施與 921 前後屋齡的查詢方法與自我檢核表。',
    keywords: ['買房注意事項', '看房檢查清單', '買房環境查詢', '第一次買房'],
    updatedAt: '2026-12-19',
    readingMinutes: 6,
    summary:
      '先挑地點，再挑房子。在實際花時間看屋之前，先把自然災害、嫌惡設施、屋齡耐震與周邊生活機能透過公開圖資攤開來檢查一輪，能大幅減少簽約後才發現環境問題的機率。',
    mapCta: {
      label: '開啟九縣市環境查詢地圖',
      description: '一次切換行政區均價、逐棟環境分數、災害與嫌惡設施圖層。',
      href: '/map?layers=district-boundary,district-price,price-points,soil-liquefaction,flood-potential,active-fault',
      cityQuery: 'layers=district-boundary,district-price,price-points,soil-liquefaction,flood-potential,active-fault',
    },
    sections: [
      {
        id: 'before-viewing',
        heading: '一、為什麼看屋前要先查「地點環境」？',
        paragraphs: [
          '裝潢與管線可以花錢翻新，但地段周圍的淹水紀錄、地質條件、活動斷層與嫌惡設施幾乎無法改變。多數看屋新手容易把注意力全放在室內格局與採光，忽略了走出大門後的環境條件。',
          '把環境查詢放在第一步，你可以先篩選出風險較低、機能符合需求的範圍，再把看屋時間留給真正值得比較的物件。',
        ],
      },
      {
        id: 'five-pillars',
        heading: '二、五大必查環境項目總表',
        paragraphs: [
          '以下五個項目都能透過政府開放資料與公開地圖進行初步核對，建議在預約看屋前先確認一次：',
        ],
        table: {
          headers: ['檢查項目', '為什麼重要', '查詢重點'],
          rows: [
            ['土壤液化', '強震時地基可能發生不均勻沉陷', '確認是否位於中／高潛勢區，並留意基礎形式與地下室深度'],
            ['淹水潛勢', '豪雨或颱風時影響出入與地下室安全', '查看不同降雨情境下的預估積水深度與排水地形'],
            ['活動斷層', '接近斷層帶與地質敏感區需留意耐震與法規', '確認距離活動斷層線與敏感區範圍'],
            ['嫌惡設施', '影響噪音、氣味、景觀、心理感受與轉手性', '盤點半徑 500 公尺內加油站、變電所、污染場址等設施'],
            ['921 耐震', '1999 年後耐震設計規範大幅檢討修正', '區分 921 前後完工建物，並詢問結構補強與維護紀錄'],
          ],
        },
      },
      {
        id: 'how-to-check',
        heading: '三、看屋現場怎麼搭配圖資交叉核對？',
        paragraphs: [
          '線上圖資能幫你先過濾大方向，但現場觀察同樣不可少。建議在不同時段（例如平日通勤尖峰、夜間與雨後）各走訪一次周邊街道。',
        ],
        bullets: [
          '沿著周邊巷弄觀察騎樓高度、排水溝蓋與地下室出入口是否加設防水閘門。',
          '留意社區公告欄、管委會運作狀況與公共區域維護品質。',
          '實地步行至最近的捷運站、公車站或採買點，感受實際動線與人行道狀況。',
          '若圖資顯示缺資料或尚未涵蓋，請標記為待確認，不要自行假設沒有風險。',
        ],
        callout:
          '提醒：地圖上的評分與扣分只反映公開環境資料，不含議價條件、室內屋況或未來都市計畫變動，請當作看屋前的客觀參考。',
      },
    ],
    checklist: [
      '已查詢目標地點是否位於土壤液化中、高潛勢區',
      '已確認不同降雨情境下的淹水潛勢圖層',
      '已核對周邊是否有活動斷層線或地質敏感區',
      '已盤點 500 公尺內加油站、變電所、污染場址等設施',
      '已確認建物屬於 921 前或 921 後完工',
      '已安排平日白天與夜間各實地走訪一次周邊環境',
      '已確認周邊大眾運輸步行距離與日常採買動線',
    ],
    faqs: [
      {
        question: '第一次買房，圖資查出來有扣分就一定不能買嗎？',
        answer:
          '不一定。扣分代表公開資料顯示該地點存在需要留意的環境條件（例如靠近嫌惡設施或位於潛勢範圍）。重點是先知道這些資訊，再搭配現場觀察、建物自身防護措施（如基礎形式、防水閘門）與自己的接受度做決定。',
      },
      {
        question: '為什麼地圖上有些縣市或建物顯示「無資料」？',
        answer:
          '各縣市開放資料的建置進度與涵蓋範圍不同。當某個圖層沒有提供該區域資料時，本站會誠實標示為無資料或不計分，不會用 0 分或其他資料替代，建議進一步至各主管機關網站查詢。',
      },
      {
        question: '這些買房環境資料可以直接當作銀行估價或房屋鑑定嗎？',
        answer:
          '不可以。本網站整理的是公開環境資料與參考分數，並非房屋估價、鑑價、結構技師鑑定或買賣建議。',
      },
    ],
    relatedSlugs: ['soil-liquefaction', 'flood-potential', 'active-fault', 'nimby-facilities', 'earthquake-921', 'school-district'],
  },
  {
    slug: 'soil-liquefaction',
    category: '自然災害',
    title: '土壤液化怎麼查？紅黃綠區意思與買房評估重點｜台灣買房環境查詢地圖',
    h1: '土壤液化查詢指南：紅黃綠區代表什麼？買房要注意哪些事？',
    shortTitle: '土壤液化查詢',
    description:
      '想查目標地址有沒有土壤液化？了解初級土壤液化潛勢圖的紅（高）、黃（中）、綠（低）分級含意，以及買房評估時應該核對的建築條件與查詢方法。',
    keywords: ['土壤液化查詢', '土壤液化潛勢區', '土壤液化紅區', '買房土壤液化'],
    updatedAt: '2026-12-19',
    readingMinutes: 5,
    summary:
      '土壤液化是指飽和疏鬆的砂質土壤在強震反覆搖晃下，暫時失去承載力而像液體一樣流動。初級土壤液化潛勢圖用綠、黃、紅三色標示發生機率分級，幫你在買房前快速掌握地質背景。',
    mapCta: {
      label: '在地圖開啟「土壤液化」圖層',
      description: '直接疊加初級土壤液化潛勢範圍，對照建物位置與周遭行情。',
      href: '/map?layers=district-boundary,district-price,price-points,soil-liquefaction',
      cityQuery: 'layers=district-boundary,district-price,price-points,soil-liquefaction',
    },
    sections: [
      {
        id: 'what-is-liquefaction',
        heading: '一、什麼是土壤液化？',
        paragraphs: [
          '當地下水位較高、地層以疏鬆砂土為主，且遇到較大地震搖晃時，土壤顆粒間的水壓急劇上升，會讓原本支撐建物的土層暫時失去強度，可能導致地面冒砂、噴水或建物不均勻沉陷。',
          '需要特別留意的是，「位於高潛勢區」不等於「地震一來一定會倒塌」，而是提醒你必須更仔細確認該建物的基礎設計與地質鑽探條件。',
        ],
      },
      {
        id: 'color-meaning',
        heading: '二、紅、黃、綠三級怎麼判讀？',
        paragraphs: [
          '經濟部地質調查及礦業管理中心公開的初級土壤液化潛勢圖，將區域分為低、中、高三個等級：',
        ],
        table: {
          headers: ['分級顏色', '潛勢程度', '評估重點'],
          rows: [
            ['綠色', '低潛勢', '強震下較不易發生液化，但仍需留意建物本身結構與耐震年限'],
            ['黃色', '中潛勢', '若遭遇強震可能出現輕微至中度液化現象，建議檢視基礎與地下室條件'],
            ['紅色', '高潛勢', '需特別留意建物是否具備適當抗液化設計（如深層基樁、連續壁或地下室）'],
          ],
        },
        callout:
          '註：部分山區、岩盤區或未調查範圍在圖資上可能沒有著色，這代表非屬初級調查涵蓋範圍，不應直接等同於「零風險」。',
      },
      {
        id: 'building-check',
        heading: '三、位於中高潛勢區時，看屋該確認什麼？',
        bullets: [
          '地下室開挖深度：一般而言，具備多層地下室或開挖至較深堅硬土層的建物，抗液化能力通常優於淺基礎建物。',
          '基礎形式：可詢問是否採用筏式基礎、基樁或地盤改良工程（新成屋與預售屋可請賣方提供結構或地質說明資料）。',
          '屋齡與完工年度：搭配 921 耐震法規背景一起評估，查看牆面、地坪與地下室是否有異常沉陷裂縫或滲水修補痕跡。',
        ],
      },
    ],
    checklist: [
      '已在地圖開啟「土壤液化」圖層確認目標位置色區',
      '已確認建物是否具備地下室及基礎形式資訊',
      '已搭配建物完工年度（921 前後）綜合檢視',
      '看屋時留意一樓地坪、騎樓與地下室牆面有無異常沉陷裂縫',
    ],
    faqs: [
      {
        question: '初級土壤液化潛勢圖能精準判斷單一社區會不會出事嗎？',
        answer:
          '不能。初級潛勢圖是大範圍比例尺的地質評估圖資，適合買房前初步篩選與提醒注意；單一建物的實際安全性必須依基地現場地質鑽探報告與結構技師設計判斷。',
      },
      {
        question: '如果上游政府土壤液化 WMS 圖磚暫時連不上怎麼辦？',
        answer:
          '本網站設有健康檢查與備援機制，當即時圖磚服務異常時，會改用已快取的公開資料層並提示使用者，方便你仍可先完成初步判讀。',
      },
    ],
    relatedSlugs: ['buying-checklist', 'earthquake-921', 'active-fault'],
  },
  {
    slug: 'flood-potential',
    category: '自然災害',
    title: '買房怕淹水怎麼查？淹水潛勢圖判讀與現場檢查｜台灣買房環境查詢地圖',
    h1: '淹水潛勢查詢指南：買房前怎麼看懂積水模擬圖？',
    shortTitle: '淹水潛勢查詢',
    description:
      '整理降雨淹水潛勢圖的判讀方式、不同降雨情境差異，以及看屋現場辨識淹水跡象的實用檢查點，幫你先查風險再看屋。',
    keywords: ['淹水潛勢查詢', '買房淹水', '積水模擬圖', '淹水地圖'],
    updatedAt: '2026-12-19',
    readingMinutes: 5,
    summary:
      '淹水潛勢圖是根據地形高程、排水設施與不同降雨量情境模擬出的積水分布與深度範圍。搭配現場觀察防水設施與排水溝渠，就能在買房前更客觀地掌握積水風險。',
    mapCta: {
      label: '在地圖開啟「降雨積水模擬」圖層',
      description: '查看各降雨情境下的積水深度範圍，核對目標社區與周邊道路。',
      href: '/map?layers=district-boundary,district-price,price-points,flood-potential',
      cityQuery: 'layers=district-boundary,district-price,price-points,flood-potential',
    },
    sections: [
      {
        id: 'how-to-read-flood',
        heading: '一、淹水潛勢圖代表什麼？',
        paragraphs: [
          '淹水潛勢圖並非「每年必淹清單」，而是模擬在極端強降雨（例如 24 小時累積一定雨量）發生時，低窪處或排水不及區域可能出現的積水範圍與預估水深。',
          '查詢時除了看建物本身是否落在範圍內，也要一併檢查周邊聯外道路與地下室車道入口，因為即使大廳不淹水，進出道路積水仍會嚴重影響通勤與救災。',
        ],
      },
      {
        id: 'field-clues',
        heading: '二、看屋現場可以留意的 4 個細節',
        bullets: [
          '觀察地下室車道入口與大廳門檻：是否設有防水閘門凹槽、墊高設計或抽水機設備。',
          '檢查鄰近巷弄與一樓騎樓：若整排建築的一樓地坪普遍高於路面甚多，或牆面低處有明顯水漬修補線，建議多方打聽歷史積水情形。',
          '確認社區排水與抽水維護紀錄：詢問管委會或管理員地下室機械車位與抽水幫浦的定期保養頻率。',
          '對照周邊地形高低：留意物件是否位於舊河道、低窪盆地或坡地排水匯流出口。',
        ],
      },
      {
        id: 'data-limit',
        heading: '三、圖資判讀的常見限制',
        paragraphs: [
          '不同縣市的淹水模擬圖資來源、降雨情境與更新年度不完全相同；若區域近期已完成大型滯洪池、抽水站或排水箱涵改善，實際情況也可能與早期模擬不同。圖資適合做為初步警示與進一步求證的起點。',
        ],
      },
    ],
    checklist: [
      '已在地圖開啟「降雨積水模擬」圖層檢查建物與聯外道路',
      '已觀察社區大廳門檻與地下室車道入口是否有防水閘門設計',
      '已留意一樓牆腳與騎樓是否有明顯水痕或墊高痕跡',
      '已確認周邊地形是否處於相對低窪處',
    ],
    faqs: [
      {
        question: '地圖上沒有標示淹水潛勢，就代表一定不會淹水嗎？',
        answer:
          '不是絕對的。除了模擬情境門檻外，瞬間短延時強降雨、排水溝堵塞或施工改道，都可能造成圖資未涵蓋的局部積水，仍建議結合現場環境與當地經驗查證。',
      },
      {
        question: '買大樓高樓層就不用管淹水潛勢嗎？',
        answer:
          '仍需要留意。強降雨淹水常影響一樓大廳機電設備、電梯井、地下停車場與聯外道路，對所有樓層住戶的生活與進出都會造成影響。',
      },
    ],
    relatedSlugs: ['buying-checklist', 'soil-liquefaction', 'nimby-facilities'],
  },
  {
    slug: 'active-fault',
    category: '自然災害',
    title: '活動斷層與地質敏感區查詢：買房距離評估重點｜台灣買房環境查詢地圖',
    h1: '活動斷層查詢指南：距離斷層帶多近需要留意？',
    shortTitle: '活動斷層查詢',
    description:
      '查詢活動斷層分布與活動斷層地質敏感區，了解兩者的差異、買房時應核對的法規與環境條件，並直接連回九縣市互動地圖查看。',
    keywords: ['活動斷層查詢', '斷層帶買房', '地質敏感區查詢', '斷層地圖'],
    updatedAt: '2026-12-19',
    readingMinutes: 4,
    summary:
      '臺灣位於板塊交界帶，活動斷層分布廣泛。買房前確認物件與活動斷層線及地質敏感區的相對位置，能幫你更客觀地檢視建築法規限制與耐震準備。',
    mapCta: {
      label: '在地圖開啟「活動斷層與敏感區」圖層',
      description: '同時疊加活動斷層線與活動斷層地質敏感區範圍。',
      href: '/map?layers=district-boundary,district-price,price-points,active-fault,fault-sensitive-zone',
      cityQuery: 'layers=district-boundary,district-price,price-points,active-fault,fault-sensitive-zone',
    },
    sections: [
      {
        id: 'fault-vs-sensitive',
        heading: '一、活動斷層線與地質敏感區差在哪？',
        table: {
          headers: ['圖層名稱', '意義', '買房留意重點'],
          rows: [
            ['活動斷層分布圖', '地表已知或推定之斷層軌跡線', '避開直接跨越斷層線的基地，並確認建物距離'],
            ['活動斷層地質敏感區', '依地質法公告之兩側法定評估範圍', '新開發行為須辦理基地地質調查與安全評估'],
          ],
        },
        paragraphs: [
          '活動斷層線屬於線性軌跡，而地質敏感區則是依據科學調查與法規公告的帶狀範圍。兩者同時開啟，能更清楚看出目標區域是否落在法定應注意的評估帶內。',
        ],
      },
      {
        id: 'evaluation-points',
        heading: '二、買房距離評估的實務提醒',
        bullets: [
          '優先避開直接橫跨斷層線或位於敏感區核心範圍的建物。',
          '若物件鄰近敏感區邊界，建議搭配「建物完工年度（921 前後）」與結構形式綜合評估。',
          '留意未來開發或都更重建時，若位於地質敏感區內，可能需要額外執行基地地質調查與安全評估程序。',
        ],
        callout:
          '註：地質敏感區公告範圍與分類以經濟部地質調查及礦業管理中心最新公告為準。',
      },
    ],
    checklist: [
      '已在地圖同時開啟「活動斷層分布圖」與「活動斷層地質敏感區」',
      '已確認目標建物是否位於敏感區範圍內或鄰近斷層線',
      '已一併檢視建物完工年度與耐震設計背景',
    ],
    faqs: [
      {
        question: '離活動斷層很遠，地震時就一定比較安全嗎？',
        answer:
          '不一定。地震影響除了斷層距離外，還取決於震央深度、地層放大效應（例如盆地軟弱土層）與建物自身的結構耐震能力，因此建議與土壤液化及 921 屋齡條件一併觀察。',
      },
    ],
    relatedSlugs: ['buying-checklist', 'earthquake-921', 'soil-liquefaction'],
  },
  {
    slug: 'nimby-facilities',
    category: '周邊環境',
    title: '買房嫌惡設施清單：加油站、變電所與污染場址查詢｜台灣買房環境查詢地圖',
    h1: '嫌惡設施清單與查詢指南：買房前怎麼盤點周邊需留意設施？',
    shortTitle: '嫌惡設施清單',
    description:
      '整理常見買房嫌惡設施清單，包括加油站、土壤及地下水污染場址、變電所、殯儀館與焚化廠，教你用地圖快速盤點半徑 500 公尺內的鄰近設施。',
    keywords: ['嫌惡設施清單', '買房嫌惡設施', '嫌惡設施距離', '嫌惡設施查詢'],
    updatedAt: '2026-12-19',
    readingMinutes: 5,
    summary:
      '嫌惡設施不只是心理感受問題，還可能帶來氣味、噪音、車流或未來轉手時的買方顧慮。用公開圖資一次盤點周邊 500 至 1500 公尺內的設施位置，避免只看樣品屋或巷口而遺漏盲點。',
    mapCta: {
      label: '在地圖開啟「嫌惡設施與加油站」圖層',
      description: '一次查看加油站、污染場址、變電所、殯儀館與焚化廠位置。',
      href: '/map?layers=district-boundary,district-price,price-points,poi-nimby-facilities,poi-fuel',
      cityQuery: 'layers=district-boundary,district-price,price-points,poi-nimby-facilities,poi-fuel',
    },
    sections: [
      {
        id: 'common-list',
        heading: '一、常見需留意的嫌惡設施類別',
        table: {
          headers: ['設施類型', '常見影響面向', '實地觀察重點'],
          rows: [
            ['加油站／加氣站', '油氣味、進出車流、安全疑慮', '距離出入口遠近、下風處氣味與夜間照明'],
            ['土壤及地下水污染場址', '環境整治列管與土地使用限制', '確認屬於控制場址或整治場址、公告進度與影響範圍'],
            ['變電所', '設施外觀、心理感受與部分買方顧慮', '是否位於室內化變電所、與窗戶視線距離'],
            ['殯儀館／焚化廠', '心理感受、車流、異味與轉手性', '主幹道動線、盛行風向與周邊街廓氛圍'],
          ],
        },
      },
      {
        id: 'personal-tolerance',
        heading: '二、距離與接受度因人而異',
        paragraphs: [
          '同一個設施對不同買方的影響程度不同。例如加油站或夜市對重視方便的人影響不大，但對怕吵或家中有幼兒的家庭可能就會介意。',
          '在地圖的「周邊設施」統計中，可以同時看到 500 公尺、1000 公尺與 1500 公尺的累計數量；沒有嫌惡設施時會明確提示，方便你快速判斷周邊條件。',
        ],
      },
    ],
    checklist: [
      '已在地圖開啟「嫌惡設施」與「加油站與加氣站」圖層',
      '已核對半徑 500 公尺內是否列有污染控制／整治場址',
      '已確認設施與未來主要開窗面、陽台的相對位置與距離',
      '已評估未來轉手時一般買方對該設施的接受度',
    ],
    faqs: [
      {
        question: '地圖上有列出宮廟嗎？一定算嫌惡設施嗎？',
        answer:
          '每個人對宮廟或宗教設施的感受差異很大。本網站預設不將宮廟納入嫌惡扣分，但在地圖設定中提供選配開關，你可以依自己的需求決定是否計入。',
      },
      {
        question: '嫌惡設施的資料來源完整嗎？',
        answer:
          '嫌惡設施整合自政府公開名冊與 OpenStreetMap 點位；由於群眾協作資料可能有缺漏或更新時間差，建議將查詢結果視為提醒，並以現場勘查與官方公告為準。',
      },
    ],
    relatedSlugs: ['buying-checklist', 'flood-potential', 'earthquake-921'],
  },
  {
    slug: 'earthquake-921',
    category: '屋齡與耐震',
    title: '921 前後老屋怎麼分？耐震法規與買房篩選重點｜台灣買房環境查詢地圖',
    h1: '921 前後老屋與耐震法規：買房篩選屋齡為什麼常抓這個分界？',
    shortTitle: '921 老屋與耐震',
    description:
      '了解為什麼買房常以 921 大地震（1999 年）作為屋齡篩選參考線、建築耐震法規的演進背景，並一鍵在地圖開啟 921 篩選條件查看各區建物。',
    keywords: ['921 老屋', '耐震法規', '屋齡篩選', '買房屋齡'],
    updatedAt: '2026-12-19',
    readingMinutes: 4,
    summary:
      '1999 年 921 集集大地震後，臺灣大幅檢討並修正建築物耐震設計規範。買房時常會以「921 後完工」作為篩選分界之一，但仍應搭配實際建照年度、結構形式與維護狀況一起評估。',
    mapCta: {
      label: '在地圖開啟「921 後篩選」',
      description: '套用屋齡篩選條件，快速瀏覽各行政區符合條件的成屋建物。',
      href: '/map?sf921=1',
      cityQuery: 'sf921=1',
      // 基隆沒有逐棟成交資料，篩選會停用。
      excludeCityIds: ['keelung'],
    },
    sections: [
      {
        id: 'why-921',
        heading: '一、為什麼買房常討論「921 前後」？',
        paragraphs: [
          '1999 年 921 地震暴露出早期建築設計與施工細節上的不足（例如箍筋間距、軟弱底層等問題）。震後主管機關多次修訂建築物耐震設計規範，對鋼筋配置、設計地震力與耐震審查提出更嚴格的要求。',
          '因此，不少買方在篩選中古屋時，會將完工年份作為初步分類依據；不過若要更精準判斷「適用哪一版耐震法規」，嚴格來說應以「建照核發年度」為準，因為建物從請領建照到完工通常需要 2 至 4 年。',
        ],
      },
      {
        id: 'how-to-evaluate',
        heading: '二、看 921 前老屋時，該留意什麼？',
        bullets: [
          '查看結構外觀：留意一樓柱體、樑柱接頭與梯間牆面是否有斜向裂縫、鋼筋外露或混凝土剝落。',
          '詢問管理與補強紀錄：確認社區是否曾做過耐震評估、結構補強，以及歷次大地震後的檢查結果。',
          '確認基地地質條件：同時開啟土壤液化與活動斷層圖層，掌握周邊環境風險疊加情形。',
        ],
        callout:
          '提醒：屋齡僅為初步篩選指標，並非單一安全保證。老屋也可能維護良好且經補強，新屋仍需確認施工品質與維護狀況。',
      },
    ],
    checklist: [
      '已在地圖套用 921 篩選比較周邊符合條件的建物分布',
      '已確認目標建物的實際完工年份與建照年度差異',
      '看屋時留意樑柱接頭、梯間與地下室是否有明顯裂縫',
      '已詢問社區是否有耐震評估或結構補強紀錄',
    ],
    faqs: [
      {
        question: '1999 年 9 月 21 日後完工的房子，就一定適用新耐震法規嗎？',
        answer:
          '不一定。法規適用以「建照申請／核發日」為準，1999 年至 2002 年左右完工的建物，很多是在修法前就已取得建照動工。如果想精確核對，可調閱建物謄本或使用執照上的核發資訊。',
      },
      {
        question: '地圖上的 921 篩選是怎麼判斷的？',
        answer:
          '地圖依實價登錄資料中的建物完工年份進行快速篩選，方便你在瀏覽各區建物時先抓出大方向。最終認定仍請以使用執照與官方登記資料為準。',
      },
    ],
    relatedSlugs: ['buying-checklist', 'soil-liquefaction', 'active-fault'],
  },
  {
    slug: 'school-district',
    category: '生活機能',
    title: '學區怎麼查？115 學年度國小、國中學區查詢方式與限制｜台灣買房環境查詢地圖',
    h1: '學區怎麼查：買房前查國小、國中學區的方法與限制',
    shortTitle: '學區怎麼查',
    description:
      '想知道某個地點屬於哪個國小、國中學區？整理八縣市 115 學年度學區的兩種地圖查法、資料來源差異、「需確認」與「無資料」的意思，實際入學以教育局（處）公告為準。',
    keywords: ['學區怎麼查', '學區查詢', '國小學區', '國中學區'],
    updatedAt: '2026-12-23',
    readingMinutes: 4,
    summary:
      '本站收錄臺北市、新北市、桃園市、臺中市、臺南市、高雄市、新竹市、新竹縣 115 學年度的國小、國中學區，基隆市目前沒有資料。內容由門牌里鄰推算，僅供參考，設籍不代表一定能入學。',
    mapCta: {
      label: '在地圖開啟「國小學區」圖層',
      description: '查看推算的國小分區色塊；要看國中，到「全部圖層」改開「國中學區」。',
      href: '/map?layers=district-boundary,price-points,school-elementary',
      cityQuery: 'layers=district-boundary,price-points,school-elementary',
      excludeCityIds: ['keelung'],
    },
    sections: [
      {
        id: 'how-to-check',
        heading: '一、在地圖上查學區的兩種方式',
        bullets: [
          '看單一建物：點有成交紀錄的建物，在成交明細查看「國小學區」「國中學區」。沒有成交紀錄的建物無法點開明細。',
          '看整片分區：在「全部圖層」打開「國小學區」或「國中學區」圖層（一次開一個），點色塊可看校名、自由學區與是否需確認。',
        ],
        paragraphs: [
          '分區圖層由學區表與門牌位置推算，僅為示意，不是官方界線；離門牌太遠的地方（例如山區、水域）會留白。',
        ],
      },
      {
        id: 'labels',
        heading: '二、明細上的標示代表什麼？',
        table: {
          headers: ['標示', '意思', '建議做法'],
          rows: [
            ['共同學區', '列出的學校屬於共同學區', '向學校或教育局（處）確認分發方式'],
            ['自由學區', '列出的學校屬於自由學區', '向學校或教育局（處）確認就讀條件'],
            ['需確認', '例如以道路或門牌號碼分界，單靠里鄰無法判定', '用完整地址對照公告'],
            ['無資料', '對照不到學區，本站不推測', '直接查詢教育局（處）公告'],
          ],
        },
      },
      {
        id: 'sources',
        heading: '三、資料從哪裡來？',
        paragraphs: [
          '臺北市、新北市使用政府開放資料。桃園市、臺中市、臺南市、高雄市、新竹市、新竹縣使用教育局（處）公告的 PDF，這類公告屬公文，並非以開放授權條款釋出。各縣市的原始出處列在本站「資料來源」頁。',
        ],
      },
      {
        id: 'limits',
        heading: '四、使用前要知道的限制',
        bullets: [
          '學區由門牌的里、鄰對照學區表推算。門牌資料與公告的版本年份不一定相同，里鄰調整過的地方可能對不上。',
          '學區依學年度公告，本站目前為 115 學年度。',
          '設籍不代表一定能入學，例如總量管制學校可能改分發。',
        ],
        callout: '實際學區與入學資格，一律以當年度教育局（處）公告為準。',
      },
    ],
    checklist: [
      '已在地圖查看目標地點的國小與國中學區',
      '已確認是否標示「需確認」或「無資料」',
      '已用完整地址對照當年度教育局（處）公告',
      '已向學校詢問設籍條件與是否總量管制',
    ],
    faqs: [
      {
        question: '戶籍遷到學區內，就一定能入學嗎？',
        answer: '不一定。設籍不代表一定能入學，例如總量管制學校可能改分發，請以教育局（處）與學校公告為準。',
      },
      {
        question: '基隆市查得到學區嗎？',
        answer: '目前沒有基隆市的學區資料，請直接查詢基隆市政府教育處公告。',
      },
      {
        question: '地圖上的學區界線是官方界線嗎？',
        answer: '不是。分區由門牌里鄰推算，僅為示意，靠近交界的地址請以公告的里鄰文字核對。',
      },
    ],
    relatedSlugs: ['buying-checklist', 'nimby-facilities'],
  },
] as const;

export function getGuideBySlug(slug: string): GuideEntry | undefined {
  return GUIDES.find((guide) => guide.slug === slug);
}

export function getGuideCanonicalUrl(slug?: string): string {
  if (!slug || slug === 'index') return GUIDE_INDEX_META.canonical;
  return `${GUIDE_CANONICAL_ORIGIN}/guides/${slug}`;
}

export function buildGuideJsonLd(guide: GuideEntry): Record<string, unknown> {
  const pageUrl = getGuideCanonicalUrl(guide.slug);
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: '首頁', item: `${GUIDE_CANONICAL_ORIGIN}/` },
          { '@type': 'ListItem', position: 2, name: '買房環境指南', item: GUIDE_INDEX_META.canonical },
          { '@type': 'ListItem', position: 3, name: guide.shortTitle, item: pageUrl },
        ],
      },
      {
        '@type': 'Article',
        headline: guide.h1,
        description: guide.description,
        inLanguage: 'zh-Hant-TW',
        dateModified: guide.updatedAt,
        datePublished: guide.updatedAt,
        mainEntityOfPage: { '@type': 'WebPage', '@id': pageUrl },
        author: { '@type': 'Organization', name: GUIDE_SITE_NAME },
        publisher: { '@type': 'Organization', name: GUIDE_SITE_NAME },
        image: GUIDE_OG_IMAGE,
      },
      {
        '@type': 'FAQPage',
        mainEntity: guide.faqs.map((faq) => ({
          '@type': 'Question',
          name: faq.question,
          acceptedAnswer: {
            '@type': 'Answer',
            text: faq.answer,
          },
        })),
      },
    ],
  };
}

export function buildGuidesIndexJsonLd(): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: '首頁', item: `${GUIDE_CANONICAL_ORIGIN}/` },
          { '@type': 'ListItem', position: 2, name: '買房環境指南', item: GUIDE_INDEX_META.canonical },
        ],
      },
      {
        '@type': 'CollectionPage',
        name: GUIDE_INDEX_META.title,
        description: GUIDE_INDEX_META.description,
        url: GUIDE_INDEX_META.canonical,
        inLanguage: 'zh-Hant-TW',
      },
    ],
  };
}

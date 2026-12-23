type HttpsUrl = `https://${string}`;
type License = { licenseId: string; licenseUrl: HttpsUrl };
type Source = {
  name: string;
  provider: string;
  sourceUrl?: HttpsUrl;
  sourceLabel?: string;
} & (License & { status?: 'unavailable' | 'unverified' }
  | { status: 'unavailable' | 'unverified'; licenseId?: never; licenseUrl?: never });

type Coverage = {
  status: 'available' | 'unavailable' | 'unverified' | 'not-applicable';
  note?: string;
  url?: HttpsUrl;
};

export const cities = [
  ['taipei', '臺北市'], ['newtaipei', '新北市'], ['taoyuan', '桃園市'],
  ['taichung', '臺中市'], ['tainan', '臺南市'], ['kaohsiung', '高雄市'],
  ['hsinchucity', '新竹市'], ['hsinchucounty', '新竹縣'], ['keelung', '基隆市'],
] as const;

type CityId = typeof cities[number][0];
type Topic = {
  id: string;
  title: string;
  sources: readonly Source[];
  coverage: readonly { name: string; byCity: Record<CityId, Coverage> }[];
};

export const RELEASE_DATE = '2026-12-06';

const government: License = { licenseId: '政府資料開放授權第 1 版', licenseUrl: 'https://data.gov.tw/license' };
const announcement: License = { licenseId: '政府公告（著作權法第 9 條）', licenseUrl: 'https://law.moj.gov.tw/LawClass/LawSingle.aspx?pcode=J0070017&flno=9' };
const odbl: License = { licenseId: 'ODbL 1.0', licenseUrl: 'https://opendatacommons.org/licenses/odbl/1-0/' };
const ccBy: License = { licenseId: 'CC BY 4.0', licenseUrl: 'https://creativecommons.org/licenses/by/4.0/' };
const geology = '經濟部地質調查及礦業管理中心';
const osm = 'OpenStreetMap 貢獻者';
const protomaps: HttpsUrl = 'https://docs.protomaps.com/basemaps/downloads';
const geofabrik: HttpsUrl = 'https://download.geofabrik.de/asia/taiwan.html';
const tdx: HttpsUrl = 'https://tdx.transportdata.tw/';
const youbike: HttpsUrl = 'https://www.youbike.com.tw/';

function dataset(id: number): HttpsUrl {
  return `https://data.gov.tw/dataset/${id}`;
}

function available(note?: string, url?: HttpsUrl): Coverage {
  return { status: 'available', note, url };
}

function allCities(value: Coverage): Record<CityId, Coverage> {
  return Object.fromEntries(cities.map(([id]) => [id, value])) as Record<CityId, Coverage>;
}

const noMrt: Coverage = { status: 'not-applicable', note: '沒有營運中的捷運' };
const noFlood: Coverage = { status: 'unavailable', note: '水利署圖檔（25766）', url: dataset(25766) };
const osmParks = available('由 Protomaps 底圖擷取', protomaps);

export const topics: readonly Topic[] = [
  {
    id: 'housing',
    title: '房價與建物',
    sources: [
      { name: '房屋成交價格', provider: '內政部不動產交易實價查詢服務網', sourceUrl: 'https://plvr.land.moi.gov.tw/DownloadOpenData', ...government },
      { name: '門牌位置', provider: '各縣市政府', sourceUrl: dataset(155472), sourceLabel: '臺北資料', ...government },
      { name: '臺北市公寓大廈組織報備（管理委員會名稱）', provider: '臺北市政府', sourceUrl: dataset(132391), ...government },
      { name: '新北市公寓大廈管理組織報備清冊（管理委員會名稱）', provider: '新北市政府', sourceUrl: dataset(139727), ...government },
      { name: '新竹市公寓大廈管理組織報備清冊（管理委員會名稱）', provider: '新竹市政府', sourceUrl: dataset(87886), ...government },
    ],
    coverage: [
      { name: '實價登錄', byCity: { ...allCities(available('住宅成交（18703）', dataset(18703))), keelung: available('住宅成交（18703），只有區域彙總', dataset(18703)) } },
      { name: '門牌位置', byCity: {
        taipei: available('臺北市民政局（155472）', dataset(155472)),
        newtaipei: available('新北市民政局門牌資料', 'https://data.ntpc.gov.tw/api/datasets/d7b568ab-3819-40c8-a6e7-a6b199443101/csv'),
        taoyuan: available('桃園市政府民政局，115 年 10 月版；原資料集頁已失效', 'https://data.tycg.gov.tw/'),
        taichung: available('臺中市政府民政局（137998），110 年版，部分新門牌缺漏', dataset(137998)),
        tainan: { status: 'unverified', note: '已採用臺南市政府民政局 114 年門牌資料，資料集編號待確認' },
        kaohsiung: available('高雄市政府（177859）', dataset(177859)),
        hsinchucity: available('新竹市政府（157547），座標為人工參考點', dataset(157547)),
        hsinchucounty: available('新竹縣政府民政處（172380）', dataset(172380)),
        keelung: { status: 'unavailable', note: '無批次門牌檔，未提供逐棟成交點位' },
      } },
    ],
  },
  {
    id: 'transport',
    title: '交通',
    sources: [
      { name: '捷運出入口（雙北）', provider: '臺北大眾捷運公司', sourceUrl: dataset(128428), ...government },
      { name: '捷運站位置（桃園機場線）', provider: '桃園大眾捷運公司', sourceUrl: 'https://www.tymetro.com.tw/', ...government },
      { name: '捷運出入口（臺中、高雄）', provider: '交通部運輸資料流通服務（TDX）', sourceUrl: tdx, ...government },
      { name: 'YouBike 站點', provider: '臺北市交通局、新北市交通局、微笑單車', sourceUrl: youbike, ...government },
      { name: '公車站牌', provider: `${osm}（經 Protomaps 底圖）`, sourceUrl: protomaps, ...odbl },
      { name: '臺鐵、高鐵、轉運站、停車場、高速公路交流道', provider: `${osm}（經 Geofabrik 擷取）`, sourceUrl: geofabrik, ...odbl },
    ],
    coverage: [
      { name: '捷運', byCity: {
        ...allCities(noMrt),
        taipei: available('臺北捷運（128428）', dataset(128428)),
        newtaipei: available('臺北捷運（128428），未收錄淡海及安坑輕軌', dataset(128428)),
        taoyuan: available('桃園捷運 2018 年 XML，僅機場線站位，精度約 100 公尺', 'https://www.tymetro.com.tw/'),
        taichung: available('TDX（TMRT），29 個出入口／18 站', tdx),
        kaohsiung: available('TDX（KRTC），155 個出入口／38 站，未收錄輕軌', tdx),
      } },
      { name: 'YouBike 站點', byCity: {
        ...allCities(available('YouBike 官方站點清單', youbike)),
        taipei: available('臺北市交通局（137993）', dataset(137993)),
        newtaipei: available('新北市交通局站點清單', 'https://data.ntpc.gov.tw/api/datasets/010e5b15-3823-4b20-b401-b1cf000550c5/json'),
        keelung: { status: 'not-applicable', note: '目前資料包未收錄 YouBike' },
      } },
    ],
  },
  {
    id: 'amenities',
    title: '生活機能',
    sources: [
      { name: '公園', provider: '臺北、新北與桃園市政府', sourceUrl: dataset(128366), sourceLabel: '臺北資料', ...government },
      { name: '公園、醫院、診所、超商、超市與市場', provider: `${osm}（經 Protomaps 底圖）`, sourceUrl: protomaps, ...odbl },
      { name: '學校、幼兒園、藥局、圖書館、郵局、運動中心、健身房、警察與消防據點', provider: `${osm}（經 Geofabrik 擷取）`, sourceUrl: geofabrik, ...odbl },
      { name: '臺北市國小學區（115 學年度）', provider: '臺北市政府教育局', sourceUrl: dataset(121151), ...government },
      { name: '臺北市國中學區（115 學年度）', provider: '臺北市政府教育局', sourceUrl: dataset(121151), ...government },
      { name: '新北市國小學區（115 學年度）', provider: '新北市政府教育局', sourceUrl: dataset(124829), ...government },
      { name: '新北市國中學區（115 學年度）', provider: '新北市政府教育局', sourceUrl: dataset(172893), ...government },
      { name: '桃園市國小學區（115 學年度）', provider: '桃園市政府教育局', sourceUrl: 'https://www.tyc.edu.tw/News.aspx?n=5208&sms=11286', ...announcement },
      { name: '桃園市國中學區（115 學年度）', provider: '桃園市政府教育局', sourceUrl: 'https://www.tyc.edu.tw/News.aspx?n=5208&sms=11286', ...announcement },
      { name: '臺中市國小學區（115 學年度）', provider: '臺中市政府教育局', sourceUrl: 'https://tc.edu.tw/cms-file/699bb9e2bfbb033281097f8f.pdf', ...announcement },
      { name: '臺中市國中學區（115 學年度）', provider: '臺中市政府教育局', sourceUrl: 'https://www.east.taichung.gov.tw/media/1312171/%E6%9C%AC%E5%B8%82115%E5%AD%B8%E5%B9%B4%E5%BA%A6%E5%9C%8B%E6%B0%91%E4%B8%AD%E5%AD%B8%E5%AD%B8%E5%8D%80%E8%A1%A8.pdf', ...announcement },
      { name: '臺南市國小學區（115 學年度）', provider: '臺南市政府教育局', sourceUrl: 'https://www.tn.edu.tw/wp-content/plugins/download-attachments/includes/download.php?id=17755', ...announcement },
      { name: '臺南市國中學區（115 學年度）', provider: '臺南市政府教育局', sourceUrl: 'https://web.tainan.gov.tw/tnwcdo/News_Content.aspx?n=19944&sms=18797&s=8788064', ...announcement },
      { name: '高雄市國小學區（115 學年度）', provider: '高雄市政府教育局', sourceUrl: 'https://orgws.kcg.gov.tw/001/KcgOrgUploadFiles/223/RelFile/0/70200/0d39cbaa-62e4-4385-b4a3-e3d8e720280c.pdf', ...announcement },
      { name: '高雄市國中學區（115 學年度）', provider: '高雄市政府教育局', sourceUrl: 'https://orgws.kcg.gov.tw/001/KcgOrgUploadFiles/223/RelFile/0/63995/aecc9642-2a42-45c8-a01c-22868c56adc8.pdf', ...announcement },
      { name: '新竹市國小學區（115 學年度）', provider: '新竹市政府教育處', sourceUrl: 'https://www.hc.edu.tw/edub/basic/schoolarea/115ps.pdf', ...announcement },
      { name: '新竹市國中學區（115 學年度）', provider: '新竹市政府教育處', sourceUrl: 'https://www.hc.edu.tw/edub/basic/schoolarea/115jh.pdf', ...announcement },
      { name: '新竹縣國小學區（115 學年度）', provider: '新竹縣政府（學校網站轉載）', sourceUrl: 'https://serc.hcc.edu.tw/var/file/145/1145/img/796686478.pdf', ...announcement },
      { name: '新竹縣國中學區（115 學年度）', provider: '新竹縣政府（學校網站轉載）', sourceUrl: 'https://serc.hcc.edu.tw/var/file/145/1145/img/796686478.pdf', ...announcement },
    ],
    coverage: [
      { name: '公園', byCity: {
        ...allCities(osmParks),
        taipei: available('臺北市公園路燈工程管理處（128366）', dataset(128366)),
        newtaipei: available('新北市政府公園清單，僅部分地址可定位', 'https://data.ntpc.gov.tw/api/datasets/5fe3a136-29cc-4695-a17e-6636a32c3342/json'),
        taoyuan: available('桃園市政府埤塘與特色公園清單，搭配 OpenStreetMap', 'https://data.tycg.gov.tw/'),
        tainan: { status: 'unverified', note: '臺南市政府公園清單（資料集編號待確認），搭配 OpenStreetMap' },
      } },
      { name: '其他設施', byCity: allCities(available('OpenStreetMap，實際收錄範圍各地不同')) },
    ],
  },
  {
    id: 'hazards',
    title: '風險與災害',
    sources: [
      { name: '淹水潛勢（臺北）', provider: '臺北市政府工務局水利工程處', sourceUrl: dataset(121550), ...government },
      { name: '淹水潛勢（其他縣市）', provider: '經濟部水利署', status: 'unavailable', sourceUrl: dataset(25766), ...government },
      { name: '活動斷層與斷層敏感區', provider: geology, sourceUrl: 'https://geomap.gsmma.gov.tw/mapguide/mapagent/mapagent.fcgi?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetCapabilities', ...government },
      { name: '土壤液化潛勢', provider: geology, sourceUrl: dataset(28708), ...government },
      { name: '土石流可能影響的範圍', provider: '農業部農村發展及水土保持署', sourceUrl: 'https://data.moa.gov.tw/open_detail.aspx?id=J73', ...government },
      { name: '山崩與地滑地質敏感區', provider: geology, sourceUrl: dataset(27744), ...government },
      { name: '加油站與加氣站', provider: '台灣中油', sourceUrl: dataset(6065), ...government },
      { name: '加油站與鄰近設施（如變電所、殯葬場、焚化廠、機場與監獄）', provider: `${osm}（經 Protomaps 底圖）`, sourceUrl: protomaps, ...odbl },
      { name: '高壓電塔、變電所、污水廠、掩埋場、瓦斯儲槽、納骨塔與寺廟', provider: `${osm}（經 Geofabrik 擷取）`, sourceUrl: geofabrik, ...odbl },
    ],
    coverage: [
      { name: '淹水', byCity: { ...allCities(noFlood), taipei: available('臺北市降雨積水模擬圖（121550）', dataset(121550)) } },
      { name: '其他地質圖資', byCity: {
        ...allCities(available('液化、斷層（5976）、山崩地滑敏感區與土石流', dataset(5976))),
        taipei: available('山腳斷層未公告敏感區；其餘地質圖資已取得'),
        newtaipei: available('山腳斷層未公告敏感區，液化未完整覆蓋'),
        taoyuan: available('斷層敏感區覆蓋為 0%'),
        keelung: available('斷層圖面未描繪崁腳斷層'),
      } },
      { name: '加氣站', byCity: { ...allCities(available('中油清單（16834），僅收錄可用門牌定位者', dataset(16834))), keelung: { status: 'unavailable', note: '缺門牌檔，無法定位中油清單（16834）', url: dataset(16834) } } },
    ],
  },
  {
    id: 'basemap',
    title: '地圖底圖',
    sources: [
      { name: '道路、地名與街區底圖', provider: `${osm}（由 Protomaps 製作）`, sourceUrl: protomaps, ...odbl },
      { name: '地表覆蓋（例如樹林、水域）', provider: 'ESA WorldCover 2020（隨 Protomaps 底圖提供）', sourceUrl: 'https://esa-worldcover.org/', ...ccBy },
      { name: '行政區界線', provider: '內政部國土測繪中心', sourceUrl: dataset(7441), ...government },
    ],
    coverage: [
      { name: '向量底圖', byCity: allCities(available('同一版底圖依縣市裁切')) },
      { name: '行政區界線', byCity: allCities(available('鄉鎮市區界線（7441）', dataset(7441))) },
    ],
  },
];

type ThirdParty = License & { name: string; version: string; url: HttpsUrl };
const mit: License = { licenseId: 'MIT', licenseUrl: 'https://opensource.org/license/mit' };
const bsd: License = { licenseId: 'BSD-3-Clause', licenseUrl: 'https://opensource.org/license/bsd-3-clause' };
const ofl: License = { licenseId: 'SIL OFL 1.1', licenseUrl: 'https://openfontlicense.org/open-font-license-official-text/' };
const basemapAssets = 'https://github.com/protomaps/basemaps-assets';

export const packages: readonly ThirdParty[] = [
  { name: 'gsap', version: '3.15.1', url: 'https://gsap.com/', licenseId: "Standard 'no charge' license: https://gsap.com/standard-license.", licenseUrl: 'https://gsap.com/standard-license' },
  { name: 'hono', version: '4.13.23', url: 'https://hono.dev/', ...mit },
  { name: 'maplibre-gl', version: '5.24.1', url: 'https://maplibre.org/maplibre-gl-js/docs/', ...bsd },
  { name: 'motion', version: '15.0.2', url: 'https://motion.dev/', ...mit },
  { name: 'pmtiles', version: '4.5.0', url: 'https://github.com/protomaps/PMTiles', ...bsd },
  { name: 'protomaps-themes-base', version: '4.5.0', url: 'https://github.com/protomaps/basemaps', ...bsd },
  { name: 'react', version: '19.1.10', url: 'https://react.dev/', ...mit },
  { name: 'react-dom', version: '19.1.10', url: 'https://react.dev/reference/react-dom', ...mit },
  { name: 'three', version: '0.187.0', url: 'https://threejs.org/', ...mit },
  { name: 'zod', version: '4.6.7', url: 'https://zod.dev/', ...mit },
  { name: 'zustand', version: '5.1.0', url: 'https://zustand.docs.pmnd.rs/', ...mit },
];

export const otherAssets: readonly ThirdParty[] = [
  { name: 'Noto Sans TC（Google Fonts）', version: '隨服務提供', url: 'https://fonts.google.com/noto/specimen/Noto+Sans+TC', ...ofl },
  { name: 'IBM Plex Mono（Google Fonts）', version: '隨服務提供', url: 'https://fonts.google.com/specimen/IBM+Plex+Mono', ...ofl },
  { name: 'Protomaps 底圖字型', version: '隨服務提供', url: basemapAssets, ...ofl },
  { name: 'Protomaps 底圖圖示', version: 'v4 / light', url: basemapAssets, ...mit },
];

export const statusLabels: Record<Coverage['status'], string> = {
  available: '已取得',
  unavailable: '尚未取得',
  unverified: '來源待確認',
  'not-applicable': '不適用',
};

export const TAIPEI_DISTRICTS = [
  '中山區', '中正區', '信義區', '內湖區', '北投區', '南港區',
  '士林區', '大同區', '大安區', '文山區', '松山區', '萬華區',
] as const;

const ZH_DIGIT_MAP: Record<string, string> = {
  '一': '1',
  '二': '2',
  '三': '3',
  '四': '4',
  '五': '5',
  '六': '6',
  '七': '7',
  '八': '8',
  '九': '9',
  '十': '10',
};

const DIGIT_TO_ZH_SECTION: Record<string, string> = {
  '1': '一',
  '2': '二',
  '3': '三',
  '4': '四',
  '5': '五',
  '6': '六',
  '7': '七',
  '8': '八',
  '9': '九',
  '10': '十',
};

/** 將全形英數與常見符號轉為半形。 */
export function toHalfWidth(input: string): string {
  return input
    .replace(/[\uFF01-\uFF5E]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/\u3000/g, ' ')
    .replace(/[－—–﹣]/g, '-');
}

/** 將「一段」「1段」「１段」統一為阿拉伯數字段（如 `1段`）供比對。 */
export function normalizeSectionDigits(input: string): string {
  return input
    .replace(/([一二三四五六七八九十])段/g, (_, zh: string) => `${ZH_DIGIT_MAP[zh] ?? zh}段`)
    .replace(/(\d+)段/g, '$1段');
}

/** 顯示用段名（將 `1段` 轉回慣用中文 `一段`）。 */
export function formatDisplayRoad(road: string): string {
  return toHalfWidth(road).trim().replace(/(\d+)段/g, (_, num: string) => `${DIGIT_TO_ZH_SECTION[num] ?? num}段`);
}

/** 去除門牌尾端的樓層、地下室與戶別，只保留到「號」與合法子號（例如 `45號`、`12號之1`）。 */
export function normalizeHouseNumber(rawNumber: string): string | null {
  const half = toHalfWidth(rawNumber).replace(/\s+/g, '');
  if (!half) return null;

  // 先正規化「12-1號」→「12號之1」、「12之1號」→「12號之1」
  const dashBefore = /^(\d+)[之-](\d+)號/.exec(half);
  if (dashBefore) return `${Number(dashBefore[1])}號之${Number(dashBefore[2])}`;

  // 常見格式：「12號之1二樓」、「45號地下一層」、「1號」
  const standard = /^(\d+)號(?:之(\d+))?/.exec(half);
  if (standard) {
    const main = Number(standard[1]);
    if (!Number.isFinite(main) || main <= 0) return null;
    if (standard[2]) {
      const sub = Number(standard[2]);
      return Number.isFinite(sub) && sub > 0 ? `${main}號之${sub}` : `${main}號`;
    }
    return `${main}號`;
  }

  // 僅輸入數字與子號（查詢時可能還沒打「號」）
  const bare = /^(\d+)(?:[之-](\d+))?$/.exec(half);
  if (bare) {
    const main = Number(bare[1]);
    if (!Number.isFinite(main) || main <= 0) return null;
    return bare[2] ? `${main}號之${Number(bare[2])}` : `${main}號`;
  }

  return null;
}

/** 九市城市名前綴（查詢正規化時剝除；「台」寫法已先由 台→臺 統一，故只列「臺」版本）。 */
export const TAIWAN_CITY_PREFIXES: readonly string[] = [
  '臺北市', '新北市', '桃園市', '臺中市', '臺南市', '高雄市', '新竹市', '新竹縣', '基隆市',
];

/** 自路名索引推導行政區清單（長名優先，避免「北區」誤吃「北屯區」前綴）。 */
export function deriveDistrictsFromRoads(roads: readonly RoadIndexEntry[]): string[] {
  return [...new Set(roads.map((r) => r.d))].sort((a, b) => b.length - a.length);
}

/** 正規化地址查詢字串：去空白、轉半形、台→臺、統一「段」與「之」、拆出可選行政區與剩餘文字。 */
export function normalizeAddressQuery(rawQuery: string, districts: readonly string[] = TAIPEI_DISTRICTS): {
  raw: string;
  normalized: string;
  district: string | null;
  withoutPrefix: string;
} {
  let text = toHalfWidth(rawQuery)
    .replace(/\s+/g, '')
    .replace(/台/g, '臺');

  text = normalizeSectionDigits(text);
  // 去掉可選郵遞區號與任一九市城市名前綴（多城市化後不再寫死單一城市）
  text = text.replace(/^\d{3,6}/, '');
  for (const prefix of TAIWAN_CITY_PREFIXES) {
    if (text.startsWith(prefix)) {
      text = text.slice(prefix.length);
      break;
    }
  }

  let district: string | null = null;
  let withoutPrefix = text;
  const sortedDistricts = [...districts].sort((a, b) => b.length - a.length);
  for (const d of sortedDistricts) {
    if (text.startsWith(d)) {
      district = d;
      withoutPrefix = text.slice(d.length);
      break;
    }
  }

  // 統一查詢中的巷弄號寫法（例如 12-1號 / 12之1 → 12號之1 或保留前綴比對）
  const normalizedSuffix = withoutPrefix
    .replace(/(\d+)-(\d+)號/g, '$1號之$2')
    .replace(/(\d+)之(\d+)號/g, '$1號之$2')
    .replace(/(\d+)號-(\d+)/g, '$1號之$2');

  return {
    raw: rawQuery.trim(),
    normalized: (district ?? '') + normalizedSuffix,
    district,
    withoutPrefix: normalizedSuffix,
  };
}

/** 去除查詢開頭的里／鄰段落（例：「崇善里」「3鄰」），門牌索引不含里鄰資訊。
 * 僅供比對失敗時的 fallback 使用：路名本身可能含「里」（例：大里路、八里大道、大里一街），
 * 故里段剝除後剩餘文字不得以路／街／巷／弄／段／號開頭，否則視為路名的一部分、不剝除。 */
export function stripLiLinPrefix(input: string): string {
  let text = input;
  const li = /^([\u4e00-\u9fa5]{1,4})里/.exec(text);
  if (li) {
    const rest = text.slice(li[0].length);
    // 里後可能接鄰段（例：3鄰），先跳過鄰段再判斷剩餘是否為完整路名；
    // 剩餘必須像一段完整路名（至少 2 字＋路／街／巷／弄／大道／段），
    // 否則「里」很可能是路名本身的一部分（例：大里路、八里大道、大里一街），不剝除
    const restAfterLin = rest.replace(/^(\d+|[一二三四五六七八九十]+)鄰/, '');
    if (restAfterLin && /^[\u4e00-\u9fa5]{2,}?(路|街|巷|弄|大道|段)/.test(restAfterLin)) {
      text = rest;
    }
  }
  // 鄰段：阿拉伯或中文數字＋鄰（例：3鄰、三鄰），通常接在里段之後，也可單獨出現
  const lin = /^(\d+|[一二三四五六七八九十]+)鄰/.exec(text);
  if (lin) {
    text = text.slice(lin[0].length);
  }
  return text;
}

export type RoadIndexEntry = {
  id: string;
  d: string;     // 行政區
  r: string;     // 顯示路街段名
  k: string;     // 正規化比對路名（如 仁愛路4段）
  s: string;     // 分檔 ID（如 s00..s63）
  lng: number;
  lat: number;
  n: number;     // 該路門牌總數
};

export type RoadsIndexFile = {
  version: string;
  source: string;
  totalRoads: number;
  totalAddresses: number;
  roads: RoadIndexEntry[];
};

/** 單一門牌精簡紀錄：[正規化後段（含巷弄號，如 "1號" 或 "10巷2弄3號"）, lng, lat] */
export type AddressShardEntry = [string, number, number];
export type AddressShardFile = Record<string, AddressShardEntry[]>;

export type SearchCandidate = {
  kind: 'road' | 'address';
  label: string;
  district: string;
  roadId: string;
  shardId: string;
  lng: number;
  lat: number;
  score: number;
};

/** 路名索引比對評分（純函式）：相等 100、輸入含路名＋門牌 90＋路名長、路名為輸入前綴 75 起、路名包含輸入 50。 */
function scoreRoads(
  roads: readonly RoadIndexEntry[],
  q: { district: string | null; withoutPrefix: string },
): { road: RoadIndexEntry; score: number }[] {
  const scored: { road: RoadIndexEntry; score: number }[] = [];
  for (const road of roads) {
    if (q.district && road.d !== q.district) continue;
    const target = q.withoutPrefix;
    if (!target) {
      scored.push({ road, score: 10 });
      continue;
    }

    if (target === road.k) {
      scored.push({ road, score: 100 });
    } else if (target.startsWith(road.k)) {
      // 使用者輸入含路名＋門牌（例如 市府路1號），優先配對最長路名
      scored.push({ road, score: 90 + road.k.length });
    } else if (road.k.startsWith(target)) {
      scored.push({ road, score: 75 - Math.min(20, road.k.length - target.length) });
    } else if (road.k.includes(target)) {
      scored.push({ road, score: 50 });
    }
  }
  return scored;
}

/** 實際用於比對的查詢：原始正規化結果優先；若完全配對不到路段，再試去掉開頭里／鄰段落後的版本。
 * 里段只在 fallback 剝除，因為路名本身可能含「里」（例：大里路、八里大道），盲目剝除會破壞原本查得到的路名查詢。 */
export function resolveSearchQuery(
  roads: readonly RoadIndexEntry[],
  rawQuery: string,
  districts?: readonly string[],
): { raw: string; normalized: string; district: string | null; withoutPrefix: string } {
  const q = normalizeAddressQuery(rawQuery, districts ?? deriveDistrictsFromRoads(roads));
  if (q.withoutPrefix.length < 1 && !q.district) return q;
  if (scoreRoads(roads, q).length > 0) return q;
  const stripped = stripLiLinPrefix(q.withoutPrefix);
  if (stripped === q.withoutPrefix || stripped.length < 1) return q;
  const retry = { ...q, withoutPrefix: stripped, normalized: (q.district ?? '') + stripped };
  return scoreRoads(roads, retry).length > 0 ? retry : q;
}

/** 在路名索引中找出最相關的路段（純瀏覽器離線計算）。 */
export function matchRoads(
  roads: readonly RoadIndexEntry[],
  rawQuery: string,
  limit = 8,
  districts?: readonly string[],
): RoadIndexEntry[] {
  const q = resolveSearchQuery(roads, rawQuery, districts);
  if (q.withoutPrefix.length < 1 && !q.district) return [];

  const scored = scoreRoads(roads, q);
  scored.sort((a, b) => b.score - a.score || b.road.n - a.road.n);
  return scored.slice(0, limit).map((s) => s.road);
}

/** 結合路名索引與已載入分片，回傳最多 8 筆候選地址或路名。 */
export function matchAddressCandidates(
  roads: readonly RoadIndexEntry[],
  loadedShards: ReadonlyMap<string, AddressShardFile>,
  rawQuery: string,
  limit = 8,
  options?: { cityName?: string; districts?: readonly string[] },
): SearchCandidate[] {
  const cityName = options?.cityName ?? '臺北市';
  const districts = options?.districts ?? deriveDistrictsFromRoads(roads);
  const q = resolveSearchQuery(roads, rawQuery, districts);
  if (q.withoutPrefix.length < 2 && !q.district) return [];

  const matchedRoads = matchRoads(roads, rawQuery, 12, districts);
  const candidates: SearchCandidate[] = [];

  for (const road of matchedRoads) {
    const rest = q.withoutPrefix.startsWith(road.k) ? q.withoutPrefix.slice(road.k.length) : '';
    const shard = loadedShards.get(road.s);
    const entries = shard?.[road.id];

    if (rest && entries && entries.length > 0) {
      const normalizedRest = rest.replace(/(\d+)[之-](\d+)$/, '$1號之$2');
      for (const [suffix, lng, lat] of entries) {
        let score = 0;
        if (suffix === rest || suffix === normalizedRest || suffix === `${rest}號`) {
          score = 200;
        } else if (suffix.startsWith(rest) || suffix.startsWith(normalizedRest)) {
          score = 160 - Math.min(30, suffix.length - rest.length);
        } else if (suffix.includes(rest)) {
          score = 120;
        }
        if (score > 0) {
          candidates.push({
            kind: 'address',
            label: `${cityName}${road.d}${road.r}${suffix}`,
            district: road.d,
            roadId: road.id,
            shardId: road.s,
            lng,
            lat,
            score: score + (q.district === road.d ? 15 : 0),
          });
        }
      }
    }

    // 若使用者未輸入門牌尾段，或作為路名本身候選
    if (!rest || candidates.length < limit) {
      candidates.push({
        kind: 'road',
        label: `${cityName}${road.d}${road.r}`,
        district: road.d,
        roadId: road.id,
        shardId: road.s,
        lng: road.lng,
        lat: road.lat,
        score: rest ? 60 : (road.k.startsWith(q.withoutPrefix) ? 95 : 70) + (q.district === road.d ? 10 : 0),
      });
    }
  }

  // 去重並依分數排序取前 limit 筆
  const seen = new Set<string>();
  candidates.sort((a, b) => b.score - a.score || a.label.length - b.label.length);
  const unique: SearchCandidate[] = [];
  for (const c of candidates) {
    if (seen.has(c.label)) continue;
    seen.add(c.label);
    unique.push(c);
    if (unique.length >= limit) break;
  }
  return unique;
}

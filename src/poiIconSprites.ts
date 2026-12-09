export type PoiIconShape =
  | 'rounded-square'
  | 'circle'
  | 'pill'
  | 'diamond'
  | 'hexagon'
  | 'triangle'
  | 'octagon';

export type PoiIconKey =
  | 'mrt-accessible'
  | 'mrt'
  | 'youbike'
  | 'bus'
  | 'hospital'
  | 'clinic'
  | 'convenience'
  | 'supermarket'
  | 'market'
  | 'park'
  | 'green-space'
  | 'plaza'
  | 'fuel'
  | 'lpg'
  | 'substation'
  | 'funeral'
  | 'waste';

export type PoiIconDefinition = {
  key: PoiIconKey;
  label: string;
  symbol: string;
  shape: PoiIconShape;
  bg: string;
  border: string;
  fg: string;
};

/** 公共設施顯示門檻：zoom < 13 隱藏、13–15 彩色圓點、zoom ≥ 15 具形狀＋文字圖示。 */
export const POI_MIN_ZOOM = 13;
export const POI_ICON_MIN_ZOOM = 15;

/** 較密集的 POI 圖層在 zoom ≥ 15 啟用自動避讓，避免蓋住逐棟成交價格。 */
export const DENSE_POI_LAYER_IDS = new Set<string>([
  'poi-bus-stops',
  'poi-stores',
  'poi-youbike',
]);

/** 公共設施子類別圖示定義（形狀＋符號＋顏色三重區分，不單靠顏色）。 */
export const POI_ICON_DEFS: readonly PoiIconDefinition[] = [
  // 交通
  { key: 'mrt-accessible', label: '捷運無障礙出口', symbol: 'M+', shape: 'rounded-square', bg: '#0369a1', border: '#ffffff', fg: '#ffffff' },
  { key: 'mrt', label: '捷運出口', symbol: 'M', shape: 'rounded-square', bg: '#0284c7', border: '#ffffff', fg: '#ffffff' },
  { key: 'youbike', label: 'YouBike 2.0', symbol: 'U', shape: 'circle', bg: '#d97706', border: '#ffffff', fg: '#ffffff' },
  { key: 'bus', label: '公車站牌', symbol: '公', shape: 'pill', bg: '#0f766e', border: '#ffffff', fg: '#ffffff' },
  // 醫療與生活
  { key: 'hospital', label: '醫院', symbol: '+', shape: 'rounded-square', bg: '#dc2626', border: '#ffffff', fg: '#ffffff' },
  { key: 'clinic', label: '診所', symbol: '診', shape: 'circle', bg: '#e11d48', border: '#ffffff', fg: '#ffffff' },
  { key: 'convenience', label: '便利商店', symbol: '超', shape: 'rounded-square', bg: '#ea580c', border: '#ffffff', fg: '#ffffff' },
  { key: 'supermarket', label: '超市', symbol: '市', shape: 'diamond', bg: '#059669', border: '#ffffff', fg: '#ffffff' },
  { key: 'market', label: '傳統市場', symbol: '場', shape: 'hexagon', bg: '#92400e', border: '#ffffff', fg: '#ffffff' },
  { key: 'park', label: '公園', symbol: '園', shape: 'circle', bg: '#16a34a', border: '#ffffff', fg: '#ffffff' },
  { key: 'green-space', label: '綠地', symbol: '綠', shape: 'diamond', bg: '#15803d', border: '#ffffff', fg: '#ffffff' },
  { key: 'plaza', label: '廣場', symbol: '廣', shape: 'rounded-square', bg: '#0f766e', border: '#ffffff', fg: '#ffffff' },
  // 嫌惡設施（多用三角、菱形、八角等警示幾何造型）
  { key: 'fuel', label: '加油站', symbol: '油', shape: 'triangle', bg: '#7c3aed', border: '#ffffff', fg: '#ffffff' },
  { key: 'lpg', label: '加氣站', symbol: '氣', shape: 'triangle', bg: '#4338ca', border: '#ffffff', fg: '#ffffff' },
  { key: 'substation', label: '變電所', symbol: '電', shape: 'diamond', bg: '#b45309', border: '#ffffff', fg: '#ffffff' },
  { key: 'funeral', label: '殯葬設施', symbol: '殯', shape: 'octagon', bg: '#475569', border: '#ffffff', fg: '#ffffff' },
  { key: 'waste', label: '焚化／廢棄物場', symbol: '廢', shape: 'octagon', bg: '#991b1b', border: '#ffffff', fg: '#ffffff' },
] as const;

export const POI_ICON_MAP: Record<string, PoiIconDefinition> = Object.fromEntries(
  POI_ICON_DEFS.map((d) => [d.key, d]),
);

export function isPoiLayerId(layerId: string): boolean {
  return layerId.startsWith('poi-');
}

export function getPoiSpriteId(iconKey: string): string {
  return `poi-${iconKey}`;
}

export type PoiSpriteMap = {
  addImage: (
    id: string,
    image: ImageData | { width: number; height: number; data: Uint8Array | Uint8ClampedArray },
    options?: { pixelRatio?: number },
  ) => void;
  hasImage?: (id: string) => boolean;
};

function traceRoundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function traceShape(ctx: CanvasRenderingContext2D, shape: PoiIconShape, cx: number, cy: number, r: number) {
  switch (shape) {
    case 'rounded-square':
      traceRoundedRect(ctx, cx - r, cy - r, r * 2, r * 2, 7);
      break;
    case 'pill':
      traceRoundedRect(ctx, cx - r - 2, cy - r + 2, (r + 2) * 2, (r - 2) * 2, 11);
      break;
    case 'circle':
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.closePath();
      break;
    case 'diamond':
      ctx.beginPath();
      ctx.moveTo(cx, cy - r - 1);
      ctx.lineTo(cx + r + 1, cy);
      ctx.lineTo(cx, cy + r + 1);
      ctx.lineTo(cx - r - 1, cy);
      ctx.closePath();
      break;
    case 'triangle':
      ctx.beginPath();
      ctx.moveTo(cx, cy - r - 1);
      ctx.lineTo(cx + r + 1, cy + r - 1);
      ctx.lineTo(cx - r - 1, cy + r - 1);
      ctx.closePath();
      break;
    case 'hexagon': {
      ctx.beginPath();
      for (let i = 0; i < 6; i += 1) {
        const angle = (Math.PI / 3) * i - Math.PI / 6;
        const px = cx + (r + 1) * Math.cos(angle);
        const py = cy + (r + 1) * Math.sin(angle);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      break;
    }
    case 'octagon': {
      ctx.beginPath();
      for (let i = 0; i < 8; i += 1) {
        const angle = (Math.PI / 4) * i + Math.PI / 8;
        const px = cx + (r + 1) * Math.cos(angle);
        const py = cy + (r + 1) * Math.sin(angle);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      break;
    }
  }
}

/** 以 Canvas 2D 產生 2x 解析度（44×44px）的公共設施圖示。 */
function renderPoiSpriteImageData(def: PoiIconDefinition): ImageData | null {
  if (typeof document === 'undefined') return null;
  const size = 44;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const cx = size / 2;
  const cy = size / 2;
  const r = 16;

  ctx.clearRect(0, 0, size, size);

  // 底層陰影（加深以加強與底圖的對比）
  ctx.save();
  ctx.fillStyle = 'rgba(15, 23, 42, 0.38)';
  traceShape(ctx, def.shape, cx, cy + 2, r);
  ctx.fill();
  ctx.restore();

  // 主體填色與白色外框（加粗白色 halo 讓圖示在淺色底圖上更醒目）
  ctx.save();
  traceShape(ctx, def.shape, cx, cy, r);
  ctx.fillStyle = def.bg;
  ctx.fill();
  ctx.lineWidth = 3.6;
  ctx.strokeStyle = def.border;
  ctx.stroke();
  ctx.restore();

  // 居中符號／文字（讓色弱使用者無須依賴顏色也能辨識）
  ctx.save();
  ctx.fillStyle = def.fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const fontSize = def.symbol.length >= 2 ? 14 : def.symbol === '+' ? 21 : 16;
  ctx.font = `700 ${fontSize}px "Noto Sans TC", "Microsoft JhengHei", system-ui, sans-serif`;
  const textY = def.shape === 'triangle' ? cy + 4 : cy + 0.5;
  ctx.fillText(def.symbol, cx, textY);
  ctx.restore();

  return ctx.getImageData(0, 0, size, size);
}

/** 預先註冊 POI WebGL 圖示至 MapLibre。 */
export function registerPoiIconsOnMap(map: PoiSpriteMap): number {
  if (typeof map.addImage !== 'function') return 0;
  let registered = 0;
  for (const def of POI_ICON_DEFS) {
    const id = getPoiSpriteId(def.key);
    if (typeof map.hasImage === 'function' && map.hasImage(id)) continue;
    const imageData = renderPoiSpriteImageData(def);
    if (imageData) {
      map.addImage(id, imageData, { pixelRatio: 2 });
      registered += 1;
    }
  }
  return registered;
}

/** 供 zoom 13–15 圓點層使用的 MapLibre match 顏色運算式。 */
export function buildPoiDotColorExpression(): unknown[] {
  const expr: unknown[] = ['match', ['get', 'iconKey']];
  for (const def of POI_ICON_DEFS) {
    expr.push(def.key, def.bg);
  }
  expr.push('#475569');
  return expr;
}

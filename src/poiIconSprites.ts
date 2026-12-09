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
  | 'waste'
  | 'power-tower'
  | 'wastewater'
  | 'landfill'
  | 'columbarium'
  | 'gas-storage'
  | 'prison'
  | 'airport'
  | 'temple';

export type PoiIconDefinition = {
  key: PoiIconKey;
  label: string;
  symbol: string;
  shape: PoiIconShape;
  bg: string;
  border: string;
  fg: string;
};

/** 公共設施顯示門檻：zoom < 13 隱藏、zoom ≥ 13 直接顯示各類別專屬圖示（2026-12-09 起取代 13–15 彩色圓點）。 */
export const POI_MIN_ZOOM = 13;
export const POI_ICON_MIN_ZOOM = 13;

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
  { key: 'power-tower', label: '高壓電塔', symbol: '塔', shape: 'triangle', bg: '#ca8a04', border: '#ffffff', fg: '#ffffff' },
  { key: 'wastewater', label: '污水處理廠', symbol: '水', shape: 'circle', bg: '#0e7490', border: '#ffffff', fg: '#ffffff' },
  { key: 'landfill', label: '垃圾掩埋場', symbol: '埋', shape: 'octagon', bg: '#78350f', border: '#ffffff', fg: '#ffffff' },
  { key: 'columbarium', label: '納骨塔', symbol: '納', shape: 'octagon', bg: '#57534e', border: '#ffffff', fg: '#ffffff' },
  { key: 'gas-storage', label: '瓦斯儲槽／整壓站', symbol: '槽', shape: 'diamond', bg: '#6d28d9', border: '#ffffff', fg: '#ffffff' },
  { key: 'prison', label: '矯正機關', symbol: '矯', shape: 'rounded-square', bg: '#374151', border: '#ffffff', fg: '#ffffff' },
  { key: 'airport', label: '機場', symbol: '機', shape: 'circle', bg: '#075985', border: '#ffffff', fg: '#ffffff' },
  { key: 'temple', label: '寺廟／宮廟', symbol: '廟', shape: 'hexagon', bg: '#881337', border: '#ffffff', fg: '#ffffff' },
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

/**
 * 各類別專屬 pictogram（白色線圖／填色圖形，自繪 Canvas 向量路徑，等效 Maki 風格圖形）。
 * 座標以圖示中心 (cx, cy) 為原點、約 ±10px 範圍內作畫（畫布 44×44）。
 */
type PictogramDrawer = (ctx: CanvasRenderingContext2D, cx: number, cy: number, def: PoiIconDefinition) => void;

function withStroke(ctx: CanvasRenderingContext2D, width: number, draw: () => void) {
  ctx.save();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  draw();
  ctx.restore();
}

function withFill(ctx: CanvasRenderingContext2D, draw: () => void) {
  ctx.save();
  ctx.fillStyle = '#ffffff';
  draw();
  ctx.restore();
}

function line(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number) {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

function dot(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

const drawTrain: PictogramDrawer = (ctx, cx, cy) => {
  withStroke(ctx, 2.1, () => {
    ctx.beginPath();
    ctx.roundRect(cx - 7, cy - 10, 14, 17, 3);
    ctx.stroke();
    line(ctx, cx - 7, cy - 3.5, cx + 7, cy - 3.5);
    line(ctx, cx, cy - 10, cx, cy - 3.5);
    line(ctx, cx - 4.5, cy + 7, cx - 5.5, cy + 9.5);
    line(ctx, cx + 4.5, cy + 7, cx + 5.5, cy + 9.5);
  });
  withFill(ctx, () => {
    dot(ctx, cx - 3.8, cy + 2.2, 1.15);
    dot(ctx, cx + 3.8, cy + 2.2, 1.15);
  });
};

export const POI_PICTOGRAMS: Partial<Record<PoiIconKey, PictogramDrawer>> = {
  mrt: drawTrain,
  'mrt-accessible': (ctx, cx, cy, def) => {
    drawTrain(ctx, cx, cy, def);
    withStroke(ctx, 1.8, () => {
      line(ctx, cx + 6.2, cy - 9.8, cx + 10.6, cy - 9.8);
      line(ctx, cx + 8.4, cy - 12, cx + 8.4, cy - 7.6);
    });
  },
  youbike: (ctx, cx, cy) => {
    withStroke(ctx, 2, () => {
      ctx.beginPath();
      ctx.arc(cx - 5.5, cy + 5, 3.3, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx + 5.5, cy + 5, 3.3, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - 5.5, cy + 5);
      ctx.lineTo(cx - 1, cy - 3.2);
      ctx.lineTo(cx + 5.5, cy + 5);
      ctx.lineTo(cx - 2.4, cy + 5);
      ctx.lineTo(cx + 1.6, cy - 3.2);
      ctx.stroke();
      line(ctx, cx - 3, cy - 3.8, cx + 0.4, cy - 3.8);
      line(ctx, cx + 1.6, cy - 3.2, cx + 3.4, cy - 4.8);
    });
  },
  bus: (ctx, cx, cy) => {
    withStroke(ctx, 2.1, () => {
      ctx.beginPath();
      ctx.roundRect(cx - 7.5, cy - 9.5, 15, 16.5, 2.5);
      ctx.stroke();
      line(ctx, cx - 7.5, cy - 3, cx + 7.5, cy - 3);
      line(ctx, cx, cy - 9.5, cx, cy - 3);
    });
    withFill(ctx, () => {
      dot(ctx, cx - 4.5, cy + 2.8, 1.1);
      dot(ctx, cx + 4.5, cy + 2.8, 1.1);
      dot(ctx, cx - 4.5, cy + 7.8, 1.4);
      dot(ctx, cx + 4.5, cy + 7.8, 1.4);
    });
  },
  hospital: (ctx, cx, cy) => {
    withFill(ctx, () => {
      ctx.fillRect(cx - 2.3, cy - 7.5, 4.6, 15);
      ctx.fillRect(cx - 7.5, cy - 2.3, 15, 4.6);
    });
  },
  clinic: (ctx, cx, cy) => {
    withStroke(ctx, 3.4, () => {
      line(ctx, cx, cy - 6.5, cx, cy + 6.5);
      line(ctx, cx - 6.5, cy, cx + 6.5, cy);
    });
  },
  convenience: (ctx, cx, cy) => {
    withStroke(ctx, 2, () => {
      ctx.beginPath();
      ctx.moveTo(cx - 8.5, cy - 1.5);
      ctx.lineTo(cx - 6.8, cy - 7);
      ctx.lineTo(cx + 6.8, cy - 7);
      ctx.lineTo(cx + 8.5, cy - 1.5);
      ctx.stroke();
      line(ctx, cx - 6.5, cy - 1.5, cx - 6.5, cy + 8);
      line(ctx, cx + 6.5, cy - 1.5, cx + 6.5, cy + 8);
      line(ctx, cx - 6.5, cy + 8, cx + 6.5, cy + 8);
      ctx.beginPath();
      ctx.strokeRect(cx - 1.9, cy + 1.5, 3.8, 6.5);
    });
  },
  supermarket: (ctx, cx, cy) => {
    withStroke(ctx, 2, () => {
      ctx.beginPath();
      ctx.moveTo(cx - 9, cy - 6.5);
      ctx.lineTo(cx - 6.2, cy - 6.5);
      ctx.lineTo(cx - 4.6, cy + 3.5);
      ctx.lineTo(cx + 6.4, cy + 3.5);
      ctx.lineTo(cx + 8.2, cy - 3.8);
      ctx.lineTo(cx - 5.4, cy - 3.8);
      ctx.stroke();
      line(ctx, cx - 5.2, cy - 0.6, cx + 7.2, cy - 0.6);
    });
    withFill(ctx, () => {
      dot(ctx, cx - 3, cy + 7, 1.35);
      dot(ctx, cx + 5, cy + 7, 1.35);
    });
  },
  market: (ctx, cx, cy) => {
    withStroke(ctx, 2, () => {
      ctx.beginPath();
      ctx.moveTo(cx - 8.5, cy - 3.5);
      ctx.lineTo(cx, cy - 9);
      ctx.lineTo(cx + 8.5, cy - 3.5);
      ctx.stroke();
      line(ctx, cx - 6.5, cy - 3.5, cx - 6.5, cy + 8);
      line(ctx, cx + 6.5, cy - 3.5, cx + 6.5, cy + 8);
      line(ctx, cx - 7.5, cy + 2, cx + 7.5, cy + 2);
      line(ctx, cx - 7.5, cy + 8, cx + 7.5, cy + 8);
    });
  },
  park: (ctx, cx, cy) => {
    withStroke(ctx, 2.1, () => {
      ctx.beginPath();
      ctx.arc(cx, cy - 3.5, 5.4, 0, Math.PI * 2);
      ctx.stroke();
      line(ctx, cx, cy + 1.5, cx, cy + 8);
      line(ctx, cx - 6, cy + 8, cx + 6, cy + 8);
    });
  },
  'green-space': (ctx, cx, cy) => {
    withStroke(ctx, 2, () => {
      ctx.beginPath();
      ctx.moveTo(cx, cy + 8);
      ctx.bezierCurveTo(cx - 7.5, cy + 2, cx - 6.5, cy - 5, cx + 1, cy - 8.5);
      ctx.bezierCurveTo(cx + 7.5, cy - 2, cx + 6.5, cy + 4, cx, cy + 8);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx, cy + 8);
      ctx.quadraticCurveTo(cx + 0.6, cy, cx + 0.8, cy - 4);
      ctx.stroke();
    });
  },
  plaza: (ctx, cx, cy) => {
    withStroke(ctx, 2.1, () => {
      line(ctx, cx - 1.5, cy - 8, cx - 1.5, cy + 8);
      ctx.beginPath();
      ctx.moveTo(cx - 1.5, cy - 8);
      ctx.lineTo(cx + 7, cy - 5.2);
      ctx.lineTo(cx - 1.5, cy - 2.4);
      ctx.closePath();
      ctx.stroke();
      line(ctx, cx - 6.5, cy + 8, cx + 5.5, cy + 8);
    });
  },
  fuel: (ctx, cx, cy) => {
    withStroke(ctx, 2.1, () => {
      ctx.beginPath();
      ctx.strokeRect(cx - 6.5, cy - 9, 10.5, 17);
      ctx.strokeRect(cx - 4.2, cy - 6.3, 5.8, 4.6);
      ctx.beginPath();
      ctx.moveTo(cx + 4, cy - 3.5);
      ctx.bezierCurveTo(cx + 8.2, cy - 2.5, cx + 8.2, cy + 1.5, cx + 6.9, cy + 4.5);
      ctx.stroke();
      line(ctx, cx - 8, cy + 8, cx + 5.5, cy + 8);
    });
  },
  lpg: (ctx, cx, cy) => {
    withStroke(ctx, 2.1, () => {
      ctx.beginPath();
      ctx.roundRect(cx - 4.6, cy - 5.5, 9.2, 14, 3.5);
      ctx.stroke();
      line(ctx, cx, cy - 5.5, cx, cy - 8.2);
      line(ctx, cx - 2.6, cy - 8.2, cx + 2.6, cy - 8.2);
      line(ctx, cx - 4.6, cy + 1, cx + 4.6, cy + 1);
    });
  },
  substation: (ctx, cx, cy) => {
    withFill(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(cx + 1.8, cy - 9.5);
      ctx.lineTo(cx - 4.8, cy + 1);
      ctx.lineTo(cx - 0.6, cy + 1);
      ctx.lineTo(cx - 1.8, cy + 9.5);
      ctx.lineTo(cx + 4.8, cy - 1.6);
      ctx.lineTo(cx + 0.6, cy - 1.6);
      ctx.closePath();
      ctx.fill();
    });
  },
  'power-tower': (ctx, cx, cy) => {
    withStroke(ctx, 1.9, () => {
      line(ctx, cx - 5.5, cy + 9, cx - 1.8, cy - 9);
      line(ctx, cx + 5.5, cy + 9, cx + 1.8, cy - 9);
      line(ctx, cx - 6.8, cy - 6, cx + 6.8, cy - 6);
      line(ctx, cx - 4.7, cy + 4.2, cx + 4.7, cy + 4.2);
      line(ctx, cx - 3.9, cy - 1, cx + 3.9, cy - 1);
      line(ctx, cx - 3.9, cy - 1, cx + 4.7, cy + 4.2);
      line(ctx, cx + 3.9, cy - 1, cx - 4.7, cy + 4.2);
    });
  },
  funeral: (ctx, cx, cy) => {
    withStroke(ctx, 2.1, () => {
      ctx.beginPath();
      ctx.moveTo(cx - 6, cy + 8);
      ctx.lineTo(cx - 6, cy - 2);
      ctx.arc(cx, cy - 2, 6, Math.PI, 0);
      ctx.lineTo(cx + 6, cy + 8);
      ctx.stroke();
      line(ctx, cx - 8, cy + 8, cx + 8, cy + 8);
    });
    withStroke(ctx, 1.7, () => {
      line(ctx, cx, cy - 3.5, cx, cy + 2.5);
      line(ctx, cx - 2.3, cy - 0.8, cx + 2.3, cy - 0.8);
    });
  },
  waste: (ctx, cx, cy, def) => {
    withFill(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(cx, cy - 9.5);
      ctx.bezierCurveTo(cx + 3.6, cy - 4.8, cx + 6.6, cy - 1.6, cx + 6.6, cy + 2.4);
      ctx.arc(cx, cy + 2.4, 6.6, 0, Math.PI, false);
      ctx.bezierCurveTo(cx - 6.6, cy - 1.6, cx - 3.6, cy - 4.8, cx, cy - 9.5);
      ctx.fill();
    });
    ctx.save();
    ctx.fillStyle = def.bg;
    ctx.beginPath();
    ctx.moveTo(cx, cy - 1.5);
    ctx.bezierCurveTo(cx + 2, cy + 0.8, cx + 2.8, cy + 2, cx + 2.8, cy + 3.8);
    ctx.arc(cx, cy + 3.8, 2.8, 0, Math.PI, false);
    ctx.bezierCurveTo(cx - 2.8, cy + 2, cx - 2, cy + 0.8, cx, cy - 1.5);
    ctx.fill();
    ctx.restore();
  },
  landfill: (ctx, cx, cy) => {
    withStroke(ctx, 2, () => {
      ctx.beginPath();
      ctx.moveTo(cx - 6, cy - 3.5);
      ctx.lineTo(cx + 6, cy - 3.5);
      ctx.lineTo(cx + 4.4, cy + 8);
      ctx.lineTo(cx - 4.4, cy + 8);
      ctx.closePath();
      ctx.stroke();
      line(ctx, cx - 7.6, cy - 5.8, cx + 7.6, cy - 5.8);
      line(ctx, cx - 2.2, cy - 8.2, cx + 2.2, cy - 8.2);
    });
    withStroke(ctx, 1.6, () => {
      line(ctx, cx - 2, cy - 0.5, cx - 1.6, cy + 5);
      line(ctx, cx + 2, cy - 0.5, cx + 1.6, cy + 5);
    });
  },
  wastewater: (ctx, cx, cy) => {
    withStroke(ctx, 2.1, () => {
      ctx.beginPath();
      ctx.moveTo(cx, cy - 9.5);
      ctx.bezierCurveTo(cx + 4.2, cy - 3.8, cx + 6.2, cy - 0.6, cx + 6.2, cy + 2.6);
      ctx.arc(cx, cy + 2.6, 6.2, 0, Math.PI, false);
      ctx.bezierCurveTo(cx - 6.2, cy - 0.6, cx - 4.2, cy - 3.8, cx, cy - 9.5);
      ctx.stroke();
    });
    withStroke(ctx, 1.6, () => {
      ctx.beginPath();
      ctx.moveTo(cx - 3.6, cy + 3.8);
      ctx.quadraticCurveTo(cx - 1.8, cy + 2, cx, cy + 3.8);
      ctx.quadraticCurveTo(cx + 1.8, cy + 5.6, cx + 3.6, cy + 3.8);
      ctx.stroke();
    });
  },
  columbarium: (ctx, cx, cy) => {
    withStroke(ctx, 2, () => {
      ctx.beginPath();
      ctx.strokeRect(cx - 6, cy - 7.5, 12, 16);
      ctx.beginPath();
      ctx.moveTo(cx - 7.2, cy - 7.5);
      ctx.lineTo(cx, cy - 11);
      ctx.lineTo(cx + 7.2, cy - 7.5);
      ctx.stroke();
    });
    withStroke(ctx, 1.5, () => {
      line(ctx, cx - 6, cy - 2.2, cx + 6, cy - 2.2);
      line(ctx, cx - 6, cy + 3.1, cx + 6, cy + 3.1);
    });
  },
  'gas-storage': (ctx, cx, cy) => {
    withStroke(ctx, 2.1, () => {
      ctx.beginPath();
      ctx.roundRect(cx - 8.5, cy - 3.5, 17, 8.5, 4);
      ctx.stroke();
      line(ctx, cx - 5, cy + 5, cx - 5, cy + 8.5);
      line(ctx, cx + 5, cy + 5, cx + 5, cy + 8.5);
      line(ctx, cx, cy - 3.5, cx, cy - 6.2);
      line(ctx, cx - 2.2, cy - 6.2, cx + 2.2, cy - 6.2);
    });
  },
  prison: (ctx, cx, cy) => {
    withStroke(ctx, 2.2, () => {
      ctx.beginPath();
      ctx.strokeRect(cx - 7, cy - 8.5, 14, 17);
    });
    withStroke(ctx, 1.8, () => {
      line(ctx, cx - 3.5, cy - 8.5, cx - 3.5, cy + 8.5);
      line(ctx, cx, cy - 8.5, cx, cy + 8.5);
      line(ctx, cx + 3.5, cy - 8.5, cx + 3.5, cy + 8.5);
    });
  },
  airport: (ctx, cx, cy) => {
    withFill(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(cx, cy - 10);
      ctx.lineTo(cx + 1.9, cy - 4.2);
      ctx.lineTo(cx + 8.2, cy + 0.6);
      ctx.lineTo(cx + 8.2, cy + 3.2);
      ctx.lineTo(cx + 1.9, cy + 1.9);
      ctx.lineTo(cx + 1.9, cy + 6);
      ctx.lineTo(cx + 3.9, cy + 8.3);
      ctx.lineTo(cx + 3.9, cy + 10);
      ctx.lineTo(cx, cy + 9.1);
      ctx.lineTo(cx - 3.9, cy + 10);
      ctx.lineTo(cx - 3.9, cy + 8.3);
      ctx.lineTo(cx - 1.9, cy + 6);
      ctx.lineTo(cx - 1.9, cy + 1.9);
      ctx.lineTo(cx - 8.2, cy + 3.2);
      ctx.lineTo(cx - 8.2, cy + 0.6);
      ctx.lineTo(cx - 1.9, cy - 4.2);
      ctx.closePath();
      ctx.fill();
    });
  },
  temple: (ctx, cx, cy) => {
    // 寺廟／宮廟：雙層上翹燕尾脊屋頂＋雙柱＋基座
    withStroke(ctx, 1.9, () => {
      // 上層屋頂
      ctx.beginPath();
      ctx.moveTo(cx - 5.2, cy - 5.4);
      ctx.quadraticCurveTo(cx - 5.6, cy - 7.6, cx - 3.4, cy - 7.4);
      ctx.lineTo(cx + 3.4, cy - 7.4);
      ctx.quadraticCurveTo(cx + 5.6, cy - 7.6, cx + 5.2, cy - 5.4);
      ctx.stroke();
      line(ctx, cx - 3.4, cy - 7.4, cx - 3, cy - 4.6);
      line(ctx, cx + 3.4, cy - 7.4, cx + 3, cy - 4.6);
      // 主屋頂（簷角上翹）
      ctx.beginPath();
      ctx.moveTo(cx - 9.2, cy - 0.6);
      ctx.quadraticCurveTo(cx - 9.6, cy - 3.4, cx - 6.4, cy - 3);
      ctx.lineTo(cx + 6.4, cy - 3);
      ctx.quadraticCurveTo(cx + 9.6, cy - 3.4, cx + 9.2, cy - 0.6);
      ctx.stroke();
      // 雙柱與門楣
      line(ctx, cx - 6.2, cy - 0.4, cx - 6.2, cy + 6.4);
      line(ctx, cx + 6.2, cy - 0.4, cx + 6.2, cy + 6.4);
      line(ctx, cx - 6.2, cy + 0.8, cx + 6.2, cy + 0.8);
      // 基座
      line(ctx, cx - 8.2, cy + 8.6, cx + 8.2, cy + 8.6);
    });
    withFill(ctx, () => {
      dot(ctx, cx, cy - 9, 1.15);
    });
  },
};

/** 將單一 POI 圖示完整繪製到 Canvas（徽章形狀＋專屬 pictogram；無 pictogram 時退回文字符號）。 */
export function drawPoiSprite(ctx: CanvasRenderingContext2D, def: PoiIconDefinition, size = 44) {
  const cx = size / 2;
  const cy = size / 2;
  const r = 16 * (size / 44);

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

  const pictogram = POI_PICTOGRAMS[def.key as PoiIconKey];
  if (pictogram) {
    ctx.save();
    if (def.shape === 'triangle') ctx.translate(0, 3);
    pictogram(ctx, cx, cy, def);
    ctx.restore();
    return;
  }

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
  drawPoiSprite(ctx, def, size);
  return ctx.getImageData(0, 0, size, size);
}

const poiIconDataUrlCache = new Map<string, string>();

/** 供圖層面板圖例顯示與地圖相同的圖示圖片（data URL，含快取）。 */
export function getPoiIconDataUrl(iconKey: string): string | null {
  const def = POI_ICON_MAP[iconKey];
  if (!def || typeof document === 'undefined') return null;
  const cached = poiIconDataUrlCache.get(iconKey);
  if (cached) return cached;
  const size = 44;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  drawPoiSprite(ctx, def, size);
  const url = canvas.toDataURL('image/png');
  poiIconDataUrlCache.set(iconKey, url);
  return url;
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

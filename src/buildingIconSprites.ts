import {
  AGE_TIER_LIST,
  BUILDING_CATEGORY_LIST,
} from './buildingPointsTypes';
import type { AgeTier, BuildingCategory } from './buildingPointsTypes';

export type BuildingSpriteMap = {
  addImage: (
    id: string,
    image: ImageData | { width: number; height: number; data: Uint8Array | Uint8ClampedArray },
    options?: { pixelRatio?: number },
  ) => void;
  hasImage?: (id: string) => boolean;
};

/** 產生建物 WebGL 圖示的影像 ID（5 種型態 × 5 級屋齡 = 25 種組合）。 */
export function getBuildingSpriteId(category: BuildingCategory, ageTier: AgeTier): string {
  return `bldg-${category}-${ageTier}`;
}

/** 列出全部 25 種建物 WebGL 圖示 ID。 */
export function listAllBuildingSpriteIds(): string[] {
  const ids: string[] = [];
  for (const cat of BUILDING_CATEGORY_LIST) {
    for (const age of AGE_TIER_LIST) {
      ids.push(getBuildingSpriteId(cat.id, age.id));
    }
  }
  return ids;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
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

/** 以 Canvas 2D 繪製單一 2x 解析度（48×48px）建物型態＋屋齡外框圖示。 */
function renderBuildingSpriteImageData(
  category: BuildingCategory,
  ageTier: AgeTier,
): ImageData | null {
  if (typeof document === 'undefined') return null;
  const size = 48;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const catInfo = BUILDING_CATEGORY_LIST.find((c) => c.id === category) ?? BUILDING_CATEGORY_LIST[4];
  const ageInfo = AGE_TIER_LIST.find((a) => a.id === ageTier) ?? AGE_TIER_LIST[4];

  ctx.clearRect(0, 0, size, size);

  // 柔和陰影底盤
  ctx.save();
  ctx.fillStyle = 'rgba(21, 59, 67, 0.22)';
  drawRoundedRect(ctx, 5, 7, 38, 38, 9);
  ctx.fill();
  ctx.restore();

  // 主體方框底色
  ctx.save();
  ctx.fillStyle = ageInfo.bg;
  drawRoundedRect(ctx, 4, 4, 40, 40, 9);
  ctx.fill();

  // 屋齡外框（顏色＋線型備援：老屋雙框、未知虛線、其餘實線）
  ctx.strokeStyle = ageInfo.border;
  if (ageInfo.borderStyle === 'dashed') {
    ctx.lineWidth = 3.2;
    ctx.setLineDash([5, 3]);
    drawRoundedRect(ctx, 5.5, 5.5, 37, 37, 8);
    ctx.stroke();
  } else if (ageInfo.borderStyle === 'double') {
    ctx.lineWidth = 2.6;
    drawRoundedRect(ctx, 4.5, 4.5, 39, 39, 8.5);
    ctx.stroke();
    ctx.lineWidth = 1.8;
    drawRoundedRect(ctx, 9, 9, 30, 30, 5.5);
    ctx.stroke();
  } else {
    ctx.lineWidth = 3.4;
    drawRoundedRect(ctx, 5.5, 5.5, 37, 37, 8);
    ctx.stroke();
  }
  ctx.restore();

  // 繪製建物型態 SVG 路徑（原始 viewBox 16×16 → 縮放 1.65x 置中於 48×48）
  ctx.save();
  ctx.translate(10.8, 10.8);
  ctx.scale(1.65, 1.65);
  ctx.fillStyle = ageInfo.text;
  if (typeof Path2D !== 'undefined') {
    const path2d = new Path2D(catInfo.svgPath);
    ctx.fill(path2d);
  } else {
    ctx.fillRect(3, 3, 10, 11);
  }
  ctx.restore();

  return ctx.getImageData(0, 0, size, size);
}

/** 一次預先註冊全部 25 種建物型態×屋齡組合的 WebGL 圖示至 MapLibre。 */
export function registerBuildingIconsOnMap(map: BuildingSpriteMap): number {
  if (typeof map.addImage !== 'function') return 0;
  let registered = 0;
  for (const cat of BUILDING_CATEGORY_LIST) {
    for (const age of AGE_TIER_LIST) {
      const id = getBuildingSpriteId(cat.id, age.id);
      if (typeof map.hasImage === 'function' && map.hasImage(id)) continue;
      const imageData = renderBuildingSpriteImageData(cat.id, age.id);
      if (imageData) {
        map.addImage(id, imageData, { pixelRatio: 2 });
        registered += 1;
      }
    }
  }
  return registered;
}

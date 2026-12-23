/**
 * 重拍指南頁的地圖標註截圖（輸出 public/guide-shots/*.webp）。
 *
 * 先 `npm run build`、`npm run dev:worker`，再執行：
 *   node scripts/guide-screenshots.ts [baseURL] [名稱篩選]
 * 圈選框一律依 DOM 元素位置計算；找不到元素就直接失敗。
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { GUIDE_SHOT_SIZES } from '../src/guides/guideShots.ts';

const BASE = process.argv[2] ?? 'http://127.0.0.1:8787';
const ONLY = process.argv[3];
const OUT_DIR = path.resolve('public', 'guide-shots');
const VERSION = JSON.parse(readFileSync('package.json', 'utf-8')).version as string;

type Device = keyof typeof GUIDE_SHOT_SIZES;
type Shot = {
  name: string;
  query: string;
  /** 回傳要圈起來的元素（多個會合成一個框）。 */
  target: (page: Page, device: Device) => Promise<Locator[]>;
};

async function openPanel(page: Page, device: Device, tab: '全部圖層' | '篩選條件') {
  if (device === 'mobile') await page.getByRole('button', { name: /工作區/ }).first().click();
  await page.getByRole('tab', { name: tab }).click();
}

/** 打開「全部圖層」並展開分類；回傳圖層面板。 */
async function openGroup(page: Page, device: Device, group: string): Promise<Locator> {
  await openPanel(page, device, '全部圖層');
  await page.getByRole('button', { name: `${group}群組展開` }).click();
  return page.locator('#layer-drawer');
}

const layerRows = (group: string, names: string[]) => async (page: Page, device: Device) => {
  const panel = await openGroup(page, device, group);
  return names.map((name) => panel.locator('label', { hasText: name }));
};

const legends = (group: string, names: string[]) => async (page: Page, device: Device) => {
  const panel = await openGroup(page, device, group);
  return names.map((name) => panel.locator(`[aria-label*="${name}"][aria-label$="圖例"]`));
};

const FLOOD_VIEW_CAMERA = 'c=121.515,25.058,14';
const DEFAULT_LAYERS = 'layers=district-boundary,district-price,price-points';
const withLayers = (...ids: string[]) => `${DEFAULT_LAYERS},${ids.join(',')}`;

const LIQUEFACTION = '初級土壤液化潛勢';
const FLOOD = '降雨積水模擬';
const FAULTS = ['活動斷層分布圖', '活動斷層地質敏感區'];
// 臺北市沒有公告的斷層地質敏感區，改拍臺中（同地圖上「看有資料的地方」的位置）。
const FAULT_VIEW = `city=taichung&c=120.75,24.15,11&${withLayers('active-fault', 'fault-sensitive-zone')}`;
const NIMBY_VIEW = `c=121.517,25.048,14.5&${withLayers('poi-nimby-facilities', 'poi-fuel')}`;
// 不開逐棟成交，免得叢集圓點蓋住學區色塊。
const SCHOOL_VIEW = 'c=121.54,25.035,13.5&layers=district-boundary,school-elementary';
const OVERVIEW_QUERY = withLayers('soil-liquefaction', 'flood-potential', 'active-fault');
const AGE_VIEW = 'c=121.517,25.055,15';

const SHOTS: Shot[] = [
  {
    name: 'open-layers',
    query: '',
    target: async (page, device) => {
      // 手機的圖層面板預設收著，要圈的是叫出它的按鈕。
      if (device === 'mobile') return [page.getByRole('button', { name: /工作區/ }).first()];
      await openPanel(page, device, '全部圖層');
      return [page.getByRole('tab', { name: '全部圖層' })];
    },
  },
  { name: 'liquefaction-check', query: withLayers('soil-liquefaction'), target: layerRows('自然現象', [LIQUEFACTION]) },
  { name: 'liquefaction-legend', query: withLayers('soil-liquefaction'), target: legends('自然現象', [LIQUEFACTION]) },
  { name: 'flood-check', query: `${FLOOD_VIEW_CAMERA}&${withLayers('flood-potential')}`, target: layerRows('自然現象', [FLOOD]) },
  { name: 'flood-legend', query: `${FLOOD_VIEW_CAMERA}&${withLayers('flood-potential')}`, target: legends('自然現象', [FLOOD]) },
  { name: 'fault-check', query: FAULT_VIEW, target: layerRows('自然現象', FAULTS) },
  { name: 'fault-legend', query: FAULT_VIEW, target: legends('自然現象', FAULTS) },
  {
    name: 'nimby-check',
    query: NIMBY_VIEW,
    target: async (page, device) => {
      const panel = await openGroup(page, device, '嫌惡設施');
      return [
        ...['變電所', '高壓電塔', '殯葬設施'].map((name) => panel.locator('label', { hasText: name })),
      ];
    },
  },
  {
    name: 'nimby-legend',
    query: NIMBY_VIEW,
    target: async (page, device) => {
      const panel = await openGroup(page, device, '嫌惡設施');
      return [panel.locator('[aria-label*="嫌惡"][aria-label$="圖例"]')];
    },
  },
  { name: 'school-check', query: SCHOOL_VIEW, target: layerRows('行政區', ['國小學區']) },
  { name: 'school-legend', query: SCHOOL_VIEW, target: legends('行政區', ['國小學區']) },
  { name: 'overview-check', query: OVERVIEW_QUERY, target: layerRows('自然現象', [FLOOD, FAULTS[0]!, LIQUEFACTION]) },
  { name: 'overview-legend', query: OVERVIEW_QUERY, target: legends('自然現象', [LIQUEFACTION]) },
  {
    name: 'age-open',
    query: AGE_VIEW,
    target: async (page, device) => {
      if (device === 'mobile') return [page.getByRole('button', { name: /工作區/ }).first()];
      return [page.getByRole('tab', { name: '篩選條件' })];
    },
  },
  {
    name: 'age-check',
    query: `${AGE_VIEW}&sf921=1`,
    target: async (page, device) => {
      if (device === 'mobile') await openPanel(page, device, '篩選條件');
      return [page.locator('label', { hasText: '921 後完工' })];
    },
  },
  {
    name: 'age-result',
    query: `${AGE_VIEW}&sf921=1`,
    target: async (page, device) => {
      if (device === 'mobile') await openPanel(page, device, '篩選條件');
      return [page.getByText(/^顯示 [\d,]+／[\d,]+ 棟$/)];
    },
  },
];

async function settle(page: Page) {
  await page.waitForLoadState('networkidle');
  await page.getByText('載入中').first().waitFor({ state: 'hidden', timeout: 30_000 });
  // 地圖圖磚與 POI 圖示在網路靜止後仍需一點時間繪製。
  await page.waitForTimeout(3000);
}

/** 每個目標外圍各畫一個框（座標取自 DOM）。 */
async function annotate(page: Page, targets: Locator[]) {
  for (const target of targets) await target.waitFor({ state: 'visible', timeout: 15_000 });
  // 多個目標時（依畫面由上到下排列）以中間那個置中。
  await targets[Math.floor(targets.length / 2)]!.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(400);
  const boxes = await Promise.all(targets.map(async (t) => (await t.boundingBox())!));
  const { width, height } = page.viewportSize()!;
  if (boxes.some((b) => b.y < 0 || b.y + b.height > height)) throw new Error('圈選目標超出畫面');
  await page.evaluate(
    ({ boxes, width, height }) => {
      for (const b of boxes) {
        const left = Math.max(2, b.x - 4);
        const top = Math.max(2, b.y - 2);
        const frame = document.createElement('div');
        frame.style.cssText = `position:fixed;z-index:2147483647;pointer-events:none;box-sizing:border-box;left:${left}px;top:${top}px;width:${Math.min(width - 2, b.x + b.width + 4) - left}px;height:${Math.min(height - 2, b.y + b.height + 2) - top}px;border:3px solid #e11d48;border-radius:8px;box-shadow:0 0 0 2px #fff`;
        document.body.append(frame);
      }
    },
    { boxes, width, height },
  );
}

const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
mkdirSync(OUT_DIR, { recursive: true });
// PNG 轉 WebP 交給瀏覽器 canvas，不另外裝影像套件。
const encoder = await browser.newPage();

async function toWebp(png: Buffer): Promise<Buffer> {
  const dataUrl = await encoder.evaluate(async (base64) => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    canvas.getContext('2d')!.drawImage(image, 0, 0);
    return canvas.toDataURL('image/webp', 0.47);
  }, png.toString('base64'));
  return Buffer.from(dataUrl.split(',')[1]!, 'base64');
}

let total = 0;
try {
  for (const device of Object.keys(GUIDE_SHOT_SIZES) as Device[]) {
    const size = GUIDE_SHOT_SIZES[device];
    const context = await browser.newContext({
      viewport: { width: size.cssWidth, height: size.cssHeight },
      deviceScaleFactor: size.scale,
      locale: 'zh-TW',
      reducedMotion: 'reduce',
    });
    // 先關掉同意橫幅與更新彈窗，避免擋住畫面。
    await context.addInitScript((version) => {
      localStorage.clear();
      localStorage.setItem('taiwan-house-check.consent.v1', JSON.stringify({ choice: 'denied', at: new Date().toISOString() }));
      localStorage.setItem('taiwan-house-check.whats-new-seen', version);
    }, VERSION);
    for (const shot of SHOTS.filter((s) => !ONLY || s.name.includes(ONLY))) {
      const page = await context.newPage();
      await page.goto(`${BASE}/map?${shot.query}`);
      await settle(page);
      const targets = await shot.target(page, device);
      await settle(page);
      await annotate(page, targets);
      const webp = await toWebp(await page.screenshot());
      writeFileSync(path.join(OUT_DIR, `${shot.name}-${device}.webp`), webp);
      total += webp.length;
      console.log(`${shot.name}-${device}.webp ${(webp.length / 1024).toFixed(0)} KB`);
      await page.close();
    }
    await context.close();
  }
} finally {
  await browser.close();
}
console.log(`共 ${(total / 1024 / 1024).toFixed(2)} MB`);

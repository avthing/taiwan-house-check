/**
 * 介紹頁 Three.js 場景（2026-12-11）：臺灣輪廓點雲＋建物量體。
 * 滾動進度 progress（0–1，由 GSAP ScrollTrigger scrub 餵入）驅動
 * 生活圈依序聚焦的敘事（Barry 2026-12-11 構想）：
 * 全臺遠景 → 雙北 → 台中 → 台南高雄 → 拉遠全臺。
 * 相機飛向該區、該區量體亮起其他區退後；陶紅風險標記在
 * 台南高雄站浮現，評分圈在雙北站擴散。
 * 只在介紹頁路由 lazy load；手機降級（點數／量體數／pixelRatio 下修）。
 * 動畫只動 transform 類屬性（相機、scale、instance color），不觸發 layout。
 */
import * as THREE from 'three';

/** 臺灣本島簡化輪廓（經緯度，順時針自北端起）。僅供視覺呈現，非測量用途。 */
const TAIWAN_OUTLINE: ReadonlyArray<readonly [number, number]> = [
  [121.55, 25.3], [121.85, 25.15], [122.0, 25.0], [121.95, 24.82],
  [121.9, 24.58], [121.82, 24.32], [121.72, 24.08], [121.58, 23.82],
  [121.38, 23.52], [121.26, 23.18], [121.16, 22.9], [121.02, 22.66],
  [120.88, 22.52], [120.78, 22.28], [120.82, 22.02], [120.92, 21.9],
  [120.72, 21.98], [120.58, 22.28], [120.38, 22.52], [120.18, 22.82],
  [120.06, 23.12], [120.08, 23.48], [120.22, 23.82], [120.42, 24.12],
  [120.64, 24.42], [120.86, 24.68], [121.06, 24.88], [121.26, 25.04],
  [121.4, 25.18],
];

/** 主要都會中心（經緯度）：建物量體高度加權，呈現西岸都會帶。 */
const CITY_CENTERS: ReadonlyArray<readonly [number, number, number]> = [
  [121.56, 25.04, 1.0], // 臺北
  [121.46, 25.01, 0.85], // 新北
  [121.3, 24.99, 0.7], // 桃園
  [120.97, 24.8, 0.65], // 新竹
  [120.68, 24.14, 0.85], // 臺中
  [120.2, 23.0, 0.7], // 臺南
  [120.31, 22.62, 0.85], // 高雄
  [121.74, 25.13, 0.45], // 基隆
];

const INDIGO = 0x1e3a5f;
const TERRACOTTA = 0xc2412d;
const PAPER = 0xf7f6f2;

/** 生活圈聚焦站（經緯度）：雙北、台中、台南高雄。量體依最近站分區。 */
const STOP_CENTERS: ReadonlyArray<readonly [number, number]> = [
  [121.5, 25.02], // 雙北
  [120.68, 24.14], // 台中
  [120.26, 22.81], // 台南高雄
];

function regionOf(lng: number, lat: number): number {
  let best = 0;
  let bestDist = Infinity;
  STOP_CENTERS.forEach(([cLng, cLat], i) => {
    const d = Math.hypot(lng - cLng, lat - cLat);
    if (d < bestDist) {
      bestDist = d;
      best = i;
    }
  });
  return best;
}

function project(lng: number, lat: number): [number, number] {
  // 簡易等距投影：以 23.7°N 為中心，經度乘 cos 校正。
  return [(lng - 120.95) * 0.915 * 3.4, (lat - 23.7) * 3.4];
}

function pointInPolygon(lng: number, lat: number): boolean {
  let inside = false;
  for (let i = 0, j = TAIWAN_OUTLINE.length - 1; i < TAIWAN_OUTLINE.length; j = i++) {
    const [xi, yi] = TAIWAN_OUTLINE[i];
    const [xj, yj] = TAIWAN_OUTLINE[j];
    const intersects = yi > lat !== yj > lat
      && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

/** 確定性偽隨機（同 seed 同場景，避免每次載入長不一樣）。 */
function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (v: number) => {
  const t = clamp01(v);
  return t * t * (3 - 2 * t);
};

export type IntroSceneOptions = {
  /** 手機降級：減少點數與量體數、降低 pixelRatio。 */
  degraded: boolean;
};

export class IntroScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private blocks: THREE.InstancedMesh;
  private blockData: Array<{
    x: number;
    z: number;
    height: number;
    delay: number;
    region: number;
    baseColor: THREE.Color;
  }> = [];
  private pins: THREE.InstancedMesh;
  private pinData: Array<{ x: number; z: number; delay: number }> = [];
  private rings: THREE.Group = new THREE.Group();
  private progress = 0;
  private targetProgress = 0;
  private raf = 0;
  private running = false;
  private startTime = performance.now();
  private dummy = new THREE.Object3D();
  private degraded: boolean;

  constructor(canvas: HTMLCanvasElement, opts: IntroSceneOptions) {
    this.degraded = opts.degraded;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !opts.degraded, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, opts.degraded ? 1.5 : 2));
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);

    const rand = seededRandom(20261211);

    // --- 臺灣點雲（測繪圖紙風的量測點） ---
    const step = opts.degraded ? 0.055 : 0.038;
    const pointPositions: number[] = [];
    const candidates: Array<[number, number]> = [];
    for (let lat = 21.85; lat <= 25.35; lat += step) {
      for (let lng = 120.0; lng <= 122.05; lng += step) {
        const jLng = lng + (rand() - 0.5) * step * 0.7;
        const jLat = lat + (rand() - 0.5) * step * 0.7;
        if (!pointInPolygon(jLng, jLat)) continue;
        const [x, y] = project(jLng, jLat);
        pointPositions.push(x, 0, -y);
        candidates.push([jLng, jLat]);
      }
    }
    const pointGeo = new THREE.BufferGeometry();
    pointGeo.setAttribute('position', new THREE.Float32BufferAttribute(pointPositions, 3));
    const points = new THREE.Points(
      pointGeo,
      new THREE.PointsMaterial({
        color: INDIGO,
        size: opts.degraded ? 0.055 : 0.045,
        transparent: true,
        opacity: 0.55,
        sizeAttenuation: true,
      }),
    );
    this.scene.add(points);

    // --- 建物量體：西岸與都會中心較高，隨進度升起 ---
    const maxBlocks = opts.degraded ? 260 : 620;
    const scored = candidates
      .map(([lng, lat]) => {
        let weight = 0.12;
        for (const [cLng, cLat, boost] of CITY_CENTERS) {
          const d = Math.hypot(lng - cLng, lat - cLat);
          weight += boost * Math.exp(-(d * d) / 0.045);
        }
        return { lng, lat, weight: weight * (0.55 + rand() * 0.9) };
      })
      .sort((a, b) => b.weight - a.weight)
      .slice(0, maxBlocks);

    const blockGeo = new THREE.BoxGeometry(0.09, 1, 0.09);
    blockGeo.translate(0, 0.5, 0);
    const blockMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    this.blocks = new THREE.InstancedMesh(blockGeo, blockMat, scored.length);
    const indigo = new THREE.Color(INDIGO);
    const lightIndigo = new THREE.Color(0x7d99bd);
    scored.forEach((c, i) => {
      const [x, y] = project(c.lng, c.lat);
      const baseColor = indigo.clone().lerp(lightIndigo, rand() * 0.75);
      this.blockData.push({
        x,
        z: -y,
        height: (0.12 + Math.min(1.5, c.weight) * (0.5 + rand() * 0.8)) * 0.68,
        delay: rand() * 0.45,
        region: regionOf(c.lng, c.lat),
        baseColor,
      });
      this.blocks.setColorAt(i, baseColor);
    });
    this.scene.add(this.blocks);

    // --- 陶紅風險標記：台南高雄站浮現（淹水／液化／嫌惡的視覺隱喻），
    // 位置偏重南部，少量散布全臺 ---
    const pinCount = opts.degraded ? 26 : 48;
    const pinGeo = new THREE.ConeGeometry(0.04, 0.16, 10);
    pinGeo.translate(0, 0.08, 0);
    pinGeo.rotateX(Math.PI);
    this.pins = new THREE.InstancedMesh(
      pinGeo,
      new THREE.MeshBasicMaterial({ color: TERRACOTTA }),
      pinCount,
    );
    const southCandidates = candidates.filter(([, lat]) => lat < 23.6);
    for (let i = 0; i < pinCount; i++) {
      const pool = southCandidates.length > 0 && rand() < 0.72 ? southCandidates : candidates;
      const c = pool[Math.floor(rand() * pool.length)];
      const [x, y] = project(c[0], c[1]);
      this.pinData.push({ x, z: -y, delay: rand() * 0.3 });
    }
    this.scene.add(this.pins);

    // --- 評分圈：雙北站於臺北上空擴散 ---
    const [ringX, ringY] = project(121.56, 25.04);
    for (let i = 0; i < 3; i++) {
      const ringGeo = new THREE.RingGeometry(0.32 + i * 0.3, 0.345 + i * 0.3, 64);
      const ring = new THREE.Mesh(
        ringGeo,
        new THREE.MeshBasicMaterial({
          color: i === 0 ? TERRACOTTA : INDIGO,
          transparent: true,
          opacity: 0,
          side: THREE.DoubleSide,
        }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(ringX, 0.02 + i * 0.012, -ringY);
      this.rings.add(ring);
    }
    this.scene.add(this.rings);

    // --- 測繪格線地面 ---
    const grid = new THREE.GridHelper(16, 32, 0xd8d4c8, 0xe6e2d6);
    grid.position.y = -0.02;
    (grid.material as THREE.Material).transparent = true;
    (grid.material as THREE.Material).opacity = 0.5;
    this.scene.add(grid);

    this.scene.fog = new THREE.Fog(PAPER, 14, 30);
    const ambient = new THREE.AmbientLight(0xffffff, 0.95);
    const sun = new THREE.DirectionalLight(0xfff2df, 1.6);
    sun.position.set(6, 10, 4);
    this.scene.add(ambient, sun);

    this.applyProgress(0, 0);
  }

  resize(width: number, height: number): void {
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
  }

  /** GSAP scrub 餵入的目標進度；實際進度以 lerp 追趕，滾動更滑順。 */
  setProgress(p: number): void {
    this.targetProgress = clamp01(p);
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    const tick = () => {
      if (!this.running) return;
      this.raf = requestAnimationFrame(tick);
      this.progress += (this.targetProgress - this.progress) * 0.08;
      if (Math.abs(this.targetProgress - this.progress) < 0.0005) {
        this.progress = this.targetProgress;
      }
      const elapsed = (performance.now() - this.startTime) / 1000;
      this.applyProgress(this.progress, elapsed);
      this.renderer.render(this.scene, this.camera);
    };
    tick();
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  dispose(): void {
    this.stop();
    this.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Points) {
        obj.geometry.dispose();
        const mat = obj.material as THREE.Material | THREE.Material[];
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
        else mat.dispose();
      }
    });
    this.renderer.dispose();
  }

  private applyProgress(p: number, elapsed: number): void {
    // 五個關鍵幀：全臺遠景 → 雙北 → 台中 → 台南高雄 → 拉遠全臺。
    // progress 均分四段，與頁面 hero＋四站等高段落對齊。
    const sway = this.degraded ? 0 : Math.sin(elapsed * 0.12) * 0.25;
    const lift = this.degraded ? 1.6 : 0;
    const pull = this.degraded ? 1.3 : 1;
    const stopCam = (lng: number, lat: number, dx: number, dy: number, dz: number) => {
      const [x, y] = project(lng, lat);
      return {
        cam: new THREE.Vector3(x + dx * pull, dy + lift, -y + dz * pull),
        look: new THREE.Vector3(x, 0.2, -y),
      };
    };
    const frames = [
      {
        cam: new THREE.Vector3(sway, 9.5 + lift, 12.5 * pull),
        look: new THREE.Vector3(0, 0, 0.4),
        focus: [1, 1, 1],
      },
      { ...stopCam(121.5, 25.02, 2.6, 3.4, 5.2), focus: [1, 0.22, 0.22] },
      { ...stopCam(120.68, 24.14, 2.8, 3.2, 5.4), focus: [0.22, 1, 0.22] },
      { ...stopCam(120.26, 22.81, 3.0, 3.6, 5.8), focus: [0.22, 0.22, 1] },
      {
        cam: new THREE.Vector3(sway, 10.5 + lift, 14 * pull),
        look: new THREE.Vector3(0, 0, 0.2),
        focus: [1, 1, 1],
      },
    ];
    const seg = Math.min(3, Math.floor(p * 4));
    const t = smooth(p * 4 - seg);
    const from = frames[seg];
    const to = frames[seg + 1];
    this.camera.position.copy(from.cam.clone().lerp(to.cam, t));
    this.camera.lookAt(from.look.clone().lerp(to.look, t));
    const focus = from.focus.map((f, i) => f + (to.focus[i] - f) * t);

    // 建物量體：hero 段升起；聚焦區亮起並略增高，其他區退後成紙灰。
    const faded = new THREE.Color(0xd9d5c9);
    const tmpColor = new THREE.Color();
    for (let i = 0; i < this.blockData.length; i++) {
      const b = this.blockData[i];
      const rise = smooth((p - 0.02 - b.delay * 0.14) / 0.16);
      const weight = focus[b.region];
      this.dummy.position.set(b.x, 0, b.z);
      this.dummy.scale.set(1, Math.max(0.001, b.height * rise * (0.85 + 0.3 * weight)), 1);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.updateMatrix();
      this.blocks.setMatrixAt(i, this.dummy.matrix);
      tmpColor.copy(b.baseColor).lerp(faded, (1 - weight) * 0.82);
      this.blocks.setColorAt(i, tmpColor);
    }
    this.blocks.instanceMatrix.needsUpdate = true;
    if (this.blocks.instanceColor) this.blocks.instanceColor.needsUpdate = true;

    // 風險標記：台南高雄站（progress 0.58–0.75）浮現，收尾站保留較淡。
    const pinIn = smooth((p - 0.58) / 0.17);
    const pinHold = 1 - smooth((p - 0.88) / 0.12) * 0.35;
    for (let i = 0; i < this.pinData.length; i++) {
      const pin = this.pinData[i];
      const pt = smooth(pinIn * 1.3 - pin.delay * 0.3) * pinHold;
      const bob = this.degraded ? 0 : Math.sin(elapsed * 1.6 + i) * 0.03;
      this.dummy.position.set(pin.x, 0.42 + bob, pin.z);
      this.dummy.scale.setScalar(Math.max(0.001, pt));
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.updateMatrix();
      this.pins.setMatrixAt(i, this.dummy.matrix);
    }
    this.pins.instanceMatrix.needsUpdate = true;

    // 評分圈：雙北站（progress 0.14–0.3）擴散，離開後淡出。
    const ringIn = smooth((p - 0.1) / 0.14);
    const ringOut = 1 - smooth((p - 0.4) / 0.12);
    this.rings.children.forEach((ring, i) => {
      const rt = smooth(ringIn * 1.2 - i * 0.08) * ringOut;
      const mesh = ring as THREE.Mesh;
      mesh.scale.setScalar(0.6 + rt * 0.9);
      (mesh.material as THREE.MeshBasicMaterial).opacity = rt * 0.85;
    });
  }
}

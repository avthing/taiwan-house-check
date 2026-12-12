import { useEffect, useRef, useState } from 'react';
import styles from './CityLoadingOverlay.module.css';
import { useReducedMotionPreference } from './motion/reducedMotion';

/**
 * 城市切換全畫面載入 overlay（Three.js 版）。
 *
 * 靛藍線框街廓搭配陶紅圖釘。偏好減少動態時使用靜態載入環。
 *
 * 務實紅線：
 * - three 以 dynamic import 懶載入，不進主 bundle；只有真的發生城市切換才下載。
 * - 場景低多邊形（線框 boxes＋圖釘＋圓環）、單一 canvas；
 *   overlay 消失時立刻 cancel RAF、dispose geometry／material／renderer。
 * - WebGL 不可用或 three 載入失敗時，自動退回 CSS 發光環 spinner，
 *   保證使用者永遠看得到載入指示。
 */

type SceneHandle = { dispose: () => void };

async function startCityScene(host: HTMLElement, signal: AbortSignal): Promise<SceneHandle | null> {
  const THREE = await import('three');
  if (signal.aborted) return null;

  let renderer: InstanceType<typeof THREE.WebGLRenderer>;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  } catch {
    return null;
  }
  const WIDTH = 300;
  const HEIGHT = 190;
  renderer.setSize(WIDTH, HEIGHT);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.domElement.className = styles.cityLoadingCanvas;
  host.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, WIDTH / HEIGHT, 0.1, 100);
  camera.position.set(7.5, 6.2, 9.5);
  camera.lookAt(0, 1.1, 0);

  const group = new THREE.Group();
  scene.add(group);

  const palette = getComputedStyle(host);
  const brand = new THREE.Color(palette.getPropertyValue('--accent').trim());
  const muted = new THREE.Color(palette.getPropertyValue('--text-muted').trim());
  const terracotta = new THREE.Color(palette.getPropertyValue('--price-up').trim());
  const disposables: { dispose: () => void }[] = [];

  // 線框建物天際線：以確定性偽隨機高度排成環形街廓
  const heights = [1.2, 2.3, 1.6, 3.1, 2.0, 1.4, 2.7, 1.8, 3.4, 1.5, 2.2, 2.9, 1.7, 2.5, 1.3, 3.0];
  heights.forEach((h, i) => {
    const angle = (i / heights.length) * Math.PI * 2;
    const radius = i % 3 === 0 ? 2.1 : 3.1;
    const geo = new THREE.BoxGeometry(0.85, h, 0.85);
    const edges = new THREE.EdgesGeometry(geo);
    const color = i % 3 === 0 ? terracotta : i % 2 === 0 ? brand : muted;
    const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.95 });
    const box = new THREE.LineSegments(edges, mat);
    box.position.set(Math.cos(angle) * radius, h / 2, Math.sin(angle) * radius);
    const fillMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.07 });
    const fill = new THREE.Mesh(geo, fillMat);
    fill.position.copy(box.position);
    disposables.push(geo, edges, mat, fillMat);
    group.add(box, fill);
  });

  // 地面發光圓環
  const ringGeo = new THREE.RingGeometry(3.9, 4.05, 64);
  const ringMat = new THREE.MeshBasicMaterial({ color: brand, transparent: true, opacity: 0.55, side: THREE.DoubleSide });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.02;
  disposables.push(ringGeo, ringMat);
  group.add(ring);

  // 中央發光圖釘（球體＋倒錐）
  const pin = new THREE.Group();
  const sphereGeo = new THREE.SphereGeometry(0.42, 20, 14);
  const sphereMat = new THREE.MeshBasicMaterial({ color: terracotta });
  const sphere = new THREE.Mesh(sphereGeo, sphereMat);
  sphere.position.y = 0.55;
  const coneGeo = new THREE.ConeGeometry(0.3, 0.85, 20);
  const coneMat = new THREE.MeshBasicMaterial({ color: terracotta });
  const cone = new THREE.Mesh(coneGeo, coneMat);
  cone.rotation.x = Math.PI;
  cone.position.y = 0.02;
  const pinRingGeo = new THREE.RingGeometry(0.5, 0.6, 40);
  const pinRingMat = new THREE.MeshBasicMaterial({ color: brand, transparent: true, opacity: 0.8, side: THREE.DoubleSide });
  const pinRing = new THREE.Mesh(pinRingGeo, pinRingMat);
  pinRing.rotation.x = -Math.PI / 2;
  pinRing.position.y = -0.38;
  disposables.push(sphereGeo, sphereMat, coneGeo, coneMat, pinRingGeo, pinRingMat);
  pin.add(sphere, cone, pinRing);
  pin.position.y = 2.6;
  group.add(pin);

  let raf = 0;
  const clock = new THREE.Clock();
  const animate = () => {
    raf = requestAnimationFrame(animate);
    const t = clock.getElapsedTime();
    group.rotation.y = t * 0.35;
    pin.position.y = 2.6 + Math.sin(t * 2.1) * 0.22;
    pinRing.scale.setScalar(1 + Math.sin(t * 2.1) * 0.12);
    renderer.render(scene, camera);
  };
  animate();

  return {
    dispose: () => {
      cancelAnimationFrame(raf);
      for (const d of disposables) d.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}

export function CityLoadingOverlay({
  cityName,
  error,
  onRetry,
}: {
  cityName: string;
  error: boolean;
  onRetry: () => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [fallback, setFallback] = useState(false);
  const reduced = useReducedMotionPreference();

  useEffect(() => {
    const host = hostRef.current;
    if (error || reduced || fallback || !host) return;
    const controller = new AbortController();
    let handle: SceneHandle | null = null;
    startCityScene(host, controller.signal)
      .then((h) => {
        if (controller.signal.aborted) {
          h?.dispose();
          return;
        }
        if (!h) {
          setFallback(true);
          return;
        }
        handle = h;
      })
      .catch(() => {
        if (!controller.signal.aborted) setFallback(true);
      });
    return () => {
      controller.abort();
      handle?.dispose();
    };
  }, [error, reduced, fallback]);

  if (error) {
    return (
      <div className={`${styles.cityLoadingOverlay} ${styles.isError}`} role="alert" data-testid="city-loading-overlay" data-error="true">
        <div className={styles.cityLoadingCard}>
          <p className={styles.cityLoadingTitle}>切換到{cityName}失敗</p>
          <p className={styles.cityLoadingText}>圖層清單載入不成功，請檢查網路後再試一次。</p>
          <button type="button" className={styles.cityLoadingRetryBtn} onClick={onRetry}>
            重新載入
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.cityLoadingOverlay} role="status" aria-live="polite" data-testid="city-loading-overlay">
      <div className={styles.cityLoadingCard}>
        {fallback || reduced ? (
          <span className="layer-spinner layer-spinner-lg" aria-hidden="true" />
        ) : (
          <div ref={hostRef} className={styles.cityLoadingCanvasHost} aria-hidden="true" />
        )}
        <p className={styles.cityLoadingText}>
          正在切換到{cityName}，載入底圖與圖層中…
        </p>
      </div>
    </div>
  );
}

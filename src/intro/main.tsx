import { createRoot } from 'react-dom/client';
import { IntroPage } from './IntroPage';
import '../styles/tokens.css';

/**
 * 介紹頁入口（多頁建置 intro.html）：與地圖頁完全分離，
 * GSAP／Three.js 只在此路由 lazy load，地圖 bundle 不受影響。
 * 不載入 base.css（該檔鎖定 body overflow 供地圖全屏使用），
 * 介紹頁需要正常文件捲動。
 */
createRoot(document.getElementById('root')!).render(<IntroPage />);

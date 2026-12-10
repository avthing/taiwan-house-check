import { Component } from 'react';
import type { ReactNode } from 'react';
import styles from './ErrorBoundary.module.css';

export type ErrorBoundaryProps = {
  children: ReactNode;
};

type ErrorBoundaryState = {
  hasError: boolean;
};

/**
 * 全站錯誤邊界（2026-12-10 條件找房跨縣市點擊空白 bug 後補）：
 * 任一子樹 render／effect 拋錯時，只顯示錯誤卡、不讓 React 整棵樹卸載
 * 變成空白頁。錯誤只印 console 供除錯，不向外送。
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: unknown): void {
    console.error('地圖發生未預期錯誤，已顯示錯誤畫面：', error);
  }

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className={styles.errorPage} role="alert" data-theme="survey-a">
          <div className={styles.errorCard}>
            <h1 className={styles.errorTitle}>地圖發生錯誤</h1>
            <p className={styles.errorText}>
              抱歉，地圖出了點問題，請重新整理頁面再試一次。
            </p>
            <button
              type="button"
              className={styles.reloadBtn}
              onClick={() => window.location.reload()}
            >
              重新整理頁面
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

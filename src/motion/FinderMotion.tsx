import { createContext, useContext, useEffect, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { useReducedMotionPreference } from './reducedMotion';

type FinderMotionModule = typeof import('./AnimatedFinderRow');
let loadedMotion: FinderMotionModule | null = null;
let loadingMotion: Promise<void> | null = null;
const FinderMotionContext = createContext<FinderMotionModule | null>(null);

function prepareFinderMotion() {
  if (loadedMotion || loadingMotion) return;
  loadingMotion = import('./AnimatedFinderRow')
    .then((module) => { loadedMotion = module; })
    .catch(() => { /* 搜尋結果維持使用 CSS 進場。 */ })
    .finally(() => { loadingMotion = null; });
}

export function FinderResultList({ className, children }: { className: string; children: ReactNode }) {
  const reduced = useReducedMotionPreference();
  // 清單存在期間維持同一組 DOM，避免下載完成時重建結果或移走焦點。
  const [motion] = useState(() => reduced ? null : loadedMotion);
  const list = <ol className={className}>{children}</ol>;
  if (!motion) return list;
  const Provider = motion.FinderMotionProvider;
  return (
    <FinderMotionContext.Provider value={motion}>
      <Provider>{list}</Provider>
    </FinderMotionContext.Provider>
  );
}

export function FinderResultRow({ index, className, children }: {
  index: number;
  className?: string;
  children: ReactNode;
}) {
  const rowClass = className ? `finder-result-row ${className}` : 'finder-result-row';
  const delay = Math.min(index, 9) * 40;
  const Row = useContext(FinderMotionContext)?.AnimatedFinderRow;
  if (Row) return <Row delay={delay / 1000} className={rowClass}>{children}</Row>;
  return (
    <li className={`${rowClass} finder-css-entrance`} style={{ '--result-delay': `${delay}ms` } as CSSProperties}>
      {children}
    </li>
  );
}

export function FinderLoadingVisual({ loaded, total, children }: {
  loaded?: number;
  total?: number;
  children?: ReactNode;
}) {
  const reduced = useReducedMotionPreference();
  useEffect(() => {
    if (!reduced) prepareFinderMotion();
  }, [reduced]);

  const showProgress = loaded !== undefined && total !== undefined && total > 0;
  return (
    <div className="finder-loading">
      {showProgress && <progress aria-hidden="true" value={loaded} max={total} />}
      {children}
      <div className="finder-skeletons" aria-hidden="true">
        <div />
        <div />
        <div />
      </div>
    </div>
  );
}

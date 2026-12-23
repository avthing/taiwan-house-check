import { useEffect, useMemo, useRef, useState } from 'react';
import { escapePriority, useEscapeLayer } from './escapeLayers';
import styles from './AddressSearch.module.css';
import {
  deriveDistrictsFromRoads,
  matchAddressCandidates,
  matchRoads,
  resolveSearchQuery,
} from './addressNormalize';
import type {
  AddressShardFile,
  RoadsIndexFile,
  SearchCandidate,
} from './addressNormalize';

export type AddressSearchProps = {
  roadsIndexUrl: string | null;
  onSelectCandidate: (candidate: SearchCandidate) => void;
  /** 目前城市顯示名稱（如「臺中市」）；候選標籤與所有使用者可見字串皆以此組裝，不再寫死單一城市。 */
  cityName?: string;
};

export function AddressSearch({ roadsIndexUrl, onSelectCandidate, cityName = '臺北市' }: AddressSearchProps) {
  const [query, setQuery] = useState('');
  const [roadsData, setRoadsData] = useState<RoadsIndexFile | null>(null);
  const [indexError, setIndexError] = useState<string | null>(null);
  const [loadingIndex, setLoadingIndex] = useState(false);
  const [candidates, setCandidates] = useState<SearchCandidate[]>([]);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [noResult, setNoResult] = useState(false);
  const [loadingShard, setLoadingShard] = useState(false);

  // 行政區清單自目前城市的路名索引推導（供查詢正規化剝除區名前綴）
  const districts = useMemo(
    () => (roadsData ? deriveDistrictsFromRoads(roadsData.roads) : []),
    [roadsData],
  );

  const shardsCacheRef = useRef<Map<string, AddressShardFile>>(new Map());
  const inflightShardsRef = useRef<Set<string>>(new Set());
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const suppressNextSearchRef = useRef(false);

  useEscapeLayer(
    escapePriority.addressSearch,
    open || Boolean(query),
    () => {
      setOpen(false);
      // 保留搜尋框聚焦時原有的清除行為，由同一層級控制清除時機。
      if (document.activeElement === inputRef.current) setQuery('');
    },
    () => open || document.activeElement === inputRef.current,
  );

  // 載入當版 roads.json（只從同源靜態資產讀取，不呼叫任何外部服務）
  useEffect(() => {
    if (!roadsIndexUrl) {
      setRoadsData(null);
      setIndexError(null);
      return;
    }
    const controller = new AbortController();
    setLoadingIndex(true);
    setIndexError(null);
    shardsCacheRef.current.clear();

    fetch(roadsIndexUrl, { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = (await res.json()) as RoadsIndexFile;
        if (!Array.isArray(json.roads)) throw new Error('索引格式異常');
        setRoadsData(json);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setRoadsData(null);
          setIndexError('門牌搜尋索引暫時無法載入，請稍後重試。');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingIndex(false);
      });

    return () => controller.abort();
  }, [roadsIndexUrl]);

  // 「/」快速鍵：未在輸入欄位時按下，將焦點移到搜尋框（ui-draft 頂部列設計）
  useEffect(() => {
    function onSlashKey(e: KeyboardEvent) {
      if (e.key !== '/') return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) return;
      e.preventDefault();
      inputRef.current?.focus();
    }
    window.addEventListener('keydown', onSlashKey);
    return () => window.removeEventListener('keydown', onSlashKey);
  }, []);

  // 點擊外部關閉候選清單
  useEffect(() => {
    function handleOutsideClick(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  // 防抖離線查詢 + 按需懶載入對應路段分片
  useEffect(() => {
    if (suppressNextSearchRef.current) {
      suppressNextSearchRef.current = false;
      return;
    }
    const trimmed = query.trim();
    if (!trimmed) {
      setCandidates([]);
      setNoResult(false);
      setOpen(false);
      setActiveIndex(-1);
      return;
    }

    if (!roadsData) return;

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      // 實際用於比對的查詢（含里／鄰 fallback）：分片載入判斷須與比對用同一份查詢，
      // 否則含里查詢配對到路名後仍不會載入門牌分片
      const q = resolveSearchQuery(roadsData.roads, trimmed, districts);
      if (q.withoutPrefix.length < 2 && !q.district) {
        setCandidates([]);
        setNoResult(false);
        return;
      }

      const matchedRoads = matchRoads(roadsData.roads, trimmed, 6, districts);
      const shardBaseUrl = roadsIndexUrl ? roadsIndexUrl.replace(/roads\.json$/, 'shards/') : null;

      // 當使用者輸入已包含路名後段（如門牌號或巷弄），才載入最相關路段的單一分片
      const shardsToLoad = new Set<string>();
      for (const road of matchedRoads) {
        const hasRest = q.withoutPrefix.length > road.k.length && q.withoutPrefix.startsWith(road.k);
        if (hasRest && !shardsCacheRef.current.has(road.s) && !inflightShardsRef.current.has(road.s)) {
          shardsToLoad.add(road.s);
        }
      }

      if (shardsToLoad.size > 0 && shardBaseUrl) {
        setLoadingShard(true);
        await Promise.all(
          [...shardsToLoad].map(async (shardId) => {
            inflightShardsRef.current.add(shardId);
            try {
              const res = await fetch(`${shardBaseUrl}${shardId}.json`);
              if (res.ok) {
                const shardJson = (await res.json()) as AddressShardFile;
                shardsCacheRef.current.set(shardId, shardJson);
              }
            } catch {
              // 分片載入失敗時仍可退回顯示路名中心
            } finally {
              inflightShardsRef.current.delete(shardId);
            }
          }),
        );
        if (!cancelled) setLoadingShard(false);
      }

      if (cancelled) return;
      const results = matchAddressCandidates(roadsData.roads, shardsCacheRef.current, trimmed, 8, { cityName, districts });
      setCandidates(results);
      setNoResult(results.length === 0);
      setOpen(true);
      setActiveIndex(results.length > 0 ? 0 : -1);
    }, 150);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, roadsData, roadsIndexUrl, districts, cityName]);

  function selectItem(candidate: SearchCandidate) {
    // 文字沒變時 effect 不會跑，旗標清不掉會吃掉下一次輸入。
    suppressNextSearchRef.current = candidate.label !== query;
    setQuery(candidate.label);
    setOpen(false);
    setNoResult(false);
    onSelectCandidate(candidate);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!open || candidates.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % candidates.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? candidates.length - 1 : prev - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = candidates[activeIndex >= 0 ? activeIndex : 0];
      if (target) selectItem(target);
    }
  }

  return (
    <div ref={containerRef} className={styles.addressSearch} role="search" aria-label={`${cityName}地址搜尋`}>
      <div className={styles.addressSearchInputWrap}>
        <svg className={styles.searchIcon} viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="11" cy="11" r="7" />
          <path d="M20 20l-3.5-3.5" strokeLinecap="round" />
        </svg>
        <input
          ref={inputRef}
          type="search"
          className={styles.addressSearchInput}
          title="按 / 快速搜尋" 
          value={query}
          disabled={!roadsIndexUrl || Boolean(indexError)}
          placeholder={loadingIndex ? `載入${cityName}門牌索引中…` : `搜尋${cityName}地址或路名（例：市府路1號）`}
          aria-label={`搜尋${cityName}地址或路名`}
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls="address-search-listbox"
          onFocus={() => {
            if (candidates.length > 0 || noResult) setOpen(true);
          }}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={handleKeyDown}
        />
        {!query && (
          <kbd className={styles.searchShortcutHint} aria-hidden="true">/</kbd>
        )}
        {query && (
          <button
            type="button"
            className={styles.searchClearBtn}
            aria-label="清除搜尋文字"
            onClick={() => {
              setQuery('');
              setCandidates([]);
              setNoResult(false);
              setOpen(false);
            }}
          >
            ×
          </button>
        )}
      </div>

      {indexError && (
        <div className={`${styles.addressSearchDropdown} ${styles.isError}`} role="alert">
          {indexError}
        </div>
      )}

      {!indexError && open && (
        <div className={styles.addressSearchDropdown}>
          {loadingShard && <div className={styles.searchStatusRow}>正在比對門牌分檔…</div>}
          {candidates.length > 0 && (
            <ul id="address-search-listbox" className={styles.searchCandidateList} role="listbox" aria-label="地址候選清單">
              {candidates.map((item, index) => (
                <li key={`${item.kind}-${item.label}`} role="option" aria-selected={index === activeIndex}>
                  <button
                    type="button"
                    className={`${styles.searchCandidateBtn}${index === activeIndex ? ` ${styles.isActive}` : ''}`}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => selectItem(item)}
                  >
                    <span className={styles.searchCandidateLabel}>{item.label}</span>
                    <span className={styles.searchCandidateTag}>{item.kind === 'address' ? '門牌' : '路段中心'}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {noResult && !loadingShard && (
            <div className={styles.searchEmptyRow} role="status">
              查無此地址（目前僅收錄{cityName}門牌）
            </div>
          )}
        </div>
      )}
    </div>
  );
}

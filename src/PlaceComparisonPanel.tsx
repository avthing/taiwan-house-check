import { useEffect, useRef, useState } from 'react';
import { track } from './analytics/track';
import { escapePriority, useEscapeLayer } from './escapeLayers';
import {
  COMPARISON_OUTSIDE_NOTICE, COMPARISON_SLOTS, comparisonSlotFor,
} from './placeComparison';
import type { ComparisonPlace, ComparisonPlaces, ComparisonSlot } from './placeComparison';
import { buildComparisonModel } from './placeComparisonScore';
import type { scoreComparisonPlace } from './placeComparisonScore';
import styles from './PlaceComparison.module.css';

type HeldPlacesProps = {
  places: ComparisonPlaces;
  onRemove: (slot: ComparisonSlot) => void;
  onSwap: () => void;
};

export function AddToComparison({ place, places, coverage, onAdd }: {
  place: ComparisonPlace;
  places: ComparisonPlaces;
  coverage: 'loading' | 'inside' | 'outside' | 'unavailable';
  onAdd: () => void;
}) {
  const slot = comparisonSlotFor(places, place);
  const full = Boolean(places.A && places.B);
  const label = slot ? `已加入比較 ${slot}` : '加入比較';
  let help: string | null = null;
  if (!slot && full) help = '已選滿兩個地點，請先移除一個。';
  else if (coverage === 'outside') help = COMPARISON_OUTSIDE_NOTICE;
  else if (coverage === 'loading') help = '正在確認地點所在縣市。';
  else if (coverage === 'unavailable') help = '暫時無法確認地點所在縣市。';
  return (
    <div className={styles.add}>
      <button
        type="button"
        className={styles.button}
        data-selected={Boolean(slot)}
        disabled={Boolean(slot) || full || coverage !== 'inside'}
        onClick={onAdd}
      >
        {label}
      </button>
      {help && <p className={styles.note}>{help}</p>}
    </div>
  );
}

function RemovePlace({ slot, onRemove }: { slot: ComparisonSlot; onRemove: HeldPlacesProps['onRemove'] }) {
  return <button type="button" className={styles.button} onClick={() => onRemove(slot)}>移除 {slot}</button>;
}

export function ComparisonTray({ places, onRemove, onSwap, onOpen, notice }: HeldPlacesProps & {
  onOpen: () => void;
  notice: string | null;
}) {
  const held = COMPARISON_SLOTS.filter((slot) => places[slot]);
  if (!held.length && !notice) return null;
  return (
    <div className={styles.tray} role="group" aria-label="比較地點">
      {notice && <p role="status" className={styles.note}>{notice}</p>}
      {held.length === 1 && <p className={styles.note} role="status">已選 {held[0]}，再選一個地點。</p>}
      <div className={styles.actions}>
        {held.map((slot) => <RemovePlace key={slot} slot={slot} onRemove={onRemove} />)}
        {held.length > 0 && <button type="button" className={styles.button} onClick={onSwap}>對調 A／B</button>}
        {held.length === 2 && <button type="button" className={styles.button} onClick={onOpen}>開啟比分表</button>}
      </div>
    </div>
  );
}

function ComparisonShare({ cityId, places, onSwap }: Pick<HeldPlacesProps, 'places' | 'onSwap'> & { cityId: string }) {
  const [warning, setWarning] = useState(false);
  const [copied, setCopied] = useState(false);
  const [manualLink, setManualLink] = useState('');
  const copyRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const manualRef = useRef<HTMLInputElement>(null);
  const hasLocatedPlace = places.A?.source === 'locate' || places.B?.source === 'locate';

  function cancelWarning() {
    setWarning(false);
    copyRef.current?.focus();
  }

  useEscapeLayer(escapePriority.inspector + 0.5, warning, cancelWarning);
  useEffect(() => { if (warning) cancelRef.current?.focus(); }, [warning]);
  useEffect(() => { if (manualLink) manualRef.current?.select(); }, [manualLink]);

  async function copyLink() {
    setWarning(false);
    copyRef.current?.focus();
    const url = window.location.href;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      track('compare_share', { city: cityId });
    } catch {
      setManualLink(url);
    }
  }

  return (
    <div className={styles.share}>
      <div className={styles.actions}>
        <button type="button" className={styles.button} onClick={onSwap}>對調 A／B</button>
        <button type="button" className={styles.button} ref={copyRef} onClick={() => {
          setCopied(false);
          setManualLink('');
          if (hasLocatedPlace) setWarning(true);
          else void copyLink();
        }}>複製比較連結</button>
      </div>
      {warning && (
        <div className={styles.warning} role="group" aria-label="分享定位座標">
          <p>連結會包含「我的位置」的座標。收到連結的人可以看到該位置。</p>
          <div className={styles.actions}>
            <button type="button" className={styles.button} ref={cancelRef} onClick={cancelWarning}>取消</button>
            <button type="button" className={styles.button} onClick={() => void copyLink()}>確認複製</button>
          </div>
        </div>
      )}
      {copied && <p role="status" className={styles.note}>已複製比較連結</p>}
      {manualLink && (
        <label className={styles.note}>
          自動複製失敗，請手動複製連結。
          <input className={styles.link} readOnly ref={manualRef} value={manualLink} />
        </label>
      )}
    </div>
  );
}

export function ComparisonPanel({ places, cityId, scores, loading, notice, canShare, onBack, onSwap, onRemove }: HeldPlacesProps & {
  cityId: string;
  scores: Record<ComparisonSlot, ReturnType<typeof scoreComparisonPlace> | null> | null | undefined;
  loading: boolean;
  notice: string | null;
  canShare: boolean;
  onBack: () => void;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEscapeLayer(escapePriority.inspector, true, onBack);
  useEffect(() => { headingRef.current?.focus(); }, []);
  const model = buildComparisonModel({ A: scores?.A?.score ?? null, B: scores?.B?.score ?? null });
  return (
    <section className={styles.panel} aria-labelledby="comparison-title" data-comparison-panel>
      <header className={styles.header}>
        <h2 id="comparison-title" ref={headingRef} tabIndex={-1}>兩地點比分表</h2>
        <button type="button" className={styles.button} onClick={onBack}>回到單點</button>
      </header>
      <p className={styles.note}>分數是參考值，不是買賣建議</p>
      {notice && <p role="status" className={styles.note}>{notice}</p>}
      {loading && <p role="status" className={styles.note}>正在計算比較分數…</p>}
      {!loading && !scores && <p role="status" className={styles.note}>目前無法計算比較分數。</p>}
      {(!places.A || !places.B) && <p role="status" className={styles.note}>再選一個地點即可比較。</p>}
      <table className={styles.table} aria-label="地點比較分數">
        <thead>
          <tr>
            <th scope="col">面向</th>
            {COMPARISON_SLOTS.map((slot) => (
              <th key={slot} scope="col">
                <div>地點 {slot}</div>
                {places[slot]?.label && <span className={styles.detail}>{places[slot].label}</span>}
                {places[slot] && <RemovePlace slot={slot} onRemove={onRemove} />}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {[model.total, ...model.factors].map((row) => (
            <tr key={row.key}>
              <th scope="row">
                {row.label}
                {row.key === 'total' && model.totalText && <small className={styles.detail}>{model.totalText}</small>}
              </th>
              {COMPARISON_SLOTS.map((slot) => (
                <td key={slot} className={row.higher === slot ? styles.higher : undefined}>
                  <span>{row.values[slot]?.toFixed(1) ?? '—'}</span>
                  {row.higher === slot && <span className={styles.higherLabel}>較高</span>}
                  {row.details[slot] && <small className={styles.detail}>{row.details[slot]}</small>}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {COMPARISON_SLOTS.filter((slot) => scores?.[slot]?.differsFromDetail).map((slot) => (
        <p key={slot} className={styles.note}>
          地點 {slot} 與建物明細分數不同。比分表以目前圖資即時評分，建物明細使用資料包先前算好的分數。
        </p>
      ))}
      {places.A && places.B && canShare ? (
        <ComparisonShare
          key={`${places.A.lng},${places.A.lat};${places.B.lng},${places.B.lat}`}
          cityId={cityId}
          places={places}
          onSwap={onSwap}
        />
      ) : (
        <div className={styles.actions}>
          <button type="button" className={styles.button} onClick={onSwap}>對調 A／B</button>
        </div>
      )}
    </section>
  );
}

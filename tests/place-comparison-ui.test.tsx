// @vitest-environment jsdom

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { collectLocationMeasureInput, createLocationScorer } from '../src/locationScore';
import type { BuildingLivabilityScore } from '../src/livabilityScore';
import { AddToComparison, ComparisonPanel, ComparisonTray } from '../src/PlaceComparisonPanel';
import type { ComparisonPlaces } from '../src/placeComparison';

const places: ComparisonPlaces = {
  A: { lng: 121.545, lat: 25.042, source: 'building' },
  B: { lng: 121.55, lat: 25.04, source: 'locate' },
};
const collection = await collectLocationMeasureInput([], async () => ({}));
const raw = createLocationScorer(collection).scoreAt(121.545, 25.042);
const writeText = vi.fn(async () => {});
const actions = { onBack: vi.fn(), onSwap: vi.fn(), onRemove: vi.fn() };
let holder: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  vi.clearAllMocks();
  holder = document.createElement('div');
  document.body.append(holder);
  root = createRoot(holder);
});

afterEach(() => {
  act(() => root.unmount());
  holder.remove();
  Reflect.deleteProperty(navigator, 'clipboard');
  vi.unstubAllGlobals();
});

function button(label: string) {
  const found = [...holder.querySelectorAll('button')].find((element) => element.textContent === label);
  if (!found) throw new Error(`找不到按鈕「${label}」`);
  return found;
}

function panelScores(a: BuildingLivabilityScore, b: BuildingLivabilityScore) {
  return { A: { score: a, differsFromDetail: true }, B: { score: b, differsFromDetail: false } };
}

it('加入入口呈現可加入、已加入、已滿及跨縣市狀態', () => {
  const onAdd = vi.fn();
  const place = places.A!;
  const render = (held: ComparisonPlaces, coverage: 'inside' | 'outside' = 'inside') => {
    act(() => root.render(<AddToComparison place={place} places={held} coverage={coverage} onAdd={onAdd} />));
  };
  render({ A: null, B: null });
  act(() => button('加入比較').click());
  expect(onAdd).toHaveBeenCalledOnce();
  render({ ...places, B: null });
  expect(button('已加入比較 A').disabled).toBe(true);
  render({ ...places, A: { ...place, lng: 121.56 } });
  expect(button('加入比較').disabled).toBe(true);
  expect(holder.textContent).toContain('已選滿兩個地點，請先移除一個。');
  render({ A: null, B: null }, 'outside');
  expect(button('加入比較').disabled).toBe(true);
  expect(holder.textContent).toContain('只能比較同一縣市');
});

it('可移除 A 並保留 B，交換按鈕和回到單點接到各自的操作', () => {
  act(() => root.render(<ComparisonTray places={{ A: null, B: places.B }} {...actions} notice={null} onOpen={vi.fn()} />));
  expect(holder.textContent).toContain('已選 B');
  act(() => button('移除 B').click());
  expect(actions.onRemove).toHaveBeenCalledWith('B');
  act(() => button('對調 A／B').click());
  expect(actions.onSwap).toHaveBeenCalledOnce();
  act(() => root.render(<ComparisonPanel {...actions} places={places} cityId="taipei" notice={null} scores={null} loading={false} canShare={false} />));
  expect(holder.textContent).not.toContain('複製比較連結');
  act(() => button('回到單點').click());
  expect(actions.onBack).toHaveBeenCalledOnce();
});

it('表格以文字標出較高者，平手不標示，未評分顯示破折號，並說明建物分數不一致', () => {
  const a = { ...raw, score: 72.4 };
  const b = { ...raw, score: 69.2 };
  act(() => root.render(<ComparisonPanel {...actions} places={places} cityId="taipei" notice={null} scores={panelScores(a, b)} loading={false} canShare />));
  const body = holder.querySelector('tbody')!;
  expect(body.rows).toHaveLength(7);
  expect(body.rows[0].textContent).toContain('A 高 3.2 分');
  expect(body.rows[0].cells[1].textContent).toContain('較高');
  expect(body.rows[0].cells[2].textContent).not.toContain('較高');
  expect(body.rows[1].textContent).toBe('交通——');
  expect(holder.textContent).toContain('分數是參考值，不是買賣建議');
  expect(holder.textContent).toContain('地點 A 與建物明細分數不同');
  act(() => root.render(<ComparisonPanel {...actions} places={places} cityId="taipei" notice={null} scores={panelScores(a, a)} loading={false} canShare />));
  expect(body.rows[0].textContent).toContain('兩者相同');
  expect(body.textContent).not.toContain('較高');
});

it('定位點分享前提醒，取消或 ESC 不複製，確認才複製，ESC 一次只關一層', async () => {
  act(() => root.render(<ComparisonPanel {...actions} places={places} cityId="taipei" notice={null} scores={null} loading={false} canShare />));
  act(() => button('複製比較連結').click());
  expect(holder.textContent).toContain('連結會包含「我的位置」的座標');
  expect(writeText).not.toHaveBeenCalled();
  act(() => button('取消').click());
  expect(writeText).not.toHaveBeenCalled();
  act(() => button('複製比較連結').click());
  const escape = () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
  act(() => { escape(); });
  expect(writeText).not.toHaveBeenCalled();
  expect(actions.onBack).not.toHaveBeenCalled();
  act(() => button('複製比較連結').click());
  await act(async () => { button('確認複製').click(); });
  expect(writeText).toHaveBeenCalledExactlyOnceWith(window.location.href);
  expect(holder.textContent).toContain('已複製比較連結');
  act(() => { escape(); });
  expect(actions.onBack).toHaveBeenCalledOnce();
});

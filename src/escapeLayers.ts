import { useEffect, useRef } from 'react';

export const escapePriority = {
  workspace: 0,
  addressSearch: 1,
  inspector: 2,
  settings: 3,
  feedback: 4,
  /** 篩選面板的複選下拉：開著時 Esc 先關它，不連帶關閉工作區。 */
  popover: 5,
  whatsNew: 6, // 自動彈出的 modal，蓋在所有面板上
} as const;

type EscapeLayer = {
  priority: number;
  isOpen: () => boolean;
  close: () => void;
};

export function handleEscapeKey(event: KeyboardEvent, layers: Iterable<EscapeLayer>) {
  if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented) return;

  let topLayer: EscapeLayer | undefined;
  for (const layer of layers) {
    if (layer.isOpen() && (!topLayer || layer.priority >= topLayer.priority)) {
      topLayer = layer;
    }
  }
  if (!topLayer) return;

  event.preventDefault();
  event.stopPropagation();
  if (!event.repeat) topLayer.close();
}

const layers = new Set<EscapeLayer>();
const onKeyDown = (event: KeyboardEvent) => handleEscapeKey(event, layers);

export function useEscapeLayer(
  priority: number,
  active: boolean,
  close: () => void,
  isOpen?: () => boolean,
) {
  const handlers = useRef({ close, isOpen });
  useEffect(() => {
    handlers.current = { close, isOpen };
  }, [close, isOpen]);

  useEffect(() => {
    if (!active) return;
    const layer = {
      priority,
      isOpen: () => handlers.current.isOpen?.() ?? true,
      close: () => handlers.current.close(),
    };
    if (layers.size === 0) window.addEventListener('keydown', onKeyDown, true);
    layers.add(layer);
    return () => {
      layers.delete(layer);
      if (layers.size === 0) window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [active, priority]);
}

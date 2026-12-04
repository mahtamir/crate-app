// Drag-to-reorder for a vertical list of rows, shared by Saved and by a playlist so both behave the same.
// Pointer events on a handle (not the HTML5 drag API, which ignores touch): finger, mouse and pen all work; the handle has
// touch-action:none so a finger drag moves the row instead of scrolling the page. Near the top or bottom edge of the scrolling box the
// list scrolls on its own. With the handle focused, ArrowUp / ArrowDown move the row (the keyboard way).
import { useEffect, useRef, useState } from 'react';
import type React from 'react';
import { moveInList } from './playlists';

interface DragState { id: string; order: string[] }

const sameOrder = (a: string[], b: string[]) => a.length === b.length && a.every((v, i) => v === b[i]);

export interface DragHandleProps {
  onPointerDown: (e: React.PointerEvent<HTMLElement>) => void;
  onPointerMove: (e: React.PointerEvent<HTMLElement>) => void;
  onPointerUp: () => void;
  onPointerCancel: () => void;
  onClick: (e: React.MouseEvent<HTMLElement>) => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => void;
  style: React.CSSProperties;
}

export function useDragReorder(opts: {
  /** The ids in the order they are saved in right now. */
  ids: string[];
  /** The scrolling box the rows sit in, so a drag near its edge can scroll it. */
  scrollRef: React.RefObject<HTMLElement | null>;
  /** Called with the full new order when a drag is dropped or an arrow key moves a row. */
  onReorder: (order: string[]) => void;
}) {
  const { ids, scrollRef, onReorder } = opts;
  const [drag, setDrag] = useState<DragState | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const lastY = useRef(0);
  const rows = useRef(new Map<string, HTMLElement>());

  // While a row is being dragged near the top or bottom edge of the screen, keep scrolling that way
  useEffect(() => {
    if (!drag) return;
    const timer = window.setInterval(() => {
      const box = scrollRef.current;
      if (!box) return;
      const r = box.getBoundingClientRect();
      const y = lastY.current;
      if (y < r.top + 56) box.scrollTop -= 10;
      else if (y > r.bottom - 56) box.scrollTop += 10;
    }, 16);
    return () => window.clearInterval(timer);
  }, [!!drag, scrollRef]); // eslint-disable-line react-hooks/exhaustive-deps

  const startDrag = (e: React.PointerEvent<HTMLElement>, id: string) => {
    e.preventDefault();
    e.stopPropagation();
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* a pointer that cannot be captured still drags while it stays on the handle */ }
    lastY.current = e.clientY;
    const next = { id, order: [...ids] };
    dragRef.current = next;
    setDrag(next);
  };

  const moveDrag = (e: React.PointerEvent<HTMLElement>) => {
    const d = dragRef.current;
    if (!d) return;
    lastY.current = e.clientY;
    // Where the dragged row belongs: after every other row whose middle is above the pointer
    const others = d.order.filter((x) => x !== d.id);
    let target = 0;
    for (const oid of others) {
      const el = rows.current.get(oid);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (e.clientY > r.top + r.height / 2) target++;
    }
    const order = [...others];
    order.splice(target, 0, d.id);
    if (!sameOrder(order, d.order)) {
      const next = { id: d.id, order };
      dragRef.current = next;
      setDrag(next);
    }
  };

  const endDrag = (apply: boolean) => {
    const d = dragRef.current;
    dragRef.current = null;
    setDrag(null);
    if (d && apply && !sameOrder(d.order, ids)) onReorder(d.order);
  };

  const keyMove = (e: React.KeyboardEvent<HTMLElement>, index: number) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    const to = e.key === 'ArrowUp' ? index - 1 : index + 1;
    const next = moveInList(ids, index, to);
    if (next !== ids) onReorder(next);
  };

  return {
    /** Ids in the order to draw them: the live drag order while dragging, otherwise the saved order. */
    shownIds: drag ? drag.order : ids,
    draggingId: drag?.id ?? null,
    /** Put on each row: `ref={rowRef(id)}`. */
    rowRef: (id: string) => (el: HTMLElement | null) => { if (el) rows.current.set(id, el); else rows.current.delete(id); },
    /** Spread onto the handle button of the row with this id and position. */
    handleProps: (id: string, index: number): DragHandleProps => ({
      onPointerDown: (e) => startDrag(e, id),
      onPointerMove: moveDrag,
      onPointerUp: () => endDrag(true),
      onPointerCancel: () => endDrag(false),
      onClick: (e) => e.stopPropagation(),
      onKeyDown: (e) => keyMove(e, index),
      style: { touchAction: 'none' },
    }),
  };
}

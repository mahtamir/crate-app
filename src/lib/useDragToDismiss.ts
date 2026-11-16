import { useEffect, useRef, useState } from 'react';
import type { PointerEvent, TouchEvent, CSSProperties } from 'react';

/**
 * The same iOS-style drag-down-to-dismiss FullScreenPlayer uses, pulled out so any full-screen
 * sheet (artist page, label page, the track player) can grab the same feel instead of each one
 * reimplementing it slightly differently. Spread `handlers` onto the draggable zone (a header strip
 * or grip), and apply `style` to the sheet's outermost element.
 */
export function useDragToDismiss(active: boolean, onDismiss: () => void, threshold = 110) {
  const [dragY, setDragY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const dragStartY = useRef<number | null>(null);

  useEffect(() => {
    if (!active) {
      setDragY(0);
      setIsDragging(false);
      dragStartY.current = null;
    }
  }, [active]);

  const handleDragStart = (clientY: number) => {
    dragStartY.current = clientY;
    setIsDragging(true);
  };

  // Mouse drag must leave presses on a button or link alone - capturing the pointer would send the
  // following click to this zone instead of the button. A finger never hits this path (touch uses
  // the touch handlers below), so it only matters on desktop.
  const handlePointerDragStart = (e: PointerEvent<HTMLElement>) => {
    if ((e.target as HTMLElement).closest('button, a, input, select, textarea, [role="button"]')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    handleDragStart(e.clientY);
  };

  const handleDragMove = (clientY: number) => {
    if (dragStartY.current === null) return;
    const delta = clientY - dragStartY.current;
    if (delta > 0) setDragY(delta);
  };

  const handleDragEnd = () => {
    dragStartY.current = null;
    setIsDragging(false);
    if (dragY > threshold) onDismiss();
    setDragY(0);
  };

  const handlers = {
    onTouchStart: (e: TouchEvent) => handleDragStart(e.touches[0].clientY),
    onTouchMove: (e: TouchEvent) => handleDragMove(e.touches[0].clientY),
    onTouchEnd: handleDragEnd,
    onPointerDown: handlePointerDragStart,
    onPointerMove: (e: PointerEvent) => isDragging && handleDragMove(e.clientY),
    onPointerUp: handleDragEnd,
  };

  const style: CSSProperties = {
    transform: dragY > 0 ? `translateY(${dragY}px)` : undefined,
    opacity: dragY > 0 ? Math.max(0.5, 1 - dragY / 400) : 1,
  };

  return { dragY, isDragging, handlers, style };
}

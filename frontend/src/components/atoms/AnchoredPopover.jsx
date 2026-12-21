import { useEffect, useId, useRef } from 'react';
import { Button } from './Button';

export function AnchoredPopover({ label, trigger, className = '', triggerClassName = '', contextTarget, anchorContext = false, onOpen, children }) {
  const id = useId();
  const anchor = useRef(null);
  const panel = useRef(null);
  const pointer = useRef(null);

  useEffect(() => {
    const element = panel.current;
    const target = contextTarget ? element.parentElement.closest(contextTarget) : null;
    const source = anchor.current ?? target;
    const position = () => {
      if (!element.matches(':popover-open')) return;
      const gap = 4;
      const gutter = 8;
      const point = pointer.current;
      const rect = point ? { right: point.x + element.offsetWidth, top: point.y, bottom: point.y } : source.getBoundingClientRect();
      const below = window.innerHeight - rect.bottom - gutter - gap;
      const above = rect.top - gutter - gap;
      const naturalHeight = element.scrollHeight + element.offsetHeight - element.clientHeight;
      const openAbove = naturalHeight > below && above > below;
      element.style.maxHeight = `${Math.max(0, openAbove ? above : below)}px`;
      element.style.left = `${Math.max(gutter, Math.min(rect.right - element.offsetWidth, window.innerWidth - element.offsetWidth - gutter))}px`;
      element.style.top = `${openAbove ? rect.top - gap - element.offsetHeight : rect.bottom + gap}px`;
    };
    const openContextMenu = (event) => {
      event.preventDefault();
      event.stopPropagation();
      const { clientX, clientY } = event;
      pointer.current = !anchorContext && (clientX || clientY) ? { x: clientX, y: clientY } : null;
      if (!element.matches(':popover-open')) {
        onOpen?.();
        element.showPopover();
      }
      position();
    };
    const observer = new ResizeObserver(position);
    observer.observe(element);
    const visibility = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting && element.matches(':popover-open')) element.hidePopover();
    });
    visibility.observe(source);
    target?.addEventListener('contextmenu', openContextMenu);
    element.addEventListener('toggle', position, true);
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    return () => {
      observer.disconnect();
      visibility.disconnect();
      target?.removeEventListener('contextmenu', openContextMenu);
      element.removeEventListener('toggle', position, true);
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position, true);
    };
  }, [anchorContext, contextTarget, onOpen]);

  const close = () => panel.current.hidePopover();

  return (
    <>
      {trigger != null && <Button ref={anchor} variant="ghost" size="sm" className={`anchored-popover__trigger ${triggerClassName}`} title={label} aria-label={label}
        popoverTarget={id} onClick={() => {
          pointer.current = null;
          if (!panel.current.matches(':popover-open')) onOpen?.();
        }}>
        {trigger}
      </Button>}
      <div ref={panel} id={id} popover="auto" role="group" aria-label={label} className={`anchored-popover ${className}`}>
        {children(close)}
      </div>
    </>
  );
}

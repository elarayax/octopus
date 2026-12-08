import { useEffect, useId, useRef } from 'react';
import { Button } from './Button';

export function AnchoredPopover({ label, trigger, className = '', triggerClassName = '', onOpen, children }) {
  const id = useId();
  const anchor = useRef(null);
  const panel = useRef(null);

  useEffect(() => {
    const element = panel.current;
    const position = () => {
      if (!element.matches(':popover-open')) return;
      const gap = 4;
      const gutter = 8;
      const rect = anchor.current.getBoundingClientRect();
      const below = window.innerHeight - rect.bottom - gutter - gap;
      const above = rect.top - gutter - gap;
      const naturalHeight = element.scrollHeight + element.offsetHeight - element.clientHeight;
      const openAbove = naturalHeight > below && above > below;
      element.style.maxHeight = `${Math.max(0, openAbove ? above : below)}px`;
      element.style.left = `${Math.max(gutter, Math.min(rect.right - element.offsetWidth, window.innerWidth - element.offsetWidth - gutter))}px`;
      element.style.top = `${openAbove ? rect.top - gap - element.offsetHeight : rect.bottom + gap}px`;
    };
    const observer = new ResizeObserver(position);
    observer.observe(element);
    const visibility = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting && element.matches(':popover-open')) element.hidePopover();
    });
    visibility.observe(anchor.current);
    element.addEventListener('toggle', position, true);
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    return () => {
      observer.disconnect();
      visibility.disconnect();
      element.removeEventListener('toggle', position, true);
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position, true);
    };
  }, []);

  const close = () => panel.current.hidePopover();

  return (
    <>
      <Button ref={anchor} variant="ghost" size="sm" className={`anchored-popover__trigger ${triggerClassName}`} title={label} aria-label={label}
        popoverTarget={id} onClick={() => {
          if (!panel.current.matches(':popover-open')) onOpen?.();
        }}>
        {trigger}
      </Button>
      <div ref={panel} id={id} popover="auto" role="group" aria-label={label} className={`anchored-popover ${className}`}>
        {children(close)}
      </div>
    </>
  );
}

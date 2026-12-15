import { useEffect, useRef, type Dispatch } from 'react';
import type { VellumState, VellumAction } from '../types/vellum';
import { setAnchorName, removeAnchorName } from '../core/anchors';
import { childFrameDocuments, isElement, isHTMLElement } from '../core/frames';

/**
 * Element selection picker. While `mode === 'selecting'`, every pointer/click
 * on the page is consumed and routed through Vellum's selection flow. The only
 * element subtree allowed to behave normally is `[data-vellum]` (so the
 * user can still use Vellum's controls to exit select mode). Same-origin child
 * frames, such as a Storybook preview iframe, are picked the same way.
 */
export function useSelectionMode(
  state: VellumState,
  dispatch: Dispatch<VellumAction>,
  selectElement: (el: HTMLElement) => void,
) {
  const prevHoveredRef = useRef<HTMLElement | null>(null);
  const selectElementRef = useRef(selectElement);
  selectElementRef.current = selectElement;

  useEffect(() => {
    if (state.mode !== 'selecting') {
      if (prevHoveredRef.current) {
        removeAnchorName(prevHoveredRef.current, '--vellum-hover');
        prevHoveredRef.current = null;
      }
      return;
    }

    const isExcluded = (el: Element | null) =>
      !!el?.closest?.('[data-vellum]');

    const htmlTarget = (target: EventTarget | null): HTMLElement | null => {
      let element = isElement(target) ? target : null;
      while (element && !isHTMLElement(element)) element = element.parentElement;
      return isHTMLElement(element) ? element : null;
    };

    const targetElement = (e: Event) => (isElement(e.target) ? e.target : null);

    // Pointer events inside a frame never reach the top window, so the same
    // handlers are attached to every reachable same-origin frame document.
    const attached = new Map<Document, () => void>();
    const styles = new Set<HTMLStyleElement>();

    const attach = (doc: Document) => {
      const win = doc.defaultView;
      if (!win || attached.has(doc)) return;

      const style = doc.createElement('style');
      style.setAttribute('data-vellum-selecting', '');
      style.textContent = '*, *::before, *::after { cursor: crosshair !important; }';
      (doc.head ?? doc.documentElement).appendChild(style);
      styles.add(style);

      const handleMove = (e: PointerEvent) => {
        const target = htmlTarget(doc.elementFromPoint(e.clientX, e.clientY));
        if (!target || isExcluded(target)) return;

        if (target !== prevHoveredRef.current) {
          if (prevHoveredRef.current) {
            removeAnchorName(prevHoveredRef.current, '--vellum-hover');
          }
          setAnchorName(target, '--vellum-hover');
          prevHoveredRef.current = target;
          dispatch({ type: 'HOVER_ELEMENT', element: target });
        }
      };

      const handleClick = (e: MouseEvent) => {
        if (isExcluded(targetElement(e))) return;
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();

        const target = htmlTarget(e.target);
        const el = target ?? prevHoveredRef.current;
        if (!el) return;

        removeAnchorName(el, '--vellum-hover');
        prevHoveredRef.current = null;
        clearInterval(scanTimer);
        for (const style of styles) style.remove();
        selectElementRef.current(el);
      };

      // Swallow every pointer-down family event outside Vellum so neither
      // host-app dismiss handlers nor target elements' own onClick can fire.
      const blockEvent = (e: Event) => {
        if (isExcluded(targetElement(e))) return;
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
      };

      const listeners: Array<[string, EventListener]> = [
        ['pointermove', handleMove as EventListener],
        ['click', handleClick as EventListener],
        ['mousedown', blockEvent],
        ['pointerdown', blockEvent],
        ['touchstart', blockEvent],
        ['contextmenu', blockEvent],
      ];
      for (const [type, listener] of listeners) win.addEventListener(type, listener, true);
      attached.set(doc, () => {
        for (const [type, listener] of listeners) win.removeEventListener(type, listener, true);
        style.remove();
      });
    };

    const detachAll = () => {
      clearInterval(scanTimer);
      for (const detach of attached.values()) detach();
      attached.clear();
    };

    const scan = () => {
      for (const doc of [document, ...childFrameDocuments()]) attach(doc);
    };
    scan();
    // Frames can load or navigate while the picker is open.
    const scanTimer = setInterval(scan, 250);

    return () => {
      detachAll();
      if (prevHoveredRef.current) {
        removeAnchorName(prevHoveredRef.current, '--vellum-hover');
        prevHoveredRef.current = null;
      }
    };
  }, [state.mode, dispatch]);
}

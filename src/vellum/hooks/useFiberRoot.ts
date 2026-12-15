import { useEffect, useState } from 'react';
import { getFiberFromHostInstance, type FiberRoot } from 'bippy';
import { childFrameDocuments, isElement } from '../core/frames';

function findFiberRoot(): FiberRoot | null {
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT, {
    acceptNode: node => node instanceof Element && node.closest('[data-vellum]')
      ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
  });
  let element: Node | null = walker.currentNode;
  while (element) {
    if (element instanceof Element) {
      let fiber = getFiberFromHostInstance(element);
      if (fiber) {
        while (fiber.return) fiber = fiber.return;
        if (fiber.stateNode?.current) return fiber.stateNode as FiberRoot;
      }
    }
    element = walker.nextNode();
  }
  return null;
}

export function useFiberRoot() {
  const [snapshot, setSnapshot] = useState<{ fiberRoot: FiberRoot | null; treeRevision: number }>({
    fiberRoot: null, treeRevision: 0,
  });
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      observeFrames();
      setSnapshot(prev => ({ fiberRoot: findFiberRoot(), treeRevision: prev.treeRevision + 1 }));
    };
    const schedule = () => {
      if (timer) return;
      timer = setTimeout(() => { timer = undefined; refresh(); }, 100);
    };
    const observer = new MutationObserver(records => {
      const hostChanged = records.some(record =>
        !(isElement(record.target) && record.target.closest('[data-vellum]')) &&
        [...record.addedNodes, ...record.removedNodes].some(node =>
          !(isElement(node) && node.hasAttribute('data-vellum'))));
      if (hostChanged) schedule();
    });
    // Same-origin frames (e.g. a Storybook preview) can load or re-render
    // after Vellum starts; watch them so saved notes re-resolve.
    const observed = new WeakSet<Node>();
    const observe = (root: HTMLElement | null) => {
      if (!root || observed.has(root)) return;
      observed.add(root);
      observer.observe(root, { childList: true, subtree: true });
    };
    const observeFrames = () => {
      for (const doc of childFrameDocuments()) observe(doc.body);
    };
    const handleLoad = (event: Event) => {
      const tag = isElement(event.target) ? event.target.tagName : '';
      if (tag !== 'IFRAME' && tag !== 'FRAME') return;
      observeFrames();
      schedule();
    };
    observe(document.body);
    observeFrames();
    document.addEventListener('load', handleLoad, true);
    refresh();
    return () => {
      observer.disconnect();
      document.removeEventListener('load', handleLoad, true);
      clearTimeout(timer);
    };
  }, []);
  return snapshot;
}

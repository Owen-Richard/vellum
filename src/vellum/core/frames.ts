/**
 * Same-origin frame support. Vellum renders one UI in the top document, but
 * the picker can reach into child frames whose documents the page can already
 * script (for example a Storybook preview iframe on the same origin).
 * Cross-origin frames expose no `contentDocument` and are skipped.
 */

/** Joins the frame element selector and the selector inside that frame. */
export const FRAME_SEPARATOR = ' >>> ';

/** Realm-safe `instanceof HTMLElement`, so elements from child frames pass. */
export function isHTMLElement(node: unknown): node is HTMLElement {
  if (!node || typeof node !== 'object') return false;
  const view = (node as Node).ownerDocument?.defaultView;
  return node instanceof (view?.HTMLElement ?? HTMLElement);
}

export function isElement(node: unknown): node is Element {
  return !!node && typeof node === 'object' && (node as Node).nodeType === Node.ELEMENT_NODE;
}

/** The document of a same-origin `iframe`/`frame`, or null. */
export function frameDocument(el: Element): Document | null {
  const tag = el.tagName.toLowerCase();
  if (tag !== 'iframe' && tag !== 'frame') return null;
  try {
    return (el as HTMLIFrameElement).contentDocument;
  } catch {
    return null;
  }
}

/** Every reachable same-origin descendant frame document, depth first. */
export function childFrameDocuments(root: Document = document): Document[] {
  const docs: Document[] = [];
  for (const frame of Array.from(root.querySelectorAll('iframe, frame'))) {
    if (frame.closest('[data-vellum]')) continue;
    const doc = frameDocument(frame);
    if (!doc) continue;
    docs.push(doc, ...childFrameDocuments(doc));
  }
  return docs;
}

type Box = { left: number; top: number; right: number; bottom: number };

/**
 * The element's border box in top-viewport coordinates, clipped to each
 * ancestor frame's content box. Returns null when it is not visible there.
 */
export function topViewportBox(el: Element): Box | null {
  const r = el.getBoundingClientRect();
  let box: Box = { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
  let doc = el.ownerDocument;
  while (doc !== document) {
    const frame = doc.defaultView?.frameElement;
    if (!frame) return null;
    const fr = frame.getBoundingClientRect();
    const cs = frame.ownerDocument.defaultView!.getComputedStyle(frame);
    const left = fr.left + frame.clientLeft + parseFloat(cs.paddingLeft);
    const top = fr.top + frame.clientTop + parseFloat(cs.paddingTop);
    const content = {
      left,
      top,
      right: left + frame.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight),
      bottom: top + frame.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom),
    };
    box = {
      left: Math.max(box.left + left, content.left),
      top: Math.max(box.top + top, content.top),
      right: Math.min(box.right + left, content.right),
      bottom: Math.min(box.bottom + top, content.bottom),
    };
    if (box.right < box.left || box.bottom < box.top) return null;
    doc = frame.ownerDocument;
  }
  return box;
}

import { topViewportBox } from './frames';

type AnchorState = {
  value: string;
  priority: string;
  effectiveNames: string[];
  addedNames: Set<string>;
};
const touched = new Map<HTMLElement, AnchorState>();

// CSS anchors cannot cross documents. Elements inside same-origin child
// frames get a fixed, invisible proxy in the top document that mirrors their
// clipped box and carries their anchor names instead.
type Proxy = { node: HTMLDivElement; names: Set<string> };
const proxies = new Map<HTMLElement, Proxy>();
let syncFrame = 0;

function syncProxies() {
  syncFrame = 0;
  for (const [el, { node }] of proxies) {
    const box = el.isConnected ? topViewportBox(el) : null;
    if (!box) {
      node.style.display = 'none';
      continue;
    }
    node.style.display = '';
    node.style.left = `${box.left}px`;
    node.style.top = `${box.top}px`;
    node.style.width = `${box.right - box.left}px`;
    node.style.height = `${box.bottom - box.top}px`;
  }
  if (proxies.size) syncFrame = requestAnimationFrame(syncProxies);
}

function updateProxy(el: HTMLElement, proxy: Proxy) {
  if (proxy.names.size) {
    proxy.node.style.setProperty('anchor-name', [...proxy.names].join(', '));
    return;
  }
  proxy.node.remove();
  proxies.delete(el);
}

function setProxyAnchorName(el: HTMLElement, name: string) {
  let proxy = proxies.get(el);
  if (!proxy) {
    const node = document.createElement('div');
    node.setAttribute('data-vellum', '');
    node.setAttribute('aria-hidden', 'true');
    node.style.cssText = 'position:fixed;margin:0;padding:0;border:0;pointer-events:none;display:none;';
    document.documentElement.append(node);
    proxy = { node, names: new Set() };
    proxies.set(el, proxy);
  }
  proxy.names.add(name);
  updateProxy(el, proxy);
  if (!syncFrame) syncProxies();
}

const inChildFrame = (el: HTMLElement) => el.ownerDocument !== document;

function anchorNames(value: string): string[] {
  return value.split(',').map(name => name.trim()).filter(name => name && name !== 'none');
}

function restoreAnchorNames(el: HTMLElement, remaining: string[], original: AnchorState) {
  if (remaining.join(', ') === original.effectiveNames.join(', ')) {
    if (original.value) el.style.setProperty('anchor-name', original.value, original.priority);
    else el.style.removeProperty('anchor-name');
  } else if (remaining.length) {
    el.style.setProperty('anchor-name', remaining.join(', '), original.priority);
  } else {
    el.style.removeProperty('anchor-name');
  }
  touched.delete(el);
}

export function setAnchorName(el: HTMLElement, name: string): void {
  if (inChildFrame(el)) {
    setProxyAnchorName(el, name);
    return;
  }
  const inline = el.style.getPropertyValue('anchor-name');
  const names = anchorNames(inline || getComputedStyle(el).getPropertyValue('anchor-name'));
  if (!touched.has(el)) {
    touched.set(el, {
      value: inline,
      priority: el.style.getPropertyPriority('anchor-name'),
      effectiveNames: names.slice(),
      addedNames: new Set(),
    });
  }

  if (!names.includes(name)) {
    names.push(name);
    touched.get(el)!.addedNames.add(name);
  }

  // Internal anchors must also work when the host stylesheet uses !important.
  el.style.setProperty('anchor-name', names.join(', '), 'important');
}

export function clearVellumAnchors(): void {
  for (const { node } of proxies.values()) node.remove();
  proxies.clear();
  cancelAnimationFrame(syncFrame);
  syncFrame = 0;
  for (const [el, original] of touched) {
    const remaining = anchorNames(el.style.getPropertyValue('anchor-name'))
      .filter(name => !original.addedNames.has(name));
    restoreAnchorNames(el, remaining, original);
  }
}

export function removeAnchorName(el: HTMLElement, name: string): void {
  const proxy = proxies.get(el);
  if (proxy) {
    proxy.names.delete(name);
    updateProxy(el, proxy);
    return;
  }
  const current = el.style.getPropertyValue('anchor-name');
  if (!current) return;

  const names = anchorNames(current).filter(n => n !== name);
  const original = touched.get(el);
  original?.addedNames.delete(name);

  if (original && !names.some(n => original.addedNames.has(n))) {
    restoreAnchorNames(el, names, original);
  } else if (names.length > 0) {
    el.style.setProperty('anchor-name', names.join(', '), el.style.getPropertyPriority('anchor-name'));
  } else {
    el.style.removeProperty('anchor-name');
  }
}

export function hasAnchorNamePrefix(el: HTMLElement, prefix: string): boolean {
  const proxy = proxies.get(el);
  if (proxy) return [...proxy.names].some(name => name.startsWith(prefix));
  const current = el.style.getPropertyValue('anchor-name');
  if (!current) return false;

  return current
    .split(',')
    .map(name => name.trim())
    .some(name => name.startsWith(prefix));
}

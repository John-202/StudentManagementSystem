// Safe DOM construction. Untrusted strings only ever go through textContent / setAttribute, never innerHTML.
export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k === 'on') for (const [evt, fn] of Object.entries(v)) node.addEventListener(evt, fn);
    else node.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children.flat()) if (c != null && c !== false) node.append(c.nodeType ? c : document.createTextNode(String(c)));
  return node;
}
export const $ = (sel, root = document) => root.querySelector(sel);
export const icon = (name) => el('i', { 'data-lucide': name, 'aria-hidden': 'true' });
export const refreshIcons = () => window.lucide?.createIcons();
export const formatDate = (iso, opts = { dateStyle: 'medium' }) => (iso ? new Intl.DateTimeFormat(undefined, opts).format(new Date(iso)) : '');

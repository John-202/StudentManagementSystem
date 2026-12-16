/** Toggle a menu from a button. Closes on outside click and Escape; returns a cleanup function. */
export function attachDropdown(button, menu, onOpen) {
  const close = () => { menu.classList.add('hidden'); button.setAttribute('aria-expanded', 'false'); };
  const toggle = () => { const open = menu.classList.toggle('hidden') === false; button.setAttribute('aria-expanded', String(open)); if (open) onOpen?.(); };
  const outside = (e) => { if (!menu.contains(e.target) && !button.contains(e.target)) close(); };
  const esc = (e) => { if (e.key === 'Escape') { close(); button.focus(); } };
  button.addEventListener('click', toggle);
  document.addEventListener('click', outside); document.addEventListener('keydown', esc);
  return () => { button.removeEventListener('click', toggle); document.removeEventListener('click', outside); document.removeEventListener('keydown', esc); };
}

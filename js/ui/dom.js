// Small DOM helpers for screens. Text is always set with textContent (no HTML from data).
export function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined && text !== null) n.textContent = text;
  return n;
}

export function button(text, onClick, cls = '') {
  const b = el('button', 'btn ' + cls, text);
  b.addEventListener('click', onClick);
  return b;
}

export function clear(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
  return node;
}

// Shows a panel over the game. buttons: [{text, onClick, cls}]. Returns the panel element.
export function panel(host, title, bodyNodes, buttons) {
  const wrap = el('div', 'panel-wrap');
  const box = el('div', 'panel');
  box.appendChild(el('h2', 'panel-title', title));
  for (const n of bodyNodes || []) box.appendChild(n);
  const row = el('div', 'panel-row');
  for (const b of buttons || []) row.appendChild(button(b.text, b.onClick, b.cls || ''));
  box.appendChild(row);
  wrap.appendChild(box);
  host.appendChild(wrap);
  return wrap;
}

/* Building the page. Every piece of text goes in as a text node, so a workout name
   or a note from a file, the cloud or Claude can never become markup. */

export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'style') for (const [name, value] of Object.entries(v)) el.style.setProperty(name, value);
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

export const icon = (name) => h('i', { class: `ic i-${name}`, 'aria-hidden': 'true' });
export const field = (label, input, hint) => {
  const id = input.id || (input.id = `f-${Math.random().toString(36).slice(2, 9)}`);
  return h('div', { class: 'field' }, h('label', { for: id }, label), input, hint ? h('p', { class: 'note soft' }, hint) : null);
};
export const select = (options, value, props = {}) => {
  const el = h('select', { class: 'input', ...props }, options.map(([v, label]) => h('option', { value: v }, label)));
  el.value = value ?? options[0]?.[0] ?? '';
  return el;
};

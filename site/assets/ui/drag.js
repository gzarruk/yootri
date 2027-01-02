/* Dragging a session to another day, with a mouse, a pen or a finger.

   One handler on the page for every `[data-drag]` element; a drop target is any
   `[data-date]`. A mouse drag starts once it has moved a little, so a click is
   still a click. A finger has to rest first, so a swipe still scrolls. */

const MOVE = 6;
const HOLD = 280;
const EDGE = 70;

export function enableDrag(root, { onDrop, canDrop }) {
  let d = null;

  const day = (x, y) => document.elementFromPoint(x, y)?.closest('[data-date]') ?? null;

  function lift() {
    const box = d.el.getBoundingClientRect();
    d.on = true;
    d.ghost = d.el.cloneNode(true);
    d.ghost.classList.add('ghost');
    d.ghost.removeAttribute('data-drag');
    d.ghost.setAttribute('aria-hidden', 'true');
    d.ghost.style.width = `${box.width}px`;
    d.dx = d.x0 - box.left;
    d.dy = d.y0 - box.top;
    document.body.append(d.ghost);
    d.el.classList.add('lifted');
    document.documentElement.classList.add('dragging');
    if (d.touch) navigator.vibrate?.(12);
    d.timer = requestAnimationFrame(scroll);
    paint();
  }

  function paint() {
    d.ghost.style.left = `${d.x - d.dx}px`;
    d.ghost.style.top = `${d.y - d.dy}px`;
    const over = day(d.x, d.y);
    if (over !== d.over) {
      d.over?.classList.remove('drop', 'no-drop');
      over?.classList.add(canDrop(over.dataset.date) ? 'drop' : 'no-drop');
      d.over = over;
    }
  }

  // Near the top or bottom of the window, the page moves so that any day can be reached.
  function scroll() {
    if (!d?.on) return;
    const by = d.y < EDGE ? d.y - EDGE : d.y > innerHeight - EDGE ? d.y - innerHeight + EDGE : 0;
    if (by) { window.scrollBy(0, by / 5); paint(); }
    d.timer = requestAnimationFrame(scroll);
  }

  function end(drop) {
    const was = d;
    d = null;
    if (!was) return;
    clearTimeout(was.hold);
    cancelAnimationFrame(was.timer);
    if (!was.on) return;
    was.ghost.remove();
    was.el.classList.remove('lifted');
    was.over?.classList.remove('drop', 'no-drop');
    document.documentElement.classList.remove('dragging');
    // The browser sends a click after a drag. It must not open the session.
    const swallow = (e) => { e.stopPropagation(); e.preventDefault(); };
    window.addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 50);
    if (!drop || !was.over) return;
    const others = [...was.over.querySelectorAll('[data-drag]')].filter((el) => el !== was.el);
    const order = others.filter((el) => { const b = el.getBoundingClientRect(); return was.y > b.top + b.height / 2; }).length;
    onDrop(was.el.dataset.drag, was.over.dataset.date, order);
  }

  root.addEventListener('pointerdown', (e) => {
    const el = e.target.closest('[data-drag]');
    if (!el || d || !e.isPrimary || e.button !== 0 || e.target.closest('.tick')) return;
    d = { el, id: e.pointerId, touch: e.pointerType === 'touch', x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, on: false };
    if (d.touch) d.hold = setTimeout(lift, HOLD);
  });
  window.addEventListener('pointermove', (e) => {
    if (!d || e.pointerId !== d.id) return;
    d.x = e.clientX;
    d.y = e.clientY;
    if (d.on) return paint();
    if (Math.hypot(d.x - d.x0, d.y - d.y0) < MOVE) return;
    if (d.touch) end(false); else lift();
  });
  window.addEventListener('pointerup', (e) => { if (d && e.pointerId === d.id) end(true); });
  window.addEventListener('pointercancel', (e) => { if (d && e.pointerId === d.id) end(false); });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && d?.on) { e.preventDefault(); end(false); } });
  // Once lifted, the finger moves the session and not the page.
  document.addEventListener('touchmove', (e) => { if (d?.on) e.preventDefault(); }, { passive: false });
  root.addEventListener('contextmenu', (e) => { if (d?.touch) e.preventDefault(); });
  return { busy: () => Boolean(d?.on) };
}

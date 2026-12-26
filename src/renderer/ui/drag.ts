/**
 * A drag that starts on `el` with `e` and keeps the pointer until it is let go, also outside the window. `move` gets
 * every step; `end` is called once, with `cancelled` true when the system took the pointer away.
 */
export function dragFrom(el: HTMLElement, e: PointerEvent, move: (m: PointerEvent) => void, end?: (cancelled: boolean) => void) {
  el.setPointerCapture(e.pointerId);
  const ends = ['pointerup', 'pointercancel', 'lostpointercapture'] as const;
  const up = (ev: PointerEvent) => {
    el.removeEventListener('pointermove', move);
    for (const x of ends) el.removeEventListener(x, up);
    if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
    end?.(ev.type === 'pointercancel');
  };
  el.addEventListener('pointermove', move);
  for (const x of ends) el.addEventListener(x, up);
}

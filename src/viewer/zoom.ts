import { create } from '../shared/dom.ts';

const MIN_SCALE = 0.1;
const MAX_SCALE = 20;
const WHEEL_SPEED = 0.002;
const MARGIN_X = 60;
const MARGIN_Y = 80;
const HINT = 'Scroll to zoom · drag to move · double-click to fit · Esc to close';

/** Opens a diagram full screen, where it can be zoomed and dragged. */
export function openZoom(original: SVGSVGElement): void {
  const svg = original.cloneNode(true) as SVGSVGElement;
  const overlay = create('div', 'mf-zoom', svg, create('div', 'mf-zoom-hint', HINT));
  document.body.append(overlay);

  const width = Number(svg.getAttribute('width'));
  const height = Number(svg.getAttribute('height'));
  let scale = 1;
  let x = 0;
  let y = 0;

  function apply(): void {
    svg.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
  }

  function fit(): void {
    scale = Math.min((innerWidth - MARGIN_X) / width, (innerHeight - MARGIN_Y) / height);
    x = (innerWidth - width * scale) / 2;
    y = (innerHeight - height * scale) / 2;
    apply();
  }

  // Zooms around the pointer: the point under it stays where it is.
  function onWheel(event: WheelEvent): void {
    event.preventDefault();
    const next = Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale * Math.exp(-event.deltaY * WHEEL_SPEED)));
    x = event.clientX - ((event.clientX - x) * next) / scale;
    y = event.clientY - ((event.clientY - y) * next) / scale;
    scale = next;
    apply();
  }

  function onPointerDown(down: PointerEvent): void {
    overlay.setPointerCapture(down.pointerId);
    const offsetX = x - down.clientX;
    const offsetY = y - down.clientY;
    const drag = new AbortController();
    overlay.addEventListener(
      'pointermove',
      (move) => {
        x = offsetX + move.clientX;
        y = offsetY + move.clientY;
        apply();
      },
      { signal: drag.signal },
    );
    overlay.addEventListener('pointerup', () => drag.abort(), { once: true });
    overlay.addEventListener('pointercancel', () => drag.abort(), { once: true });
  }

  const open = new AbortController();
  function close(): void {
    overlay.remove();
    open.abort();
  }

  overlay.addEventListener('wheel', onWheel, { passive: false });
  overlay.addEventListener('pointerdown', onPointerDown);
  overlay.addEventListener('dblclick', fit);
  document.addEventListener('keydown', (event) => event.key === 'Escape' && close(), { signal: open.signal });
  // The clone keeps the old theme's colours; the page redraws its diagrams, so the overlay closes.
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', close, { signal: open.signal });
  fit();
}

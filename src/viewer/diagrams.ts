import mermaid from 'mermaid';
import { create } from '../shared/dom.ts';
import { openZoom } from './zoom.ts';

/** Drawn diagrams by source, so a reload redraws only the diagrams that changed. */
const drawn = new Map<string, string>();
let nextId = 0;

export function setUpDiagrams(theme: 'default' | 'dark'): void {
  mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme });
}

async function draw(source: string): Promise<string> {
  const cached = drawn.get(source);
  if (cached) return cached;
  nextId += 1;
  const id = `mf-diagram-${nextId}`;
  try {
    const { svg } = await mermaid.render(id, source);
    drawn.set(source, svg);
    return svg;
  } finally {
    // After a failed render mermaid leaves its working nodes in the page.
    document.getElementById(id)?.remove();
    document.getElementById(`d${id}`)?.remove();
  }
}

/**
 * Mermaid sizes a diagram to its container. Giving it its drawn size instead lets
 * the stylesheet grow it past the text column and shrink it only when it must.
 */
function useNaturalSize(svg: SVGSVGElement): void {
  const box = svg.viewBox.baseVal;
  if (!box.width) return;
  svg.style.maxWidth = '';
  svg.setAttribute('width', String(box.width));
  svg.setAttribute('height', String(box.height));
}

async function diagramBlock(source: string): Promise<HTMLElement> {
  const block = create('div', 'mf-diagram');
  block.innerHTML = await draw(source);
  block.title = 'Click to zoom';
  const svg = block.querySelector('svg');
  if (svg) {
    useNaturalSize(svg);
    block.addEventListener('click', () => openZoom(svg));
  }
  return block;
}

/** Replaces each mermaid code block with its diagram. A block that fails keeps its source, under the error. */
export async function renderDiagrams(root: ParentNode): Promise<void> {
  const sources = new Set<string>();
  for (const code of root.querySelectorAll('pre > code.language-mermaid')) {
    const pre = code.parentElement;
    if (!pre) continue;
    const source = code.textContent ?? '';
    sources.add(source);
    try {
      pre.replaceWith(await diagramBlock(source));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      pre.before(create('div', 'mf-diagram-error', `Diagram error: ${message}`));
    }
  }
  // Drawings of diagrams the doc no longer has are dropped.
  for (const source of drawn.keys()) {
    if (!sources.has(source)) drawn.delete(source);
  }
}

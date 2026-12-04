import { create } from '../shared/dom.ts';
import { headingForHash } from './headings.ts';

const OUTLINE_HEADINGS = 'h1, h2, h3';
/** A heading counts as reached once it is this close to the top of the window. */
const REACHED_PX = 100;

/** Highlights the link of the last heading scrolled past. */
export function markCurrentHeading(outline: HTMLElement): void {
  const links = [...outline.querySelectorAll('a')];
  const current = links.findLast((link) => {
    const heading = headingForHash(link.hash);
    return heading !== null && heading.getBoundingClientRect().top < REACHED_PX;
  });
  for (const link of links) link.classList.toggle('mf-current', link === current);
}

export function fillOutline(outline: HTMLElement, article: HTMLElement): void {
  const links = [...article.querySelectorAll(OUTLINE_HEADINGS)].map((heading) => {
    const link = create('a', `mf-level-${heading.tagName.slice(1)}`, heading.textContent ?? '');
    link.href = `#${heading.id}`;
    return link;
  });
  outline.replaceChildren(...links);
  markCurrentHeading(outline);
}

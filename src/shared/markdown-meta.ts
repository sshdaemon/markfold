const FENCE = /^\s*(```|~~~)/;
const HEADING = /^#{1,6}\s+(.+?)\s*#*\s*$/;

export interface MarkdownMeta {
  title: string;
  headings: string;
}

/** The headings of a markdown text, skipping `#` lines inside code fences. The first one is the title. */
export function describeMarkdown(text: string): MarkdownMeta {
  const headings: string[] = [];
  let inFence = false;
  for (const line of text.split('\n')) {
    if (FENCE.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const heading = HEADING.exec(line)?.[1];
    if (heading) headings.push(heading);
  }
  return { title: headings[0] ?? '', headings: headings.join('\n') };
}

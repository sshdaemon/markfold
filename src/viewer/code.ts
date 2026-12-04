import hljs from 'highlight.js/lib/common';

/** Highlights code blocks in a language highlight.js knows. Mermaid is not one, so diagrams are left alone. */
export function highlightCode(root: ParentNode): void {
  for (const code of root.querySelectorAll<HTMLElement>('pre > code[class*="language-"]')) {
    const language = /language-([\w+-]+)/.exec(code.className)?.[1] ?? '';
    if (hljs.getLanguage(language)) hljs.highlightElement(code);
  }
}

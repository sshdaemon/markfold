import { escapeHtml, type Rendered } from './render.ts';

export interface PageOptions {
  /** Mermaid and highlight.js versions to load, pinned so a page draws the same way later. */
  mermaidVersion: string;
  highlightVersion: string;
  /** Short kind shown above the title, such as "Design". */
  kind?: string;
  /** Date the page was made, shown under the title. */
  date: string;
}

const MIN_SECTION_LINKS = 3;

const STYLE = `/*
VOICE: calm technical document, conclusion first, nothing decorative
IDEA: a printed engineering spec on good paper
PICTURE: the doc's own diagrams, drawn large inside the column
COLOUR and TYPE: white and aluminium, black ink, one orange pointer; Geist and Geist Mono
LAYOUT: aluminium title band, one row of section links, a 760px reading column
*/
:root{color-scheme:light dark;--bg:light-dark(#fff,#141517);--band:light-dark(#e9eaec,#1d1f22);--ink:light-dark(#17181a,#e8e9eb);--muted:light-dark(#5b5f66,#a3a7ae);--rule:light-dark(#dcdde0,#2e3135);--code:light-dark(#f4f5f6,#1b1d20);--accent:#ff4f00;--k:light-dark(#b42318,#ff8a7a);--s:light-dark(#0b6b3a,#7ee2a8);--c:light-dark(#6e7781,#8b949e);--n:light-dark(#0550ae,#79c0ff);--t:light-dark(#6639ba,#d2a8ff)}
:root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}
*{box-sizing:border-box;min-width:0}
body{margin:0;background:var(--bg);color:var(--ink);font:16.5px/1.6 Geist,system-ui,sans-serif;overflow-x:clip}
html{scroll-padding-top:24px}
.band{background:var(--band);padding:clamp(28px,5vw,56px) max(5vw,16px) clamp(22px,3vw,32px)}
.band>div,.toc,main{max-width:760px;margin:0 auto}
.kind{font-size:13px;color:var(--muted);margin:0 0 10px;display:flex;gap:8px;align-items:center}
.kind::before{content:"";width:9px;height:9px;border-radius:50%;background:var(--accent)}
h1{font-size:clamp(30px,4.6vw,46px);line-height:1.05;font-weight:600;letter-spacing:-.02em;margin:0;text-wrap:balance}
.meta{color:var(--muted);font-size:14px;margin:14px 0 0}
.toc{display:flex;flex-wrap:wrap;gap:6px 18px;padding:14px max(5vw,16px,calc((100% - 760px) / 2));border-bottom:1px solid var(--rule);font-size:14px;max-width:none}
.toc a{color:var(--muted);text-decoration:none;padding:4px 0}.toc a:hover,.toc a:focus-visible{color:var(--ink);text-decoration:underline;text-decoration-color:var(--accent)}
main{padding:12px max(5vw,16px) 72px;max-width:calc(760px + 10vw)}
main>*{max-width:760px;margin-left:auto;margin-right:auto}
h2,h3,h4,h5,h6{line-height:1.2;font-weight:600;margin:1.9em auto .55em}
h2{font-size:26px;letter-spacing:-.01em;padding-top:.4em;border-top:1px solid var(--rule)}
h3{font-size:20px}h4,h5,h6{font-size:16.5px}
p,ul,ol,blockquote,details{margin-top:0;margin-bottom:1em}
li+li{margin-top:.25em}li>p{margin:0}
a{color:inherit;text-decoration-color:var(--accent);text-underline-offset:2px}
blockquote{border-left:3px solid var(--accent);padding:2px 0 2px 16px;color:var(--muted)}
hr{border:0;border-top:1px solid var(--rule);margin:2em auto}
code{font:.88em/1.5 "Geist Mono",ui-monospace,monospace;background:var(--code);padding:.1em .35em;border-radius:4px;overflow-wrap:anywhere}
pre{background:var(--code);border-radius:8px;padding:14px 16px;overflow-x:auto;margin:0 auto 1.2em}
pre code{background:none;padding:0;font-size:13.5px;overflow-wrap:normal}
pre.mermaid{background:none;padding:8px 0;text-align:center}
.drawing pre.mermaid:not([data-processed]){font-size:0;color:transparent}
pre.mermaid svg{max-width:100%;height:auto}
.scroll{overflow-x:auto;margin:0 auto 1.2em}
table{border-collapse:collapse;width:100%;font-size:14.5px}
th,td{text-align:left;vertical-align:top;padding:8px 12px 8px 0;border-bottom:1px solid var(--rule)}
th{font-weight:600;border-bottom:2px solid var(--ink)}
img{max-width:100%;height:auto}
summary{cursor:pointer;font-weight:500}
.hljs-keyword,.hljs-selector-tag,.hljs-meta{color:var(--k)}.hljs-string,.hljs-regexp,.hljs-addition{color:var(--s)}
.hljs-comment,.hljs-quote{color:var(--c);font-style:italic}.hljs-number,.hljs-literal,.hljs-attr,.hljs-variable{color:var(--n)}
.hljs-title,.hljs-type,.hljs-built_in,.hljs-class{color:var(--t)}.hljs-deletion{color:var(--k)}
@media(max-width:600px){body{font-size:16px}h2{font-size:22px}table{font-size:13px}}`;

/** Draws the diagrams in the viewer's theme, again when it changes, and colours code blocks. */
const SCRIPT = `{
const root=document.documentElement;
const dark=()=>root.dataset.theme?root.dataset.theme==='dark':matchMedia('(prefers-color-scheme: dark)').matches;
if(window.hljs)hljs.highlightAll();
const blocks=[...document.querySelectorAll('pre.mermaid')];
for(const b of blocks)b.dataset.src=b.textContent;
let drawnDark=null;
const draw=()=>{
  if(!window.mermaid||!blocks.length||drawnDark===dark())return;
  drawnDark=dark();
  root.classList.add('drawing');
  for(const b of blocks){b.removeAttribute('data-processed');b.textContent=b.dataset.src}
  mermaid.initialize({startOnLoad:false,securityLevel:'strict',theme:drawnDark?'dark':'default',fontFamily:'Geist, system-ui, sans-serif'});
  mermaid.run({nodes:blocks,suppressErrors:true});
};
draw();
const themeWatch=new MutationObserver(draw);themeWatch.observe(root,{attributes:true,attributeFilter:['data-theme']});
matchMedia('(prefers-color-scheme: dark)').addEventListener('change',draw);
}`;

function searchText(rendered: Rendered, options: PageOptions): string {
  const kind = options.kind ? `${options.kind.toLowerCase()} document` : 'document';
  const part = rendered.excerpt.length ? 'An excerpt of a technical' : 'A technical';
  return `${part} ${kind} titled "${rendered.title}", rendered from markdown. It reads top to bottom as headed sections of prose, tables, code and diagrams on a plain white or dark page. A spec, design doc or technical write-up.`.slice(0, 590);
}

export function buildPage(rendered: Rendered, options: PageOptions): string {
  const title = escapeHtml(rendered.title);
  const sectionLinks =
    rendered.sections.length >= MIN_SECTION_LINKS
      ? `<nav class="toc scroll" aria-label="Sections">${rendered.sections
          .map((section) => `<a href="#${escapeHtml(section.id)}">${escapeHtml(section.text)}</a>`)
          .join('')}</nav>`
      : '';
  const kind = options.kind ? `<p class="kind">${escapeHtml(options.kind)}</p>` : '';
  const excerpt = rendered.excerpt.length ? ` · Excerpt: ${rendered.excerpt.map(escapeHtml).join(', ')}` : '';
  const highlight = `https://cdnjs.cloudflare.com/ajax/libs/highlight.js/${options.highlightVersion}/highlight.min.js`;
  const mermaid = `https://cdn.jsdelivr.net/npm/mermaid@${options.mermaidVersion}/dist/mermaid.min.js`;
  const libraries = [
    /<pre><code/.test(rendered.body) ? `<script src="${highlight}"></script>` : '',
    rendered.diagrams > 0 ? `<script src="${mermaid}"></script>` : '',
  ].join('');
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="claude:search" content="${escapeHtml(searchText(rendered, options))}">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600&family=Geist+Mono:wght@400;500&display=swap">
<style>
${STYLE}
</style>
</head>
<body>
<header class="band"><div>${kind}<h1>${title}</h1><p class="meta">${escapeHtml(options.date)}${excerpt}</p></div></header>
${sectionLinks}
<main>
${rendered.body}</main>
${libraries}
<script>${SCRIPT}</script>
</body>
</html>
`;
}

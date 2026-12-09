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


const STYLE = `/*
The same look as the Markfold viewer: GitHub's colours and type, 17px text in a 920px column,
and a sticky Contents panel on the left that marks the section being read.
*/
:root{color-scheme:light dark;--bg:light-dark(#fff,#0d1117);--panel:light-dark(#f6f8fa,#010409);--ink:light-dark(#1f2328,#f0f6fc);--muted:light-dark(#59636e,#9198a1);--rule:light-dark(#d1d9e0,#3d444d);--code:light-dark(#f6f8fa,#151b23);--chip:light-dark(#818b981f,#656c7633);--hover:light-dark(rgb(208 215 222/.45),rgb(101 108 118/.2));--current:light-dark(#0969da,#4493f8);--current-bg:light-dark(rgb(9 105 218/.09),rgb(68 147 248/.12));--k:light-dark(#cf222e,#ff7b72);--s:light-dark(#0a3069,#a5d6ff);--c:light-dark(#59636e,#9198a1);--n:light-dark(#0550ae,#79c0ff);--t:light-dark(#8250df,#d2a8ff);--sans:-apple-system,BlinkMacSystemFont,"Segoe UI","Noto Sans",Helvetica,Arial,sans-serif;--mono:ui-monospace,SFMono-Regular,"SF Mono",Menlo,Consolas,monospace}
:root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}
*{box-sizing:border-box;min-width:0}
html{scroll-padding-top:24px}
body{margin:0;display:flex;background:var(--bg);color:var(--ink);font:17px/1.7 var(--sans);overflow-x:clip}
.toc{position:sticky;top:0;flex:none;width:300px;height:100vh;padding:32px 14px;overflow-y:auto;border-right:1px solid var(--rule);background:var(--panel);font-size:14.5px;line-height:1.4;scrollbar-width:thin}
.toc::before{content:"Contents";display:block;margin:0 10px 10px;color:var(--muted);font-size:12px;font-weight:600;letter-spacing:.06em;text-transform:uppercase}
.toc a{position:relative;display:block;margin:1px 0;padding:5px 10px 5px 18px;border-radius:6px;color:var(--muted);text-decoration:none;overflow-wrap:anywhere;transition:background-color .12s,color .12s}
.toc a.top{margin-bottom:6px;padding-left:10px;color:var(--ink);font-size:15.5px;font-weight:600}
.toc a.level-3{padding-left:34px;font-size:13.5px}
.toc a:hover{background:var(--hover);color:var(--ink)}
.toc a.current{background:var(--current-bg);color:var(--current);font-weight:600}
.toc a.current::before{content:"";position:absolute;top:6px;bottom:6px;left:0;width:3px;border-radius:2px;background:var(--current)}
main{flex:1;padding:56px 56px 160px}
main>*{max-width:920px;margin-left:auto;margin-right:auto}
.kind{margin:0 0 6px;color:var(--muted);font-size:12px;font-weight:600;letter-spacing:.06em;text-transform:uppercase}
h1{margin:0;padding-bottom:.3em;border-bottom:1px solid var(--rule);font-size:2.1em;line-height:1.3;font-weight:600;text-wrap:balance}
.meta{margin:10px auto 24px;color:var(--muted);font-size:14px}
h2,h3,h4,h5,h6{margin-top:24px;margin-bottom:16px;font-weight:600;line-height:1.3}
h2{padding-bottom:.3em;border-bottom:1px solid var(--rule);font-size:1.5em}
h3{font-size:1.25em}h4{font-size:1em}h5{font-size:.875em}h6{font-size:.85em;color:var(--muted)}
p,ul,ol,blockquote,details{margin-top:0;margin-bottom:16px}
ul,ol{padding-left:2em}li+li{margin-top:.25em}li>p{margin:0}
a{color:var(--current);text-decoration:none}main a:hover{text-decoration:underline}
blockquote{margin-left:auto;padding:0 1em;border-left:.25em solid var(--rule);color:var(--muted)}
hr{height:.25em;margin:24px auto;border:0;background:var(--rule)}
code{padding:.2em .4em;border-radius:6px;background:var(--chip);font:.85em/1.5 var(--mono);overflow-wrap:anywhere}
pre{margin:0 auto 16px;padding:16px;overflow-x:auto;border-radius:8px;background:var(--code);font-size:14px;line-height:1.55}
pre code{padding:0;background:none;font-size:inherit;overflow-wrap:normal}
pre.mermaid{padding:8px 0;background:none;text-align:center}
.drawing pre.mermaid:not([data-processed]){font-size:0;color:transparent}
pre.mermaid svg{max-width:100%;height:auto}
.scroll{overflow-x:auto;margin:0 auto 16px}
table{border-collapse:collapse;font-size:15.5px}
th,td{padding:6px 13px;border:1px solid var(--rule);text-align:left;vertical-align:top}
th{font-weight:600}tr:nth-child(2n){background:var(--panel)}
img{max-width:100%;height:auto}
summary{cursor:pointer;font-weight:500}
.hljs-keyword,.hljs-selector-tag,.hljs-meta{color:var(--k)}.hljs-string,.hljs-regexp,.hljs-addition{color:var(--s)}
.hljs-comment,.hljs-quote{color:var(--c)}.hljs-number,.hljs-literal,.hljs-attr,.hljs-variable{color:var(--n)}
.hljs-title,.hljs-type,.hljs-built_in,.hljs-class{color:var(--t)}.hljs-deletion{color:var(--k)}
@media(max-width:900px){body{display:block}.toc{position:static;width:auto;height:auto;padding:20px 14px;border-right:0;border-bottom:1px solid var(--rule)}main{padding:32px 20px 96px}}
@media(max-width:600px){body{font-size:16px}table{font-size:14px}}
@media print{.toc{display:none}}`;

/** Draws the diagrams in the viewer's theme, again when it changes, colours code blocks and marks the section being read. */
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
  mermaid.initialize({startOnLoad:false,securityLevel:'strict',theme:drawnDark?'dark':'default'});
  mermaid.run({nodes:blocks,suppressErrors:true});
};
draw();
const themeWatch=new MutationObserver(draw);themeWatch.observe(root,{attributes:true,attributeFilter:['data-theme']});
matchMedia('(prefers-color-scheme: dark)').addEventListener('change',draw);
const links=[...document.querySelectorAll('.toc a')];
// The title's entry is the bare "#", the top of the page.
const target=(link)=>{if(!link.hash)return document.querySelector('main>header');try{return document.getElementById(decodeURIComponent(link.hash.slice(1)))}catch{return null}};
const mark=()=>{
  const current=links.findLast((link)=>{const heading=target(link);return heading!==null&&heading.getBoundingClientRect().top<100});
  for(const link of links)link.classList.toggle('current',link===current);
};
if(links.length){addEventListener('scroll',mark,{passive:true});mark()}
}`;

function searchText(rendered: Rendered, options: PageOptions): string {
  const kind = options.kind ? `${options.kind.toLowerCase()} document` : 'document';
  const part = rendered.excerpt.length ? 'An excerpt of a technical' : 'A technical';
  return `${part} ${kind} titled "${rendered.title}", rendered from markdown. It reads top to bottom as headed sections of prose, tables, code and diagrams on a plain white or dark page. A spec, design doc or technical write-up.`.slice(0, 590);
}

export function buildPage(rendered: Rendered, options: PageOptions): string {
  const title = escapeHtml(rendered.title);
  const sectionLinks =
    rendered.sections.length > 0
      ? `<nav class="toc" aria-label="Contents"><a class="top" href="#">${title}</a>${rendered.sections
          .map((section) => `<a class="level-${section.level}" href="#${escapeHtml(section.id)}">${escapeHtml(section.text)}</a>`)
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
<style>
${STYLE}
</style>
</head>
<body>
${sectionLinks}
<main>
<header>${kind}<h1>${title}</h1><p class="meta">${escapeHtml(options.date)}${excerpt}</p></header>
${rendered.body}</main>
${libraries}
<script>${SCRIPT}</script>
</body>
</html>
`;
}

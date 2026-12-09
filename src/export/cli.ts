#!/usr/bin/env node
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { buildPage } from './page.ts';
import { formatHeadings, listHeadings, renderMarkdown } from './render.ts';

const USAGE = `Usage: markfold-export <doc.md> [options]

Writes the doc as an HTML page: its own styles, diagrams drawn in the browser,
links to other local files turned into plain text. Local images are copied into
an images folder next to the page.

  -s, --section <heading>  Keep only this heading and what is under it. Repeat for more.
                           Matches the heading's text, its anchor, or a unique part of its text.
                           "#anchor" matches the anchor only, for a text several headings share.
  -o, --out <file.html>    Where to write the page, with its images beside it in images/.
                           Without it the page goes to stdout and images are left out.
  -k, --kind <text>        Label above the title. Defaults to the "kind" in name.kind.md.
      --headings           List the doc's headings and stop.
  -h, --help               Show this text.`;

function packageVersion(name: string): string {
  const path = new URL(`../../node_modules/${name}/package.json`, import.meta.url);
  return (JSON.parse(readFileSync(path, 'utf8')) as { version: string }).version;
}

/** "design" from "notes-v2.design.md"; acronyms such as prd come out in capitals. */
function kindFromName(file: string): string | undefined {
  const kind = /\.([a-z-]+)\.md$/i.exec(basename(file))?.[1];
  if (!kind) return undefined;
  return kind.length <= 3 ? kind.toUpperCase() : kind[0]?.toUpperCase() + kind.slice(1);
}

function main(): void {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      section: { type: 'string', short: 's', multiple: true },
      out: { type: 'string', short: 'o' },
      kind: { type: 'string', short: 'k' },
      headings: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  const file = positionals[0];
  if (values.help || !file || positionals.length > 1) {
    console.error(USAGE);
    process.exit(values.help ? 0 : 2);
  }
  const path = resolve(file);
  const text = readFileSync(path, 'utf8');

  if (values.headings) {
    console.log(formatHeadings(listHeadings(text)));
    return;
  }

  const sections = values.section ?? [];
  const rendered = renderMarkdown(text, {
    sections,
    baseDir: dirname(path),
    fallbackTitle: basename(path).replace(/(\.[a-z-]+)?\.md$/i, ''),
    keepImages: Boolean(values.out),
  });
  const kind = values.kind ?? kindFromName(path);
  const page = buildPage(rendered, {
    mermaidVersion: packageVersion('mermaid'),
    highlightVersion: packageVersion('highlight.js'),
    ...(kind ? { kind } : {}),
    date: new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }),
  });

  if (values.out) {
    const folder = dirname(resolve(values.out));
    mkdirSync(rendered.images.length > 0 ? join(folder, 'images') : folder, { recursive: true });
    writeFileSync(values.out, page);
    for (const image of rendered.images) copyFileSync(image.path, join(folder, image.as));
  } else {
    process.stdout.write(page);
  }

  const report = [
    `${values.out ?? 'stdout'}: ${(Buffer.byteLength(page) / 1024).toFixed(1)} KB, title "${rendered.title}"`,
    rendered.excerpt.length ? `sections: ${rendered.excerpt.join(' | ')}` : 'whole doc',
    rendered.excerpt.length ? `anchors: ${rendered.excerptAnchors.join('|')}` : '',
    `${rendered.diagrams} diagram(s), ${rendered.sections.length} heading(s) in the contents`,
    ...rendered.images.map((image) => `image ${image.as} (${(image.bytes / 1024).toFixed(0)} KB) from ${image.path}`),
    rendered.droppedLinks.length ? `links made plain text: ${rendered.droppedLinks.join(', ')}` : '',
    rendered.droppedImages.length ? `images left out: ${rendered.droppedImages.join(', ')}` : '',
  ];
  console.error(report.filter(Boolean).join('\n'));
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}

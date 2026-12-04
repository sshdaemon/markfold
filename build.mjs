import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { context } from 'esbuild';

const OUT = 'dist';
const STATIC_FILES = [
  ['src/popup/popup.html', 'popup.html'],
  ['src/options/options.html', 'options.html'],
  ['static/icons', 'icons'],
];

async function copyStatic() {
  const { version } = JSON.parse(await readFile('package.json', 'utf8'));
  const manifest = JSON.parse(await readFile('src/manifest.json', 'utf8'));
  await writeFile(`${OUT}/manifest.json`, `${JSON.stringify({ ...manifest, version }, null, 2)}\n`);
  for (const [from, to] of STATIC_FILES) await cp(from, `${OUT}/${to}`, { recursive: true });
}

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT);
await copyStatic();

const bundler = await context({
  entryPoints: [
    { in: 'src/background.ts', out: 'background' },
    { in: 'src/popup/popup.ts', out: 'popup' },
    { in: 'src/popup/popup.css', out: 'popup' },
    { in: 'src/options/options.ts', out: 'options' },
    { in: 'src/options/options.css', out: 'options' },
    { in: 'src/viewer/viewer.ts', out: 'viewer' },
    { in: 'src/viewer/viewer.css', out: 'viewer' },
  ],
  outdir: OUT,
  bundle: true,
  // Content scripts cannot be ES modules, so every entry is one self-contained script.
  format: 'iife',
  target: 'chrome120',
  minify: true,
  legalComments: 'linked',
  logLevel: 'info',
});

if (process.argv.includes('--watch')) {
  await bundler.watch();
} else {
  await bundler.rebuild();
  await bundler.dispose();
}

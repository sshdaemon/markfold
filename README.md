# Markfold

A Chrome extension for folders of markdown docs on your own disk. It does two things:

- **Search.** A toolbar button opens a search box over every `.md` file in the folders you choose: file names, folder names, headings and full text.
- **Read.** Any local `.md` file opened in Chrome is shown rendered, with mermaid diagrams, an outline, code highlighting and GitHub styling.

The extension has no network permission and reads only `file://` addresses. A doc that embeds a remote image still loads it, like any page would.

## Install

```bash
npm install
```

```bash
npm run build
```

Then in Chrome:

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and choose the `dist` folder.
3. Open the extension's **Details** and turn on **Allow access to file URLs**. Without it Chrome gives the extension no access to local files.
4. Click the toolbar button, open **Settings** and add the folders to search (see below).

If another markdown extension is installed, turn it off. Two extensions cannot both render the same page.

After changing the code, run `npm run build` again and press the reload arrow on the extension's card.

## Folders

The settings page lists the folders that are searched. To add one, either:

- click **Browse…**, click down through the folders and press **Use this folder**, or
- type or paste a path, for example `/Users/you/docs`, and press **Add**.

The folder chooser is Markfold's own, not the system dialog: Chrome's system dialog does not tell an extension where the chosen folder is, and Markfold needs the path to open docs. It starts beside the first folder in the list, or at `/Users` (`/home` on Linux) when the list is empty.

A folder is added only once it has been read, so a mistyped path is refused. A folder that is already in the list, inside one that is, or around one that is, is refused too, since its docs would show up twice. **Remove** takes a folder and its index out. **Rebuild index** reads every folder again from scratch.

Paths are macOS or Linux ones. Windows paths are not supported.

## Search

Open the popup with the toolbar button or `Alt+Shift+P` (`Option+Shift+P` on a Mac). The shortcut can be changed, or made to work outside Chrome, at `chrome://extensions/shortcuts`.

- With an empty box the popup lists the most recently changed docs.
- Every word typed has to match somewhere in a doc. Case does not matter.
- A match in the file name ranks highest, then the folder, the title, any heading, and last the text.
- With more than one folder searched, each result starts its folder line with the name of the folder it came from, and that name can be searched too.
- Docs under an `archive` folder at the top of a searched folder rank a little lower than the same match elsewhere.
- When a word matched only in the text, the line it is on is shown under the result.
- A file named `name.kind.md` shows `kind` as a badge, for example `design` or `plan`.
- Arrow keys move through the results and Enter opens one in a new tab.

Each time the popup opens it checks the folders and rereads only the files that changed.

## Reading

Open a doc from the popup, drag a `.md` file into Chrome, or follow a link from one doc to another. The address bar keeps the real `file://` path, so relative links, images and the Back button work as usual.

- **Diagrams.** Mermaid code blocks are drawn at their own size and may be wider than the text. Click one to open it full screen, then scroll to zoom, drag to move, double-click to fit and press Esc to close.
- **Outline.** Headings down to the third level are listed on the left and the current one is highlighted. The `☰` button hides the list.
- **Reload.** The page follows the file: a saved change shows within about two seconds.
- **Theme.** Light or dark, following the system setting.
- **Embedded HTML.** Tags such as `<details>` and `<br>` work. Anything that could run code is removed, along with style blocks and forms.

## Export to HTML

`markfold-export` turns a doc, or some of its sections, into an HTML page that can be sent or hosted anywhere, with its images in a folder beside it. It runs from the checkout and needs Node 24 or newer. `npm link` in the checkout puts it on your path.

```bash
markfold-export notes.design.md -o out/index.html
```

```bash
markfold-export notes.design.md -s "Data model" -s "Rollout" -o out/index.html
```

```bash
markfold-export notes.design.md --headings
```

- **Sections.** Each `-s` keeps one heading and everything under it, down to the next heading of the same or a higher level. A heading can be named by its text, its anchor, or a part of its text that only it has. A text that more than one heading has is named by its anchor with a `#` in front, such as `-s "#notes-1"`, which `--headings` shows next to it. A name that matches nothing, or more than one heading, fails and lists the doc's headings.
- **Title.** The doc's first top-level heading becomes the page title. A file named `name.kind.md` gets `kind` as a label above it, which `-k` changes.
- **Look.** The page looks like the viewer, in light or dark. A page with second- or third-level headings gets a Contents panel on the left that lists them and marks the section being read. On a narrow screen the panel sits above the text.
- **Anchors.** Headings keep the anchors they have in the doc, in an excerpt too, so a link to `#rollout` means the same section on the page as in the doc.
- **Diagrams and code.** Mermaid blocks are drawn in the browser, in the page's light or dark theme. Code blocks are coloured. Both load their library from a CDN, pinned to the versions installed here, and only when the doc has a diagram or a code block. If the library does not load, a diagram shows its source.
- **Links.** Web links stay. Links to local files mean nothing off this disk, and so do links to a heading the page leaves out: their text stays and the link goes.
- **Images.** Local images in PNG, JPEG, GIF, WebP or SVG up to 5 MB are copied to `images/` next to the page, which loads them from there. Other images, and every image when the page goes to stdout, are replaced by their alt text.
- **Embedded HTML.** Only a short list of tags without attributes is kept, such as `<br>`, `<details>` and `<sup>`. Comments are dropped. Any other tag shows as text.
- **Front matter** at the top of the file is left out.

The page's size, the headings kept and their anchors, the images copied, and what was turned into text or left out are listed on stderr.

## Development

| Command | What it does |
|---|---|
| `npm run build` | Bundles everything into `dist` |
| `npm run watch` | Rebuilds the scripts and styles when a source file changes |
| `npm run export -- <doc.md> …` | Same as `markfold-export`, without linking it |
| `npm run typecheck` | Type-checks `src` and `test` |
| `npm test` | Unit tests for the search, the folder listing and the other pure functions |
| `npm run e2e` | Builds, loads the extension into Chromium and drives the popup, the settings page and the viewer |
| `npm run check` | Typecheck, unit tests and build |

The unit tests run the TypeScript sources directly and need Node 24 or newer. `npm run e2e` needs a Chromium: either install the one `playwright-core` expects with `npx playwright-core install chromium`, or point `CHROMIUM_PATH` at a Chromium or Chrome for Testing binary. Branded Chrome cannot load an extension from the command line.

```
src/
  manifest.json
  background.ts      service worker: reads a page's own file for the viewer
  popup/             the search popup
  options/           the settings page
  viewer/            the content script that renders markdown pages
  export/            the markfold-export command
  shared/            folder listing, index, search, settings
static/icons/
test/                unit tests
e2e/                 browser test and its fixture docs
docs/                how it works
```

How the pieces work together, and why they are built this way, is in [docs/how-it-works.md](docs/how-it-works.md).

## Limits

- Files are found up to eight folders deep. Hidden entries and `node_modules` are skipped.
- A file is reread when its size or modified time changes, as the folder listing reports them.
- A folder or file the browser cannot read is skipped. The popup's status line counts the ones Chrome reports as unreadable. Chrome shows some folders without read permission as empty instead, and those are not counted. If a searched folder itself cannot be read, the status line names it and the docs last read from it stay searchable.
- The whole text of every doc is held in memory while the popup is open. A few thousand docs is fine. A much larger folder would need a real index.

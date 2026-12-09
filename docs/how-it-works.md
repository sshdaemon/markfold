# How Markfold works

This document describes the parts of the extension, how they read files from disk, and the decisions behind them. For installing and using it, see the [README](../README.md).

## Parts

```mermaid
%%{init: {"flowchart": {"wrappingWidth": 220, "nodeSpacing": 30, "rankSpacing": 30, "subGraphTitleMargin": {"top": 4, "bottom": 8}}}}%%
flowchart TB
    classDef page fill:#1168bd,stroke:#0b4884,color:#ffffff
    classDef store fill:#2e8b57,stroke:#1d5c39,color:#ffffff
    classDef ext fill:#999999,stroke:#6b6b6b,color:#ffffff

    subgraph Extension["Markfold"]
        popup["Popup<br/>[extension page]"]:::page
        options["Settings<br/>[extension page]"]:::page
        worker["Background<br/>[service worker]"]:::page
        viewer["Viewer<br/>[content script]"]:::page
        index[("Doc index<br/>[IndexedDB]")]:::store
        settings[("Settings<br/>[chrome.storage]")]:::store
    end
    disk["Docs folder<br/>[file://]"]:::ext

    popup -->|"reads, saves"| index
    popup -->|"lists, reads"| disk
    options -->|"saves folder"| settings
    popup -->|"reads folder"| settings
    viewer -->|"asks for file"| worker
    worker -->|"reads"| disk
```

| Part | Runs | Job |
|---|---|---|
| Popup | when the toolbar button or shortcut is pressed | refreshes the index, searches it, opens a doc in a tab |
| Settings | on its own page | keeps the list of folders, with a folder chooser, and rebuilds the indexes on request |
| Background | when a viewer sends a message | reads the file of the page that asked |
| Viewer | on every `file://` page ending in `.md` or `.markdown`, in lower, upper or title case | replaces Chrome's plain-text view with the rendered doc |
| Doc index | IndexedDB of the extension | per folder, every doc with its title, headings and full text |
| Settings store | `chrome.storage.local` | the folders, and whether the outline is hidden |

The popup and the viewer never talk to each other. The popup opens a plain `file://` address in a tab, and the viewer runs there because the address matches its pattern. A file dragged into Chrome is rendered the same way.

## Reading the disk

An extension has no file system API of its own. What it does have, once **Allow access to file URLs** is on and `file:///*` is among its host permissions, is `fetch` on `file://` addresses from its own pages and its service worker. Everything is built on that one call (`src/shared/read.ts`).

Files are read with `fetch(url)` and `response.text()`, which always decodes as UTF-8. Each read has a four-second timeout. For a folder without read permission Chrome behaves in one of two ways, and which one is not predictable: it leaves the request pending for ever, or it answers with an empty listing. The timeout covers the first case.

Folders are read the same way. For a `file://` address that is a folder, Chrome answers with its own directory page, and that page holds one script call per entry:

```html
<script>addRow("notes.md","notes.md",0,1204,"1.2 kB",1764859000,"12/4/26, 3:16:40 PM");</script>
```

The arguments are the name, the name encoded for a URL, a folder flag, the size, the size as text, the modified time and the modified time as text. `parseListing` in `src/shared/listing.ts` pulls these rows out with a regular expression and parses the arguments as a JSON array. `findMarkdownFiles` walks the tree one level at a time, reading all the folders of a level in parallel, and stops after eight levels. Hidden entries and `node_modules` are not entered. If the folder itself cannot be read the walk fails, and the popup says so. A folder below it whose read fails or times out is skipped and counted, and the popup shows the count in its status line. When Chrome answers with an empty listing instead, the folder simply looks empty. Either way the walk finishes and no docs come from that folder.

This format is not a documented interface. It has been stable for many years, but if Chrome changes it the listing comes back empty, the unit test for `parseListing` still passes and the browser test fails. That is the place to look.

Two alternatives were set aside:

- **The folder picker** (`showDirectoryPicker`). It is a documented API, but the grant has to be confirmed again after a browser restart, and a picked folder does not reveal its path, so the links to open docs could not be built from it.
- **A native messaging host.** It can do anything, but needs a program installed outside the browser.

## Choosing folders

The list of folders is an array of paths in `chrome.storage.local`. A single folder stored by an earlier version is read as a list of one.

Because the system folder dialog hides the path, the settings page has its own chooser (`src/options/browse.ts`), a `<dialog>` over the same listing reader the index uses. It reads the listing of the current folder, shows its subfolders as buttons, and reads again on each click. A folder that cannot be read leaves the chooser where it was, with a message. It opens beside the first folder in the list, or at `/Users` or `/home`, since an extension cannot ask where the home folder is.

A folder is stored only after its first index was built, so the list never holds a path that cannot be read. The settings page runs one change to the list at a time and disables its controls meanwhile, because each change reads the list, waits for a folder read and writes the list back. In the chooser only the answer to the latest click counts, and **Use this folder** is disabled until a listing is shown. `overlappingRoot` in `src/shared/settings.ts` refuses a folder equal to, inside or around one already listed.

## The index

Each folder has its own index, one object `{ root, files }` stored in IndexedDB under the key `index:` plus the folder's path (`src/shared/index-store.ts`). Each file entry holds the path below the folder, its `file://` address, size, modified time, title, headings and full text. IndexedDB is used rather than `chrome.storage` because the objects run to several megabytes. Adding, removing or rebuilding in settings deletes every stored index that no longer belongs to a listed folder, which also clears the single index an earlier version kept. A rebuild overwrites each folder's index only after reading it, so a folder that cannot be read at that moment keeps its last one.

Opening the popup does this, for all folders in parallel:

1. Load the stored index and show it at once.
2. List the folder again.
3. For each file found, reuse the stored entry when size and modified time are the same. Otherwise read the file, at most 16 at a time, and take its headings (`src/shared/markdown-meta.ts`). A file that cannot be read keeps its stored entry, or is left out if it has none.
4. If anything was read, added or removed, store the new index and show it, keeping the selection on the doc it was on.
5. If nothing changed, leave the list as it is, so a selection made with the arrow keys does not jump.

Steps 2 and 3 are `buildIndex`, which takes the reader as a parameter and touches no storage, so the unit tests run it against a fake disk.

Deleted files drop out because the new index is built from the listing, not from the old index. If a folder itself cannot be read, its stored index is still searched and the status line names the folder.

With more than one folder, each gets a short label: the last part of its path, with parent parts added until two folders of the same name differ (`folderLabels`). The label leads the folder line of each result and is part of what the search matches.

There is no background indexing and no file watching. The popup does the work when it opens, and step 1 keeps it instant.

## Search

`src/shared/search.ts` is plain functions over an array, with no browser APIs.

`prepare` runs once per popup. It splits each path into folder and file name and stores lower-case copies of the five parts that are searched. `search` runs on every keystroke:

1. Split the query on whitespace into lower-case words.
2. For each doc and each word, find the best part the word occurs in. The parts and their points are: file name 100, folder 60, title 50, headings 30, text 10.
3. A doc with a word that occurs nowhere is dropped.
4. The doc's score is the sum over the words, minus 15 if it is under an `archive` folder at the top of its searched folder.
5. Sort by score, then by modified time, newest first.

The points are spaced so that the best part of one word decides the order before the archive penalty does: an archived file-name match (85) still beats a live title match (50).

Matching is by substring, with `String.includes`. With a few megabytes of text this takes a few milliseconds per keystroke, so there is no inverted index and no debounce.

The snippet under a result is the line that holds the first word matched only in the text. Long lines are cut to 150 characters around the match.

## The viewer

The viewer is a content script (`src/viewer/`). Chrome shows a local markdown file as plain text inside one `<pre>`. The viewer's stylesheet, injected before the page is drawn, hides that `<pre>`, and the script then replaces the body. If anything fails, the class `mf-raw` is set on `<html>` and the plain text shows again.

```mermaid
sequenceDiagram
    participant V as Viewer
    participant B as Background
    participant D as Disk
    V->>B: read-own-file
    B->>D: fetch sender.url
    D-->>B: text
    B-->>V: text
    V->>V: render, draw diagrams
```

### Why the file is read through the background

The text is already in the page, but Chrome guesses the encoding of a local text file and sometimes guesses wrong, which turns dashes and quotes into garbage. The page also cannot fetch itself: a `file://` page has an opaque origin. So the viewer sends a `read-own-file` message, and the service worker fetches the address the message came from (`sender.url`) and decodes it as UTF-8. The message carries no address, so a page cannot ask for any file but itself.

### Rendering

`show` in `src/viewer/viewer.ts` runs these steps on every load and reload:

1. `markdown-it` turns the text into HTML, with raw HTML allowed and bare URLs linked.
2. `sanitize` parses the HTML and removes what could run code.
3. `addHeadingIds` gives each heading a GitHub-style anchor, numbering repeats.
4. `addTaskBoxes` turns `[ ]` and `[x]` list items into read-only checkboxes.
5. `highlightCode` runs highlight.js on code blocks whose language it knows.
6. `renderDiagrams` replaces each mermaid block with its drawing.
7. The finished fragment replaces the article in one step, and the outline is rebuilt.

Steps 2 to 6 work on a detached fragment, so the page changes once and keeps its scroll position on reload.

### Sanitizing

Raw HTML is allowed because the docs use `<details>`, `<br>` and comments. A `file://` page has no content security policy, so anything left in would run. `sanitize` (`src/viewer/sanitize.ts`) hands the HTML to DOMPurify, which keeps a list of known-safe elements and attributes and drops the rest: scripts, frames, event handlers, and `javascript:` addresses however they are disguised. An earlier hand-written filter that looked for a `javascript:` prefix missed addresses with a tab inside the scheme or a control character in front, which the browser still runs.

Three settings differ from DOMPurify's defaults:

- `style` and `form` elements are removed. A style block could restyle or hide the page, and a doc has no reason to post a form.
- The SVG animation elements are removed, because an animation can set a link's address to a script after the link was checked.
- `file:` addresses are allowed, so a doc can link to another local file by its full path.

There is one trap. A content script runs in its own JavaScript world, and when it removes an `onerror` attribute from a node, the handler Chrome already compiled for the page's world stays attached. An `<img src="x" onerror="...">` cleaned this way still ran its handler once it was in the page. So the cleaned result is taken from DOMPurify as a string and parsed again: the nodes that reach the page never had the attribute. The browser test `nothing in embedded HTML runs` covers this and the disguised addresses.

### Diagrams

Mermaid runs with `securityLevel: 'strict'` and the `default` or `dark` theme, following the system setting. When the system switches theme while a doc is open, the page's colours change through CSS, and the reload check sees the new theme and draws every diagram again: a drawing keeps the colours of the theme it was drawn in, so light-theme message text in a sequence diagram would vanish on the dark page.

- **Size.** Mermaid normally sets a diagram to 100% width with a maximum. `useNaturalSize` gives the SVG the width and height of its view box instead. The stylesheet centres the block on the text column, lets it grow past the column and scales it down only when it would leave the window.
- **Cache.** Drawings are kept in a map keyed by the theme and the diagram's source. On a reload only changed diagrams are drawn again, which also keeps the page from jumping while they render. After each render, drawings of diagrams the doc no longer has are dropped.
- **Errors.** A block that fails to parse stays as source, with mermaid's message above it. The working nodes mermaid leaves in the page after a failure are removed.
- **Zoom.** A click clones the SVG into a full-screen overlay. Zoom and position are one CSS transform. The wheel zooms around the pointer by keeping the point under it fixed. A theme change closes the overlay, since the clone keeps the old theme's colours.

### Reload

Every two seconds, if the tab is visible and no render is running, the viewer asks for its file again and renders when the text differs from what is shown. A failed read is ignored: the file may be half written.

## Build

`build.mjs` runs esbuild over seven entry points, four scripts and three stylesheets, and copies the manifest, the two HTML pages and the icons into `dist`. The version in the built manifest comes from `package.json`.

- Every script is bundled as an IIFE. Content scripts cannot be ES modules, and one format for all four keeps the build simple.
- `markdown-it`, `highlight.js` (its common-languages build), `dompurify` and `mermaid` are bundled from `node_modules` into `viewer.js`. Mermaid is nearly all of its 5.9 MB. Chrome does not allow an extension to load code from a network address, so there is no lighter way to ship it.
- `viewer.css` imports GitHub's markdown stylesheet and the highlight.js light and dark themes, the dark one under a `prefers-color-scheme` condition.
- TypeScript is only type-checked (`tsc --noEmit`). Imports carry the `.ts` extension so that Node can run the sources directly for the unit tests.

## Tests

- **Unit tests** (`test/`) cover the code with no browser in it: listing parsing and the folder walk with a fake reader, the index refresh rules, headings, search ranking and snippets, match highlighting, anchors, and path handling.
- **The browser test** (`e2e/smoke.test.mjs`) loads `dist` into Chromium with a temporary profile and a copy of `e2e/fixtures/docs`. It adds folders on the settings page by path and through the chooser, searches in the popup, opens a doc, and checks rendering, diagrams, sanitizing, zoom, the outline, reload, links, and a refresh over changed, deleted and unreadable entries. An extension loaded from the command line gets file access without the toggle, which is what makes this possible.

## Permissions

| Permission | Used for |
|---|---|
| `file:///*` host access | listing the folder and reading files |
| `storage` | the folders and the outline setting |

Opening a tab needs no permission. There is no `tabs`, `scripting` or network access.

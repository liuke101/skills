---
name: feishu-doc-scraper
description: Download a Feishu/Lark cloud document (my.feishu.cn/wiki/..., /docx/..., larksuite.com) into a local Markdown file, saving every image and video into an assets folder with working relative links. Use whenever the user asks to 抓取/爬取/导出/保存/整理 a 飞书文档 or Lark doc, says "把飞书文档存成 markdown", "把这篇飞书导出", or simply pastes a feishu.cn / larksuite.com document URL and expects the content locally. Also use when a Feishu page must be read but curl or WebFetch returns an empty SPA shell.
---

# Feishu doc → Markdown + assets

Turns a Feishu/Lark doc into `<title>.md` plus `assets/` (images, videos), preserving headings, lists, quotes, code blocks, bold, links, and image order.

## Why the obvious approaches fail

Read this before improvising, or you will get a silently truncated document.

- **`curl` / WebFetch return an SPA shell.** The HTML has no content.
- **`window.DATA.clientVars.data` is only the first SSR page.** It carries `has_more: true` and roughly the first 60% of a long document. Using it produces a file that looks complete but ends mid-sentence.
- **The full model lives on the React fiber of any rendered block.** Each `[data-block-type]` element has a `__reactContainer…` fiber key; walking that fiber's `memoizedProps.struct` yields a block struct with `record.snapshot` (same shape as `clientVars` blocks) and `children` (child structs). Walking `.parent` from any struct reaches the `page` root — that gives every block in the document, including the ones never sent in the SSR payload.
- **Media requests need `credentials: 'include'`.** The media host is a different origin, so the default `fetch` credentials mode omits cookies and returns 401.
- **`playwright.evaluate` is capped at ~3 s.** Anything that scrolls or downloads must run as a background job inside the page and be polled.

## Workflow

### 1. Decide the output location

Default to the current working directory:

```
<cwd>/<sanitized title>.md
<cwd>/assets/
```

Only ask if the user named a different place or the target directory already holds an unrelated `assets/`.

### 2. Start the local receiver

The page cannot write to disk, so it POSTs bytes to a loopback HTTP server.

```bash
mkdir -p "<out_dir>/assets"
python -I "<skill>/scripts/recv_server.py" "<out_dir>/assets" 8765
```

Run that with `run_in_background: true` and leave it up until the media are done.

### 3. Open the document

Bootstrap the browser as described in the `control-browser` skill, then:

```js
const browser = await agent.browsers.getForUrl(URL);
const tab = await browser.tabs.new();
await tab.goto(URL);
await tab.playwright.waitForLoadState({ state: "domcontentloaded" });
```

Check that the editor rendered:

```js
await tab.playwright.evaluate("!!document.querySelector('[data-block-type]')")
```

If that stays `false`, the doc is behind a login or is not a docx page. Pages under `my.feishu.cn/wiki/...` are often readable anonymously; if a login panel is showing, ask the user to sign in in the in-app browser and retry.

### 4. Run the extractor

Read `scripts/extract.js` from disk and call it with an options object — do not retype it. The file starts with a comment, so it must be wrapped in parentheses or the evaluator reports `SyntaxError: Unexpected token ';'`:

```js
const fs = await import("node:fs/promises");
const code = await fs.readFile("<skill>/scripts/extract.js", "utf8");
const opts = { recv: "http://127.0.0.1:8765", assetDir: "assets" };
await tab.playwright.evaluate("(" + code + ")(" + JSON.stringify(opts) + ")");
```

It returns immediately; the work continues in the page.

### 5. Poll progress

```js
await tab.playwright.evaluate("JSON.stringify(window.__FS)")
```

`phase` walks through `boot → anchors → render → media → done` (or `error`). The anchor pass scrolls the whole document and typically takes 30–90 s on a long doc; media time scales with file size. `done`/`total` track media.

### 6. Finalize on disk

```bash
cd "<out_dir>"
python -I -c "
import os, re, json
s = open('assets/_doc.md', encoding='utf-8').read()
title = re.match(r'# (.+)', s).group(1)
name = re.sub(r'[\\\\/:*?\"<>|]', '_', title).strip()[:80] + '.md'
open(name, 'w', encoding='utf-8', newline='\n').write(s)
os.remove('assets/_doc.md')
refs = re.findall(r'\]\((assets/[^)]+)\)', s)
missing = [r for r in refs if not os.path.exists(r)]
print(json.dumps({'file': name, 'chars': len(s), 'refs': len(refs), 'missing': missing}, ensure_ascii=False))
"
```

`missing` must be empty. If it is not, the corresponding media failed — check `window.__FS.errs` and see Troubleshooting.

### 7. Stop the receiver

Stop the background server task. Report the file, asset count and total size.

## Options

Passed through `window.__FS_OPTS`:

| key | default | meaning |
| --- | --- | --- |
| `assetDir` | `assets` | folder name used in Markdown links |
| `anchors` | `true` | scroll the doc to recover DOM-only link labels; `false` is faster but wiki links lose their URLs |
| `media` | `true` | download images/videos; `false` for Markdown only |
| `maxMedia` | `Infinity` | cap the number of files, handy for a quick trial |
| `recv` | `http://127.0.0.1:8765` | receiver base URL |

To re-render without re-downloading, clear the cached model first: `window.__FS_ROOT = null; window.__FS = null;`.

## Troubleshooting

| symptom | cause |
| --- | --- |
| every upload is `TypeError: Failed to fetch` | the receiver is not listening on the port in `recv` (default 8765) — start it, or pass the port you actually used |
| `SyntaxError: Unexpected token ';'` on evaluate | the script was evaluated without the `("(" + code + ")")` wrapper |
| media all `http401` | `fetch` without `credentials: 'include'` |
| images `http401` but one works | wrong endpoint — images use `/stream/download/preview/{token}/?preview_type=16` |
| videos `http403`, size 0 | videos use `/stream/download/video/{token}/?quality=1080p&mount_point=docx_file` |
| Markdown stops mid-document | read from `clientVars` instead of the fiber root |
| `no block model` | page still loading, or a login wall, or not a docx page |
| wiki links have a label but no URL | `anchors` was disabled, or the blocks were never rendered |
| 0-byte files in `assets/` | the receiver was stopped or the POST body was empty; delete and rerun |

## Fidelity notes

- **Ordered lists.** Feishu stores an explicit `seq` on the first item of a list and `"auto"` on the rest. Explicit numbers reset the counter; `auto` always increments, *including across intervening images*. Never reset on a non-list block or multi-step lists restart at 1.
- **Highlighted text** becomes bold — Feishu uses `textHighlightBackground` for emphasis, and Markdown has no equivalent.
- **Code block languages** are copied from the document even when the author picked a wrong one (a Chinese prompt tagged `sql` stays `sql`).
- **Comments** are not included.
- **Videos** are Feishu's 1080p transcodes, so they are smaller than the original uploads.
- **Filename order** follows document order: `image-01`, `image-02`, … and `video-01`, ….

## Format reference

`references/formats.md` documents the attributed-text encoding (`*pos`, `+base36len`), the block types handled, and the media endpoints. Read it when the output looks wrong at the character level or when a new block type needs support.

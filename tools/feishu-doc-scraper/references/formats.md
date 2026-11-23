# Feishu docx internals

Reference for debugging the extractor. Everything here was established empirically
against `my.feishu.cn/wiki/...` pages rendered by the docx web client.

## Where the content lives

```
document.querySelector('[data-block-type]')
  .__reactContainer$…            // React fiber key, name varies per build
    .memoizedProps.struct        // block struct (found on some descendant fiber)
      .record.snapshot           // the block data, same shape as clientVars blocks
      .children[]                // child block structs, in document order
      .parent                    // …up to the page block
```

`window.DATA.clientVars.data` holds `block_map` + `block_sequence` but only for the
first SSR page (`has_more: true`, `next_cursors: [...]`). On a long doc it covers
roughly the first 60% and the tree walk silently skips the rest, so the rendered
Markdown ends mid-sentence with no error.

`schema` of a snapshot:

```json
{
  "type": "heading2",
  "parent_id": "…",
  "children": [],
  "text": {
    "apool": { "nextNum": 1, "numToAttrib": { "0": ["author", "…"], "1": ["bold", "true"] } },
    "initialAttributedTexts": {
      "attribs": { "0": "*0*1+1a*0+a" },
      "text": { "0": "本文工作流地址： https://…" }
    }
  },
  "align": "",
  "folded": false
}
```

Block-specific payloads: `image` on image blocks, `file` on video/attachment blocks,
`language` on code blocks, `seq` on ordered blocks.

## Attributed text encoding

`initialAttributedTexts.text["0"]` is the plain string.
`initialAttributedTexts.attribs["0"]` describes runs of it:

- `*k` — select attribute `k` from `apool.numToAttrib`. Consecutive `*` markers
  accumulate. The first marker of each group is a position and can be ignored.
- `+n` — emit `n` characters with the selected attributes. `n` is **base 36**
  (`a`=10, `i`=18, `t`=29, `1a`=46).
- `|x` — an attribute from a different pool; safely ignore (appears in code blocks).

Example: `*0*1+1a*0+a` on a 56-character string means 46 characters with attribute 1
followed by 10 with attribute 0.

Known attribute names:

| name | rendering |
| --- | --- |
| `author` | ignored |
| `bold` | `**…**` |
| `textHighlightBackground` | `**…**` (Markdown has no highlight) |
| `link-id` | a link whose `href` is **not** in this field — see below |

Correctness check: concatenating every emitted run must reproduce the original
string exactly. If it does not, the `+n` parse is wrong for that block.

## Link recovery

`link-id` stores a UUID, not a URL. The URL never appears in the block model.
Two cases:

1. The visible run text *is* the URL (GitHub links, docs links). Emit
   `[text](text)` — this covers almost every link.
2. The run text is a display label (Feishu wiki links, `@mention` style). The
   `href` only exists on the rendered `<a>` in the DOM, and the label sometimes
   is not even present in the snapshot.

Case 2 is why the extractor does a scroll pass: it records `data-record-id → [{text, href}]`
from every `a[href]` seen, then appends any anchor whose label is absent from the
block's rendered text.

## Block types

| type | Markdown |
| --- | --- |
| `page` | children at top level; its own text is the document title |
| `text` | paragraph, or indented continuation under a list item |
| `heading1`…`heading6` | `#`…`######` |
| `bullet` | `- `, 2 spaces per nesting level |
| `ordered` | `n. ` using the `seq` rule below |
| `code` | fenced block, `language` mapped to a common fence tag |
| `quote_container` | children prefixed with `> ` |
| `grid` / `grid_column` / `view` | transparent — render children in order |
| `image` | `![图片N](assets/image-NN.ext)`, downloaded |
| `file` | `📎 视频附件：[`name`](assets/video-NN.ext)`, downloaded |
| anything else | fall through: render `text`, then children |

### Ordered-list numbering

`seq` is an explicit number on the item that starts a list and `"auto"` afterwards.
An explicit number resets the counter at that nesting level; `"auto"` always
increments — **including across images**, which is why resetting on any non-`ordered`
block breaks multi-step walkthroughs into 1,1,1,1.

## Media endpoints

Host: `internal-api-drive-stream.<tld>` where `<tld>` is the last two labels of the
page host (`my.feishu.cn` → `feishu.cn`, `x.larksuite.com` → `larksuite.com`).

```
images:  /space/api/box/stream/download/preview/{image.token}/?preview_type=16
videos:  /space/api/box/stream/download/video/{file.token}/?quality=1080p&mount_point=docx_file
```

Both require cookies — `fetch(url, { credentials: 'include' })`. Without it the
image endpoint answers `401` and the video endpoint answers `403` or `200` with an
empty body.

Do **not** substitute the block id for the token, and do not use
`/download/all/{token}/` (403) or `/download/preview/{token}/?preview_type=12`
(200 but zero bytes) for videos.

## Receiver

`playwright.evaluate` runs in a page that cannot touch the filesystem, and pushing
base64 through the tool result would blow up the context window. `scripts/recv_server.py`
listens on loopback; the page POSTs raw bytes with `fetch(RECV + "/upload?name=…")`.
Chrome only allows a public page to reach loopback when the server answers the CORS
preflight **and** sends `Access-Control-Allow-Private-Network: true`.

## Gotchas

- `evaluate` is capped at ~3 s: never await a scroll pass or a download loop directly.
- Blocks are virtualized — only ~10 are in the DOM at once, so any DOM-derived data
  needs a scroll pass.
- Block ids in `data-block-id` are render indices; the stable identifier is
  `data-record-id`.
- A struct's `snapshot` can lag behind the rendered DOM for freshly edited blocks.
  The DOM wins for labels; the snapshot wins for structure.

/* Feishu / Lark document extractor.
 *
 * Evaluated inside the document page. Reads the block model straight off the
 * React fiber tree (window.DATA.clientVars only holds the first SSR page and
 * is NOT the full document), renders Markdown, and pushes the Markdown plus
 * every image/video to a local receiver over HTTP because the page cannot
 * write to disk.
 *
 * Call it with the options object:
 *   (code)({ recv: "http://127.0.0.1:8765", assetDir: "assets",
 *             anchors: true, media: true, maxMedia: Infinity })
 * The file starts with a comment, so the caller must wrap it in parentheses
 * before evaluating — see SKILL.md.
 *
 * Returns immediately; progress lives in window.__FS.phase.
 */
async (OPTS) => {
  const O = OPTS || window.__FS_OPTS || {};
  if (O.fresh) window.__FS_ROOT = null;
  const RECV = O.recv || "http://127.0.0.1:8765";
  const ASSET_DIR = O.assetDir || "assets";
  const WANT_ANCHORS = O.anchors !== false;
  const MEDIA = O.media !== false;
  const MAX_MEDIA = typeof O.maxMedia === "number" ? O.maxMedia : Infinity;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const J = (window.__FS = { phase: "boot", step: "", done: 0, total: 0, errs: [] });

  /* ---------------- block model ---------------- */

  function structFromFiber(el) {
    const key = Object.keys(el).find((k) => k.startsWith("__reactContainer"));
    if (!key) return null;
    let found = null;
    const seen = new Set();
    const walk = (f, depth) => {
      if (!f || depth > 120 || found || seen.has(f)) return;
      seen.add(f);
      const props = f.memoizedProps;
      if (props && props.struct) { found = props.struct; return; }
      walk(f.child, depth + 1);
      walk(f.sibling, depth);
    };
    walk(el[key], 0);
    return found;
  }

  async function findRoot(budgetMs) {
    if (window.__FS_ROOT) return window.__FS_ROOT;
    const deadline = Date.now() + (budgetMs || 2500);
    do {
      const nodes = document.querySelectorAll("[data-block-type]");
      for (const el of nodes) {
        if (el.getAttribute("data-block-type") === "page") continue;
        const s = structFromFiber(el);
        if (!s) continue;
        let root = s;
        let guard = 0;
        while (root.parent && guard++ < 500) root = root.parent;
        if (root.type === "page") { window.__FS_ROOT = root; return root; }
      }
    } while (Date.now() < deadline && (await sleep(200), true));
    return null;
  }

  /* ---------------- attributed text ---------------- */

  // Feishu packs inline styling into a string like "*0*1+1a*0+a" where
  // "*k" selects an entry of apool.numToAttrib and "+n" emits n characters
  // with the attributes selected so far. n is base 36.
  function decodeRuns(textObj) {
    if (!textObj) return [];
    const txt = textObj.initialAttributedTexts?.text?.["0"] ?? "";
    const attrStr = textObj.initialAttributedTexts?.attribs?.["0"] ?? "";
    const map = textObj.apool?.numToAttrib || {};
    if (!txt) return [];
    const runs = [];
    const re = /([*+|])([0-9a-z]+)/g;
    let m;
    let pending = [];
    let pos = 0;
    while ((m = re.exec(attrStr))) {
      const sig = m[1];
      const val = m[2];
      if (sig === "+") {
        const len = parseInt(val, 36);
        runs.push({
          text: txt.substr(pos, len),
          attrs: pending.map((k) => map[k]).filter(Boolean).map((a) => a[0]),
        });
        pos += len;
        pending = [];
      } else if (sig === "*") {
        pending.push(val);
      }
    }
    if (pos < txt.length) runs.push({ text: txt.slice(pos), attrs: [] });
    return runs;
  }

  const isUrl = (s) => /^(https?:\/\/|www\.)\S+$/i.test((s || "").trim());

  function inline(textObj) {
    let out = "";
    for (const r of decodeRuns(textObj)) {
      const t = r.text;
      if (!t) continue;
      const bold = r.attrs.includes("bold");
      const highlight = r.attrs.includes("textHighlightBackground");
      const link = r.attrs.includes("link-id");
      if (link && isUrl(t)) { out += "[" + t.trim() + "](" + t.trim() + ")"; continue; }
      if ((bold || highlight) && t.trim()) {
        const lead = t.match(/^\s*/)[0];
        const trail = t.match(/\s*$/)[0];
        const core = t.slice(lead.length, t.length - trail.length);
        out += core ? lead + "**" + core + "**" + trail : t;
      } else {
        out += t;
      }
    }
    // "**a****b**" happens when two adjacent runs are both bold.
    return out.replace(/\*\*\*\*/g, "").replace(/^\s+|\s+$/g, "");
  }

  /* ---------------- link recovery from the DOM ---------------- */

  // Wiki links ("link-id") store only a UUID; the label is resolved at render
  // time and sometimes never lands in the block model at all. Anchors seen in
  // the rendered DOM per block are the only reliable source.
  function harvestAnchors() {
    const map = {};
    for (const block of document.querySelectorAll("[data-record-id]")) {
      const rid = block.getAttribute("data-record-id");
      const anchors = block.querySelectorAll("a[href]");
      if (!anchors.length) continue;
      const bucket = map[rid] || (map[rid] = []);
      for (const a of anchors) {
        const text = (a.innerText || "").trim();
        const href = a.getAttribute("href") || "";
        if (!text || !/^https?:/i.test(href)) continue;
        if (!bucket.some((x) => x.href === href && x.text === text)) bucket.push({ text, href });
      }
    }
    return map;
  }

  async function scrollHarvest() {
    const sc = document.querySelector(".bear-web-x-container") || document.scrollingElement;
    if (!sc) return {};
    const start = sc.scrollTop;
    sc.scrollTop = 0;
    await sleep(800);
    const map = {};
    let stagnant = 0;
    for (let i = 0; i < 400; i++) {
      const found = harvestAnchors();
      for (const rid of Object.keys(found)) {
        const bucket = map[rid] || (map[rid] = []);
        for (const a of found[rid]) {
          if (!bucket.some((x) => x.href === a.href && x.text === a.text)) bucket.push(a);
        }
      }
      const before = sc.scrollTop;
      sc.scrollTop = before + Math.max(320, sc.clientHeight * 0.8);
      await sleep(180);
      if (sc.scrollTop === before) {
        stagnant++;
        if (stagnant >= 2) { await sleep(1200); if (sc.scrollTop === before) break; }
      } else {
        stagnant = 0;
      }
    }
    sc.scrollTop = start;
    return map;
  }

  function extraLinks(node, text, anchorMap) {
    const ids = [node.record && node.record.id, node.id].filter(Boolean).map(String);
    const norm = (s) => (s || "").replace(/\s+/g, "");
    const have = norm(text);
    for (const id of ids) {
      const list = anchorMap[id];
      if (!list || !list.length) continue;
      const add = list.filter((a) => !have.includes(norm(a.text)));
      if (add.length) return add.map((a) => "[" + a.text + "](" + a.href + ")").join("\n");
    }
    return "";
  }

  /* ---------------- markdown rendering ---------------- */

  const images = [];
  const files = [];
  let imgN = 0;
  let fileN = 0;
  let anchors = {};

  const extOf = (name, mime) => {
    const m = (name || "").match(/\.([a-z0-9]+)$/i);
    if (m) return m[1].toLowerCase();
    if (mime === "image/png") return "png";
    if (mime === "image/jpeg") return "jpg";
    if (mime === "video/mp4") return "mp4";
    return "bin";
  };
  const pad = (n) => String(n).padStart(2, "0");
  const indent = (l) => "  ".repeat(Math.max(0, l));
  const counters = {};

  function renderKids(kids, level) {
    return (kids || [])
      .map((k) => renderNode(k, level))
      .filter((s) => s !== null && s !== "")
      .join("\n\n");
  }

  function renderNode(node, level) {
    if (!node) return null;
    const d = (node.record && node.record.snapshot) || {};
    const type = node.type || d.type;
    const kids = node.children || [];

    const withLinks = (text) => {
      const extra = extraLinks(node, text, anchors);
      return extra ? text + "  \n" + indent(level) + extra : text;
    };

    switch (type) {
      case "page":
        return renderKids(kids, 0);

      case "text": {
        let body = inline(d.text);
        if (body) body = withLinks(body);
        const sub = kids.length ? renderKids(kids, level + 1) : "";
        return [body ? indent(level) + body : "", sub].filter(Boolean).join("\n\n") || null;
      }

      case "heading1": case "heading2": case "heading3":
      case "heading4": case "heading5": case "heading6": {
        const lv = Math.min(6, parseInt(type.replace("heading", ""), 10) || 1);
        const body = inline(d.text);
        if (!body) return null;
        const sub = kids.length ? renderKids(kids, level + 1) : "";
        return ["#".repeat(lv) + " " + body, sub].filter(Boolean).join("\n\n");
      }

      case "bullet": {
        const body = withLinks(inline(d.text));
        const sub = kids.length ? "\n" + renderKids(kids, level + 1) : "";
        return indent(level) + "- " + body + sub;
      }

      case "ordered": {
        const seqRaw = String(d.seq ?? "");
        if (/^\d+$/.test(seqRaw)) counters[level] = parseInt(seqRaw, 10);
        else counters[level] = (counters[level] || 0) + 1;
        const body = withLinks(inline(d.text));
        const sub = kids.length ? "\n" + renderKids(kids, level + 1) : "";
        return indent(level) + counters[level] + ". " + body + sub;
      }

      case "code": {
        const body = d.text?.initialAttributedTexts?.text?.["0"] ?? "";
        const raw = (d.language || "").toLowerCase();
        const known = {
          "plain text": "", "python": "python", "javascript": "javascript",
          "typescript": "typescript", "bash": "bash", "shell": "bash",
          "json": "json", "sql": "sql", "html": "html", "css": "css",
          "go": "go", "java": "java", "yaml": "yaml",
        };
        const lang = raw in known ? known[raw] : raw.replace(/\s+/g, "");
        return "```" + lang + "\n" + body.replace(/\n$/, "") + "\n```";
      }

      case "quote_container": {
        const inner = renderKids(kids, level);
        if (!inner.trim()) return null;
        return inner.split("\n").map((l) => (l ? "> " + l : ">")).join("\n");
      }

      case "grid": case "grid_column": case "view":
        return renderKids(kids, level);

      case "image": {
        imgN++;
        const im = d.image || {};
        const name = "image-" + pad(imgN) + "." + extOf(im.name, im.mimeType);
        images.push({ token: im.token, name, bytes: 0, ok: false });
        return "![图片" + imgN + "](" + ASSET_DIR + "/" + name + ")";
      }

      case "file": {
        fileN++;
        const f = d.file || {};
        const name = "video-" + pad(fileN) + "." + extOf(f.name, f.mimeType);
        files.push({ token: f.token, name, bytes: 0, ok: false });
        return "📎 视频附件：[`" + f.name + "`](" + ASSET_DIR + "/" + name + ")";
      }

      default: {
        const body = d.text ? inline(d.text) : "";
        const sub = kids.length ? renderKids(kids, level + 1) : "";
        return [body ? indent(level) + body : "", sub].filter(Boolean).join("\n\n") || null;
      }
    }
  }

  /* ---------------- media transfer ---------------- */

  const mediaHost = () => {
    const parts = location.hostname.split(".");
    return "https://internal-api-drive-stream." + parts.slice(-2).join(".");
  };

  async function push(url, name) {
    const res = await fetch(url, { credentials: "include" });
    if (!res.ok) throw new Error("http" + res.status);
    const buf = await res.arrayBuffer();
    const up = await fetch(RECV + "/upload?name=" + encodeURIComponent(name), {
      method: "POST",
      body: buf,
    });
    if (!up.ok) throw new Error("post" + up.status);
    return buf.byteLength;
  }

  async function run() {
    const root = await findRoot(2500);
    if (!root) {
      J.phase = "error";
      J.errs.push("no block model: page not rendered or not a Feishu doc");
      return;
    }

    if (WANT_ANCHORS) {
      J.phase = "anchors";
      anchors = await scrollHarvest();
      J.anchorBlocks = Object.keys(anchors).length;
    }

    J.phase = "render";
    const snapshot = root.record?.snapshot || {};
    const title = snapshot.text?.initialAttributedTexts?.text?.["0"] || document.title;
    const body = renderNode(root, 0);
    const source = location.origin + location.pathname;
    const md = "# " + title + "\n\n> 原文：" + source + "\n\n" + body + "\n";

    J.title = title;
    J.mdLen = md.length;
    J.images = images.length;
    J.files = files.length;

    try {
      const up = await fetch(RECV + "/upload?name=_doc.md", {
        method: "POST",
        body: new TextEncoder().encode(md),
      });
      J.mdPost = up.status;
    } catch (e) {
      J.errs.push("md:" + String(e).slice(0, 60));
    }

    if (MEDIA) {
      const host = mediaHost();
      const jobs = []
        .concat(images.map((x) => ({
          item: x,
          url: host + "/space/api/box/stream/download/preview/" + x.token + "/?preview_type=16",
        })))
        .concat(files.map((x) => ({
          item: x,
          url: host + "/space/api/box/stream/download/video/" + x.token + "/?quality=1080p&mount_point=docx_file",
        })))
        .slice(0, MAX_MEDIA);

      J.phase = "media";
      J.total = jobs.length;
      for (const job of jobs) {
        J.step = job.item.name;
        try {
          job.item.bytes = await push(job.url, job.item.name);
          job.item.ok = true;
        } catch (e) {
          J.errs.push(job.item.name + ":" + String(e).slice(0, 40));
        }
        J.done++;
      }
    }

    J.phase = "done";
  }

  run().catch((e) => {
    J.phase = "error";
    J.errs.push(String(e).slice(0, 200));
  });

  return { started: true, hasRoot: !!(window.__FS_ROOT || document.querySelector("[data-block-type]")) };
}

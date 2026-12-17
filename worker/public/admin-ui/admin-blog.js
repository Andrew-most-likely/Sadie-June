window.admBlog = {
  create(ctx) {
    const { el } = ctx;
    const md = window.markdownit ? window.markdownit({ html: false, linkify: true, typographer: false }) : null;
    const today = () => new Date().toISOString().slice(0, 10);
    const newId = () => "i" + Math.random().toString(36).slice(2, 9);
    let root = null;

    const esc = (t) => t.replace(/([\\`*_[\]<>])/g, "\\$1");
    const escAlt = (t) => t.replace(/([\\[\]])/g, "\\$1");

    const imgSize = (n) => {
      const w = n.getAttribute("data-w"), a = n.getAttribute("data-align");
      if (!w || !/^\d+$/.test(w)) return "";
      const side = a === "left" || a === "right" ? " " + a : "";
      return w === "100" && !side ? "" : ' "w' + w + side + '"';
    };
    const imgSrc = (n) => {
      const id = n.getAttribute("data-bid");
      if (id) return "blogimg:" + id;
      const src = n.getAttribute("src") || "";
      try { const u = new URL(src, location.href); return u.origin === location.origin ? u.pathname : src; } catch { return src; }
    };

    const inlineNode = (n) => {
      if (n.nodeType === 3) return esc(n.nodeValue.replace(/\s+/g, " "));
      if (n.nodeType !== 1) return "";
      const tag = n.tagName;
      const inner = () => Array.from(n.childNodes).map(inlineNode).join("");
      if (tag === "BR") return "  \n";
      if (tag === "IMG") return "![" + escAlt(n.getAttribute("alt") || "") + "](" + imgSrc(n) + imgSize(n) + ")";
      if (tag === "STRONG" || tag === "B") { const t = inner(); const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(t); return m[2] ? m[1] + "**" + m[2] + "**" + m[3] : t; }
      if (tag === "EM" || tag === "I") { const t = inner(); const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(t); return m[2] ? m[1] + "*" + m[2] + "*" + m[3] : t; }
      if (tag === "A") { const href = n.getAttribute("href") || ""; return /^(https?:|mailto:)/.test(href) ? "[" + inner() + "](" + href + ")" : inner(); }
      if (tag === "CODE") return "`" + n.textContent.replace(/`/g, "") + "`";
      return inner();
    };

    const inline = (node) => Array.from(node.childNodes).map(inlineNode).join("");

    const guard = (line) => line.replace(/^(#|>|-|\+|\d+\.)/, "\\$1");

    const listMd = (node, depth) => {
      const ordered = node.tagName === "OL";
      let n = 0;
      const lines = [];
      for (const li of node.children) {
        if (li.tagName !== "LI") continue;
        n++;
        const nested = [];
        let text = "";
        for (const c of li.childNodes) {
          if (c.nodeType === 1 && (c.tagName === "UL" || c.tagName === "OL")) nested.push(listMd(c, depth + 1));
          else text += inlineNode(c);
        }
        const mark = ordered ? n + ". " : "- ";
        lines.push("   ".repeat(depth) + mark + text.trim());
        for (const sub of nested) lines.push(sub);
      }
      return lines.join("\n");
    };

    const blockMd = (node) => {
      if (node.nodeType === 3) { const t = node.nodeValue.replace(/\s+/g, " ").trim(); return t ? guard(esc(t)) : ""; }
      if (node.nodeType !== 1) return "";
      const tag = node.tagName;
      if (tag === "H1" || tag === "H2") return "## " + inline(node).trim();
      if (/^H[3-6]$/.test(tag)) return "### " + inline(node).trim();
      if (tag === "HR") return "---";
      if (tag === "UL" || tag === "OL") return listMd(node, 0);
      if (tag === "BLOCKQUOTE") {
        const inner = Array.from(node.childNodes).map(blockMd).filter(Boolean).join("\n\n");
        return inner.split("\n").map((l) => "> " + l).join("\n");
      }
      if (tag === "IMG") return "![" + escAlt(node.getAttribute("alt") || "") + "](" + imgSrc(node) + imgSize(node) + ")";
      if (Array.from(node.children).some((c) => /^(UL|OL|BLOCKQUOTE|H[1-6]|HR|P|DIV|TABLE)$/.test(c.tagName))) return Array.from(node.childNodes).map(blockMd).filter(Boolean).join("\n\n");
      const text = inline(node).trim();
      if (!text) return "";
      return guard(text);
    };

    const escHtml = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const cleanNode = (n) => {
      if (n.nodeType === 3) return escHtml(n.nodeValue.replace(/\s+/g, " "));
      if (n.nodeType !== 1) return "";
      const tag = n.tagName;
      const kids = () => Array.from(n.childNodes).map(cleanNode).join("");
      const st = n.style || {};
      if (/^(SCRIPT|STYLE|META|LINK|IMG|IFRAME|OBJECT|EMBED|SVG|HEAD|TITLE|NOSCRIPT)$/.test(tag)) return "";
      if (tag === "BR") return "<br>";
      if (tag === "HR") return "<hr>";
      if (tag === "H1" || tag === "H2") return "<h2>" + kids().trim() + "</h2>";
      if (/^H[3-6]$/.test(tag)) return "<h3>" + kids().trim() + "</h3>";
      if (tag === "P") { const k = kids().trim(); return k ? "<p>" + k + "</p>" : ""; }
      if (tag === "UL" || tag === "OL") return "<" + tag.toLowerCase() + ">" + kids() + "</" + tag.toLowerCase() + ">";
      if (tag === "LI") return "<li>" + kids().trim() + "</li>";
      if (tag === "BLOCKQUOTE") return "<blockquote><p>" + kids().trim() + "</p></blockquote>";
      if (tag === "A") { const h = n.getAttribute("href") || ""; return /^(https?:|mailto:)/.test(h) ? '<a href="' + h.replace(/"/g, "") + '">' + kids() + "</a>" : kids(); }
      const bold = tag === "STRONG" || (tag === "B" && st.fontWeight !== "normal") || (tag === "SPAN" && (st.fontWeight === "bold" || Number(st.fontWeight) >= 600));
      const ital = tag === "EM" || tag === "I" || (tag === "SPAN" && st.fontStyle === "italic");
      let k = kids();
      if (!k.trim()) return k;
      if (bold) k = "<strong>" + k + "</strong>";
      if (ital) k = "<em>" + k + "</em>";
      if (tag === "DIV" || tag === "SECTION" || tag === "ARTICLE" || tag === "TR") return Array.from(n.children).some((c) => /^(P|DIV|UL|OL|H[1-6]|BLOCKQUOTE|TABLE)$/.test(c.tagName)) ? k : "<p>" + k.trim() + "</p>";
      return k;
    };
    const cleanHtml = (html) => {
      const doc = new DOMParser().parseFromString(html, "text/html");
      return cleanNode(doc.body);
    };
    const stats = (surface) => {
      const words = (surface.innerText || "").trim().split(/\s+/).filter(Boolean).length;
      return words + (words === 1 ? " word" : " words") + (words > 40 ? " · " + Math.max(1, Math.round(words / 220)) + " min read" : "");
    };
    const htmlToMd = (surface) => Array.from(surface.childNodes).map(blockMd).filter(Boolean).join("\n\n");

    const open = async (source) => {
      if (root) return;
      const st = { id: source && source.id ? source.id : newId(), slug: source ? source.slug : undefined, images: {}, cover: undefined, coverUrl: "" };
      let html = "";
      let title = "", date = today(), summary = "";

      if (source && source.id) {
        title = source.title; date = source.date; summary = source.summary; html = source.html || "";
        st.images = { ...(source.allImages || {}) };
        st.cover = source.cover;
        st.coverUrl = source.coverUrl || "";
        st.slug = source.slug;
      } else if (source && source.slug) {
        let list;
        try { list = await ctx.apiJson("/api/posts"); } catch (e) { ctx.toast(e.message); return; }
        const found = list.find((p) => p.slug === source.slug);
        if (!found) { ctx.toast("That post could not be found."); return; }
        title = found.title; date = found.date; summary = found.summary || "";
        st.coverUrl = found.cover || "";
        html = md ? md.render(found.body).replace(/<img ([^>]*?)title="w(\d{2,3})(?: (left|right))?"([^>]*)>/g, (m, a, w, side, b) => "<img " + a + 'data-w="' + w + '" data-align="' + (side || "center") + '" class="al-' + (side || "center") + '" style="width:' + w + '%"' + b + ">") : "<p>" + found.body.replace(/</g, "&lt;") + "</p>";
      }

      const draftKey = "adm-blog-draft:" + (st.slug || "new");
      let restored = false;
      if (!(source && source.id)) {
        try {
          const d = JSON.parse(localStorage.getItem(draftKey) || "null");
          if (d && (d.title || d.text)) {
            const tmp = document.createElement("div");
            tmp.innerHTML = d.html || "";
            tmp.querySelectorAll(".picked, .dragging").forEach((n) => n.classList.remove("picked", "dragging"));
            tmp.querySelectorAll("img[data-bid]").forEach((i) => {
              const id = i.getAttribute("data-bid");
              const b64 = d.images && d.images[id];
              if (b64) { const url = "data:image/jpeg;base64," + b64; i.setAttribute("src", url); st.images[id] = { base64: b64, preview: url }; } else i.remove();
            });
            title = d.title || ""; date = d.date || date; summary = d.summary || ""; html = tmp.innerHTML; restored = true;
          }
        } catch {}
      }
      let dirty = false;
      let draftTimer = null;
      const touch = () => { dirty = true; scheduleDraft(); };
      const titleIn = el("input", { class: "adm-ed-title", type: "text", placeholder: "Post title", value: title, "aria-label": "Post title", oninput: touch });
      const dateIn = el("input", { class: "adm-in", type: "date", value: date, "aria-label": "Date", oninput: touch });
      const sumIn = el("input", { class: "adm-in", type: "text", placeholder: "Short summary for the blog list (optional)", value: summary, "aria-label": "Summary", oninput: touch });
      const surface = el("div", { class: "post-body adm-surface", contenteditable: "true", spellcheck: "true", role: "textbox", "aria-multiline": "true", "aria-label": "Post text" });
      surface.innerHTML = html || "<p><br></p>";

      const coverBox = el("div", { class: "adm-ed-cover" });
      const paintCover = () => {
        const src = st.cover === null ? "" : (st.cover ? st.cover.preview : st.coverUrl);
        coverBox.replaceChildren(
          src ? el("img", { src, alt: "" }) : el("span", {}, "No cover image"),
          el("div", {},
            el("button", { class: "adm-btn", type: "button", onclick: () => ctx.pickFile(".jpg,.jpeg,.png,.webp,.avif", setCover) }, src ? "Change cover" : "Add cover image"),
            src ? el("button", { class: "adm-btn", type: "button", onclick: () => { st.cover = null; dirty = true; paintCover(); } }, "Remove") : ""));
      };
      const setCover = async (file) => {
        try {
          const bitmap = await ctx.openBitmap(file);
          const w = bitmap.width, h = bitmap.height;
          const target = 16 / 9;
          let cw = w, ch = Math.round(w / target);
          if (ch > h) { ch = h; cw = Math.round(h * target); }
          const crop = { left: Math.round((w - cw) / 2), top: Math.round((h - ch) / 2), width: cw, height: ch };
          const canvas = ctx.drawToCanvas(bitmap, 1600, 900, crop, "#000");
          bitmap.close();
          const blob = await ctx.canvasBlob(canvas, "image/jpeg", 0.88);
          st.cover = { base64: await ctx.toBase64(blob), preview: URL.createObjectURL(blob) };
          dirty = true;
          paintCover();
        } catch (e) { ctx.toast(e.message || "That picture could not be used."); }
      };
      paintCover();

      const cmd = (name, value) => { surface.focus(); document.execCommand(name, false, value); sync(); };
      const currentBlock = () => {
        const sel = window.getSelection();
        let n = sel && sel.anchorNode;
        while (n && n !== surface) {
          if (n.nodeType === 1 && /^(H[1-6]|BLOCKQUOTE|LI|P)$/.test(n.tagName)) return n.tagName.toLowerCase();
          n = n.parentNode;
        }
        return "p";
      };
      const block = (tag) => cmd("formatBlock", currentBlock() === tag ? "<p>" : "<" + tag + ">");

      const openLink = () => {
        const sel = window.getSelection();
        const saved = sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
        let current = "";
        let n = sel.anchorNode;
        while (n && n !== surface) { if (n.nodeType === 1 && n.tagName === "A") { current = n.getAttribute("href") || ""; break; } n = n.parentNode; }
        ctx.modal((box, close) => {
          const input = el("input", { class: "adm-in", type: "url", placeholder: "https://", value: current, "aria-label": "Link address" });
          const apply = () => {
            const url = input.value.trim();
            close();
            surface.focus();
            if (saved) { const s2 = window.getSelection(); s2.removeAllRanges(); s2.addRange(saved); }
            if (!url) { document.execCommand("unlink"); sync(); return; }
            if (!/^(https?:[/][/]|mailto:)/.test(url)) { ctx.toast("Links must start with https://"); return; }
            if (saved && saved.collapsed && !current) document.execCommand("insertHTML", false, '<a href="' + url.replace(/"/g, "") + '">' + url.replace(/</g, "") + "</a>");
            else document.execCommand("createLink", false, url);
            sync();
          };
          input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); apply(); } });
          box.append(el("h2", {}, "Link"), el("p", {}, "Select some text first, then add the address."), input,
            el("button", { class: "adm-btn solid", type: "button", onclick: apply }, current ? "Update link" : "Add link"),
            el("button", { class: "adm-btn", type: "button", onclick: close }, "Cancel"));
          setTimeout(() => input.focus(), 50);
        });
      };

      const addImage = () => {
        const sel = window.getSelection();
        const saved = sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
        ctx.pickFile(".jpg,.jpeg,.png,.webp,.avif", (file) => insertFile(file, saved));
      };
      const insertFile = async (file, saved) => {
        {
          let r;
          try { r = await ctx.prepareImage(file, 1600, "#fff"); } catch (e) { ctx.toast(e.message || "That picture could not be used."); return; }
          ctx.modal((box, close) => {
            const alt = el("input", { class: "adm-in", type: "text", placeholder: "Describe the picture", "aria-label": "Describe the picture" });
            const go = () => {
              const text = alt.value.trim();
              if (text.length < 3) { ctx.toast("Add a short description of the picture."); return; }
              const id = newId();
              st.images[id] = { base64: r.base64, preview: r.preview };
              close();
              surface.focus();
              if (saved) { const s2 = window.getSelection(); s2.removeAllRanges(); s2.addRange(saved); }
              document.execCommand("insertHTML", false, '<img src="' + r.preview + '" alt="' + text.replace(/"/g, "&quot;").replace(/</g, "&lt;") + '" data-bid="' + id + '"><p><br></p>');
              sync();
            };
            alt.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); go(); } });
            box.append(el("h2", {}, "Add picture"), el("img", { class: "adm-ed-modalimg", src: r.preview, alt: "" }), alt,
              el("button", { class: "adm-btn solid", type: "button", onclick: go }, "Insert"),
              el("button", { class: "adm-btn", type: "button", onclick: close }, "Cancel"));
            setTimeout(() => alt.focus(), 50);
          });
        }
      };

      const cleanSurfaceHtml = () => {
        const c = surface.cloneNode(true);
        c.querySelectorAll(".picked, .dragging").forEach((n) => n.classList.remove("picked", "dragging"));
        c.querySelectorAll("[style*=transform]").forEach((n) => { n.style.transform = ""; n.style.transition = ""; });
        return c.innerHTML;
      };
      const stat = el("span", { class: "adm-ed-stat" });
      const drawStat = (note) => { stat.textContent = (note ? note + " \u00b7 " : "") + stats(surface); };
      function scheduleDraft() {
        clearTimeout(draftTimer);
        draftTimer = setTimeout(() => {
          if (!dirty || !root) return;
          const text = surface.textContent.trim();
          if (!titleIn.value.trim() && !text && !surface.querySelector("img")) return;
          const images = {};
          for (const id of Object.keys(st.images)) if (surface.querySelector('img[data-bid="' + id + '"]')) images[id] = st.images[id].base64;
          const base = { title: titleIn.value, date: dateIn.value, summary: sumIn.value, html: cleanSurfaceHtml(), text: text || "-" };
          try { localStorage.setItem(draftKey, JSON.stringify({ ...base, images })); drawStat("Draft saved"); }
          catch { try { localStorage.setItem(draftKey, JSON.stringify({ ...base, images: {} })); drawStat("Draft saved (pictures not kept)"); } catch { drawStat("Could not save draft"); } }
        }, 700);
      }
      const clearDraft = () => { clearTimeout(draftTimer); try { localStorage.removeItem(draftKey); } catch {} };

      const preview = () => {
        const body = htmlToMd(surface);
        let out = md ? md.render(body) : "<p>" + escHtml(body) + "</p>";
        out = out.replace(/<img ([^>]*?) title="w(\d{2,3})(?: (left|right))?"([^>]*)>/g, (m, a, w, side, b) => "<img " + a + ' class="al-' + (side || "center") + '" style="width:' + Math.min(100, Number(w)) + '%"' + b + ">");
        out = out.replace(/blogimg:([A-Za-z0-9]+)/g, (m, id) => (st.images[id] ? st.images[id].preview : ""));
        const when = new Date((dateIn.value || today()) + "T12:00:00").toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });
        const cover = st.cover === null ? "" : (st.cover ? st.cover.preview : st.coverUrl);
        const ov = el("div", { class: "adm-preview", role: "dialog", "aria-modal": "true", "aria-label": "Preview" });
        const article = el("article", { class: "post" });
        article.innerHTML = '<header class="post-head"><time class="meta"></time><h1></h1></header>' + (cover ? '<div class="post-cover"><img alt=""></div>' : "") + '<div class="post-body"></div>';
        article.querySelector("time").textContent = when;
        article.querySelector("h1").textContent = titleIn.value || "Untitled post";
        if (cover) article.querySelector(".post-cover img").src = cover;
        article.querySelector(".post-body").innerHTML = out;
        ov.append(el("div", { class: "adm-ed-top" }, el("button", { class: "adm-btn solid", type: "button", onclick: () => ov.remove() }, "Back to editing"), el("b", {}, "Preview")),
          el("div", { class: "adm-ed-scroll" }, el("div", { class: "adm-ed-col" }, article)));
        document.body.append(ov);
      };

      const tools = [
        ["Undo", () => cmd("undo"), () => false, "Undo (Ctrl+Z)"],
        ["Redo", () => cmd("redo"), () => false, "Redo (Ctrl+Y)"],
        ["Heading", () => block("h2"), () => currentBlock() === "h2", "Big heading. Or type ## and a space"],
        ["Subheading", () => block("h3"), () => currentBlock() === "h3", "Smaller heading. Or type ### and a space"],
        ["Bold", () => cmd("bold"), () => document.queryCommandState("bold"), "Bold (Ctrl+B)"],
        ["Italic", () => cmd("italic"), () => document.queryCommandState("italic"), "Italic (Ctrl+I)"],
        ["Link", openLink, () => { const s = window.getSelection(); let n = s.anchorNode; while (n && n !== surface) { if (n.nodeType === 1 && n.tagName === "A") return true; n = n.parentNode; } return false; }],
        ["List", () => cmd("insertUnorderedList"), () => document.queryCommandState("insertUnorderedList")],
        ["Numbered", () => cmd("insertOrderedList"), () => document.queryCommandState("insertOrderedList")],
        ["Quote", () => block("blockquote"), () => currentBlock() === "blockquote"],
        ["Image", addImage, () => false, "Add a picture. You can also drop or paste one"],
        ["Line", () => cmd("insertHorizontalRule"), () => false, "Divider line. Or type --- and press Enter"],
        ["Plain", () => { cmd("removeFormat"); cmd("formatBlock", "<p>"); }, () => false, "Remove formatting from the selection"],
        ["Preview", preview, () => false, "See how the post will look"],
      ];
      const toolbar = el("div", { class: "adm-ed-tools", role: "toolbar", "aria-label": "Formatting" });
      const ICONS = {
        Undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
        Redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/>',
        Heading: '<path d="M6 4v16M18 4v16M6 12h12"/>',
        Subheading: '<path d="M8 6v12M16 6v12M8 12h8"/>',
        Bold: '<path d="M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z"/>',
        Italic: '<path d="M19 4h-9M14 20H5M15 4 9 20"/>',
        Link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
        List: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/>',
        Numbered: '<path d="M10 6h10M10 12h10M10 18h10M4 5l1.5-1v5M3.5 14h3l-3 3.5h3"/>',
        Quote: '<path d="M7 7h4v5a4 4 0 0 1-4 4M15 7h4v5a4 4 0 0 1-4 4"/>',
        Image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="m21 16-5-5-9 9"/>',
        Line: '<path d="M4 12h16"/><path d="M4 6h4M16 6h4M4 18h4M16 18h4" opacity=".45"/>',
        Plain: '<path d="m7 21-4-4 10-10 7 7-6 6zM10 10l7 7"/>',
        Preview: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
      };
      const svg = (name) => '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[name] || "") + "</svg>";
      const GROUP_START = new Set(["Heading", "Bold", "Link", "List", "Image", "Plain"]);
      const buttons = tools.map(([label, run, active, tip]) => {
        if (GROUP_START.has(label)) toolbar.append(el("span", { class: "adm-tool-sep", "aria-hidden": "true" }));
        const b = el("button", { class: "adm-tool", type: "button", title: tip || label, "aria-label": label, "aria-pressed": "false", onmousedown: (e) => e.preventDefault(), onclick: run });
        b.innerHTML = svg(label) + '<span class="adm-tool-l">' + label + "</span>";
        b.__active = active;
        toolbar.append(b);
        return b;
      });
      const sync = () => {
        touch();
        drawStat();
        surface.classList.toggle("empty", !surface.textContent.trim() && !surface.querySelector("img, hr"));
        for (const b of buttons) { try { b.setAttribute("aria-pressed", String(!!b.__active())); } catch {} }
      };

      // ---- picture tools: select, align, corner-resize, drag to move
      let picked = null;
      const wrapEl = () => surface.parentNode;
      const sizeBar = el("div", { class: "adm-imgbar", hidden: true, role: "toolbar", "aria-label": "Picture options" });
      const handles = el("div", { class: "adm-handles", hidden: true },
        ...["nw", "ne", "sw", "se"].map((c) => el("span", { class: "adm-hnd adm-hnd-" + c, "data-c": c })),
        el("span", { class: "adm-hlabel" }));
      const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
      const topOf = (n) => { while (n.parentNode && n.parentNode !== surface) n = n.parentNode; return n; };
      const widthOf = (img) => Number(img.getAttribute("data-w") || 100);
      const kindOf = (img) => { const a = img.getAttribute("data-align"); if (a === "left" || a === "right") return a; return widthOf(img) >= 100 ? "block" : "center"; };
      const applyImg = (img, w, align) => {
        w = clamp(Math.round(w), 10, 100);
        img.setAttribute("data-w", String(w));
        img.setAttribute("data-align", align);
        img.style.width = w + "%";
        img.classList.remove("al-left", "al-right", "al-center");
        img.classList.add("al-" + align);
      };
      const setAlign = (kind) => {
        if (!picked) return;
        const w = widthOf(picked);
        const next = kind === "block" ? [100, "center"] : kind === "center" ? [w >= 100 ? 60 : w, "center"] : [w >= 100 ? 40 : w, kind];
        applyImg(picked, next[0], next[1]);
        sync(); placeUi();
      };
      const editAlt = () => {
        const img = picked;
        if (!img) return;
        ctx.modal((box, close) => {
          const input = el("input", { class: "adm-in", type: "text", value: img.getAttribute("alt") || "", placeholder: "Describe the picture", "aria-label": "Describe the picture" });
          const apply = () => { const t = input.value.trim(); if (t.length < 3) { ctx.toast("Add a short description of the picture."); return; } img.setAttribute("alt", t); close(); sync(); };
          input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); apply(); } });
          box.append(el("h2", {}, "Picture description"), el("p", {}, "Read aloud for people who can't see the picture, and used by search."), input,
            el("button", { class: "adm-btn solid", type: "button", onclick: apply }, "Save"),
            el("button", { class: "adm-btn", type: "button", onclick: close }, "Cancel"));
          setTimeout(() => input.focus(), 50);
        });
      };
      const ALIGN_ICONS = {
        left: '<rect x="3" y="5" width="9" height="8" rx="1.5"/><path d="M15 6h6M15 10h6M3 17h18M3 21h12"/>',
        center: '<rect x="7" y="5" width="10" height="8" rx="1.5"/><path d="M3 17h18M6 21h12"/>',
        right: '<rect x="12" y="5" width="9" height="8" rx="1.5"/><path d="M3 6h6M3 10h6M3 17h18M9 21h12"/>',
        block: '<rect x="3" y="4" width="18" height="11" rx="1.5"/><path d="M3 19h18"/>',
      };
      const aicon = (k) => '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ALIGN_ICONS[k] + "</svg>";
      const paintBar = () => {
        if (!picked) return;
        const cur = kindOf(picked);
        const mk = (kind, label, tip) => {
          const b = el("button", { class: "adm-tool", type: "button", title: tip, "aria-label": label, "aria-pressed": String(cur === kind), onmousedown: (e) => e.preventDefault(), onclick: () => setAlign(kind) });
          b.innerHTML = aicon(kind) + '<span class="adm-tool-l">' + label + "</span>";
          return b;
        };
        sizeBar.replaceChildren(
          mk("left", "Left", "Picture on the left, text wraps around it"),
          mk("center", "Center", "Picture centered on its own line"),
          mk("right", "Right", "Picture on the right, text wraps around it"),
          mk("block", "Block", "Full width, on its own line"),
          el("span", { class: "adm-tool-sep", "aria-hidden": "true" }),
          el("button", { class: "adm-tool", type: "button", onmousedown: (e) => e.preventDefault(), onclick: editAlt }, "Description"),
          el("button", { class: "adm-tool", type: "button", onmousedown: (e) => e.preventDefault(), onclick: () => { const x = picked; pick(null); x.remove(); sync(); } }, "Delete"));
      };
      const placeUi = () => {
        if (!picked || !surface.contains(picked)) { sizeBar.hidden = true; handles.hidden = true; return; }
        paintBar();
        const host = wrapEl().getBoundingClientRect();
        const r = picked.getBoundingClientRect();
        handles.hidden = false;
        Object.assign(handles.style, { left: r.left - host.left + "px", top: r.top - host.top + "px", width: r.width + "px", height: r.height + "px" });
        sizeBar.hidden = false;
        const tb = toolbar.getBoundingClientRect();
        const bw = sizeBar.offsetWidth, bh = sizeBar.offsetHeight;
        let top = r.top - host.top - bh - 12;
        if (r.top - bh - 12 < tb.bottom + 4) top = Math.max(r.top, tb.bottom) - host.top + 12;
        sizeBar.style.top = top + "px";
        sizeBar.style.left = clamp(r.left - host.left + r.width / 2 - bw / 2, 0, Math.max(0, host.width - bw)) + "px";
      };
      const showBar = placeUi;
      const pick = (img) => {
        if (picked) picked.classList.remove("picked");
        picked = img;
        if (img) img.classList.add("picked");
        placeUi();
      };
      let justPicked = false;
      surface.addEventListener("click", (e) => {
        if (justPicked) { justPicked = false; return; }
        pick(e.target && e.target.tagName === "IMG" ? e.target : null);
      });
      surface.addEventListener("dragstart", (e) => { if (e.target && e.target.tagName === "IMG") e.preventDefault(); });
      surface.addEventListener("keydown", (e) => { if (e.key === "Escape") pick(null); });

      // corner handles: grab a corner to resize
      handles.addEventListener("pointerdown", (e) => {
        const h = e.target.closest(".adm-hnd");
        if (!h || !picked) return;
        e.preventDefault(); e.stopPropagation();
        h.setPointerCapture(e.pointerId);
        const img = picked, label = handles.querySelector(".adm-hlabel");
        const startX = e.clientX, startW = img.getBoundingClientRect().width, total = surface.getBoundingClientRect().width;
        const grow = h.dataset.c.endsWith("e") ? 1 : -1, k = kindOf(img) === "center" ? 2 : 1;
        const align = img.getAttribute("data-align") === "left" || img.getAttribute("data-align") === "right" ? img.getAttribute("data-align") : "center";
        handles.classList.add("sizing");
        const move = (ev) => {
          let pct = ((startW + grow * (ev.clientX - startX) * k) / total) * 100;
          if (pct > 96) pct = 100;
          applyImg(img, pct, align);
          placeUi();
          label.textContent = widthOf(img) + "%";
        };
        const up = () => {
          h.removeEventListener("pointermove", move); h.removeEventListener("pointerup", up); h.removeEventListener("pointercancel", up);
          handles.classList.remove("sizing");
          sync(); placeUi();
        };
        h.addEventListener("pointermove", move); h.addEventListener("pointerup", up); h.addEventListener("pointercancel", up);
      });

      // drag a picture: it floats under the pointer, a line shows where it will land, the rest slides aside
      let drag = null;
      const flip = (change) => {
        const kids = Array.from(surface.children);
        const before = new Map(kids.map((n) => [n, n.getBoundingClientRect().top]));
        change();
        for (const n of Array.from(surface.children)) {
          const was = before.get(n);
          if (was === undefined) continue;
          const dy = was - n.getBoundingClientRect().top;
          if (Math.abs(dy) < 1) continue;
          n.style.transition = "none";
          n.style.transform = "translateY(" + dy + "px)";
          n.getBoundingClientRect();
          n.style.transition = "transform 0.32s cubic-bezier(0.22, 1, 0.36, 1)";
          n.style.transform = "";
          setTimeout(() => { n.style.transition = ""; }, 360);
        }
      };
      const slotAt = (y, skip) => {
        const blocks = Array.from(surface.children).filter((n) => n !== skip);
        for (const b of blocks) { const r = b.getBoundingClientRect(); if (y < r.top + r.height / 2) return { ref: b, y: r.top }; }
        const last = blocks[blocks.length - 1];
        return { ref: null, y: last ? last.getBoundingClientRect().bottom : surface.getBoundingClientRect().top };
      };
      surface.addEventListener("pointerdown", (e) => {
        if (e.button !== 0 || !e.target || e.target.tagName !== "IMG") return;
        e.preventDefault();
        const img = e.target;
        justPicked = true;
        pick(img);
        drag = { img, x0: e.clientX, y0: e.clientY, mx: e.clientX, my: e.clientY, on: false };
        try { surface.setPointerCapture(e.pointerId); } catch {}
      });
      const dragFrame = () => {
        if (!drag || !drag.on) return;
        const sc = surface.closest(".adm-ed-scroll"), sr = sc.getBoundingClientRect();
        if (drag.my < sr.top + 70) sc.scrollTop -= Math.ceil((sr.top + 70 - drag.my) / 6);
        else if (drag.my > sr.bottom - 70) sc.scrollTop += Math.ceil((drag.my - (sr.bottom - 70)) / 6);
        drag.gx += (drag.mx - drag.gx) * 0.3;
        drag.gy += (drag.my - drag.gy) * 0.3;
        const tilt = clamp((drag.mx - drag.gx) / 12, -6, 6);
        drag.ghost.style.transform = "translate(" + (drag.gx - drag.gw / 2) + "px, " + (drag.gy - drag.gh / 2) + "px) rotate(" + tilt + "deg) scale(1.03)";
        drag.slot = slotAt(drag.my, drag.top);
        const host = wrapEl().getBoundingClientRect(), sf = surface.getBoundingClientRect();
        const prev = drag.slot.ref ? drag.slot.ref.previousElementSibling : surface.lastElementChild;
        const prevB = prev && prev !== drag.top ? prev.getBoundingClientRect().bottom : drag.slot.y;
        const lineY = drag.slot.ref ? (prevB + drag.slot.y) / 2 : drag.slot.y + 4;
        drag.line.style.top = lineY - host.top + "px";
        drag.line.style.left = sf.left - host.left + "px";
        drag.line.style.width = sf.width + "px";
        drag.raf = requestAnimationFrame(dragFrame);
      };
      const startDrag = () => {
        const img = drag.img;
        let top = topOf(img);
        if (top !== img && top.textContent.trim()) { top.after(img); top = img; }
        const r = img.getBoundingClientRect();
        const gw = Math.min(r.width, 300), gh = (r.height * gw) / r.width;
        const ghost = el("img", { class: "adm-ghost", src: img.src, alt: "" });
        ghost.style.width = gw + "px";
        document.body.append(ghost);
        const line = el("div", { class: "adm-dropline" });
        wrapEl().append(line);
        Object.assign(drag, { on: true, top, ghost, line, gw, gh, gx: r.left + r.width / 2, gy: r.top + r.height / 2 });
        img.classList.add("dragging");
        sizeBar.hidden = true; handles.hidden = true;
        document.body.classList.add("adm-dragging");
        drag.raf = requestAnimationFrame(dragFrame);
      };
      surface.addEventListener("pointermove", (e) => {
        if (!drag) return;
        drag.mx = e.clientX; drag.my = e.clientY;
        if (!drag.on && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) > 5) startDrag();
      });
      const endDrag = (e) => {
        if (!drag) return;
        const d = drag; drag = null;
        try { surface.releasePointerCapture(e.pointerId); } catch {}
        if (!d.on) return;
        cancelAnimationFrame(d.raf);
        document.body.classList.remove("adm-dragging");
        const slot = slotAt(d.my, d.top);
        const next = slot.ref;
        const already = next === d.top.nextElementSibling || (next === null && d.top === surface.lastElementChild);
        if (e.type === "pointerup" && !already) flip(() => { if (next) surface.insertBefore(d.top, next); else surface.append(d.top); });
        d.line.remove();
        const to = d.img.getBoundingClientRect();
        d.ghost.style.transition = "transform 0.28s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.28s";
        d.ghost.style.transform = "translate(" + (to.left + to.width / 2 - d.gw / 2) + "px, " + (to.top + to.height / 2 - d.gh / 2) + "px) scale(1)";
        d.ghost.style.opacity = "0";
        d.img.classList.remove("dragging");
        setTimeout(() => d.ghost.remove(), 320);
        if (e.type === "pointerup" && !already) sync();
        setTimeout(placeUi, 340);
      };
      surface.addEventListener("pointerup", endDrag);
      surface.addEventListener("pointercancel", endDrag);
      const onSelection = () => { if (surface.contains(window.getSelection().anchorNode)) sync_only(); };
      const onScrollBar = () => showBar();
      const onWinKey = (e) => { if (e.key === "Escape" && !document.querySelector(".adm-modal, .adm-preview")) { if (picked) pick(null); } };
      const sync_only = () => { for (const b of buttons) { try { b.setAttribute("aria-pressed", String(!!b.__active())); } catch {} } };
      document.addEventListener("selectionchange", onSelection);
      window.addEventListener("resize", onScrollBar);

      document.execCommand("defaultParagraphSeparator", false, "p");
      const wrapLoose = () => {
        const sel = window.getSelection();
        const an = sel.anchorNode, ao = sel.anchorOffset;
        const inlineTag = /^(B|I|STRONG|EM|A|SPAN|CODE|BR)$/;
        let moved = false;
        for (const c of Array.from(surface.childNodes)) {
          if (!c.parentNode) continue;
          if ((c.nodeType === 3 && c.nodeValue.trim()) || (c.nodeType === 1 && inlineTag.test(c.tagName) && c.tagName !== "BR")) {
            const p = document.createElement("p");
            c.replaceWith(p);
            p.append(c);
            while (p.nextSibling && (p.nextSibling.nodeType === 3 || (p.nextSibling.nodeType === 1 && inlineTag.test(p.nextSibling.tagName)))) p.append(p.nextSibling);
            moved = true;
          }
        }
        if (moved && an && surface.contains(an)) {
          const r = document.createRange();
          r.setStart(an, Math.min(ao, an.nodeType === 3 ? an.nodeValue.length : an.childNodes.length));
          r.collapse(true);
          sel.removeAllRanges(); sel.addRange(r);
        }
      };
      surface.addEventListener("input", () => { wrapLoose(); sync(); });
      surface.addEventListener("keydown", (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); openLink(); }
      });
      const imageFilesOf = (dt) => Array.from((dt && dt.files) || []).filter((f) => /^image\//.test(f.type));
      surface.addEventListener("paste", (e) => {
        e.preventDefault();
        const cd = e.clipboardData || window.clipboardData;
        const imgs = imageFilesOf(cd);
        if (imgs.length) { const sel = window.getSelection(); insertFile(imgs[0], sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null); return; }
        const html = cd.getData("text/html");
        if (html) {
          const clean = cleanHtml(html);
          if (clean.trim()) { document.execCommand("insertHTML", false, clean); return; }
        }
        const text = cd.getData("text/plain") || "";
        const parts = text.replace(/\r\n/g, "\n").split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
        if (parts.length <= 1) { document.execCommand("insertText", false, parts[0] || ""); return; }
        document.execCommand("insertHTML", false, parts.map((p) => "<p>" + escHtml(p).replace(/\n/g, "<br>") + "</p>").join(""));
      });
      surface.addEventListener("dragover", (e) => e.preventDefault());
      surface.addEventListener("drop", (e) => {
        e.preventDefault();
        const imgs = imageFilesOf(e.dataTransfer);
        if (!imgs.length) return;
        let range = null;
        if (document.caretRangeFromPoint) range = document.caretRangeFromPoint(e.clientX, e.clientY);
        if (imgs.length > 1) ctx.toast("Add pictures one at a time. Using the first one.");
        insertFile(imgs[0], range && surface.contains(range.startContainer) ? range : null);
      });
      const blockOf = () => {
        const sel = window.getSelection();
        if (!sel.rangeCount || !sel.isCollapsed) return null;
        let b = sel.anchorNode;
        while (b && b !== surface && !(b.nodeType === 1 && /^(P|DIV|LI|UL|OL|H[1-6]|BLOCKQUOTE)$/.test(b.tagName))) b = b.parentNode;
        return b && b !== surface && b.nodeType === 1 && /^(P|DIV)$/.test(b.tagName) ? b : null;
      };
      const makeList = (b, tag) => {
        const list = document.createElement(tag);
        const li = document.createElement("li");
        li.innerHTML = "<br>";
        list.append(li);
        let top = b;
        while (top.parentNode && top.parentNode !== surface) top = top.parentNode;
        top.replaceWith(list);
        const r = document.createRange(); r.selectNodeContents(li); r.collapse(true);
        const s2 = window.getSelection(); s2.removeAllRanges(); s2.addRange(r);
        sync();
      };
      const clearBlock = (b) => { b.innerHTML = "<br>"; const r = document.createRange(); r.selectNodeContents(b); r.collapse(true); const s2 = window.getSelection(); s2.removeAllRanges(); s2.addRange(r); };
      surface.addEventListener("keydown", (e) => {
        if (e.ctrlKey || e.metaKey) {
          const k = e.key.toLowerCase();
          if (k === "s") { e.preventDefault(); save(); return; }
          if (k === "u") { e.preventDefault(); return; }
          return;
        }
        if (e.altKey) return;
        if (e.key === "Enter") {
          let q = window.getSelection().anchorNode;
          while (q && q !== surface && !(q.nodeType === 1 && /^(BLOCKQUOTE|LI|P|H[1-6]|DIV)$/.test(q.tagName))) q = q.parentNode;
          if (q && q.tagName === "BLOCKQUOTE" && !q.textContent.trim()) { e.preventDefault(); cmd("formatBlock", "<p>"); return; }
        }
        const b = blockOf();
        if (!b) return;
        const text = b.textContent;
        if (e.key === " ") {
          const kinds = { "#": () => cmd("formatBlock", "<h2>"), "##": () => cmd("formatBlock", "<h2>"), "###": () => cmd("formatBlock", "<h3>"), ">": () => cmd("formatBlock", "<blockquote>"), "-": () => makeList(b, "ul"), "*": () => makeList(b, "ul"), "1.": () => makeList(b, "ol") };
          if (kinds[text]) { e.preventDefault(); if (/^(-|\*|1\.)$/.test(text)) kinds[text](); else { clearBlock(b); kinds[text](); } }
        } else if (e.key === "Enter" && /^(---|\*\*\*)$/.test(text)) {
          e.preventDefault(); clearBlock(b); cmd("insertHorizontalRule");
        }
      });
      window.addEventListener("keydown", onWinKey);
      sync();
      dirty = restored;
      drawStat(restored ? "Restored your unsaved draft" : "");
      if (restored) ctx.toast("Restored your unsaved draft.");

      const finish = () => {
        document.removeEventListener("selectionchange", onSelection);
        window.removeEventListener("resize", onScrollBar);
        window.removeEventListener("keydown", onWinKey);
        clearDraft();
        document.body.style.overflow = "";
        root.remove();
        root = null;
      };
      const cancel = async () => {
        if (dirty && !(await ctx.confirmBox("Discard this post?", "Your changes to this post will be lost.", "Discard"))) return;
        finish();
      };
      const save = () => {
        const name = titleIn.value.trim();
        if (!name) { ctx.toast("Give the post a title."); titleIn.focus(); return; }
        const body = htmlToMd(surface);
        if (!body.trim()) { ctx.toast("Write something in the post."); surface.focus(); return; }
        const used = Object.keys(st.images).filter((id) => body.includes("blogimg:" + id));
        ctx.savePost({
          id: st.id, slug: st.slug, isNew: !st.slug, title: name, date: dateIn.value || today(), summary: sumIn.value.trim(), body,
          html: cleanSurfaceHtml(), images: used.map((id) => ({ id, base64: st.images[id].base64 })), allImages: st.images,
          cover: st.cover, coverUrl: st.coverUrl, coverPreview: st.cover === null ? "" : (st.cover ? st.cover.preview : st.coverUrl),
        });
        finish();
      };

      root = el("div", { class: "adm-editor", role: "dialog", "aria-modal": "true", "aria-label": "Post editor" },
        el("div", { class: "adm-ed-top" },
          el("button", { class: "adm-btn", type: "button", onclick: cancel }, "Cancel"),
          el("div", { class: "adm-ed-mid" }, el("b", {}, st.slug ? "Edit post" : "New post"), stat),
          el("button", { class: "adm-btn solid", type: "button", onclick: save }, "Add to publish")),
        el("div", { class: "adm-ed-scroll" },
          el("div", { class: "adm-ed-col" },
            titleIn,
            el("div", { class: "adm-ed-meta" }, dateIn, sumIn),
            coverBox,
            toolbar,
            el("div", { class: "adm-ed-wrap" }, surface, handles, sizeBar))));
      document.body.append(root);
      root.querySelector(".adm-ed-scroll").addEventListener("scroll", () => { if (picked && !drag) placeUi(); }, { passive: true });
      document.body.style.overflow = "hidden";
      setTimeout(() => (title ? surface.focus() : titleIn.focus()), 60);
    };

    return { open };
  },
};
